#import "FlowCarPlayBridge.h"
#import "FlowPlayback.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreFoundation/CoreFoundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <UIKit/UIKit.h>

static NSString *const kFlowCarPlayDarwinNotification = @"dev.redshark.flow.carplay.command";
static NSString *const kFlowSnapshotFile = @"snapshot.json";
static NSString *const kFlowCommandsFile = @"commands.json";
static NSString *const kFlowArtworkDir = @"artwork";
static NSString *const kFlowHandledFile = @"handled.txt";
static const CGFloat kFlowWidgetArtworkMaxDim = 300.0;
static const NSUInteger kFlowMaxCachedArtworks = 8;

static FlowCarPlayCallback gCallback = NULL;
static BOOL gObservingDarwin = NO;

void flow_carplay_set_callback(FlowCarPlayCallback callback) {
    gCallback = callback;
}

void FlowCarPlayEmit(NSDictionary *event) {
    if (!gCallback || !event) return;
    NSData *data = [NSJSONSerialization dataWithJSONObject:event options:0 error:nil];
    if (!data) return;
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (json) gCallback(json.UTF8String);
}

static void FlowStayAwakeOnMain(BOOL willPlay);

/// The page opens the next or previous one, for which iOS must not leave it asleep.
static void FlowEmitNavigation(NSString *command) {
    FlowStayAwakeOnMain(YES);
    FlowCarPlayEmit(@{@"type" : @"remoteCommand", @"command" : command});
}

void flow_carplay_emit_remote_command(const char *command) {
    if (!command || command[0] == '\0') return;
    NSString *name = [NSString stringWithUTF8String:command] ?: @"";
    if ([name isEqualToString:@"next"] || [name isEqualToString:@"previous"]) {
        dispatch_async(dispatch_get_main_queue(), ^{
            FlowEmitNavigation(name);
        });
        return;
    }
    FlowCarPlayEmit(@{@"type" : @"remoteCommand", @"command" : name});
}

void flow_carplay_free_string(char *ptr) {
    if (ptr) free(ptr);
}

#pragma mark - Shared App Group Container

/// `FlowWidgetReloader` in FlowCarPlayShared.swift, looked up by name so that the Rust library this file is
/// part of needs no Swift header.
@protocol FlowWidgetReloading
+ (void)reloadAll;
+ (nullable NSString *)sharedContainerPath;
+ (BOOL)sharesWithWidgets;
+ (void)installedKinds:(void (^)(NSArray<NSString *> *kinds))completion;
@end

static Class<FlowWidgetReloading> FlowWidgetHelper(void) {
    return (Class<FlowWidgetReloading>)NSClassFromString(@"FlowWidgetReloader");
}

static NSURL *FlowSharedContainerURL(void) {
    NSString *path = [FlowWidgetHelper() sharedContainerPath];
    return path ? [NSURL fileURLWithPath:path isDirectory:YES] : nil;
}

static void FlowReloadWidgetTimelines(void) {
    [FlowWidgetHelper() reloadAll];
}

void flow_carplay_request_installed_widgets(void) {
    [FlowWidgetHelper() installedKinds:^(NSArray<NSString *> *kinds) {
        FlowCarPlayEmit(@{@"type" : @"widgetsInstalled", @"kinds" : kinds});
    }];
}

BOOL flow_carplay_shares_with_widgets(void) {
    return [FlowWidgetHelper() sharesWithWidgets];
}

BOOL flow_carplay_has_widgets(void) {
    NSURL *folder = NSBundle.mainBundle.builtInPlugInsURL;
    if (!folder) return NO;
    NSArray<NSURL *> *plugins = [NSFileManager.defaultManager contentsOfDirectoryAtURL:folder
                                                            includingPropertiesForKeys:nil
                                                                               options:0
                                                                                 error:nil];
    for (NSURL *plugin in plugins) {
        if ([plugin.pathExtension isEqualToString:@"appex"]) return YES;
    }
    return NO;
}

#pragma mark - Connection to the Car

static BOOL gCarConnected = NO;

BOOL flow_carplay_car_connected(void) {
    for (AVAudioSessionPortDescription *port in AVAudioSession.sharedInstance.currentRoute.outputs) {
        if ([port.portType isEqualToString:AVAudioSessionPortCarAudio]) return YES;
    }
    return NO;
}

void flow_carplay_handle_route_change(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        BOOL connected = flow_carplay_car_connected();
        if (connected == gCarConnected) return;
        gCarConnected = connected;
        FlowCarPlayEmit(@{@"type" : @"carPlayChanged", @"connected" : @(connected)});
    });
}

static NSString *FlowSanitizeItemID(NSString *itemId) {
    if (itemId.length == 0) return @"current";
    NSMutableString *out = [NSMutableString stringWithCapacity:itemId.length];
    NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:
        @"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"];
    for (NSUInteger i = 0; i < itemId.length && i < 64; i++) {
        unichar c = [itemId characterAtIndex:i];
        if ([allowed characterIsMember:c]) {
            [out appendFormat:@"%C", c];
        } else {
            [out appendString:@"_"];
        }
    }
    return out.length > 0 ? out : @"current";
}

static void FlowPruneArtworkCache(NSURL *dir) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSArray<NSURL *> *files = [fm contentsOfDirectoryAtURL:dir
                                includingPropertiesForKeys:@[ NSURLContentModificationDateKey ]
                                                   options:NSDirectoryEnumerationSkipsHiddenFiles
                                                     error:nil];
    if (files.count <= kFlowMaxCachedArtworks) return;
    NSArray<NSURL *> *sorted = [files sortedArrayUsingComparator:^NSComparisonResult(NSURL *a, NSURL *b) {
        NSDate *da = nil;
        NSDate *db = nil;
        [a getResourceValue:&da forKey:NSURLContentModificationDateKey error:nil];
        [b getResourceValue:&db forKey:NSURLContentModificationDateKey error:nil];
        return [db compare:da ?: NSDate.distantPast];
    }];
    for (NSUInteger i = kFlowMaxCachedArtworks; i < sorted.count; i++) {
        [fm removeItemAtURL:sorted[i] error:nil];
    }
}

void flow_carplay_write_snapshot(const char *json) {
    if (!json) return;
    NSURL *base = FlowSharedContainerURL();
    if (!base) return;
    NSData *data = [NSData dataWithBytes:json length:strlen(json)];
    NSURL *target = [base URLByAppendingPathComponent:kFlowSnapshotFile];
    NSFileCoordinator *coordinator = [[NSFileCoordinator alloc] initWithFilePresenter:nil];
    NSError *coordErr = nil;
    [coordinator coordinateWritingItemAtURL:target
                                    options:NSFileCoordinatorWritingForReplacing
                                      error:&coordErr
                                 byAccessor:^(NSURL *newURL) {
                                     [data writeToURL:newURL options:NSDataWritingAtomic error:nil];
                                 }];
    FlowReloadWidgetTimelines();
}

/// Changes only what a pause, play or skip changes in the snapshot. A negative `elapsed` means the place the
/// track has reached by itself since the snapshot was written.
static void FlowPatchSnapshot(BOOL playing, double elapsed) {
    NSURL *target = [FlowSharedContainerURL() URLByAppendingPathComponent:kFlowSnapshotFile];
    NSData *data = target ? [NSData dataWithContentsOfURL:target] : nil;
    NSMutableDictionary *snapshot =
        data ? [NSJSONSerialization JSONObjectWithData:data options:NSJSONReadingMutableContainers error:nil] : nil;
    if (![snapshot isKindOfClass:NSMutableDictionary.class]) return;
    double now = NSDate.date.timeIntervalSince1970;
    if (elapsed < 0) {
        elapsed = [snapshot[@"elapsedSeconds"] doubleValue];
        if ([snapshot[@"isPlaying"] boolValue]) {
            double played = MAX(0.0, now - [snapshot[@"updatedAtMs"] doubleValue] / 1000.0);
            elapsed = MIN(elapsed + played * [snapshot[@"playbackRate"] doubleValue], [snapshot[@"durationSeconds"] doubleValue]);
        }
    }
    snapshot[@"elapsedSeconds"] = @(elapsed);
    snapshot[@"updatedAtMs"] = @((int64_t)(now * 1000.0));
    snapshot[@"isPlaying"] = @(playing);
    data = [NSJSONSerialization dataWithJSONObject:snapshot options:0 error:nil];
    [data writeToURL:target options:NSDataWritingAtomic error:nil];
    FlowReloadWidgetTimelines();
}

void flow_carplay_cache_artwork(const char *urlCStr, const char *itemIdCStr) {
    if (!urlCStr || urlCStr[0] == '\0') return;
    NSString *urlString = [NSString stringWithUTF8String:urlCStr];
    NSString *itemId = itemIdCStr ? [NSString stringWithUTF8String:itemIdCStr] : @"current";
    NSURL *remoteURL = [NSURL URLWithString:urlString];
    if (!remoteURL) return;

    NSString *filename = [NSString stringWithFormat:@"%@.jpg", FlowSanitizeItemID(itemId)];
    NSURL *base = FlowSharedContainerURL();
    if (!base) return;
    NSURL *artworkDir = [base URLByAppendingPathComponent:kFlowArtworkDir isDirectory:YES];
    [NSFileManager.defaultManager createDirectoryAtURL:artworkDir
                           withIntermediateDirectories:YES
                                            attributes:nil
                                                 error:nil];
    NSURL *destURL = [artworkDir URLByAppendingPathComponent:filename];
    if ([NSFileManager.defaultManager fileExistsAtPath:destURL.path]) {
        // Still in use, so the pruning below keeps it.
        [NSFileManager.defaultManager setAttributes:@{NSFileModificationDate : NSDate.date} ofItemAtPath:destURL.path error:nil];
        return;
    }

    NSURLSessionDataTask *task = [NSURLSession.sharedSession
        dataTaskWithURL:remoteURL
      completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
          if (error || data.length == 0 || data.length > 6 * 1024 * 1024) return;
          UIImage *image = [UIImage imageWithData:data];
          if (!image) return;

          CGSize orig = image.size;
          CGFloat maxSide = MAX(orig.width, orig.height);
          UIImage *finalImage = image;
          if (maxSide > kFlowWidgetArtworkMaxDim && maxSide > 0) {
              CGFloat scale = kFlowWidgetArtworkMaxDim / maxSide;
              CGSize targetSize = CGSizeMake(round(orig.width * scale), round(orig.height * scale));
              UIGraphicsImageRendererFormat *fmt = UIGraphicsImageRendererFormat.defaultFormat;
              fmt.scale = 1.0;
              fmt.opaque = YES;
              UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:targetSize format:fmt];
              finalImage = [renderer imageWithActions:^(UIGraphicsImageRendererContext *ctx) {
                  [image drawInRect:CGRectMake(0, 0, targetSize.width, targetSize.height)];
              }];
          }
          NSData *jpeg = UIImageJPEGRepresentation(finalImage, 0.82);
          if (!jpeg) return;
          [jpeg writeToURL:destURL options:NSDataWritingAtomic error:nil];
          FlowPruneArtworkCache(artworkDir);
          FlowReloadWidgetTimelines();
      }];
    [task resume];
}

char *flow_carplay_drain_commands(void) {
    NSURL *base = FlowSharedContainerURL();
    if (!base) return strdup("[]");
    NSURL *target = [base URLByAppendingPathComponent:kFlowCommandsFile];
    if (![NSFileManager.defaultManager fileExistsAtPath:target.path]) {
        return strdup("[]");
    }

    __block NSString *result = @"[]";
    NSFileCoordinator *coordinator = [[NSFileCoordinator alloc] initWithFilePresenter:nil];
    NSError *coordErr = nil;
    [coordinator coordinateWritingItemAtURL:target
                                    options:NSFileCoordinatorWritingForReplacing
                                      error:&coordErr
                                 byAccessor:^(NSURL *newURL) {
                                     NSData *raw = [NSData dataWithContentsOfURL:newURL];
                                     if (raw.length > 0) {
                                         NSString *str = [[NSString alloc] initWithData:raw encoding:NSUTF8StringEncoding];
                                         if (str.length > 0) result = str;
                                     }
                                     [@"[]" writeToURL:newURL atomically:YES encoding:NSUTF8StringEncoding error:nil];
                                 }];
    return strdup(result.UTF8String ?: "[]");
}

static void FlowDarwinCommandCallback(
    CFNotificationCenterRef center,
    void *observer,
    CFNotificationName name,
    const void *object,
    CFDictionaryRef userInfo
) {
    dispatch_async(dispatch_get_main_queue(), ^{
        FlowCarPlayEmit(@{@"type" : @"commandsReady"});
    });
}

static BOOL gHasBeenActive = NO;

BOOL flow_carplay_is_cold_background(void) {
    __block BOOL coldBackground = NO;
    void (^check)(void) = ^{
        if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) {
            gHasBeenActive = YES;
        }
        coldBackground = !gHasBeenActive && UIApplication.sharedApplication.applicationState != UIApplicationStateActive;
    };
    if ([NSThread isMainThread]) {
        check();
    } else {
        dispatch_sync(dispatch_get_main_queue(), check);
    }
    return coldBackground;
}

void flow_carplay_start_observing(void) {
    flow_playback_start_audio_observers();
    if (gObservingDarwin) return;
    gObservingDarwin = YES;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) {
            gHasBeenActive = YES;
        }
    });
    [NSNotificationCenter.defaultCenter addObserverForName:UIApplicationDidBecomeActiveNotification
                                                    object:nil
                                                     queue:NSOperationQueue.mainQueue
                                                usingBlock:^(NSNotification *note) {
                                                    gHasBeenActive = YES;
                                                }];
    // The car can take over while the app is in the background, where no route change reaches it.
    [NSNotificationCenter.defaultCenter addObserverForName:UIApplicationWillEnterForegroundNotification
                                                    object:nil
                                                     queue:nil
                                                usingBlock:^(NSNotification *note) {
                                                    flow_carplay_handle_route_change();
                                                }];
    [NSNotificationCenter.defaultCenter addObserverForName:UIApplicationWillTerminateNotification
                                                    object:nil
                                                     queue:nil
                                                usingBlock:^(NSNotification *note) {
                                                    // Swiped away while playing: the widgets would go on showing a running track.
                                                    FlowPatchSnapshot(NO, -1.0);
                                                }];
    CFNotificationCenterAddObserver(
        CFNotificationCenterGetDarwinNotifyCenter(),
        NULL,
        FlowDarwinCommandCallback,
        (__bridge CFStringRef)kFlowCarPlayDarwinNotification,
        NULL,
        CFNotificationSuspensionBehaviorDeliverImmediately
    );
}

#pragma mark - Now Playing & Remote Commands of Headless Audio-Only Video

// Music plays in the page, and WebKit publishes it by itself from a process of its own. This app must keep its
// hands off there: activating its own audio session interrupts WebKit's, and the song never starts.

static AVPlayer *gAudioPlayer = nil;
static id gAudioTimeObserver = nil;
static BOOL gAudioEnded = NO;
static BOOL gAudioWanted = NO;
static BOOL gAudioWasPlayingBeforeInterruption = NO;
static double gAudioDesiredRate = 1.0;
static NSString *gAudioError = nil;

/// SponsorBlock's segments of the open video, and what has been done about them (as `SponsorBlockTracker` in
/// src/lib/sponsorBlockPolicy.ts does for the video player).
static NSArray<NSDictionary *> *gSegments = nil;
static NSMutableSet<NSString *> *gSegmentsHandled = nil;
static NSMutableSet<NSString *> *gSegmentsSkippedOnce = nil;
static id gSegmentObserver = nil;
static BOOL gSegmentSeeks = NO;

static double gResumeRewind = 0;
static double gResumeRewindMinPause = 0;
static NSDate *gAudioPausedAt = nil;
static NSTimer *gSleepTimer = nil;

#pragma mark - Staying awake for a command

// A button's command is carried out by the page. In the background iOS suspends the page's process, and WebKit
// wakes it only while the app itself may run without a time limit, which sound gives it. The sound asked for
// takes seconds to find, so silence plays until then, and a small event twice a second keeps the page going.

static const NSTimeInterval kFlowAwakeLimit = 60.0;
static const NSTimeInterval kFlowSoundLimit = 10.0;
/// Music plays in the page, which does not say when it can be heard, and is suspended if it cannot yet.
static const NSTimeInterval kFlowMusicLimit = 20.0;
static AVPlayer *gSilence = nil;
/// The command is done and its sound about to start, which ends the silence.
static BOOL gSoundIsComing = NO;
static NSTimer *gAwakeTimer = nil;
static NSDate *gAwakeUntil = nil;
static UIBackgroundTaskIdentifier gAwakeTask = 0; // UIBackgroundTaskInvalid, which is no constant
static NSTimer *gMusicAwakeTimer = nil;
static NSDate *gMusicAwakeUntil = nil;
static UIBackgroundTaskIdentifier gMusicAwakeTask = 0;

/// A silent WAV file as long as the limit: 8 kHz, 16 bit, mono.
static NSURL *FlowSilentFile(void) {
    NSURL *file = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:@"flow-silence.wav"];
    if ([NSFileManager.defaultManager fileExistsAtPath:file.path]) return file;
    const uint32_t rate = 8000, bytes = rate * 2 * (uint32_t)kFlowAwakeLimit;
    struct __attribute__((packed)) {
        char riff[4]; uint32_t size; char wave[8]; uint32_t formatSize; uint16_t format, channels;
        uint32_t rate, byteRate; uint16_t blockAlign, bits; char data[4]; uint32_t dataSize;
    } header = {{'R', 'I', 'F', 'F'}, 36 + bytes, {'W', 'A', 'V', 'E', 'f', 'm', 't', ' '}, 16, 1, 1,
                rate, rate * 2, 2, 16, {'d', 'a', 't', 'a'}, bytes};
    NSMutableData *wav = [NSMutableData dataWithBytes:&header length:sizeof(header)];
    [wav increaseLengthBy:bytes];
    return [wav writeToURL:file atomically:YES] ? file : nil;
}

static void FlowRest(BOOL playing) {
    [gAwakeTimer invalidate];
    gAwakeTimer = nil;
    gSoundIsComing = NO;
    BOOL wasSilent = gSilence != nil;
    [gSilence pause];
    [gSilence replaceCurrentItemWithPlayerItem:nil];
    gSilence = nil;
    if (wasSilent && !playing && gAudioPlayer == nil && !flow_playback_video_plays()) {
        // Nothing came of it: only deactivate the audio session when nothing is playing.
        NSError *error = nil;
        if (![AVAudioSession.sharedInstance setActive:NO
                                          withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation
                                                error:&error]) {
            NSLog(@"[carplay-audio] could not give the audio session back: %@", error);
        }
    }
    if (gAwakeTask != UIBackgroundTaskInvalid) {
        [UIApplication.sharedApplication endBackgroundTask:gAwakeTask];
        gAwakeTask = UIBackgroundTaskInvalid;
    }
}

static void FlowStayAwakeOnMain(BOOL willPlay) {
    if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) return;
    gAwakeUntil = [NSDate dateWithTimeIntervalSinceNow:kFlowAwakeLimit];
    gSoundIsComing = NO;
    if (gAwakeTask == UIBackgroundTaskInvalid) {
        gAwakeTask = [UIApplication.sharedApplication beginBackgroundTaskWithName:@"flow.command"
                                                                expirationHandler:^{
                                                                    [UIApplication.sharedApplication endBackgroundTask:gAwakeTask];
                                                                    gAwakeTask = UIBackgroundTaskInvalid;
                                                                }];
    }
    if (willPlay && gSilence == nil && gAudioPlayer.rate == 0.0f && !flow_playback_video_plays() &&
        flow_playback_activate_silent_session()) {
        NSURL *file = FlowSilentFile();
        gSilence = file ? [AVPlayer playerWithURL:file] : nil;
        [gSilence play];
    }
    if (gAwakeTimer) return;
    gAwakeTimer = [NSTimer scheduledTimerWithTimeInterval:0.5
                                                  repeats:YES
                                                    block:^(NSTimer *timer) {
                                                        BOOL heard = gAudioPlayer.timeControlStatus == AVPlayerTimeControlStatusPlaying;
                                                        if (gAwakeUntil.timeIntervalSinceNow <= 0 || (gSoundIsComing && heard)) {
                                                            FlowRest(gSoundIsComing);
                                                        } else {
                                                            FlowCarPlayEmit(@{@"type" : @"stayAwake"});
                                                        }
                                                    }];
}

void flow_carplay_stay_awake(BOOL will_play) {
    dispatch_async(dispatch_get_main_queue(), ^{
        FlowStayAwakeOnMain(will_play);
    });
}

static void FlowReleaseMusicAwakeOnMain(void) {
    [gMusicAwakeTimer invalidate];
    gMusicAwakeTimer = nil;
    gMusicAwakeUntil = nil;
    if (gMusicAwakeTask != UIBackgroundTaskInvalid) {
        [UIApplication.sharedApplication endBackgroundTask:gMusicAwakeTask];
        gMusicAwakeTask = UIBackgroundTaskInvalid;
    }
}

void flow_carplay_keep_music_awake(double seconds) {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (seconds <= 0.0 || UIApplication.sharedApplication.applicationState == UIApplicationStateActive) {
            FlowReleaseMusicAwakeOnMain();
            return;
        }
        double clamped = MIN(25.0, MAX(1.0, seconds));
        gMusicAwakeUntil = [NSDate dateWithTimeIntervalSinceNow:clamped];
        if (gMusicAwakeTask == UIBackgroundTaskInvalid) {
            gMusicAwakeTask = [UIApplication.sharedApplication beginBackgroundTaskWithName:@"flow.music-transition"
                                                                         expirationHandler:^{
                                                                             FlowReleaseMusicAwakeOnMain();
                                                                         }];
        }
        if (gMusicAwakeTimer) return;
        gMusicAwakeTimer = [NSTimer scheduledTimerWithTimeInterval:0.5
                                                           repeats:YES
                                                             block:^(NSTimer *timer) {
                                                                 if (!gMusicAwakeUntil || gMusicAwakeUntil.timeIntervalSinceNow <= 0) {
                                                                     FlowReleaseMusicAwakeOnMain();
                                                                 } else {
                                                                     FlowCarPlayEmit(@{@"type" : @"stayAwake"});
                                                                 }
                                                             }];
    });
}

void flow_carplay_mark_command_handled(const char *commandId, BOOL playing) {
    NSString *handled = commandId ? [NSString stringWithUTF8String:commandId] : @"";
    NSURL *base = FlowSharedContainerURL();
    if (base && handled.length > 0) {
        [handled writeToURL:[base URLByAppendingPathComponent:kFlowHandledFile]
                 atomically:YES
                   encoding:NSUTF8StringEncoding
                      error:nil];
    }
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!playing || !gAwakeTimer) {
            FlowRest(playing);
            return;
        }
        gSoundIsComing = YES;
        gAwakeUntil = [NSDate dateWithTimeIntervalSinceNow:gAudioPlayer ? kFlowSoundLimit : kFlowMusicLimit];
    });
}

static BOOL gRemoteOwned = NO;
static NSString *gNowPlayingTitle = nil;
static NSString *gNowPlayingArtist = nil;
static NSString *gNowPlayingAlbum = nil;
static NSString *gNowPlayingArtworkURL = nil;
static MPMediaItemArtwork *gNowPlayingArtwork = nil;
static uint64_t gArtworkGen = 0;

@interface FlowCarPlayRemoteTarget : NSObject
@end

static FlowCarPlayRemoteTarget *gRemoteTarget = nil;

static void FlowPublishAudioOnlyNowPlaying(void);

/// The page has to open the video again before it can go on.
static BOOL FlowAudioIsBroken(void) {
    return gAudioError != nil || gAudioPlayer.currentItem.status == AVPlayerItemStatusFailed;
}

@implementation FlowCarPlayRemoteTarget

- (MPRemoteCommandHandlerStatus)onPlay:(MPRemoteCommandEvent *)event {
    if (gAudioPlayer && !FlowAudioIsBroken()) {
        flow_carplay_audio_play();
    } else {
        if (gAudioPlayer) FlowStayAwakeOnMain(YES);
        FlowCarPlayEmit(@{@"type" : @"remoteCommand", @"command" : @"play"});
    }
    return MPRemoteCommandHandlerStatusSuccess;
}

- (MPRemoteCommandHandlerStatus)onPause:(MPRemoteCommandEvent *)event {
    if (gAudioPlayer) {
        flow_carplay_audio_pause();
    } else {
        FlowCarPlayEmit(@{@"type" : @"remoteCommand", @"command" : @"pause"});
    }
    return MPRemoteCommandHandlerStatusSuccess;
}

- (MPRemoteCommandHandlerStatus)onToggle:(MPRemoteCommandEvent *)event {
    if (gAudioPlayer) {
        if (gAudioPlayer.rate > 0.0f) {
            flow_carplay_audio_pause();
        } else {
            return [self onPlay:event];
        }
    } else {
        FlowCarPlayEmit(@{@"type" : @"remoteCommand", @"command" : @"toggle"});
    }
    return MPRemoteCommandHandlerStatusSuccess;
}

- (MPRemoteCommandHandlerStatus)onNext:(MPRemoteCommandEvent *)event {
    FlowEmitNavigation(@"next");
    return MPRemoteCommandHandlerStatusSuccess;
}

- (MPRemoteCommandHandlerStatus)onPrevious:(MPRemoteCommandEvent *)event {
    FlowEmitNavigation(@"previous");
    return MPRemoteCommandHandlerStatusSuccess;
}

- (MPRemoteCommandHandlerStatus)onSeek:(MPChangePlaybackPositionCommandEvent *)event {
    if (gAudioPlayer) {
        flow_carplay_audio_seek(event.positionTime);
    } else {
        FlowCarPlayEmit(@{
            @"type" : @"remoteCommand",
            @"command" : @"seek",
            @"seconds" : @(event.positionTime),
        });
    }
    return MPRemoteCommandHandlerStatusSuccess;
}

- (void)onAudioEnded:(NSNotification *)note {
    if (note.object != gAudioPlayer.currentItem) return;
    gAudioEnded = YES;
    gAudioWanted = NO;
    FlowPublishAudioOnlyNowPlaying();
    // The page opens the next one.
    FlowStayAwakeOnMain(YES);
    FlowCarPlayEmit(@{@"type" : @"audioOnlyEnded"});
}

- (void)onAudioFailed:(NSNotification *)note {
    if (note.object != gAudioPlayer.currentItem) return;
    NSError *err = note.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
    gAudioError = err.localizedDescription ?: @"Audio playback failed";
    gAudioWanted = NO;
    // The page opens it again.
    FlowStayAwakeOnMain(YES);
    FlowCarPlayEmit(@{@"type" : @"audioOnlyFailed", @"error" : gAudioError});
}

@end

static void FlowConfigureRemoteCommands(BOOL enable, BOOL canNext, BOOL canPrev) {
    MPRemoteCommandCenter *center = MPRemoteCommandCenter.sharedCommandCenter;
    if (!gRemoteTarget) gRemoteTarget = [FlowCarPlayRemoteTarget new];

    if (enable && !gRemoteOwned) {
        gRemoteOwned = YES;
        [center.playCommand addTarget:gRemoteTarget action:@selector(onPlay:)];
        [center.pauseCommand addTarget:gRemoteTarget action:@selector(onPause:)];
        [center.togglePlayPauseCommand addTarget:gRemoteTarget action:@selector(onToggle:)];
        [center.nextTrackCommand addTarget:gRemoteTarget action:@selector(onNext:)];
        [center.previousTrackCommand addTarget:gRemoteTarget action:@selector(onPrevious:)];
        [center.changePlaybackPositionCommand addTarget:gRemoteTarget action:@selector(onSeek:)];
        center.playCommand.enabled = YES;
        center.pauseCommand.enabled = YES;
        center.togglePlayPauseCommand.enabled = YES;
        center.changePlaybackPositionCommand.enabled = YES;
    }

    if (enable) {
        center.nextTrackCommand.enabled = canNext;
        center.previousTrackCommand.enabled = canPrev;
    } else if (gRemoteOwned) {
        gRemoteOwned = NO;
        [center.playCommand removeTarget:gRemoteTarget];
        [center.pauseCommand removeTarget:gRemoteTarget];
        [center.togglePlayPauseCommand removeTarget:gRemoteTarget];
        [center.nextTrackCommand removeTarget:gRemoteTarget];
        [center.previousTrackCommand removeTarget:gRemoteTarget];
        [center.changePlaybackPositionCommand removeTarget:gRemoteTarget];
        center.playCommand.enabled = NO;
        center.pauseCommand.enabled = NO;
        center.togglePlayPauseCommand.enabled = NO;
        center.nextTrackCommand.enabled = NO;
        center.previousTrackCommand.enabled = NO;
        center.changePlaybackPositionCommand.enabled = NO;
    }
}

void flow_carplay_release_remote_commands(void) {
    FlowConfigureRemoteCommands(NO, NO, NO);
}

static NSURL *FlowFallbackYouTubeArtworkURL(NSString *urlString) {
    NSString *prefix = nil;
    if ([urlString hasPrefix:@"https://i.ytimg.com/vi/"]) {
        prefix = @"https://i.ytimg.com/vi/";
    } else if ([urlString hasPrefix:@"https://i.ytimg.com/vi_webp/"]) {
        prefix = @"https://i.ytimg.com/vi_webp/";
    } else {
        return nil;
    }
    NSString *rest = [urlString substringFromIndex:prefix.length];
    NSRange slash = [rest rangeOfString:@"/"];
    if (slash.location != 11) return nil;
    NSString *videoId = [rest substringToIndex:11];
    NSString *fallback = [NSString stringWithFormat:@"https://i.ytimg.com/vi/%@/hqdefault.jpg", videoId];
    if ([fallback isEqualToString:urlString]) return nil;
    return [NSURL URLWithString:fallback];
}

static void FlowDownloadArtworkURL(NSURL *url, NSURL *fallbackURL, uint64_t gen, dispatch_block_t onLoaded) {
    if (!url) return;
    NSURLSessionDataTask *task = [NSURLSession.sharedSession
        dataTaskWithURL:url
      completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
          NSInteger status = [response isKindOfClass:NSHTTPURLResponse.class]
              ? ((NSHTTPURLResponse *)response).statusCode
              : 200;
          UIImage *img = (!error && status >= 200 && status < 300 && data.length > 0 && data.length <= 6 * 1024 * 1024)
              ? [UIImage imageWithData:data]
              : nil;
          if (!img) {
              if (fallbackURL) {
                  FlowDownloadArtworkURL(fallbackURL, nil, gen, onLoaded);
              }
              return;
          }
          MPMediaItemArtwork *art = [[MPMediaItemArtwork alloc] initWithBoundsSize:img.size
                                                                    requestHandler:^UIImage *(CGSize size) {
                                                                        return img;
                                                                    }];
          dispatch_async(dispatch_get_main_queue(), ^{
              if (gArtworkGen != gen) return;
              gNowPlayingArtwork = art;
              if (onLoaded) onLoaded();
          });
      }];
    [task resume];
}

static void FlowFetchNowPlayingArtworkIfNeeded(NSString *urlString, dispatch_block_t onLoaded) {
    if (urlString.length == 0) {
        gNowPlayingArtworkURL = nil;
        gNowPlayingArtwork = nil;
        return;
    }
    if ([gNowPlayingArtworkURL isEqualToString:urlString] && gNowPlayingArtwork != nil) {
        return;
    }
    gNowPlayingArtworkURL = [urlString copy];
    gNowPlayingArtwork = nil;
    uint64_t gen = ++gArtworkGen;
    NSURL *url = [NSURL URLWithString:urlString];
    if (!url) return;
    FlowDownloadArtworkURL(url, FlowFallbackYouTubeArtworkURL(urlString), gen, onLoaded);
}

static void FlowSetNowPlayingDict(
    NSString *title,
    NSString *artist,
    NSString *album,
    double elapsed,
    double duration,
    double rate,
    BOOL playing
) {
    NSMutableDictionary *info = [NSMutableDictionary dictionary];
    if (title.length > 0) info[MPMediaItemPropertyTitle] = title;
    if (artist.length > 0) info[MPMediaItemPropertyArtist] = artist;
    if (album.length > 0) info[MPMediaItemPropertyAlbumTitle] = album;
    if (gNowPlayingArtwork) info[MPMediaItemPropertyArtwork] = gNowPlayingArtwork;
    if (isfinite(duration) && duration > 0) info[MPMediaItemPropertyPlaybackDuration] = @(duration);
    if (isfinite(elapsed) && elapsed >= 0) info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = @(elapsed);
    info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = @(1.0);
    info[MPNowPlayingInfoPropertyPlaybackRate] = @(playing ? (rate > 0 ? rate : 1.0) : 0.0);
    MPNowPlayingInfoCenter *center = MPNowPlayingInfoCenter.defaultCenter;
    center.nowPlayingInfo = info;
    center.playbackState = playing ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
}

#pragma mark - Headless Audio-Only Video AVPlayer

static double FlowCMSeconds(CMTime t) {
    if (!CMTIME_IS_VALID(t) || CMTIME_IS_INDEFINITE(t) || CMTIME_IS_NEGATIVE_INFINITY(t) || CMTIME_IS_POSITIVE_INFINITY(t)) {
        return 0.0;
    }
    double s = CMTimeGetSeconds(t);
    return (isfinite(s) && s > 0.0) ? s : 0.0;
}

static void FlowPublishAudioOnlyNowPlaying(void) {
    if (!gAudioPlayer) return;
    double elapsed = FlowCMSeconds(gAudioPlayer.currentTime);
    double duration = gAudioPlayer.currentItem ? FlowCMSeconds(gAudioPlayer.currentItem.duration) : 0.0;
    BOOL playing = (gAudioPlayer.timeControlStatus == AVPlayerTimeControlStatusPlaying);
    FlowSetNowPlayingDict(
        gNowPlayingTitle,
        gNowPlayingArtist,
        gNowPlayingAlbum,
        elapsed,
        duration,
        gAudioPlayer.rate,
        playing
    );
}

#pragma mark - SponsorBlock

/// A rewind this far before a segment puts it back in play (`REARM_MARGIN_SECONDS`).
static const double kFlowRearmSeconds = 1.0;
/// What is left of a video that ends in a segment, so that it still ends by itself and the next one follows.
static const double kFlowEndSeconds = 0.3;

static void FlowActOnSegments(double position) {
    if (!gAudioPlayer || gSegments.count == 0 || gSegmentSeeks || gAudioEnded) return;
    BOOL mute = NO;
    for (NSDictionary *segment in gSegments) {
        NSString *uuid = segment[@"uuid"];
        NSString *action = segment[@"action"];
        double start = [segment[@"start"] doubleValue];
        double end = [segment[@"end"] doubleValue];
        if (position < start - kFlowRearmSeconds) [gSegmentsHandled removeObject:uuid];
        if (position < start || position >= end) continue;
        BOOL first = ![gSegmentsHandled containsObject:uuid];
        BOOL mutes = [action isEqualToString:@"mute"];
        if (mutes) {
            mute = YES;
        } else if (!first || ([action isEqualToString:@"skip_once"] && [gSegmentsSkippedOnce containsObject:uuid])) {
            continue;
        }
        if (!first) continue;
        [gSegmentsHandled addObject:uuid];
        FlowCarPlayEmit(@{@"type" : @"audioOnlySegment", @"uuid" : uuid});
        if (mutes) continue;
        if ([action isEqualToString:@"skip_once"]) [gSegmentsSkippedOnce addObject:uuid];
        double duration = FlowCMSeconds(gAudioPlayer.currentItem.duration);
        double target = duration > 0 ? MIN(end, MAX(position, duration - kFlowEndSeconds)) : end;
        gSegmentSeeks = YES;
        AVPlayer *player = gAudioPlayer;
        [player seekToTime:CMTimeMakeWithSeconds(target, 1000)
            toleranceBefore:kCMTimeZero
             toleranceAfter:kCMTimeZero
          completionHandler:^(BOOL finished) {
              dispatch_async(dispatch_get_main_queue(), ^{
                  if (player != gAudioPlayer) return;
                  gSegmentSeeks = NO;
                  FlowPublishAudioOnlyNowPlaying();
                  FlowPatchSnapshot(gAudioWanted, target);
                  FlowCarPlayEmit(@{@"type" : @"audioOnlyStateChanged", @"playing" : @(gAudioWanted)});
              });
          }];
        return;
    }
    if (gAudioPlayer.muted != mute) gAudioPlayer.muted = mute;
}

static void FlowForgetSegments(void) {
    if (gSegmentObserver) [gAudioPlayer removeTimeObserver:gSegmentObserver];
    gSegmentObserver = nil;
    gSegments = nil;
    gSegmentsHandled = nil;
    gSegmentsSkippedOnce = nil;
    gSegmentSeeks = NO;
    gAudioPlayer.muted = NO;
}

void flow_carplay_audio_set_segments(const char *json) {
    if (!gAudioPlayer || !json) return;
    FlowForgetSegments();
    NSArray *segments = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:json length:strlen(json)] options:0 error:nil];
    if (![segments isKindOfClass:NSArray.class] || segments.count == 0) return;
    gSegments = segments;
    gSegmentsHandled = [NSMutableSet set];
    gSegmentsSkippedOnce = [NSMutableSet set];
    gSegmentObserver = [gAudioPlayer addPeriodicTimeObserverForInterval:CMTimeMakeWithSeconds(0.25, 1000)
                                                                  queue:dispatch_get_main_queue()
                                                             usingBlock:^(CMTime time) {
                                                                 FlowActOnSegments(FlowCMSeconds(time));
                                                             }];
}

void flow_carplay_audio_set_navigation(BOOL can_next, BOOL can_prev) {
    if (gAudioPlayer) FlowConfigureRemoteCommands(YES, can_next, can_prev);
}

void flow_carplay_audio_set_resume_rewind(double seconds, double min_pause) {
    gResumeRewind = MAX(0.0, seconds);
    gResumeRewindMinPause = MAX(0.0, min_pause);
}

void flow_carplay_audio_set_sleep(double seconds) {
    [gSleepTimer invalidate];
    gSleepTimer = nil;
    if (seconds < 0) return;
    // The page has the timer and its countdown, but iOS may have the page asleep when it runs out.
    gSleepTimer = [NSTimer scheduledTimerWithTimeInterval:seconds
                                                  repeats:NO
                                                    block:^(NSTimer *timer) {
                                                        gSleepTimer = nil;
                                                        if (gAudioWanted) flow_carplay_audio_pause();
                                                    }];
}

void flow_carplay_audio_close(void) {
    // Now Playing may already belong to the video or the music that replaces this.
    BOOL hadPlayer = gAudioPlayer != nil;
    if (gAudioPlayer) {
        FlowForgetSegments();
        if (gAudioTimeObserver) {
            [gAudioPlayer removeTimeObserver:gAudioTimeObserver];
            gAudioTimeObserver = nil;
        }
        if (gRemoteTarget) {
            [NSNotificationCenter.defaultCenter removeObserver:gRemoteTarget
                                                          name:AVPlayerItemDidPlayToEndTimeNotification
                                                        object:nil];
            [NSNotificationCenter.defaultCenter removeObserver:gRemoteTarget
                                                          name:AVPlayerItemFailedToPlayToEndTimeNotification
                                                        object:nil];
        }
        [gAudioPlayer pause];
        [gAudioPlayer replaceCurrentItemWithPlayerItem:nil];
        gAudioPlayer = nil;
    }
    gAudioEnded = NO;
    gAudioWanted = NO;
    gAudioWasPlayingBeforeInterruption = NO;
    gAudioError = nil;
    gAudioPausedAt = nil;
    if (!hadPlayer) return;
    FlowConfigureRemoteCommands(NO, NO, NO);
    MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo = nil;
    MPNowPlayingInfoCenter.defaultCenter.playbackState = MPNowPlayingPlaybackStateStopped;
}

BOOL flow_carplay_audio_open(
    const char *urlCStr,
    double start_seconds,
    double rate,
    const char *titleCStr,
    const char *artistCStr,
    const char *artworkCStr,
    BOOL can_next,
    BOOL can_prev
) {
    flow_carplay_audio_close();
    if (!urlCStr || urlCStr[0] == '\0') return NO;
    NSURL *url = [NSURL URLWithString:[NSString stringWithUTF8String:urlCStr]];
    if (!url) return NO;

    flow_playback_activate_audio_session();

    AVPlayerItem *item = [AVPlayerItem playerItemWithURL:url];
    AVPlayer *player = [AVPlayer playerWithPlayerItem:item];
    player.audiovisualBackgroundPlaybackPolicy = AVPlayerAudiovisualBackgroundPlaybackPolicyContinuesIfPossible;
    gAudioPlayer = player;
    gAudioEnded = NO;
    gAudioError = nil;
    gAudioDesiredRate = (rate >= 0.25 && rate <= 4.0) ? rate : 1.0;

    gNowPlayingTitle = titleCStr ? [NSString stringWithUTF8String:titleCStr] : @"";
    gNowPlayingArtist = artistCStr ? [NSString stringWithUTF8String:artistCStr] : @"";
    gNowPlayingAlbum = @"Flow · Audio Only";

    if (!gRemoteTarget) gRemoteTarget = [FlowCarPlayRemoteTarget new];
    [NSNotificationCenter.defaultCenter addObserver:gRemoteTarget
                                           selector:@selector(onAudioEnded:)
                                               name:AVPlayerItemDidPlayToEndTimeNotification
                                             object:item];
    [NSNotificationCenter.defaultCenter addObserver:gRemoteTarget
                                           selector:@selector(onAudioFailed:)
                                               name:AVPlayerItemFailedToPlayToEndTimeNotification
                                             object:item];

    if (start_seconds > 0.15) {
        [player seekToTime:CMTimeMakeWithSeconds(start_seconds, 1000) toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero];
    }

    FlowConfigureRemoteCommands(YES, can_next, can_prev);
    gAudioWanted = YES;
    player.rate = (float)gAudioDesiredRate;

    NSString *artURL = artworkCStr ? [NSString stringWithUTF8String:artworkCStr] : nil;
    FlowFetchNowPlayingArtworkIfNeeded(artURL, ^{
        FlowPublishAudioOnlyNowPlaying();
    });
    FlowPublishAudioOnlyNowPlaying();

    gAudioTimeObserver = [player addPeriodicTimeObserverForInterval:CMTimeMakeWithSeconds(1.0, 10)
                                                              queue:dispatch_get_main_queue()
                                                         usingBlock:^(CMTime time) {
                                                             FlowPublishAudioOnlyNowPlaying();
                                                         }];
    return YES;
}

void flow_carplay_audio_play(void) {
    if (!gAudioPlayer) return;
    flow_playback_activate_audio_session();
    gAudioWanted = YES;
    if (gAudioEnded) {
        [gAudioPlayer seekToTime:kCMTimeZero];
    } else if (gAudioPausedAt && gResumeRewind > 0 && -gAudioPausedAt.timeIntervalSinceNow >= gResumeRewindMinPause) {
        flow_carplay_audio_seek(FlowCMSeconds(gAudioPlayer.currentTime) - gResumeRewind);
    }
    gAudioPausedAt = nil;
    gAudioEnded = NO;
    gAudioPlayer.rate = (float)gAudioDesiredRate;
    FlowPublishAudioOnlyNowPlaying();
    FlowCarPlayEmit(@{@"type" : @"audioOnlyStateChanged", @"playing" : @YES});
}

void flow_carplay_audio_pause(void) {
    if (!gAudioPlayer) return;
    gAudioWanted = NO;
    if (!gAudioPausedAt) gAudioPausedAt = NSDate.date;
    [gAudioPlayer pause];
    FlowPublishAudioOnlyNowPlaying();
    FlowCarPlayEmit(@{@"type" : @"audioOnlyStateChanged", @"playing" : @NO});
}

void flow_carplay_audio_seek(double seconds) {
    if (!gAudioPlayer) return;
    // Sought while paused: that is where to go on.
    gAudioPausedAt = nil;
    double target = MAX(0.0, seconds);
    // Exact, because AVPlayer otherwise lands on the start of a segment, seconds away.
    [gAudioPlayer seekToTime:CMTimeMakeWithSeconds(target, 1000)
             toleranceBefore:kCMTimeZero
              toleranceAfter:kCMTimeZero
           completionHandler:^(BOOL finished) {
               FlowPublishAudioOnlyNowPlaying();
           }];
}

BOOL flow_carplay_steer_audio(const char *typeCStr, double seconds) {
    AVPlayerItem *item = gAudioPlayer.currentItem;
    if (!typeCStr || !item || item.status != AVPlayerItemStatusReadyToPlay || gAudioEnded || gAudioError) return NO;
    NSString *type = [NSString stringWithUTF8String:typeCStr];
    double elapsed = FlowCMSeconds(gAudioPlayer.currentTime);
    if ([type isEqualToString:@"togglePlayPause"]) {
        if (gAudioWanted) {
            flow_carplay_audio_pause();
        } else {
            flow_carplay_audio_play();
        }
        FlowPatchSnapshot(gAudioWanted, elapsed);
        return YES;
    }
    double target = MAX(0.0, elapsed + seconds);
    double duration = FlowCMSeconds(item.duration);
    // Past the end the page opens the next video.
    if (![type isEqualToString:@"skipBy"] || (duration > 0 && target >= duration)) return NO;
    [gAudioPlayer seekToTime:CMTimeMakeWithSeconds(target, 1000)
             toleranceBefore:kCMTimeZero
              toleranceAfter:kCMTimeZero
           completionHandler:^(BOOL finished) {
               FlowPublishAudioOnlyNowPlaying();
               FlowCarPlayEmit(@{@"type" : @"audioOnlyStateChanged", @"playing" : @(gAudioWanted)});
           }];
    FlowPatchSnapshot(gAudioWanted, target);
    return YES;
}

void flow_carplay_audio_set_rate(double rate) {
    gAudioDesiredRate = (rate >= 0.25 && rate <= 4.0) ? rate : 1.0;
    if (gAudioPlayer && gAudioWanted) {
        gAudioPlayer.rate = (float)gAudioDesiredRate;
        FlowPublishAudioOnlyNowPlaying();
    }
}

void flow_carplay_audio_handle_interruption(BOOL began, BOOL should_resume) {
    if (!gAudioPlayer) return;
    if (began) {
        gAudioWasPlayingBeforeInterruption = gAudioWanted && (gAudioPlayer.rate > 0.0f);
        if (!gAudioPausedAt) gAudioPausedAt = NSDate.date;
        [gAudioPlayer pause];
        FlowPublishAudioOnlyNowPlaying();
    } else {
        if (should_resume && gAudioWasPlayingBeforeInterruption) {
            flow_carplay_audio_play();
        }
        gAudioWasPlayingBeforeInterruption = NO;
    }
}

void flow_carplay_audio_handle_route_lost(void) {
    if (!gAudioPlayer) return;
    if (gAudioPlayer.rate > 0.0f) {
        flow_carplay_audio_pause();
    }
}

char *flow_carplay_audio_state_json(void) {
    if (!gAudioPlayer) {
        return strdup("{\"active\":false,\"playing\":false,\"waiting\":false,\"ready\":false,\"time\":0,\"duration\":0,\"rate\":1,\"ended\":false,\"error\":null}");
    }
    AVPlayerItem *item = gAudioPlayer.currentItem;
    double elapsed = FlowCMSeconds(gAudioPlayer.currentTime);
    double duration = item ? FlowCMSeconds(item.duration) : 0.0;
    BOOL playing = (gAudioPlayer.timeControlStatus == AVPlayerTimeControlStatusPlaying);
    BOOL waiting = (gAudioPlayer.timeControlStatus == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);
    BOOL ready = (item != nil && item.status == AVPlayerItemStatusReadyToPlay);
    NSString *errText = gAudioError ?: item.error.localizedDescription;

    NSDictionary *dict = @{
        @"active" : @YES,
        @"playing" : @(playing),
        @"waiting" : @(waiting),
        @"ready" : @(ready),
        @"time" : @(elapsed),
        @"duration" : @(duration),
        @"rate" : @(gAudioDesiredRate),
        @"ended" : @(gAudioEnded),
        @"error" : errText ?: NSNull.null,
    };
    NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:nil];
    NSString *str = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"{}";
    return strdup(str.UTF8String ?: "{}");
}

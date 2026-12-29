#import "FlowPlayback.h"
#import "FlowCarPlayBridge.h"
#import "FlowGlassShared.h"
#import <AVFoundation/AVFoundation.h>
#import <objc/message.h>

static UIViewController *FlowTopOf(UIViewController *controller) {
    while (controller.presentedViewController && !controller.presentedViewController.isBeingDismissed) {
        controller = controller.presentedViewController;
    }
    return controller;
}

UIViewController *FlowTopController(void) {
    UIWindow *window = nil;
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class]) continue;
        for (UIWindow *candidate in ((UIWindowScene *)scene).windows) {
            if (!candidate.rootViewController || candidate.isHidden) continue;
            if (candidate.isKeyWindow) return FlowTopOf(candidate.rootViewController);
            window = window ?: candidate;
        }
    }
    return FlowTopOf(window.rootViewController);
}

#pragma mark - The player's own events

static AVPlayerViewController *gController;
/// Kept beside the controller, which is without it while the sound plays on in the background.
static AVPlayer *gPlayer;
/// The item that stopped before its end, and why.
static __weak AVPlayerItem *gFailedItem;
static NSError *gFailure;
static BOOL gFloats;
/// The floating window is on its way back.
static BOOL gFloatEnds;
/// It was asked for with the button, not by leaving the app.
static BOOL gFloatsByButton;
/// The speed to go on at once the window is gone, 0 to leave the player as it is.
static float gRateAfterFloat;
/// Loop the current item natively when it reaches its end (Shorts in PiP / background).
static BOOL gLooping;
static float gLoopRate = 1.0f;
/// Optional callbacks invoked when Picture in Picture is about to start or fails to start.
static void (*gOnPipWillStart)(void);
static void (*gOnPipFailed)(void);

static void FlowForgetFloat(void) {
    gFloats = NO;
    gFloatEnds = NO;
    gFloatsByButton = NO;
    gRateAfterFloat = 0;
}

@interface FlowPlaybackWatcher : NSObject <AVPlayerViewControllerDelegate>
@end

@implementation FlowPlaybackWatcher

- (void)failed:(NSNotification *)note {
    if (note.object != gPlayer.currentItem) return;
    gFailedItem = note.object;
    gFailure = note.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
    NSLog(@"[native-player] the video stopped before its end: %@", gFailure);
}

- (void)ended:(NSNotification *)note {
    if (note.object != gPlayer.currentItem || !gLooping) return;
    AVPlayer *player = gPlayer;
    float rate = gLoopRate > 0.0f ? gLoopRate : 1.0f;
    [player seekToTime:kCMTimeZero
       toleranceBefore:kCMTimeZero
        toleranceAfter:kCMTimeZero
     completionHandler:^(BOOL finished) {
         if (gLooping && player == gPlayer) {
             player.rate = rate;
         }
     }];
}

- (void)playerViewControllerWillStartPictureInPicture:(AVPlayerViewController *)controller {
    // A floating window that opens late needs the player back on its view controller.
    if (gOnPipWillStart) gOnPipWillStart();
    gFloats = YES;
    NSLog(@"[native-player] Picture in Picture will start");
}

- (void)playerViewController:(AVPlayerViewController *)controller failedToStartPictureInPictureWithError:(NSError *)error {
    FlowForgetFloat();
    NSLog(@"[native-player] Picture in Picture did not start: %@", error);
    FlowEmit(@{@"type" : @"pipFailed"});
    if (gOnPipFailed) gOnPipFailed();
}

- (void)playerViewControllerWillStopPictureInPicture:(AVPlayerViewController *)controller {
    gFloatEnds = YES;
}

- (void)playerViewControllerDidStopPictureInPicture:(AVPlayerViewController *)controller {
    float rate = gRateAfterFloat;
    FlowForgetFloat();
    NSLog(@"[native-player] Picture in Picture did stop");
    // Coming back into the app is no pause.
    if (rate > 0 && gPlayer.rate == 0) gPlayer.rate = rate;
}

// The page kept the player's place while the video floated, so there is nothing to bring back first.
- (void)playerViewController:(AVPlayerViewController *)controller
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler:(void (^)(BOOL restored))done {
    gFloatEnds = YES;
    gRateAfterFloat = gPlayer.rate;
    done(YES);
}

- (BOOL)playerViewControllerShouldAutomaticallyDismissAtPictureInPictureStart:(AVPlayerViewController *)controller {
    return NO;
}

@end

static FlowPlaybackWatcher *gWatcher;

void flow_playback_attach(AVPlayerViewController *controller) {
    flow_playback_detach();
    gWatcher = gWatcher ?: [FlowPlaybackWatcher new];
    gController = controller;
    gPlayer = controller.player;
    controller.delegate = gWatcher;
    // Live Text puts a button of its own over a paused picture, under Flow's controls.
    if (@available(iOS 16.0, *)) controller.allowsVideoFrameAnalysis = NO;
    // The sound goes on by itself when the picture leaves the screen without floating.
    gPlayer.audiovisualBackgroundPlaybackPolicy = AVPlayerAudiovisualBackgroundPlaybackPolicyContinuesIfPossible;
    [NSNotificationCenter.defaultCenter addObserver:gWatcher
                                           selector:@selector(failed:)
                                               name:AVPlayerItemFailedToPlayToEndTimeNotification
                                             object:nil];
    [NSNotificationCenter.defaultCenter addObserver:gWatcher
                                           selector:@selector(ended:)
                                               name:AVPlayerItemDidPlayToEndTimeNotification
                                             object:nil];
}

void flow_playback_set_loop(BOOL enabled, float rate) {
    gLooping = enabled;
    gLoopRate = rate > 0.0f ? rate : 1.0f;
}

void flow_playback_set_pip_callbacks(void (*will_start)(void), void (*failed)(void)) {
    gOnPipWillStart = will_start;
    gOnPipFailed = failed;
}

void flow_playback_detach(void) {
    if (gWatcher) [NSNotificationCenter.defaultCenter removeObserver:gWatcher];
    if (gController.delegate == gWatcher) gController.delegate = nil;
    gController = nil;
    gPlayer = nil;
    gFailedItem = nil;
    gFailure = nil;
    gLooping = NO;
    gLoopRate = 1.0f;
    gOnPipWillStart = NULL;
    gOnPipFailed = NULL;
    FlowForgetFloat();
}

/// CoreMedia's codes for the answers that mean "not with these links", as measured: 403 and 401.
static BOOL FlowIsRefusalCode(NSInteger code) {
    return code == -12660 || code == -16840;
}

static BOOL FlowIsRefusal(NSError *error) {
    for (int depth = 0; error && depth < 6; depth++, error = error.userInfo[NSUnderlyingErrorKey]) {
        if (FlowIsRefusalCode(error.code)) return YES;
    }
    return NO;
}

int flow_playback_problem(AVPlayerItem *item, char *reason, size_t size) {
    int problem = 0;
    NSString *text = nil;
    NSError *error = item.error;
    if (gFailedItem == item) {
        problem |= FlowProblemFailed;
        error = error ?: gFailure;
    }
    if (error) {
        text = [NSString stringWithFormat:@"%@ (%@ %ld)", error.localizedDescription, error.domain, (long)error.code];
        if (FlowIsRefusal(error)) problem |= FlowProblemRefused;
    }
    NSArray<AVPlayerItemErrorLogEvent *> *events = item.errorLog.events;
    AVPlayerItemErrorLogEvent *last = events.lastObject;
    if (last) {
        problem |= FlowProblemLogged;
        for (AVPlayerItemErrorLogEvent *event in events.reverseObjectEnumerator) {
            if (FlowIsRefusalCode(event.errorStatusCode)) {
                problem |= FlowProblemRefused;
                break;
            }
        }
        text = [NSString stringWithFormat:@"%@%@%@", text ?: @"", text ? @"; " : @"", last.errorComment ?: @(last.errorStatusCode)];
    }
    if (size > 0) strlcpy(reason, (text ?: @"").UTF8String, size);
    return problem;
}

#pragma mark - Picture in Picture

BOOL flow_playback_floats(void) {
    return gFloats;
}

BOOL flow_playback_toggle_pip(void) {
    BOOL hasItem = gController.player.currentItem != nil;
    BOOL supported = AVPictureInPictureController.isPictureInPictureSupported;
    SEL toggle = NSSelectorFromString(gFloats ? @"stopPictureInPicture" : @"startPictureInPicture");
    BOOL responds = [gController respondsToSelector:toggle];
    AVAudioSession *session = AVAudioSession.sharedInstance;
    NSLog(
        @"[native-player] toggle_pip item=%d supported=%d responds=%d floats=%d cat=%@ mode=%@",
        hasItem,
        supported,
        responds,
        gFloats,
        session.category,
        session.mode
    );
    if (!hasItem || !supported) return NO;
    // AVPlayerViewController has these behind its own button only, which Flow's controls stand in for.
    if (responds) {
        gFloatsByButton = !gFloats;
        ((void (*)(id, SEL))objc_msgSend)(gController, toggle);
        return YES;
    }
    // Fallback for iOS versions where AVPlayerViewController keeps start/stop on its internal PiP controller.
    @try {
        id pip = [gController valueForKey:@"pictureInPictureController"];
        if (!pip) pip = [gController valueForKey:@"_pictureInPictureController"];
        if (pip && [pip respondsToSelector:toggle]) {
            gFloatsByButton = !gFloats;
            ((void (*)(id, SEL))objc_msgSend)(pip, toggle);
            return YES;
        }
    } @catch (NSException *exception) {
        NSLog(@"[native-player] toggle_pip KVC fallback unavailable: %@", exception.reason);
    }
    return NO;
}

void flow_playback_return_from_pip(void) {
    if (!gFloats || gFloatEnds || gFloatsByButton) return;
    SEL stop = NSSelectorFromString(@"stopPictureInPicture");
    if (![gController respondsToSelector:stop]) return;
    gFloatEnds = YES;
    gRateAfterFloat = gPlayer.rate;
    ((void (*)(id, SEL))objc_msgSend)(gController, stop);
}

#pragma mark - Sound

static BOOL gAudioObserversStarted = NO;
static BOOL gVideoWasPlayingBeforeInterruption = NO;

@interface FlowAudioSessionObserver : NSObject
@end

@implementation FlowAudioSessionObserver

- (void)handleInterruption:(NSNotification *)note {
    NSDictionary *info = note.userInfo;
    NSUInteger type = [info[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue];
    if (type == AVAudioSessionInterruptionTypeBegan) {
        gVideoWasPlayingBeforeInterruption = (gPlayer != nil && gPlayer.rate > 0.0f);
        flow_carplay_audio_handle_interruption(YES, NO);
        FlowCarPlayEmit(@{@"type" : @"audioInterruption", @"began" : @YES, @"shouldResume" : @NO});
    } else if (type == AVAudioSessionInterruptionTypeEnded) {
        NSUInteger options = [info[AVAudioSessionInterruptionOptionKey] unsignedIntegerValue];
        BOOL shouldResume = (options & AVAudioSessionInterruptionOptionShouldResume) != 0;
        if (shouldResume && gVideoWasPlayingBeforeInterruption && gPlayer) {
            flow_playback_activate_session();
            [gPlayer play];
        }
        gVideoWasPlayingBeforeInterruption = NO;
        flow_carplay_audio_handle_interruption(NO, shouldResume);
        FlowCarPlayEmit(@{@"type" : @"audioInterruption", @"began" : @NO, @"shouldResume" : @(shouldResume)});
    }
}

- (void)handleRouteChange:(NSNotification *)note {
    NSUInteger reason = [note.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue];
    if (reason == AVAudioSessionRouteChangeReasonOldDeviceUnavailable) {
        if (gPlayer && gPlayer.rate > 0.0f) {
            [gPlayer pause];
        }
        flow_carplay_audio_handle_route_lost();
        FlowCarPlayEmit(@{@"type" : @"audioRouteLost"});
    }
    flow_carplay_handle_route_change();
}

@end

static FlowAudioSessionObserver *gAudioObserver;

BOOL flow_playback_video_plays(void) {
    return gPlayer != nil && gPlayer.rate > 0.0f;
}

void flow_playback_forget_interruption(void) {
    gVideoWasPlayingBeforeInterruption = NO;
}

void flow_playback_start_audio_observers(void) {
    if (gAudioObserversStarted) return;
    gAudioObserversStarted = YES;
    gAudioObserver = [FlowAudioSessionObserver new];
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    [nc addObserver:gAudioObserver
           selector:@selector(handleInterruption:)
               name:AVAudioSessionInterruptionNotification
             object:AVAudioSession.sharedInstance];
    [nc addObserver:gAudioObserver
           selector:@selector(handleRouteChange:)
               name:AVAudioSessionRouteChangeNotification
             object:AVAudioSession.sharedInstance];
}

static BOOL FlowActivateSession(AVAudioSessionMode mode, AVAudioSessionCategoryOptions options, NSString *tag) {
    flow_playback_start_audio_observers();
    AVAudioSession *session = AVAudioSession.sharedInstance;
    NSError *error = nil;
    BOOL set = [session.category isEqualToString:AVAudioSessionCategoryPlayback] && [session.mode isEqualToString:mode] &&
        session.categoryOptions == options;
    if (!set && ![session setCategory:AVAudioSessionCategoryPlayback mode:mode options:options error:&error]) {
        NSLog(@"[%@] could not set the audio session up: %@", tag, error);
    }
    if ([session setActive:YES error:&error]) return YES;
    NSLog(@"[%@] could not activate the audio session: %@", tag, error);
    return NO;
}

BOOL flow_playback_activate_session(void) {
    return FlowActivateSession(AVAudioSessionModeMoviePlayback, 0, @"native-player");
}

BOOL flow_playback_activate_audio_session(void) {
    return FlowActivateSession(AVAudioSessionModeDefault, 0, @"carplay-audio");
}

BOOL flow_playback_activate_silent_session(void) {
    return FlowActivateSession(AVAudioSessionModeDefault, AVAudioSessionCategoryOptionMixWithOthers, @"carplay-audio");
}

static void FlowLeavingStep(NSDate *end, BOOL (*step)(void), void (^finish)(void)) {
    if (step() || end.timeIntervalSinceNow <= 0) {
        finish();
        return;
    }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 150 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        FlowLeavingStep(end, step, finish);
    });
}

void flow_playback_while_leaving(double seconds, BOOL (*step)(void)) {
    UIApplication *application = UIApplication.sharedApplication;
    __block UIBackgroundTaskIdentifier task = UIBackgroundTaskInvalid;
    void (^finish)(void) = ^{
        if (task == UIBackgroundTaskInvalid) return;
        [application endBackgroundTask:task];
        task = UIBackgroundTaskInvalid;
    };
    task = [application beginBackgroundTaskWithName:@"flow.keep-playing" expirationHandler:finish];
    FlowLeavingStep([NSDate dateWithTimeIntervalSinceNow:seconds], step, finish);
}

#pragma mark - AirPlay

@interface FlowRoutePicker : AVRoutePickerView <AVRoutePickerViewDelegate>
@end

/// Stays in the window while its menu is up: the menu goes with the button that opened it.
static FlowRoutePicker *gPicker;

@implementation FlowRoutePicker

- (void)routePickerViewDidEndPresentingRoutes:(AVRoutePickerView *)picker {
    dispatch_async(dispatch_get_main_queue(), ^{
        [picker removeFromSuperview];
        if (gPicker == picker) gPicker = nil;
    });
}

@end

static UIButton *FlowButtonIn(UIView *view) {
    for (UIView *child in view.subviews) {
        if ([child isKindOfClass:UIButton.class]) return (UIButton *)child;
        UIButton *found = FlowButtonIn(child);
        if (found) return found;
    }
    return nil;
}

BOOL flow_airplay_show(void) {
    UIView *host = FlowTopController().view;
    if (!host.window) return NO;
    [gPicker removeFromSuperview];
    // An iPad hangs the menu from the button, so it sits where the player's own button is.
    FlowRoutePicker *picker = [[FlowRoutePicker alloc]
        initWithFrame:CGRectMake(host.bounds.size.width - 150, host.safeAreaInsets.top + 4, 44, 44)];
    picker.delegate = picker;
    picker.prioritizesVideoDevices = YES;
    // iOS ignores a hidden button, so it lies under everything else instead.
    picker.userInteractionEnabled = NO;
    [host insertSubview:picker atIndex:0];
    [picker layoutIfNeeded];
    gPicker = picker;
    UIButton *button = FlowButtonIn(picker);
    if (!button) {
        NSLog(@"[native-player] the AirPlay picker has no button");
        [picker removeFromSuperview];
        gPicker = nil;
        return NO;
    }
    [button sendActionsForControlEvents:UIControlEventTouchUpInside];
    return YES;
}

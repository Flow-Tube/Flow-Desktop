#import "FlowPlayback.h"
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

@interface FlowPlaybackWatcher : NSObject <AVPlayerViewControllerDelegate>
@end

@implementation FlowPlaybackWatcher

- (void)failed:(NSNotification *)note {
    if (note.object != gPlayer.currentItem) return;
    gFailedItem = note.object;
    gFailure = note.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
    NSLog(@"[native-player] the video stopped before its end: %@", gFailure);
}

- (void)playerViewControllerWillStartPictureInPicture:(AVPlayerViewController *)controller {
    gFloats = YES;
}

- (void)playerViewController:(AVPlayerViewController *)controller failedToStartPictureInPictureWithError:(NSError *)error {
    gFloats = NO;
    NSLog(@"[native-player] Picture in Picture did not start: %@", error);
    FlowEmit(@{@"type" : @"pipFailed"});
}

- (void)playerViewControllerDidStopPictureInPicture:(AVPlayerViewController *)controller {
    gFloats = NO;
}

// The page kept the player's place while the video floated, so there is nothing to bring back first.
- (void)playerViewController:(AVPlayerViewController *)controller
    restoreUserInterfaceForPictureInPictureStopWithCompletionHandler:(void (^)(BOOL restored))done {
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
}

void flow_playback_detach(void) {
    if (gWatcher) [NSNotificationCenter.defaultCenter removeObserver:gWatcher];
    if (gController.delegate == gWatcher) gController.delegate = nil;
    gController = nil;
    gPlayer = nil;
    gFailedItem = nil;
    gFailure = nil;
    gFloats = NO;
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
    if (!gController.player.currentItem || !AVPictureInPictureController.isPictureInPictureSupported) return NO;
    // AVPlayerViewController has these behind its own button only, which Flow's controls stand in for.
    SEL toggle = NSSelectorFromString(gFloats ? @"stopPictureInPicture" : @"startPictureInPicture");
    if (![gController respondsToSelector:toggle]) return NO;
    ((void (*)(id, SEL))objc_msgSend)(gController, toggle);
    return YES;
}

#pragma mark - Sound

BOOL flow_playback_activate_session(void) {
    AVAudioSession *session = AVAudioSession.sharedInstance;
    NSError *error = nil;
    if (![session.category isEqualToString:AVAudioSessionCategoryPlayback] || ![session.mode isEqualToString:AVAudioSessionModeMoviePlayback]) {
        if (![session setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeMoviePlayback options:0 error:&error]) {
            NSLog(@"[native-player] could not set the audio session up: %@", error);
        }
    }
    if ([session setActive:YES error:&error]) return YES;
    NSLog(@"[native-player] could not activate the audio session: %@", error);
    return NO;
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

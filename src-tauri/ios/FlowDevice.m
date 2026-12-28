#import "FlowDevice.h"
#import "FlowGlassShared.h"
#import <LocalAuthentication/LocalAuthentication.h>
#import <Network/Network.h>
#import <UserNotifications/UserNotifications.h>
#import <VideoToolbox/VideoToolbox.h>
#import <dlfcn.h>
#import <sys/utsname.h>

#pragma mark - Video decoders

static const CMVideoCodecType kFlowVP9 = 'vp09';
static const CMVideoCodecType kFlowAV1 = 'av01';

int flow_device_codecs(void) {
    static int codecs;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        if (@available(iOS 26.2, *)) {
            // Looked up by name: the function is newer than the oldest SDK the app is built with.
            void (*registerDecoder)(CMVideoCodecType) = dlsym(RTLD_DEFAULT, "VTRegisterSupplementalVideoDecoderIfAvailable");
            if (registerDecoder) registerDecoder(kFlowVP9);
        }
        codecs = (VTIsHardwareDecodeSupported(kCMVideoCodecType_H264) ? 1 : 0)
            | (VTIsHardwareDecodeSupported(kFlowVP9) ? 2 : 0)
            | (VTIsHardwareDecodeSupported(kFlowAV1) ? 4 : 0);
    });
    return codecs;
}

#pragma mark - Network

static int gNetwork = 1;

void flow_device_watch_network(void) {
    static nw_path_monitor_t monitor;
    if (monitor) return;
    monitor = nw_path_monitor_create();
    nw_path_monitor_set_queue(monitor, dispatch_get_main_queue());
    nw_path_monitor_set_update_handler(monitor, ^(nw_path_t path) {
        int next = 0;
        if (nw_path_get_status(path) == nw_path_status_satisfied) {
            next = nw_path_uses_interface_type(path, nw_interface_type_cellular) ? 2 : 1;
        }
        if (next == gNetwork) return;
        gNetwork = next;
        FlowEmit(@{@"type" : @"network", @"kind" : @(next)});
    });
    nw_path_monitor_start(monitor);
}

int flow_device_network(void) {
    return gNetwork;
}

#pragma mark - Device

char *flow_device_info(void) {
    struct utsname system;
    uname(&system);
    NSString *model = NSProcessInfo.processInfo.environment[@"SIMULATOR_MODEL_IDENTIFIER"]
        ?: [NSString stringWithUTF8String:system.machine];
    NSDictionary *info = @{
        @"model" : model ?: @"",
        @"system" : [NSString stringWithFormat:@"%@ %@", UIDevice.currentDevice.systemName, UIDevice.currentDevice.systemVersion],
    };
    NSData *data = [NSJSONSerialization dataWithJSONObject:info options:0 error:nil];
    NSString *json = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"{}";
    return strdup(json.UTF8String);
}

static NSDictionary *FlowEmbeddedProfile(void) {
    NSURL *url = [NSBundle.mainBundle URLForResource:@"embedded" withExtension:@"mobileprovision"];
    if (!url) return nil;
    NSData *data = [NSData dataWithContentsOfURL:url];
    if (!data.length) return nil;
    NSData *startTag = [@"<?xml" dataUsingEncoding:NSUTF8StringEncoding];
    NSData *endTag = [@"</plist>" dataUsingEncoding:NSUTF8StringEncoding];
    NSRange start = [data rangeOfData:startTag options:0 range:NSMakeRange(0, data.length)];
    if (start.location == NSNotFound) return nil;
    NSRange end = [data rangeOfData:endTag options:0 range:NSMakeRange(start.location, data.length - start.location)];
    if (end.location == NSNotFound) return nil;
    NSData *plistData = [data subdataWithRange:NSMakeRange(start.location, NSMaxRange(end) - start.location)];
    id parsed = [NSPropertyListSerialization propertyListWithData:plistData options:NSPropertyListImmutable format:NULL error:nil];
    return [parsed isKindOfClass:NSDictionary.class] ? parsed : nil;
}

char *flow_device_update_context(void) {
    NSDictionary *bundleInfo = NSBundle.mainBundle.infoDictionary ?: @{};
    NSString *buildTag = [bundleInfo[@"FlowBuildTag"] isKindOfClass:NSString.class] ? bundleInfo[@"FlowBuildTag"] : @"";
    NSString *buildCommit = [bundleInfo[@"FlowBuildCommit"] isKindOfClass:NSString.class] ? bundleInfo[@"FlowBuildCommit"] : @"";
    NSString *distribution = @"sideload";
    BOOL hasDeveloperAccount = NO;

#if TARGET_OS_SIMULATOR
    distribution = @"simulator";
#else
    NSDictionary *profile = FlowEmbeddedProfile();
    if (profile) {
        NSDate *created = [profile[@"CreationDate"] isKindOfClass:NSDate.class] ? profile[@"CreationDate"] : nil;
        NSDate *expires = [profile[@"ExpirationDate"] isKindOfClass:NSDate.class] ? profile[@"ExpirationDate"] : nil;
        NSTimeInterval lifetime = (created && expires) ? [expires timeIntervalSinceDate:created] : 0;
        BOOL provisionsAll = [profile[@"ProvisionsAllDevices"] respondsToSelector:@selector(boolValue)]
            && [profile[@"ProvisionsAllDevices"] boolValue];
        NSDictionary *entitlements = [profile[@"Entitlements"] isKindOfClass:NSDictionary.class] ? profile[@"Entitlements"] : @{};
        BOOL betaActive = [entitlements[@"beta-reports-active"] respondsToSelector:@selector(boolValue)]
            && [entitlements[@"beta-reports-active"] boolValue];
        // Paid Apple Developer profiles live ~365 days; free Apple ID profiles expire after 7 days.
        if (betaActive) {
            distribution = @"testflight";
            hasDeveloperAccount = YES;
        } else if (provisionsAll || lifetime > 30.0 * 86400.0) {
            distribution = provisionsAll ? @"enterprise" : @"developer";
            hasDeveloperAccount = YES;
        } else {
            distribution = @"free";
        }
    } else {
        NSURL *receiptURL = NSBundle.mainBundle.appStoreReceiptURL;
        NSString *receiptName = receiptURL.lastPathComponent;
        if ([receiptName isEqualToString:@"sandboxReceipt"]) {
            distribution = @"testflight";
            hasDeveloperAccount = YES;
        } else if (receiptURL && [NSFileManager.defaultManager fileExistsAtPath:receiptURL.path]) {
            distribution = @"appstore";
            hasDeveloperAccount = YES;
        }
    }
#endif

    NSDictionary *payload = @{
        @"buildTag" : buildTag,
        @"buildCommit" : buildCommit,
        @"distribution" : distribution,
        @"hasDeveloperAccount" : @(hasDeveloperAccount),
    };
    NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
    NSString *json = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"{}";
    return strdup(json.UTF8String);
}

static BOOL gHaptics = YES;

void flow_device_set_haptics(BOOL enabled) {
    gHaptics = enabled;
}

void flow_device_haptic(int kind) {
    if (!gHaptics) return;
    if (kind == 0) [[UISelectionFeedbackGenerator new] selectionChanged];
    else [[[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleLight] impactOccurred];
}

void flow_device_open_notification_settings(void) {
    NSString *address = UIApplicationOpenSettingsURLString;
    if (@available(iOS 16.0, *)) address = UIApplicationOpenNotificationSettingsURLString;
    NSURL *url = [NSURL URLWithString:address];
    if (url) [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
}

char *flow_device_app_icon(void) {
    NSString *current = UIApplication.sharedApplication.alternateIconName;
    return strdup((current && current.length > 0 ? current : @"default").UTF8String);
}

void flow_device_set_app_icon(const char *name, void (*done)(int result)) {
    UIApplication *app = UIApplication.sharedApplication;
    if (!app.supportsAlternateIcons) {
        done(-1);
        return;
    }
    NSString *requested = (name && name[0] != '\0') ? [NSString stringWithUTF8String:name] : nil;
    if ([requested isEqualToString:@"default"]) requested = nil;
    NSString *current = app.alternateIconName;
    if ((requested == nil && current == nil) || (requested != nil && [requested isEqualToString:current])) {
        done(1);
        return;
    }
    [app setAlternateIconName:requested
            completionHandler:^(NSError *error) {
              dispatch_async(dispatch_get_main_queue(), ^{
                done(error ? 0 : 1);
              });
            }];
}

#pragma mark - Reminders

static NSString *const kBedtimeRequest = @"flow.bedtime";

static UNNotificationContent *FlowReminder(NSString *title, NSString *body) {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = title ?: @"";
    content.body = body ?: @"";
    content.sound = UNNotificationSound.defaultSound;
    return content;
}

static void FlowAddReminder(UNNotificationRequest *request) {
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound
                          completionHandler:^(BOOL granted, NSError *error) {
                            if (granted) [center addNotificationRequest:request withCompletionHandler:nil];
                          }];
}

void flow_reminder_bedtime(const char *json) {
    [UNUserNotificationCenter.currentNotificationCenter removePendingNotificationRequestsWithIdentifiers:@[ kBedtimeRequest ]];
    NSDictionary *spec = FlowParse(json);
    if (!spec) return;
    NSDateComponents *time = [NSDateComponents new];
    time.hour = (NSInteger)FlowNumber(spec, @"hour");
    time.minute = (NSInteger)FlowNumber(spec, @"minute");
    FlowAddReminder([UNNotificationRequest
        requestWithIdentifier:kBedtimeRequest
                      content:FlowReminder(FlowText(spec, @"title"), FlowText(spec, @"body"))
                      trigger:[UNCalendarNotificationTrigger triggerWithDateMatchingComponents:time repeats:YES]]);
}

#pragma mark - App lock

static NSString *const kPrivacyDefaults = @"flow.privacy";

/// The cover is dark whatever the theme, so its status bar is light.
@interface FlowCoverController : UIViewController
@end

@implementation FlowCoverController
- (UIStatusBarStyle)preferredStatusBarStyle {
    return UIStatusBarStyleLightContent;
}
@end

/// Covers the app with a window of its own, above everything the app shows, while it is locked or (when
/// asked to hide there) in the app switcher.
@interface FlowPrivacy : NSObject
@property(nonatomic, copy) NSDictionary *spec;
@property(nonatomic, strong) UIWindow *cover;
@property(nonatomic, strong) UIButton *unlock;
@property(nonatomic, strong) UIStackView *prompt;
@property(nonatomic, strong) UILabel *title;
@property(nonatomic) BOOL locked;
@property(nonatomic) BOOL asking;
/// When the app was left, on a clock that can't be set back.
@property(nonatomic) NSTimeInterval leftAt;
@end

@implementation FlowPrivacy

+ (instancetype)shared {
    static FlowPrivacy *shared;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ shared = [FlowPrivacy new]; });
    return shared;
}

static NSTimeInterval FlowUptime(void) {
    return (NSTimeInterval)clock_gettime_nsec_np(CLOCK_MONOTONIC) / NSEC_PER_SEC;
}

static BOOL FlowCanAuthenticate(void) {
    return [[LAContext new] canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil];
}

/// What an answer means, as `flow_privacy_authenticate` reports it. `canEvaluatePolicy:` can say yes on a
/// device without a passcode, and only the attempt then says so.
static int FlowAnswer(BOOL success, NSError *error) {
    if (success) return 1;
    switch (error.code) {
        case LAErrorPasscodeNotSet: return -1;
        case LAErrorUserCancel:
        case LAErrorUserFallback:
        case LAErrorAppCancel:
        case LAErrorAuthenticationFailed: return 0;
        default: return -2;
    }
}

- (BOOL)wantsLock {
    // Without a passcode there is nothing to unlock with, so the app stays open instead of shutting its owner out.
    return FlowFlag(self.spec, @"lock") && FlowCanAuthenticate();
}

- (void)start {
    NSDictionary *kept = [NSUserDefaults.standardUserDefaults dictionaryForKey:kPrivacyDefaults];
    self.spec = kept ?: @{};
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(willResign) name:UIApplicationWillResignActiveNotification object:nil];
    [center addObserver:self selector:@selector(didEnterBackground) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [center addObserver:self selector:@selector(willEnterForeground) name:UIApplicationWillEnterForegroundNotification object:nil];
    [center addObserver:self selector:@selector(didBecomeActive) name:UIApplicationDidBecomeActiveNotification object:nil];
    self.locked = [self wantsLock];
    if (UIApplication.sharedApplication.applicationState == UIApplicationStateActive) [self didBecomeActive];
}

- (void)configure:(NSDictionary *)spec {
    self.spec = spec;
    [NSUserDefaults.standardUserDefaults setObject:spec forKey:kPrivacyDefaults];
    if (!FlowFlag(spec, @"lock") && self.locked) {
        self.locked = NO;
        [self uncover];
    }
}

- (void)willResign {
    // The system's own Face ID sheet makes the app resign too; the cover is already up then.
    if (FlowFlag(self.spec, @"hideInSwitcher") && !self.asking) [self coverAsking:NO];
}

- (void)didEnterBackground {
    self.leftAt = FlowUptime();
    if ([self wantsLock]) [self coverAsking:NO];
}

- (void)willEnterForeground {
    if (self.leftAt > 0 && [self wantsLock] && FlowUptime() - self.leftAt >= FlowNumber(self.spec, @"graceSeconds")) {
        self.locked = YES;
    }
}

- (void)didBecomeActive {
    if (!self.locked) {
        [self uncover];
        return;
    }
    [self coverAsking:YES];
    if (!self.asking) [self ask];
}

- (void)ask {
    if (self.asking) return;
    self.asking = YES;
    [[LAContext new] evaluatePolicy:LAPolicyDeviceOwnerAuthentication
                    localizedReason:FlowText(self.spec, @"reason") ?: @"Flow"
                              reply:^(BOOL success, NSError *error) {
                                dispatch_async(dispatch_get_main_queue(), ^{
                                  // Without a passcode nobody could ever unlock it again.
                                  if (success || FlowAnswer(success, error) == -1) {
                                      self.locked = NO;
                                      self.leftAt = 0;
                                      [self uncover];
                                  } else {
                                      self.prompt.hidden = NO;
                                  }
                                  // The app becomes active again as the system's sheet closes, which must
                                  // not ask a second time right after a refusal.
                                  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 2), dispatch_get_main_queue(), ^{
                                    self.asking = NO;
                                  });
                                });
                              }];
}

- (UIWindowScene *)scene {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if ([scene isKindOfClass:UIWindowScene.class]) return (UIWindowScene *)scene;
    }
    return nil;
}

- (void)coverAsking:(BOOL)asking {
    if (!self.cover) {
        UIWindowScene *scene = [self scene];
        if (!scene) return;
        UIWindow *window = [[UIWindow alloc] initWithWindowScene:scene];
        window.windowLevel = UIWindowLevelAlert + 1;
        window.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
        UIViewController *controller = [FlowCoverController new];
        UIVisualEffectView *blur = [[UIVisualEffectView alloc] initWithEffect:[UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemThickMaterialDark]];
        blur.frame = controller.view.bounds;
        blur.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [controller.view addSubview:blur];

        UIImageView *symbol = [[UIImageView alloc] initWithImage:FlowSymbol(@"lock.fill", 34, UIImageSymbolWeightSemibold)];
        symbol.tintColor = UIColor.labelColor;
        self.title = [UILabel new];
        self.title.font = [UIFont preferredFontForTextStyle:UIFontTextStyleTitle2];
        self.title.textColor = UIColor.labelColor;
        self.unlock = [UIButton buttonWithConfiguration:FlowGlassButtonConfiguration(NO)
                                          primaryAction:[UIAction actionWithHandler:^(UIAction *action) { [FlowPrivacy.shared ask]; }]];
        self.prompt = [[UIStackView alloc] initWithArrangedSubviews:@[ symbol, self.title, self.unlock ]];
        self.prompt.axis = UILayoutConstraintAxisVertical;
        self.prompt.alignment = UIStackViewAlignmentCenter;
        self.prompt.spacing = 20;
        self.prompt.translatesAutoresizingMaskIntoConstraints = NO;
        [controller.view addSubview:self.prompt];
        [NSLayoutConstraint activateConstraints:@[
            [self.prompt.centerXAnchor constraintEqualToAnchor:controller.view.centerXAnchor],
            [self.prompt.centerYAnchor constraintEqualToAnchor:controller.view.centerYAnchor],
            [self.unlock.heightAnchor constraintGreaterThanOrEqualToConstant:48],
        ]];
        window.rootViewController = controller;
        self.cover = window;
    }
    self.title.text = FlowText(self.spec, @"title") ?: @"Flow";
    UIButtonConfiguration *configuration = self.unlock.configuration;
    configuration.attributedTitle = FlowButtonTitle(FlowText(self.spec, @"unlock") ?: @"", 17, UIFontWeightSemibold);
    configuration.contentInsets = NSDirectionalEdgeInsetsMake(12, 28, 12, 28);
    self.unlock.configuration = configuration;
    self.prompt.hidden = !asking;
    self.cover.hidden = NO;
}

- (void)uncover {
    if (!self.cover) return;
    UIWindowScene *scene = self.cover.windowScene;
    self.cover.hidden = YES;
    self.cover = nil;
    // The status bar took the cover's look and doesn't go back to the page's by itself.
    for (UIWindow *window in scene.windows) [window.rootViewController setNeedsStatusBarAppearanceUpdate];
}

@end

void flow_privacy_start(void) {
    [FlowPrivacy.shared start];
}

void flow_privacy_configure(const char *json) {
    NSDictionary *spec = FlowParse(json);
    if (spec) [FlowPrivacy.shared configure:spec];
}

void flow_privacy_authenticate(const char *reason, void (*done)(int result)) {
    if (!FlowCanAuthenticate()) {
        done(-1);
        return;
    }
    // The system's sheet makes the app resign; hiding in the switcher must not cover it meanwhile.
    FlowPrivacy.shared.asking = YES;
    [[LAContext new] evaluatePolicy:LAPolicyDeviceOwnerAuthentication
                    localizedReason:reason ? [NSString stringWithUTF8String:reason] : @"Flow"
                              reply:^(BOOL success, NSError *error) {
                                dispatch_async(dispatch_get_main_queue(), ^{
                                  FlowPrivacy.shared.asking = NO;
                                  done(FlowAnswer(success, error));
                                });
                              }];
}

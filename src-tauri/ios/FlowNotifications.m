#import "FlowNotifications.h"
#import "FlowGlassShared.h"
#import <UserNotifications/UserNotifications.h>

static NSString *const kVideoId = @"videoId";
static NSString *const kUpdateTag = @"updateTag";
static void (*gTapped)(const char *videoId);
static void (*gUpdateTapped)(const char *tag);

/// Stands in for the delegate of `tauri-plugin-notification`, which looks every notification up in what it
/// posted since the app started and crashes on any other.
@interface FlowNotifications : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation FlowNotifications
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler {
    completionHandler(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center
    didReceiveNotificationResponse:(UNNotificationResponse *)response
             withCompletionHandler:(void (^)(void))completionHandler {
    NSDictionary *info = response.notification.request.content.userInfo;
    BOOL opened = [response.actionIdentifier isEqualToString:UNNotificationDefaultActionIdentifier];
    NSString *updateTag = info[kUpdateTag];
    if (opened && [updateTag isKindOfClass:NSString.class] && updateTag.length && gUpdateTapped) {
        gUpdateTapped(updateTag.UTF8String);
        completionHandler();
        return;
    }
    NSString *videoId = info[kVideoId];
    if (opened && [videoId isKindOfClass:NSString.class] && gTapped) gTapped(videoId.UTF8String);
    completionHandler();
}
@end

void flow_notifications_start(void (*tapped)(const char *videoId)) {
    // The center does not keep its delegate alive.
    static FlowNotifications *delegate;
    gTapped = tapped;
    if (!delegate) delegate = [FlowNotifications new];
    UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
}

void flow_notifications_set_update_tap(void (*tapped)(const char *tag)) {
    gUpdateTapped = tapped;
}

/// Runs `then` once the permission is settled. iOS drops what is posted while it still asks. In the
/// background nothing can be asked; under the question itself the app is inactive.
static void FlowAfterAsking(void (^then)(void)) {
    if (UIApplication.sharedApplication.applicationState == UIApplicationStateBackground) {
        then();
        return;
    }
    [UNUserNotificationCenter.currentNotificationCenter
        requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound | UNAuthorizationOptionBadge
                      completionHandler:^(BOOL granted, NSError *error) {
                        if (error) NSLog(@"Flow: no permission for notifications: %@", error.localizedDescription);
                        then();
                      }];
}

void flow_notifications_ask(void) {
    FlowAfterAsking(^{});
}

void flow_notifications_post(const char *json) {
    NSDictionary *spec = FlowParse(json);
    NSString *videoId = FlowText(spec, kVideoId);
    if (!videoId.length) return;
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = FlowText(spec, @"title") ?: @"";
    content.body = FlowText(spec, @"body") ?: @"";
    content.sound = UNNotificationSound.defaultSound;
    content.threadIdentifier = FlowText(spec, @"thread") ?: @"";
    content.userInfo = @{ kVideoId : videoId };
    NSString *image = FlowText(spec, @"image");
    if (image.length) {
        UNNotificationAttachment *picture = [UNNotificationAttachment attachmentWithIdentifier:@"thumbnail"
                                                                                           URL:[NSURL fileURLWithPath:image]
                                                                                       options:nil
                                                                                         error:nil];
        if (picture) content.attachments = @[ picture ];
    }
    NSString *identifier = [@"flow.upload." stringByAppendingString:videoId];
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:identifier content:content trigger:nil];
    FlowAfterAsking(^{
      [UNUserNotificationCenter.currentNotificationCenter
          addNotificationRequest:request
           withCompletionHandler:^(NSError *error) {
             if (error) NSLog(@"Flow: a notification was not posted: %@", error.localizedDescription);
           }];
    });
}

void flow_notifications_post_update(const char *json) {
    NSDictionary *spec = FlowParse(json);
    NSString *tag = FlowText(spec, @"tag");
    if (!tag.length) return;
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = FlowText(spec, @"title") ?: @"Flow";
    content.body = FlowText(spec, @"body") ?: @"";
    content.sound = UNNotificationSound.defaultSound;
    content.threadIdentifier = @"flow.updates";
    content.userInfo = @{ kUpdateTag : tag };
    NSString *identifier = [@"flow.update." stringByAppendingString:tag];
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:identifier content:content trigger:nil];
    FlowAfterAsking(^{
      [UNUserNotificationCenter.currentNotificationCenter
          addNotificationRequest:request
           withCompletionHandler:^(NSError *error) {
             if (error) NSLog(@"Flow: update notification was not posted: %@", error.localizedDescription);
           }];
    });
}

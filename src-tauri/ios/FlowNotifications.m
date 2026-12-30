#import "FlowNotifications.h"
#import "FlowGlassShared.h"
#import <UserNotifications/UserNotifications.h>

static NSString *const kVideoId = @"videoId";
static NSString *const kVideoTitle = @"videoTitle";
static NSString *const kChannelName = @"channelName";
static NSString *const kChannelId = @"channelId";
static NSString *const kThumbnailUrl = @"thumbnailUrl";
static NSString *const kPublishedText = @"publishedText";
static NSString *const kUpdateTag = @"updateTag";
static NSString *const kDownloadId = @"downloadId";
static NSString *const kSilentProgress = @"silentProgress";
static NSString *const kUploadActionsCategory = @"flow.upload.actions";
static NSString *const kActionWatchLater = @"flow.action.watch_later";
static NSString *const kActionAddToPlaylist = @"flow.action.add_to_playlist";
static NSString *const kActionNewPlaylist = @"flow.action.new_playlist";
static void (*gTapped)(const char *videoId);
static void (*gActionTriggered)(const char *json);
static void (*gUpdateTapped)(const char *tag);
static void (*gDownloadTapped)(const char *downloadId);

static void FlowRegisterUploadNotificationCategory(BOOL german) {
    NSString *watchLaterTitle = german ? @"Später ansehen" : @"Watch Later";
    NSString *playlistTitle = german ? @"Zu Playlist hinzufügen…" : @"Add to playlist…";
    NSString *newPlaylistTitle = german ? @"Neue Playlist…" : @"New playlist…";
    NSString *createButtonTitle = german ? @"Erstellen" : @"Create";
    NSString *namePlaceholder = german ? @"Playlist-Name" : @"Playlist name";

    UNNotificationAction *watchLater = nil;
    UNNotificationAction *addToPlaylist = nil;
    UNTextInputNotificationAction *newPlaylist = nil;
    if (@available(iOS 15.0, *)) {
        watchLater = [UNNotificationAction
            actionWithIdentifier:kActionWatchLater
                           title:watchLaterTitle
                         options:UNNotificationActionOptionForeground
                            icon:[UNNotificationActionIcon iconWithSystemImageName:@"clock"]];
        addToPlaylist = [UNNotificationAction
            actionWithIdentifier:kActionAddToPlaylist
                           title:playlistTitle
                         options:UNNotificationActionOptionForeground
                            icon:[UNNotificationActionIcon iconWithSystemImageName:@"text.badge.plus"]];
        newPlaylist = [UNTextInputNotificationAction
            actionWithIdentifier:kActionNewPlaylist
                           title:newPlaylistTitle
                         options:UNNotificationActionOptionForeground
                            icon:[UNNotificationActionIcon iconWithSystemImageName:@"plus.circle"]
            textInputButtonTitle:createButtonTitle
            textInputPlaceholder:namePlaceholder];
    } else {
        watchLater = [UNNotificationAction actionWithIdentifier:kActionWatchLater
                                                          title:watchLaterTitle
                                                        options:UNNotificationActionOptionForeground];
        addToPlaylist = [UNNotificationAction actionWithIdentifier:kActionAddToPlaylist
                                                             title:playlistTitle
                                                           options:UNNotificationActionOptionForeground];
        newPlaylist = [UNTextInputNotificationAction actionWithIdentifier:kActionNewPlaylist
                                                                    title:newPlaylistTitle
                                                                  options:UNNotificationActionOptionForeground
                                                     textInputButtonTitle:createButtonTitle
                                                     textInputPlaceholder:namePlaceholder];
    }
    UNNotificationCategory *category = [UNNotificationCategory
        categoryWithIdentifier:kUploadActionsCategory
                       actions:@[ watchLater, addToPlaylist, newPlaylist ]
             intentIdentifiers:@[]
                       options:UNNotificationCategoryOptionNone];
    [UNUserNotificationCenter.currentNotificationCenter setNotificationCategories:[NSSet setWithObject:category]];
}

static NSString *FlowUploadActionKey(NSString *actionIdentifier) {
    if ([actionIdentifier isEqualToString:kActionWatchLater]) return @"watch_later";
    if ([actionIdentifier isEqualToString:kActionAddToPlaylist]) return @"add_to_playlist";
    if ([actionIdentifier isEqualToString:kActionNewPlaylist]) return @"new_playlist";
    return nil;
}

/// Stands in for the delegate of `tauri-plugin-notification`, which looks every notification up in what it
/// posted since the app started and crashes on any other.
@interface FlowNotifications : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation FlowNotifications
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler {
    NSDictionary *info = notification.request.content.userInfo;
    if ([info[kSilentProgress] boolValue]) {
        completionHandler(UNNotificationPresentationOptionList);
        return;
    }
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
    NSString *downloadId = info[kDownloadId];
    if (opened && [downloadId isKindOfClass:NSString.class] && downloadId.length && gDownloadTapped) {
        gDownloadTapped(downloadId.UTF8String);
        completionHandler();
        return;
    }
    NSString *videoId = info[kVideoId];
    if ([videoId isKindOfClass:NSString.class] && videoId.length) {
        NSString *actionKey = FlowUploadActionKey(response.actionIdentifier);
        if (actionKey && gActionTriggered) {
            NSMutableDictionary *payload = [NSMutableDictionary dictionaryWithDictionary:@{
                @"action" : actionKey,
                @"videoId" : videoId,
                @"title" : ([info[kVideoTitle] isKindOfClass:NSString.class] ? info[kVideoTitle] : response.notification.request.content.body) ?: @"",
                @"channelName" : ([info[kChannelName] isKindOfClass:NSString.class] ? info[kChannelName] : response.notification.request.content.title) ?: @"",
            }];
            if ([info[kChannelId] isKindOfClass:NSString.class] && ((NSString *)info[kChannelId]).length) {
                payload[@"channelId"] = info[kChannelId];
            }
            if ([info[kThumbnailUrl] isKindOfClass:NSString.class] && ((NSString *)info[kThumbnailUrl]).length) {
                payload[@"thumbnailUrl"] = info[kThumbnailUrl];
            }
            if ([info[kPublishedText] isKindOfClass:NSString.class] && ((NSString *)info[kPublishedText]).length) {
                payload[@"publishedText"] = info[kPublishedText];
            }
            if ([response isKindOfClass:UNTextInputNotificationResponse.class]) {
                NSString *userText = ((UNTextInputNotificationResponse *)response).userText;
                if (userText.length) payload[@"playlistName"] = userText;
            }
            NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
            if (data) {
                NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
                if (json.length) gActionTriggered(json.UTF8String);
            }
        } else if (opened && gTapped) {
            gTapped(videoId.UTF8String);
        }
    }
    completionHandler();
}
@end

void flow_notifications_start(void (*tapped)(const char *videoId)) {
    // The center does not keep its delegate alive.
    static FlowNotifications *delegate;
    gTapped = tapped;
    if (!delegate) delegate = [FlowNotifications new];
    UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
    FlowRegisterUploadNotificationCategory(NO);
}

void flow_notifications_set_action_handler(void (*triggered)(const char *json)) {
    gActionTriggered = triggered;
}

void flow_notifications_set_language(int german) {
    FlowRegisterUploadNotificationCategory(german != 0);
}

void flow_notifications_set_update_tap(void (*tapped)(const char *tag)) {
    gUpdateTapped = tapped;
}

void flow_notifications_set_download_tap(void (*tapped)(const char *downloadId)) {
    gDownloadTapped = tapped;
}

static BOOL FlowUpdateDownloadLiveActivity(NSString *jsonStr) {
    Class bridge = NSClassFromString(@"FlowDownloadLiveActivityBridge");
    SEL sel = NSSelectorFromString(@"update:");
    if (!bridge || ![bridge respondsToSelector:sel]) return NO;
    typedef BOOL (*UpdateFn)(id, SEL, NSString *);
    UpdateFn fn = (UpdateFn)[bridge methodForSelector:sel];
    return fn ? fn(bridge, sel, jsonStr) : NO;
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
    NSMutableDictionary *userInfo = [NSMutableDictionary dictionaryWithObject:videoId forKey:kVideoId];
    NSString *videoTitle = FlowText(spec, kVideoTitle);
    if (videoTitle.length) userInfo[kVideoTitle] = videoTitle;
    NSString *channelName = FlowText(spec, kChannelName);
    if (channelName.length) userInfo[kChannelName] = channelName;
    NSString *channelId = FlowText(spec, kChannelId);
    if (channelId.length) userInfo[kChannelId] = channelId;
    NSString *thumbnailUrl = FlowText(spec, kThumbnailUrl);
    if (thumbnailUrl.length) userInfo[kThumbnailUrl] = thumbnailUrl;
    NSString *publishedText = FlowText(spec, kPublishedText);
    if (publishedText.length) userInfo[kPublishedText] = publishedText;
    content.userInfo = userInfo;
    if (![spec[@"isTitle"] boolValue]) {
        content.categoryIdentifier = kUploadActionsCategory;
    }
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

void flow_notifications_update_download(const char *json) {
    if (!json) return;
    NSString *jsonStr = [NSString stringWithUTF8String:json];
    NSDictionary *spec = FlowParse(json);
    NSString *downloadId = FlowText(spec, @"id");
    if (!downloadId.length) return;

    BOOL liveHandled = jsonStr.length ? FlowUpdateDownloadLiveActivity(jsonStr) : NO;
    BOOL terminal = [spec[@"terminal"] boolValue];
    NSString *status = FlowText(spec, @"status") ?: @"";
    NSString *progressId = [@"flow.download.progress." stringByAppendingString:downloadId];
    NSString *resultId = [@"flow.download." stringByAppendingString:downloadId];
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;

    if ([status isEqualToString:@"cancelled"]) {
        NSArray<NSString *> *ids = @[ progressId, resultId ];
        [center removePendingNotificationRequestsWithIdentifiers:ids];
        [center removeDeliveredNotificationsWithIdentifiers:ids];
        return;
    }

    if (terminal) {
        NSArray<NSString *> *ids = @[ progressId ];
        [center removePendingNotificationRequestsWithIdentifiers:ids];
        [center removeDeliveredNotificationsWithIdentifiers:ids];
        BOOL inBackground = UIApplication.sharedApplication.applicationState != UIApplicationStateActive;
        if (!inBackground && liveHandled) return;
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.title = FlowText(spec, @"notifyTitle") ?: FlowText(spec, @"title") ?: @"Flow";
        content.body = FlowText(spec, @"notifyBody") ?: FlowText(spec, @"title") ?: @"";
        content.sound = UNNotificationSound.defaultSound;
        content.threadIdentifier = @"flow.downloads";
        content.userInfo = @{ kDownloadId : downloadId };
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:resultId content:content trigger:nil];
        FlowAfterAsking(^{ [center addNotificationRequest:request withCompletionHandler:nil]; });
        return;
    }

    if (liveHandled || ![spec[@"fallbackAllowed"] boolValue]) return;

    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = FlowText(spec, @"title") ?: @"Flow";
    content.body = FlowText(spec, @"detail") ?: @"";
    content.sound = nil;
    content.threadIdentifier = @"flow.downloads";
    content.userInfo = @{ kDownloadId : downloadId, kSilentProgress : @YES };
    if (@available(iOS 15.0, *)) {
        content.interruptionLevel = UNNotificationInterruptionLevelPassive;
    }
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:progressId content:content trigger:nil];
    FlowAfterAsking(^{ [center addNotificationRequest:request withCompletionHandler:nil]; });
}

void flow_notifications_post_simple(const char *title, const char *body) {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = title ? ([NSString stringWithUTF8String:title] ?: @"Flow") : @"Flow";
    content.body = body ? ([NSString stringWithUTF8String:body] ?: @"") : @"";
    content.sound = UNNotificationSound.defaultSound;
    NSString *identifier = [@"flow.simple." stringByAppendingString:NSUUID.UUID.UUIDString];
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:identifier content:content trigger:nil];
    FlowAfterAsking(^{ [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:request withCompletionHandler:nil]; });
}

// The notifications of Flow itself: posting them, and what a tap on one opens. `src/ios_notifications.rs`
// calls these on the main thread.
#import <UIKit/UIKit.h>

/// Takes over the taps on every notification of the app. `tapped` gets the id of the video to open. Has to
/// be called while the app launches, or the tap that started it is lost.
void flow_notifications_start(void (*tapped)(const char *videoId));
/// Asks for the permission once, while the app is on screen. iOS does not ask a second time.
void flow_notifications_ask(void);
/// Posts one notification: `videoId`, `title`, `body`, `thread` to group by and `image`, the path of a
/// picture that iOS moves away.
void flow_notifications_post(const char *json);
/// Registers the callback for quick actions triggered on upload notifications (`json` payload).
void flow_notifications_set_action_handler(void (*triggered)(const char *json));
/// Updates localized labels for iOS notification action categories (`german != 0` uses German).
void flow_notifications_set_language(int german);
/// Registers the callback for taps on app-update notifications (`tag` is the release tag).
void flow_notifications_set_update_tap(void (*tapped)(const char *tag));
/// Posts a local "new version available" notification: `tag`, `title`, `body`.
void flow_notifications_post_update(const char *json);
/// Registers the callback for taps on download notifications (`downloadId`).
void flow_notifications_set_download_tap(void (*tapped)(const char *downloadId));
/// Updates a download Live Activity (iOS 16.2+) or falls back to a silent local progress
/// notification, and posts completion/failure alerts or clears cancelled downloads.
void flow_notifications_update_download(const char *json);
/// Posts a simple local notification (`title`, `body`) through Flow's own delegate.
void flow_notifications_post_simple(const char *title, const char *body);

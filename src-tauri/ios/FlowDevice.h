// What the settings need from the device itself: its video decoders, its network, the app lock, touch
// feedback, the daily bedtime reminder and the system settings page. `src/ios_device.rs` calls these.
// Everything but `flow_device_codecs` must be called on the main thread.
#import <UIKit/UIKit.h>

/// The codecs AVPlayer decodes here, one bit each: 1 H.264, 2 VP9, 4 AV1. Registers Apple's own VP9
/// decoder first, which an app has to ask for (iOS 26.2 and later).
int flow_device_codecs(void);
/// Watches the connection and reports a change as a "network" event. Safe to call again.
void flow_device_watch_network(void);
/// 0 no connection, 1 Wi-Fi or cable, 2 mobile data.
int flow_device_network(void);
/// The model identifier ("iPhone14,4") and the system version, as JSON to be freed by the caller.
char *flow_device_info(void);
/// Build tag/commit and signing mode (free Apple ID vs paid Developer account / TestFlight), as JSON to be freed.
char *flow_device_update_context(void);
/// Starts the app lock with the choices kept from last time, before the page is there to ask for it.
void flow_privacy_start(void);
/// Takes the lock's choices from the page: `lock`, `graceSeconds`, `hideInSwitcher` and its texts.
void flow_privacy_configure(const char *json);
/// Asks for Face ID, Touch ID or the passcode. `done` gets 1 when it is the owner, 0 when they
/// were refused or gave up, -1 when this device has no passcode to ask for and -2 when iOS could not ask.
void flow_privacy_authenticate(const char *reason, void (*done)(int result));
/// A short tap under the finger, unless the person turned vibration off: 0 selection, 1 light.
void flow_device_haptic(int kind);
void flow_device_set_haptics(BOOL enabled);
void flow_device_open_notification_settings(void);
/// Schedules the daily bedtime reminder, or takes it back with no spec (`hour`, `minute`, `title`, `body`).
void flow_reminder_bedtime(const char *json);
/// The active alternate icon name, or "default" when using the primary AppIcon; freed by caller.
char *flow_device_app_icon(void);
/// Switches the home screen icon via `setAlternateIconName:`. `done` gets 1 on success, 0 on error,
/// and -1 when this device does not support alternate icons.
void flow_device_set_app_icon(const char *name, void (*done)(int result));

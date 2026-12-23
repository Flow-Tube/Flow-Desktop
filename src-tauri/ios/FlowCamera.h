// The full-screen QR scanner of the Sync pages. `src/ios_camera.rs` calls it.
#import <UIKit/UIKit.h>

/// How a scan ended.
enum {
    FlowScanFound = 1,
    FlowScanClosed = 0,
    FlowScanDenied = -1,
    FlowScanNoCamera = -2,
    FlowScanFailed = -3,
};

/// Asks for the camera when it wasn't asked for yet, shows the scanner and calls `done` once, on the main
/// thread, after the scanner has left the screen. `text` is only set for `FlowScanFound`. Main thread.
void flow_camera_scan(const char *hint, const char *closeLabel, void (*done)(int result, const char *text));
/// Opens Flow's page in the system settings, where a refused camera is allowed again. Main thread.
void flow_camera_open_settings(void);

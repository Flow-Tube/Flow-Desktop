// The app's own menus and lists in Liquid Glass, outside the music player.
// Every function must be called on the main thread. Specs are JSON objects; their shape is typed in
// src/lib/nativeMenus.ts and src/lib/nativeListSheet.ts.
#import <UIKit/UIKit.h>

/// Opens a system menu at a place on screen. False when this iOS can't open one without a touch.
BOOL flow_menus_show(UIViewController *root, const char *json);
/// Presents the list described by `json` as a bottom sheet, or updates the one that is open.
void flow_list_sheet_apply(UIViewController *root, const char *json);
/// Closes the list. "listDismissed" is reported once it is gone.
void flow_list_sheet_dismiss(void);

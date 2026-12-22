// The Liquid Glass parts of the full music player, drawn by UIKit over the web view.
// Every function must be called on the main thread. Specs are JSON objects; their shape is typed in
// src/lib/nativePlayerGlass.ts.
#import <UIKit/UIKit.h>

typedef void (*FlowGlassEmit)(const char *json);

/// Where taps, value changes and dismissals are reported, as JSON.
void flow_player_glass_set_emit(FlowGlassEmit emit);
/// Creates, moves, updates and removes the floating glass controls to match `json`.
void flow_player_glass_apply_islands(UIViewController *root, const char *json);
/// Presents the bottom sheet described by `json`, or updates the one that is open.
void flow_player_glass_apply_sheet(UIViewController *root, const char *json);
/// Closes the bottom sheet. "sheetDismissed" is reported once it is gone.
void flow_player_glass_dismiss_sheet(void);
/// Flow's badge (autoreleased), drawn at `height` points in the given shape colour.
UIImage *flow_brand_logo(double red, double green, double blue, double height);

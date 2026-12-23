// What the player's glass (FlowPlayerGlass.m) and the app's menus and lists (FlowMenusGlass.m) share.
#import <UIKit/UIKit.h>

/// Reports an event to the page.
void FlowEmit(NSDictionary *event);
NSDictionary *FlowParse(const char *json);
NSString *FlowText(NSDictionary *spec, NSString *key);
NSArray *FlowList(NSDictionary *spec, NSString *key);
double FlowNumber(NSDictionary *spec, NSString *key);
BOOL FlowFlag(NSDictionary *spec, NSString *key);
UIImage *FlowSymbol(NSString *name, CGFloat size, UIImageSymbolWeight weight);
UIButtonConfiguration *FlowGlassButtonConfiguration(BOOL prominent);
NSAttributedString *FlowButtonTitle(NSString *text, CGFloat size, UIFontWeight weight);
/// Menu sections as typed in src/lib/nativePlayerGlass.ts; a pick is reported as a "tap".
UIMenu *FlowMenu(NSArray *sections);
/// The controller on top of everything the app shows, to present from (FlowPlayback.m).
UIViewController *FlowTopController(void);

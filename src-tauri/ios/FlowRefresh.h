// Lets iOS wake the app now and then to look for new uploads. `src/ios_refresh.rs` calls these.
#import <Foundation/Foundation.h>

/// `run` is called on the main thread when iOS grants time; `flow_refresh_done` ends it. A grant from
/// before this call is handed over at once.
void flow_refresh_start(void (*run)(void));
void flow_refresh_done(bool success);
/// Asks for the next grant, not before `seconds` from now, in place of the one asked for earlier. Below
/// zero takes the request back. Any thread.
void flow_refresh_plan(double seconds);

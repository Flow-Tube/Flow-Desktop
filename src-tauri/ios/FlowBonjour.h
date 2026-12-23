// Finding the other devices on the network through the system's Bonjour (src/ios_bonjour.rs). An app may
// not send multicast itself on iOS without an entitlement only Apple grants; the system's service may, for
// the types under `NSBonjourServices` in Info.ios.plist.
#import <stdint.h>

/// A service that appeared or changed: its instance name, its `t` entry, its port, and its IPv4 addresses
/// separated by commas. Called on a queue of its own.
typedef void (*FlowBonjourFound)(const char *name, const char *tag, uint16_t port, const char *addresses);

void flow_bonjour_browse(FlowBonjourFound found);
void flow_bonjour_stop_browsing(void);
/// Announces this device as `name` with `v=2` and `t=tag`, instead of what it announced before.
void flow_bonjour_announce(const char *name, uint16_t port, const char *tag);
void flow_bonjour_stop_announcing(void);

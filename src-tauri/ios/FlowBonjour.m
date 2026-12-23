#import "FlowBonjour.h"
#import <Foundation/Foundation.h>
#import <arpa/inet.h>
#import <dns_sd.h>

static const char *const kType = "_flow._tcp";
/// How long to wait before asking again after the system's service dropped the request, as it does to an
/// app that slept or that may not use the local network yet.
static const int64_t kAgainSeconds = 5;

static dispatch_queue_t FlowBonjourQueue(void) {
    static dispatch_queue_t queue;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ queue = dispatch_queue_create("dev.redshark.flow.bonjour", DISPATCH_QUEUE_SERIAL); });
    return queue;
}

static void FlowDrop(DNSServiceRef *service) {
    if (*service) DNSServiceRefDeallocate(*service);
    *service = NULL;
}

#pragma mark - The devices found

static FlowBonjourFound gFound;
static DNSServiceRef gBrowse;

/// One device's service, watched for as long as it is there: its tag changes every hour.
@interface FlowNeighbor : NSObject
@property(nonatomic, copy) NSString *name;
@end

static NSMutableDictionary<NSString *, FlowNeighbor *> *gNeighbors;

@implementation FlowNeighbor {
    DNSServiceRef _resolve;
    DNSServiceRef _lookup;
    NSString *_tag;
    uint16_t _port;
    NSMutableOrderedSet<NSString *> *_addresses;
}

static void DNSSD_API FlowAddress(DNSServiceRef ref, DNSServiceFlags flags, uint32_t interface, DNSServiceErrorType error,
                                  const char *host, const struct sockaddr *address, uint32_t ttl, void *context) {
    FlowNeighbor *neighbor = (__bridge FlowNeighbor *)context;
    if (error != kDNSServiceErr_NoError || !address || address->sa_family != AF_INET) return;
    char text[INET_ADDRSTRLEN];
    if (!inet_ntop(AF_INET, &((const struct sockaddr_in *)address)->sin_addr, text, sizeof text)) return;
    [neighbor address:@(text) added:(flags & kDNSServiceFlagsAdd) != 0 more:(flags & kDNSServiceFlagsMoreComing) != 0];
}

static void DNSSD_API FlowResolved(DNSServiceRef ref, DNSServiceFlags flags, uint32_t interface, DNSServiceErrorType error,
                                   const char *fullName, const char *host, uint16_t port, uint16_t length,
                                   const unsigned char *text, void *context) {
    if (error != kDNSServiceErr_NoError) return;
    uint8_t size = 0;
    const char *tag = TXTRecordGetValuePtr(length, text, "t", &size);
    NSString *value = tag ? [[NSString alloc] initWithBytes:tag length:size encoding:NSUTF8StringEncoding] : nil;
    [(__bridge FlowNeighbor *)context host:host port:ntohs(port) tag:value ?: @""];
}

- (void)watchOn:(uint32_t)interface type:(const char *)type domain:(const char *)domain {
    FlowDrop(&_resolve);
    if (DNSServiceResolve(&_resolve, 0, interface, _name.UTF8String, type, domain, FlowResolved, (__bridge void *)self) != kDNSServiceErr_NoError) {
        _resolve = NULL;
        return;
    }
    DNSServiceSetDispatchQueue(_resolve, FlowBonjourQueue());
}

- (void)host:(const char *)host port:(uint16_t)port tag:(NSString *)tag {
    _port = port;
    _tag = tag;
    _addresses = [NSMutableOrderedSet new];
    FlowDrop(&_lookup);
    if (DNSServiceGetAddrInfo(&_lookup, 0, 0, kDNSServiceProtocol_IPv4, host, FlowAddress, (__bridge void *)self) != kDNSServiceErr_NoError) {
        _lookup = NULL;
        return;
    }
    DNSServiceSetDispatchQueue(_lookup, FlowBonjourQueue());
}

- (void)address:(NSString *)address added:(BOOL)added more:(BOOL)more {
    if (added) [_addresses addObject:address];
    else [_addresses removeObject:address];
    if (more || _addresses.count == 0 || !gFound) return;
    gFound(_name.UTF8String, _tag.UTF8String, _port, [_addresses.array componentsJoinedByString:@","].UTF8String);
}

- (void)stop {
    FlowDrop(&_resolve);
    FlowDrop(&_lookup);
}

@end

static void FlowStartBrowsing(void);

static void DNSSD_API FlowBrowsed(DNSServiceRef ref, DNSServiceFlags flags, uint32_t interface, DNSServiceErrorType error,
                                  const char *name, const char *type, const char *domain, void *context) {
    if (error != kDNSServiceErr_NoError) {
        NSLog(@"[flow-bonjour] browsing ended: %d", error);
        FlowDrop(&gBrowse);
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, kAgainSeconds * NSEC_PER_SEC), FlowBonjourQueue(), ^{
            if (gFound && !gBrowse) FlowStartBrowsing();
        });
        return;
    }
    NSString *key = @(name);
    if (flags & kDNSServiceFlagsAdd) {
        FlowNeighbor *neighbor = gNeighbors[key];
        if (!neighbor) {
            neighbor = [FlowNeighbor new];
            neighbor.name = key;
            gNeighbors[key] = neighbor;
        }
        [neighbor watchOn:kDNSServiceInterfaceIndexAny type:type domain:domain];
        return;
    }
    [gNeighbors[key] stop];
    [gNeighbors removeObjectForKey:key];
}

static void FlowForgetNeighbors(void) {
    for (FlowNeighbor *neighbor in gNeighbors.allValues) [neighbor stop];
    gNeighbors = [NSMutableDictionary new];
}

static void FlowStartBrowsing(void) {
    FlowForgetNeighbors();
    DNSServiceErrorType error = DNSServiceBrowse(&gBrowse, 0, kDNSServiceInterfaceIndexAny, kType, NULL, FlowBrowsed, NULL);
    if (error != kDNSServiceErr_NoError) {
        NSLog(@"[flow-bonjour] could not browse: %d", error);
        gBrowse = NULL;
        return;
    }
    DNSServiceSetDispatchQueue(gBrowse, FlowBonjourQueue());
}

void flow_bonjour_browse(FlowBonjourFound found) {
    dispatch_async(FlowBonjourQueue(), ^{
        FlowDrop(&gBrowse);
        gFound = found;
        FlowStartBrowsing();
    });
}

void flow_bonjour_stop_browsing(void) {
    dispatch_async(FlowBonjourQueue(), ^{
        FlowDrop(&gBrowse);
        FlowForgetNeighbors();
        gFound = NULL;
    });
}

#pragma mark - This device

static DNSServiceRef gService;
/// What is announced: `name`, `port` and `tag`, or nil.
static NSDictionary *gAnnounced;

static void FlowStartAnnouncing(void);

static void DNSSD_API FlowRegistered(DNSServiceRef ref, DNSServiceFlags flags, DNSServiceErrorType error, const char *name,
                                     const char *type, const char *domain, void *context) {
    if (error == kDNSServiceErr_NoError) return;
    NSLog(@"[flow-bonjour] announcing ended: %d", error);
    FlowDrop(&gService);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, kAgainSeconds * NSEC_PER_SEC), FlowBonjourQueue(), ^{
        if (gAnnounced && !gService) FlowStartAnnouncing();
    });
}

static void FlowStartAnnouncing(void) {
    NSString *tag = gAnnounced[@"tag"];
    TXTRecordRef text;
    TXTRecordCreate(&text, 0, NULL);
    TXTRecordSetValue(&text, "v", 1, "2");
    TXTRecordSetValue(&text, "t", (uint8_t)MIN(strlen(tag.UTF8String), 200), tag.UTF8String);
    DNSServiceErrorType error = DNSServiceRegister(&gService, 0, kDNSServiceInterfaceIndexAny, [gAnnounced[@"name"] UTF8String],
                                                   kType, NULL, NULL, htons([gAnnounced[@"port"] unsignedShortValue]),
                                                   TXTRecordGetLength(&text), TXTRecordGetBytesPtr(&text), FlowRegistered, NULL);
    TXTRecordDeallocate(&text);
    if (error != kDNSServiceErr_NoError) {
        NSLog(@"[flow-bonjour] could not announce: %d", error);
        gService = NULL;
        return;
    }
    DNSServiceSetDispatchQueue(gService, FlowBonjourQueue());
}

void flow_bonjour_announce(const char *name, uint16_t port, const char *tag) {
    NSDictionary *announced = @{@"name" : @(name), @"port" : @(port), @"tag" : @(tag)};
    dispatch_async(FlowBonjourQueue(), ^{
        FlowDrop(&gService);
        gAnnounced = announced;
        FlowStartAnnouncing();
    });
}

void flow_bonjour_stop_announcing(void) {
    dispatch_async(FlowBonjourQueue(), ^{
        FlowDrop(&gService);
        gAnnounced = nil;
    });
}

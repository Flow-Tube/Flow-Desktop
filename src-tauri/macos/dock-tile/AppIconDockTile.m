// Draws the app icon picked in Flow's settings on Flow's Dock tile while Flow is closed, as
// Flow for Android's launcher shows the picked icon. The Dock loads this plug-in for an app kept
// in the Dock; while Flow runs, Flow sets the tile itself. Flow writes the picture's name to its
// own preferences (`FlowAppIcon`) and posts `<bundle id>.app-icon-changed` when it changes.

#import <AppKit/AppKit.h>

static NSString *const kIconKey = @"FlowAppIcon";

@interface FlowAppIconDockTile : NSObject <NSDockTilePlugIn>
@property(strong) NSDockTile *tile;
@property(strong) id observer;
@end

@implementation FlowAppIconDockTile

// Contents/PlugIns/AppIconDockTile.docktileplugin sits three folders inside the app.
- (NSString *)appIdentifier {
  NSURL *plugin = [[NSBundle bundleForClass:[self class]] bundleURL];
  NSURL *app = [[[plugin URLByDeletingLastPathComponent] URLByDeletingLastPathComponent]
      URLByDeletingLastPathComponent];
  return [[NSBundle bundleWithURL:app] bundleIdentifier];
}

- (void)setDockTile:(NSDockTile *)dockTile {
  if (self.observer) {
    [[NSDistributedNotificationCenter defaultCenter] removeObserver:self.observer];
    self.observer = nil;
  }
  self.tile = dockTile;
  NSString *identifier = [self appIdentifier];
  if (!dockTile || !identifier) return;
  __weak FlowAppIconDockTile *weakSelf = self;
  self.observer = [[NSDistributedNotificationCenter defaultCenter]
      addObserverForName:[identifier stringByAppendingString:@".app-icon-changed"]
                  object:nil
                   queue:[NSOperationQueue mainQueue]
              usingBlock:^(NSNotification *note) {
                [weakSelf draw];
              }];
  [self draw];
}

- (NSImage *)pickedImage {
  NSString *identifier = [self appIdentifier];
  if (!identifier) return nil;
  CFStringRef domain = (__bridge CFStringRef)identifier;
  CFPreferencesAppSynchronize(domain);
  id name = CFBridgingRelease(CFPreferencesCopyAppValue((__bridge CFStringRef)kIconKey, domain));
  if (![name isKindOfClass:[NSString class]] || [name length] == 0) return nil;
  NSCharacterSet *allowed =
      [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyz_-"];
  if ([[name stringByTrimmingCharactersInSet:allowed] length] > 0) return nil;
  return [[NSBundle bundleForClass:[self class]] imageForResource:name];
}

- (void)draw {
  NSImage *image = [self pickedImage];
  if (image) {
    NSImageView *view = [NSImageView imageViewWithImage:image];
    view.imageScaling = NSImageScaleProportionallyUpOrDown;
    self.tile.contentView = view;
  } else {
    self.tile.contentView = nil;
  }
  [self.tile display];
}

- (void)dealloc {
  if (self.observer) [[NSDistributedNotificationCenter defaultCenter] removeObserver:self.observer];
}

@end

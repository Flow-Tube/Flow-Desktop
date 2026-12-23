#import "FlowCamera.h"
#import "FlowGlassShared.h"
#import <AVFoundation/AVFoundation.h>

typedef void (*FlowScanDone)(int result, const char *text);

@interface FlowQRScanner : UIViewController <AVCaptureMetadataOutputObjectsDelegate>
@end

@implementation FlowQRScanner {
    AVCaptureSession *_session;
    dispatch_queue_t _queue;
    AVCaptureVideoPreviewLayer *_preview;
    CAShapeLayer *_shade;
    UIView *_frame;
    UILabel *_hint;
    UIButton *_close;
    NSString *_closeLabel;
    NSString *_hintText;
    FlowScanDone _done;
}

- (instancetype)initWithHint:(NSString *)hint closeLabel:(NSString *)closeLabel done:(FlowScanDone)done {
    if ((self = [super initWithNibName:nil bundle:nil])) {
        _hintText = hint;
        _closeLabel = closeLabel;
        _done = done;
        _queue = dispatch_queue_create("dev.redshark.flow.qr", DISPATCH_QUEUE_SERIAL);
        self.modalPresentationStyle = UIModalPresentationFullScreen;
    }
    return self;
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return UIStatusBarStyleLightContent;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.blackColor;

    _shade = [CAShapeLayer layer];
    _shade.fillRule = kCAFillRuleEvenOdd;
    _shade.fillColor = [UIColor colorWithWhite:0 alpha:0.45].CGColor;
    [self.view.layer addSublayer:_shade];

    _frame = [UIView new];
    _frame.userInteractionEnabled = NO;
    _frame.layer.borderColor = [UIColor colorWithWhite:1 alpha:0.9].CGColor;
    _frame.layer.borderWidth = 2.5;
    _frame.layer.cornerRadius = 24;
    _frame.layer.cornerCurve = kCACornerCurveContinuous;
    [self.view addSubview:_frame];

    _hint = [UILabel new];
    _hint.text = _hintText;
    _hint.textColor = UIColor.whiteColor;
    _hint.font = [UIFont preferredFontForTextStyle:UIFontTextStyleSubheadline];
    _hint.textAlignment = NSTextAlignmentCenter;
    _hint.numberOfLines = 0;
    [self.view addSubview:_hint];

    _close = [UIButton buttonWithType:UIButtonTypeSystem];
    UIImageSymbolConfiguration *weight = [UIImageSymbolConfiguration configurationWithPointSize:17 weight:UIImageSymbolWeightSemibold];
    [_close setImage:[UIImage systemImageNamed:@"xmark" withConfiguration:weight] forState:UIControlStateNormal];
    _close.tintColor = UIColor.whiteColor;
    _close.backgroundColor = [UIColor colorWithWhite:0.35 alpha:0.6];
    _close.layer.cornerRadius = 22;
    _close.accessibilityLabel = _closeLabel;
    [_close addTarget:self action:@selector(closeTapped) forControlEvents:UIControlEventTouchUpInside];
    [self.view addSubview:_close];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGRect bounds = self.view.bounds;
    UIEdgeInsets safe = self.view.safeAreaInsets;
    CGFloat side = MIN(MAX(MIN(bounds.size.width, bounds.size.height) * 0.68, 180), 340);
    CGRect box = CGRectMake((bounds.size.width - side) / 2, (bounds.size.height - side) / 2, side, side);
    _frame.frame = box;
    UIBezierPath *shade = [UIBezierPath bezierPathWithRect:bounds];
    [shade appendPath:[UIBezierPath bezierPathWithRoundedRect:box cornerRadius:24]];
    _shade.frame = bounds;
    _shade.path = shade.CGPath;
    CGFloat width = bounds.size.width - safe.left - safe.right - 48;
    CGSize hint = [_hint sizeThatFits:CGSizeMake(width, CGFLOAT_MAX)];
    _hint.frame = CGRectMake(safe.left + 24, CGRectGetMaxY(box) + 20, width, hint.height);
    _close.frame = CGRectMake(bounds.size.width - safe.right - 44 - 16, safe.top + 12, 44, 44);
    _preview.frame = bounds;
    [self turnPreview];
}

/// The preview follows the interface; the camera's own picture is turned by a quarter.
- (void)turnPreview {
    AVCaptureConnection *connection = _preview.connection;
    if (!connection) return;
    UIInterfaceOrientation orientation = self.view.window.windowScene.interfaceOrientation;
    if (@available(iOS 17.0, *)) {
        CGFloat angle = 90;
        if (orientation == UIInterfaceOrientationLandscapeRight) angle = 0;
        else if (orientation == UIInterfaceOrientationLandscapeLeft) angle = 180;
        else if (orientation == UIInterfaceOrientationPortraitUpsideDown) angle = 270;
        if ([connection isVideoRotationAngleSupported:angle]) connection.videoRotationAngle = angle;
        return;
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    if (connection.isVideoOrientationSupported && orientation != UIInterfaceOrientationUnknown) {
        connection.videoOrientation = (AVCaptureVideoOrientation)orientation;
    }
#pragma clang diagnostic pop
}

/// Sets the camera up. False with nothing left behind when it can't be used.
- (BOOL)openCamera:(AVCaptureDevice *)camera {
    AVCaptureSession *session = [AVCaptureSession new];
    // AVFoundation raises, instead of returning an error, on a type or preset it doesn't like.
    @try {
        NSError *error = nil;
        AVCaptureDeviceInput *input = [AVCaptureDeviceInput deviceInputWithDevice:camera error:&error];
        AVCaptureMetadataOutput *output = [AVCaptureMetadataOutput new];
        if (!input || ![session canAddInput:input]) {
            NSLog(@"[flow-camera] no input: %@", error);
            return NO;
        }
        [session beginConfiguration];
        [session addInput:input];
        BOOL added = [session canAddOutput:output];
        if (added) [session addOutput:output];
        [session commitConfiguration];
        if (!added || ![output.availableMetadataObjectTypes containsObject:AVMetadataObjectTypeQRCode]) {
            NSLog(@"[flow-camera] this camera reads no QR codes");
            return NO;
        }
        [output setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()];
        output.metadataObjectTypes = @[ AVMetadataObjectTypeQRCode ];
    } @catch (NSException *exception) {
        NSLog(@"[flow-camera] %@: %@", exception.name, exception.reason);
        return NO;
    }
    _session = session;
    _preview = [AVCaptureVideoPreviewLayer layerWithSession:session];
    _preview.videoGravity = AVLayerVideoGravityResizeAspectFill;
    [self.view.layer insertSublayer:_preview atIndex:0];
    dispatch_async(_queue, ^{
        @try {
            [session startRunning];
        } @catch (NSException *exception) {
            NSLog(@"[flow-camera] %@: %@", exception.name, exception.reason);
        }
    });
    return YES;
}

- (void)captureOutput:(AVCaptureOutput *)output
    didOutputMetadataObjects:(NSArray<__kindof AVMetadataObject *> *)objects
              fromConnection:(AVCaptureConnection *)connection {
    for (AVMetadataObject *object in objects) {
        if (![object isKindOfClass:AVMetadataMachineReadableCodeObject.class]) continue;
        NSString *text = ((AVMetadataMachineReadableCodeObject *)object).stringValue;
        if (text.length == 0) continue;
        [self finish:FlowScanFound text:text];
        return;
    }
}

- (void)closeTapped {
    [self finish:FlowScanClosed text:nil];
}

- (BOOL)accessibilityPerformEscape {
    [self closeTapped];
    return YES;
}

- (void)viewDidDisappear:(BOOL)animated {
    [super viewDidDisappear:animated];
    if (self.isBeingDismissed) [self finish:FlowScanClosed text:nil];
}

- (void)finish:(int)result text:(NSString *)text {
    FlowScanDone done = _done;
    if (!done) return;
    _done = NULL;
    AVCaptureSession *session = _session;
    _session = nil;
    if (session) dispatch_async(_queue, ^{ [session stopRunning]; });
    if (result == FlowScanFound) [[UINotificationFeedbackGenerator new] notificationOccurred:UINotificationFeedbackTypeSuccess];
    void (^answer)(void) = ^{ done(result, text.UTF8String); };
    if (self.presentingViewController && !self.isBeingDismissed) [self dismissViewControllerAnimated:YES completion:answer];
    else answer();
}

@end

#if TARGET_OS_SIMULATOR
/// A simulator has no camera: it reads the code from `Documents/qr.png`, so everything around it can be tried.
static NSString *FlowQRFromFile(void) {
    NSURL *documents = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
    CIImage *image = [CIImage imageWithContentsOfURL:[documents URLByAppendingPathComponent:@"qr.png"]];
    if (!image) return nil;
    CIDetector *detector = [CIDetector detectorOfType:CIDetectorTypeQRCode context:nil options:nil];
    return ((CIQRCodeFeature *)[detector featuresInImage:image].firstObject).messageString;
}
#endif

static void FlowShowScanner(NSString *hint, NSString *closeLabel, FlowScanDone done) {
    AVCaptureDevice *camera = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
    NSString *standIn = nil;
#if TARGET_OS_SIMULATOR
    standIn = FlowQRFromFile();
#endif
    if (!camera && !standIn) {
        done(FlowScanNoCamera, NULL);
        return;
    }
    UIViewController *presenter = FlowTopController();
    if (!presenter) {
        done(FlowScanFailed, NULL);
        return;
    }
    FlowQRScanner *scanner = [[FlowQRScanner alloc] initWithHint:hint closeLabel:closeLabel done:done];
    [scanner loadViewIfNeeded];
    if (camera && ![scanner openCamera:camera]) {
        done(FlowScanFailed, NULL);
        return;
    }
    [presenter presentViewController:scanner animated:YES completion:^{
        if (camera || !standIn) return;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
            [scanner finish:FlowScanFound text:standIn];
        });
    }];
}

void flow_camera_scan(const char *hint, const char *closeLabel, void (*done)(int result, const char *text)) {
    NSString *hintText = hint ? @(hint) : @"";
    NSString *close = closeLabel ? @(closeLabel) : @"";
    AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
    if (status == AVAuthorizationStatusAuthorized) {
        FlowShowScanner(hintText, close, done);
        return;
    }
    if (status != AVAuthorizationStatusNotDetermined) {
        done(FlowScanDenied, NULL);
        return;
    }
    // iOS ends an app that asks for the camera without saying what for.
    if (![NSBundle.mainBundle objectForInfoDictionaryKey:@"NSCameraUsageDescription"]) {
        NSLog(@"[flow-camera] NSCameraUsageDescription is missing from this build");
        done(FlowScanFailed, NULL);
        return;
    }
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (granted) FlowShowScanner(hintText, close, done);
            else done(FlowScanDenied, NULL);
        });
    }];
}

void flow_camera_open_settings(void) {
    NSURL *url = [NSURL URLWithString:UIApplicationOpenSettingsURLString];
    if (url) [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
}

#import "FlowPlayerGlass.h"
#import "FlowGlassShared.h"

#pragma mark - Shared

static FlowGlassEmit gEmit;

void flow_player_glass_set_emit(FlowGlassEmit emit) { gEmit = emit; }

void FlowEmit(NSDictionary *event) {
    if (!gEmit) return;
    NSData *data = [NSJSONSerialization dataWithJSONObject:event options:0 error:nil];
    if (!data) return;
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    gEmit(json.UTF8String);
}

NSDictionary *FlowParse(const char *json) {
    if (!json) return nil;
    NSData *data = [NSData dataWithBytes:json length:strlen(json)];
    id value = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return [value isKindOfClass:NSDictionary.class] ? value : nil;
}

/// JSON `null` arrives as NSNull; both it and a missing key read as nil here.
NSString *FlowText(NSDictionary *spec, NSString *key) {
    id value = spec[key];
    return [value isKindOfClass:NSString.class] ? value : nil;
}

NSArray *FlowList(NSDictionary *spec, NSString *key) {
    id value = spec[key];
    return [value isKindOfClass:NSArray.class] ? value : @[];
}

double FlowNumber(NSDictionary *spec, NSString *key) {
    id value = spec[key];
    return [value isKindOfClass:NSNumber.class] ? [value doubleValue] : 0;
}

BOOL FlowFlag(NSDictionary *spec, NSString *key) { return FlowNumber(spec, key) != 0; }

UIImage *FlowSymbol(NSString *name, CGFloat size, UIImageSymbolWeight weight) {
    if (name.length == 0) return nil;
    return [UIImage systemImageNamed:name
                   withConfiguration:[UIImageSymbolConfiguration configurationWithPointSize:size weight:weight]];
}

/// The system's secondary label colour all but vanishes on tinted glass.
static UIColor *FlowDimColor(void) { return [UIColor.labelColor colorWithAlphaComponent:0.72]; }

/// A capsule button in Liquid Glass; `prominent` fills the glass white, for a switched-on control.
UIButtonConfiguration *FlowGlassButtonConfiguration(BOOL prominent) {
    UIButtonConfiguration *configuration;
    if (@available(iOS 26.0, *)) {
        configuration = prominent ? [UIButtonConfiguration prominentGlassButtonConfiguration]
                                  : [UIButtonConfiguration glassButtonConfiguration];
    } else {
        configuration = prominent ? [UIButtonConfiguration filledButtonConfiguration]
                                  : [UIButtonConfiguration grayButtonConfiguration];
    }
    configuration.cornerStyle = UIButtonConfigurationCornerStyleCapsule;
    configuration.contentInsets = NSDirectionalEdgeInsetsZero;
    if (prominent) {
        configuration.baseBackgroundColor = [UIColor colorWithWhite:1 alpha:0.92];
        configuration.baseForegroundColor = [UIColor colorWithWhite:0.1 alpha:1];
    } else {
        configuration.baseForegroundColor = UIColor.labelColor;
    }
    return configuration;
}

NSAttributedString *FlowButtonTitle(NSString *text, CGFloat size, UIFontWeight weight) {
    return [[NSAttributedString alloc] initWithString:text
                                           attributes:@{NSFontAttributeName : [UIFont systemFontOfSize:size weight:weight]}];
}

/// An SF Symbol, or for pictures such as a profile's avatar, a data URL drawn at three pixels a point.
static UIImage *FlowMenuImage(NSDictionary *item) {
    NSString *picture = FlowText(item, @"image");
    if (!picture) return [UIImage systemImageNamed:FlowText(item, @"symbol") ?: @""];
    NSData *data = [picture hasPrefix:@"data:"] ? [NSData dataWithContentsOfURL:[NSURL URLWithString:picture]] : nil;
    return [[UIImage imageWithData:data scale:3] imageWithRenderingMode:UIImageRenderingModeAlwaysOriginal];
}

/// Menu sections: `tiles` lays its items out side by side at the top, as the system's menus do.
UIMenu *FlowMenu(NSArray *sections) {
    NSMutableArray<UIMenuElement *> *groups = [NSMutableArray array];
    for (NSDictionary *section in sections) {
        NSMutableArray<UIMenuElement *> *items = [NSMutableArray array];
        for (NSDictionary *item in FlowList(section, @"items")) {
            NSString *title = FlowText(item, @"label") ?: @"";
            UIImage *image = FlowMenuImage(item);
            NSArray *children = FlowList(item, @"sections");
            if (children.count > 0) {
                UIMenu *submenu = [UIMenu menuWithTitle:title image:image identifier:nil options:0 children:FlowMenu(children).children];
                if (@available(iOS 15.0, *)) submenu.subtitle = FlowText(item, @"detail");
                [items addObject:submenu];
                continue;
            }
            NSString *identifier = FlowText(item, @"id") ?: @"";
            UIAction *action = [UIAction actionWithTitle:title
                                                   image:image
                                              identifier:nil
                                                 handler:^(__kindof UIAction *_) {
                                                   FlowEmit(@{@"type" : @"tap", @"id" : identifier});
                                                 }];
            if (@available(iOS 15.0, *)) action.subtitle = FlowText(item, @"detail");
            if (FlowFlag(item, @"danger")) action.attributes = UIMenuElementAttributesDestructive;
            if (FlowFlag(item, @"disabled")) action.attributes |= UIMenuElementAttributesDisabled;
            action.state = FlowFlag(item, @"checked") ? UIMenuElementStateOn : UIMenuElementStateOff;
            [items addObject:action];
        }
        if (items.count == 0) continue;
        UIMenu *group = [UIMenu menuWithTitle:FlowText(section, @"title") ?: @"" image:nil identifier:nil options:UIMenuOptionsDisplayInline children:items];
        if (@available(iOS 16.0, *)) {
            if (FlowFlag(section, @"tiles")) group.preferredElementSize = UIMenuElementSizeMedium;
        }
        [groups addObject:group];
    }
    return [UIMenu menuWithTitle:@"" children:groups];
}

#pragma mark - Islands

/// Lets touches between the glass controls reach the web view below.
@interface FlowPassthroughView : UIView
@end

@implementation FlowPassthroughView
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    UIView *hit = [super hitTest:point withEvent:event];
    return hit == self ? nil : hit;
}
@end

static const CGFloat kIslandInset = 5;

/// One floating control: a single glass button, or several buttons sharing one glass capsule.
@interface FlowGlassIsland : UIView
- (void)apply:(NSDictionary *)spec animated:(BOOL)animated;
@end

@implementation FlowGlassIsland {
    NSDictionary *_spec;
    UIVisualEffectView *_glass;
    UIView *_selection;
    NSMutableArray<UIButton *> *_buttons;
    BOOL _vertical;
    NSInteger _selected;
}

- (instancetype)initWithFrame:(CGRect)frame {
    if ((self = [super initWithFrame:frame])) {
        _buttons = [NSMutableArray array];
        _selected = -1;
    }
    return self;
}

- (UIButton *)makeButton {
    UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
    [button addTarget:self action:@selector(tapped:) forControlEvents:UIControlEventTouchUpInside];
    return button;
}

- (void)rebuildFor:(NSUInteger)count {
    [self.subviews makeObjectsPerformSelector:@selector(removeFromSuperview)];
    [_buttons removeAllObjects];
    _glass = nil;
    _selection = nil;
    UIView *host = self;
    if (count > 1) {
        UIVisualEffect *effect;
        if (@available(iOS 26.0, *)) {
            UIGlassEffect *glass = [UIGlassEffect effectWithStyle:UIGlassEffectStyleRegular];
            glass.interactive = YES;
            effect = glass;
        } else {
            effect = [UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemUltraThinMaterial];
        }
        _glass = [[UIVisualEffectView alloc] initWithEffect:effect];
        [self addSubview:_glass];
        host = _glass.contentView;
        _selection = [UIView new];
        _selection.backgroundColor = [UIColor.labelColor colorWithAlphaComponent:0.2];
        _selection.userInteractionEnabled = NO;
        [host addSubview:_selection];
    }
    for (NSUInteger i = 0; i < count; i++) {
        UIButton *button = [self makeButton];
        [_buttons addObject:button];
        [host addSubview:button];
    }
}

- (void)apply:(NSDictionary *)spec animated:(BOOL)animated {
    CGRect frame = CGRectMake(FlowNumber(spec, @"x"), FlowNumber(spec, @"y"), FlowNumber(spec, @"w"), FlowNumber(spec, @"h"));
    if (!CGRectEqualToRect(frame, self.frame)) self.frame = frame;
    if ([spec isEqual:_spec]) return;
    NSArray<NSDictionary *> *items = FlowList(spec, @"items");
    NSArray<NSDictionary *> *previous = FlowList(_spec, @"items");
    _spec = spec;
    _vertical = FlowFlag(spec, @"vertical");
    if (_buttons.count != items.count) {
        [self rebuildFor:items.count];
        previous = @[];
    }
    _selected = -1;
    for (NSUInteger i = 0; i < items.count; i++) {
        NSDictionary *item = items[i];
        if (FlowFlag(item, @"selected")) _selected = (NSInteger)i;
        // An open menu closes when its button changes, so only a real change touches it.
        if (i < previous.count && [previous[i] isEqual:item]) continue;
        [self style:_buttons[i] with:item before:i < previous.count ? previous[i] : nil];
    }
    [self setNeedsLayout];
    if (animated && self.window) {
        [UIView animateWithDuration:0.42
                              delay:0
             usingSpringWithDamping:0.82
              initialSpringVelocity:0
                            options:UIViewAnimationOptionAllowUserInteraction | UIViewAnimationOptionBeginFromCurrentState
                         animations:^{ [self layoutIfNeeded]; }
                         completion:nil];
    }
}

- (void)style:(UIButton *)button with:(NSDictionary *)item before:(NSDictionary *)before {
    BOOL grouped = _glass != nil;
    BOOL selected = FlowFlag(item, @"selected");
    UIButtonConfiguration *configuration = grouped ? [UIButtonConfiguration plainButtonConfiguration] : FlowGlassButtonConfiguration(selected);
    configuration.contentInsets = NSDirectionalEdgeInsetsZero;
    configuration.baseForegroundColor = !grouped && selected ? configuration.baseForegroundColor : UIColor.labelColor;
    CGFloat size = FlowNumber(item, @"size") ?: 19;
    configuration.image = FlowSymbol(FlowText(item, @"symbol"), size, UIImageSymbolWeightSemibold);
    NSString *text = FlowText(item, @"text");
    if (text) configuration.attributedTitle = FlowButtonTitle(text, 15, UIFontWeightSemibold);
    button.configuration = configuration;
    button.accessibilityLabel = FlowText(item, @"label");
    button.accessibilityTraits = selected ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton;
    NSArray *sections = FlowList(item, @"menu");
    if (![sections isEqual:FlowList(before, @"menu")]) {
        button.menu = sections.count > 0 ? FlowMenu(sections) : nil;
        button.showsMenuAsPrimaryAction = sections.count > 0;
    }
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGRect bounds = self.bounds;
    if (!_glass) {
        _buttons.firstObject.frame = bounds;
        return;
    }
    _glass.frame = bounds;
    CGFloat radius = MIN(bounds.size.width, bounds.size.height) / 2;
    if (@available(iOS 26.0, *)) {
        _glass.cornerConfiguration = [UICornerConfiguration capsuleConfiguration];
    } else {
        _glass.layer.cornerRadius = radius;
        _glass.clipsToBounds = YES;
    }
    CGRect inner = CGRectInset(bounds, kIslandInset, kIslandInset);
    CGFloat step = (_vertical ? inner.size.height : inner.size.width) / MAX(1, _buttons.count);
    for (NSUInteger i = 0; i < _buttons.count; i++) {
        CGRect cell = _vertical ? CGRectMake(inner.origin.x, inner.origin.y + step * i, inner.size.width, step)
                                : CGRectMake(inner.origin.x + step * i, inner.origin.y, step, inner.size.height);
        _buttons[i].frame = cell;
        if ((NSInteger)i == _selected) _selection.frame = _vertical ? CGRectInset(cell, 0, 1) : cell;
    }
    _selection.layer.cornerRadius = MIN(_selection.bounds.size.width, _selection.bounds.size.height) / 2;
    _selection.alpha = _selected >= 0 ? 1 : 0;
}

- (void)tapped:(UIButton *)button {
    NSUInteger index = [_buttons indexOfObject:button];
    NSArray<NSDictionary *> *items = FlowList(_spec, @"items");
    if (index == NSNotFound || index >= items.count) return;
    [[UIImpactFeedbackGenerator.alloc initWithStyle:UIImpactFeedbackStyleLight] impactOccurred];
    FlowEmit(@{@"type" : @"tap", @"id" : FlowText(items[index], @"id") ?: @""});
}
@end

static FlowPassthroughView *gIslandHost;
static NSMutableDictionary<NSString *, FlowGlassIsland *> *gIslands;
static double gIslandOrder;

void flow_player_glass_apply_islands(UIViewController *root, const char *json) {
    NSDictionary *spec = FlowParse(json);
    if (!spec || !root.view || FlowNumber(spec, @"order") < gIslandOrder) return;
    gIslandOrder = FlowNumber(spec, @"order");
    BOOL visible = FlowFlag(spec, @"visible");
    if (!gIslandHost) {
        if (!visible) return;
        gIslandHost = [[FlowPassthroughView alloc] initWithFrame:root.view.bounds];
        gIslandHost.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        gIslandHost.hidden = YES;
        gIslandHost.alpha = 0;
        gIslands = [NSMutableDictionary dictionary];
        [root.view addSubview:gIslandHost];
    }
    BOOL wasVisible = !gIslandHost.hidden && gIslandHost.alpha > 0.99;
    if (visible) {
        gIslandHost.overrideUserInterfaceStyle = FlowFlag(spec, @"dark") ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight;
        [root.view bringSubviewToFront:gIslandHost];
        NSMutableSet<NSString *> *gone = [NSMutableSet setWithArray:gIslands.allKeys];
        for (NSDictionary *item in FlowList(spec, @"islands")) {
            NSString *identifier = FlowText(item, @"id");
            if (!identifier) continue;
            [gone removeObject:identifier];
            FlowGlassIsland *island = gIslands[identifier];
            BOOL known = island != nil;
            if (!known) {
                island = [FlowGlassIsland new];
                gIslands[identifier] = island;
                [gIslandHost addSubview:island];
            }
            [island apply:item animated:known && wasVisible];
        }
        for (NSString *identifier in gone) {
            [gIslands[identifier] removeFromSuperview];
            [gIslands removeObjectForKey:identifier];
        }
        [gIslandHost layoutIfNeeded];
    }
    gIslandHost.userInteractionEnabled = visible;
    if (visible) gIslandHost.hidden = NO;
    [UIView animateWithDuration:FlowFlag(spec, @"animated") ? 0.16 : 0
        delay:0
        options:UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction
        animations:^{ gIslandHost.alpha = visible ? 1 : 0; }
        completion:^(BOOL finished) {
          if (finished && !visible) gIslandHost.hidden = YES;
        }];
}

#pragma mark - Sheet rows

static const CGFloat kRowHeight = 50;
static const CGFloat kSheetMargin = 16;
static const CGFloat kSheetRadius = 38;

/// A setting inside a sheet's group: its name on the left and a native control on the right.
@interface FlowSheetRow : UIView
- (instancetype)initWithSpec:(NSDictionary *)spec first:(BOOL)first;
- (void)apply:(NSDictionary *)spec;
@end

@implementation FlowSheetRow {
    NSDictionary *_spec;
    NSString *_type;
    UIControl *_control;
    UILabel *_value;
    NSNumber *_flipped;
    NSTimeInterval _flippedAt;
}

- (instancetype)initWithSpec:(NSDictionary *)spec first:(BOOL)first {
    if (!(self = [super initWithFrame:CGRectZero])) return nil;
    _type = FlowText(spec, @"type") ?: @"";
    UILabel *name = [UILabel new];
    name.font = [UIFont systemFontOfSize:17];
    name.text = FlowText(spec, @"label");
    BOOL nested = FlowFlag(spec, @"nested");
    BOOL note = [_type isEqualToString:@"note"];
    name.textColor = nested || note ? FlowDimColor() : UIColor.labelColor;
    name.numberOfLines = note ? 0 : 1;
    name.adjustsFontSizeToFitWidth = !note;
    name.minimumScaleFactor = 0.8;
    [name setContentCompressionResistancePriority:UILayoutPriorityDefaultLow forAxis:UILayoutConstraintAxisHorizontal];

    NSMutableArray<UIView *> *views = [NSMutableArray arrayWithObject:name];
    UIView *trailing = [self makeControl:spec];
    if (trailing) {
        trailing.accessibilityLabel = name.text;
        [trailing setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
        [views addObject:trailing];
    }
    UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:views];
    stack.alignment = UIStackViewAlignmentCenter;
    stack.distribution = UIStackViewDistributionFill;
    stack.spacing = 12;
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    [self addSubview:stack];
    [NSLayoutConstraint activateConstraints:@[
        [stack.leadingAnchor constraintEqualToAnchor:self.leadingAnchor constant:nested ? 34 : 18],
        [stack.trailingAnchor constraintEqualToAnchor:self.trailingAnchor constant:-14],
        [stack.topAnchor constraintEqualToAnchor:self.topAnchor constant:note ? 12 : 0],
        [stack.bottomAnchor constraintEqualToAnchor:self.bottomAnchor constant:note ? -12 : 0],
        [self.heightAnchor constraintGreaterThanOrEqualToConstant:kRowHeight],
    ]];
    if (!first) {
        UIView *line = [UIView new];
        line.backgroundColor = UIColor.separatorColor;
        line.translatesAutoresizingMaskIntoConstraints = NO;
        [self addSubview:line];
        [NSLayoutConstraint activateConstraints:@[
            [line.topAnchor constraintEqualToAnchor:self.topAnchor],
            [line.leadingAnchor constraintEqualToAnchor:self.leadingAnchor constant:18],
            [line.trailingAnchor constraintEqualToAnchor:self.trailingAnchor constant:-14],
            [line.heightAnchor constraintEqualToConstant:1 / UIScreen.mainScreen.scale],
        ]];
    }
    [self apply:spec];
    return self;
}

- (void)emit:(id)value { FlowEmit(@{@"type" : @"change", @"id" : FlowText(_spec, @"id") ?: @"", @"value" : value}); }

- (UIView *)makeControl:(NSDictionary *)spec {
    if ([_type isEqualToString:@"switch"]) {
        _control = [UISwitch new];
        [_control addTarget:self action:@selector(switched:) forControlEvents:UIControlEventValueChanged];
        return _control;
    }
    if ([_type isEqualToString:@"segmented"]) {
        NSMutableArray *segments = [NSMutableArray array];
        for (NSDictionary *option in FlowList(spec, @"options")) {
            UIImage *image = FlowSymbol(FlowText(option, @"symbol"), 15, UIImageSymbolWeightMedium);
            image.accessibilityLabel = FlowText(option, @"label");
            [segments addObject:image ?: (FlowText(option, @"label") ?: @"")];
        }
        _control = [[UISegmentedControl alloc] initWithItems:segments];
        [_control addTarget:self action:@selector(segmentPicked:) forControlEvents:UIControlEventValueChanged];
        [_control.widthAnchor constraintGreaterThanOrEqualToConstant:52 * segments.count].active = YES;
        return _control;
    }
    if ([_type isEqualToString:@"picker"]) {
        UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
        button.showsMenuAsPrimaryAction = YES;
        _control = button;
        return button;
    }
    if ([_type isEqualToString:@"slider"]) {
        UISlider *slider = [UISlider new];
        slider.minimumTrackTintColor = UIColor.labelColor;
        slider.minimumValue = FlowNumber(spec, @"min");
        slider.maximumValue = FlowNumber(spec, @"max");
        [slider addTarget:self action:@selector(slid:) forControlEvents:UIControlEventValueChanged];
        [slider.widthAnchor constraintEqualToConstant:140].active = YES;
        _control = slider;
        _value = [UILabel new];
        _value.font = [UIFont monospacedDigitSystemFontOfSize:15 weight:UIFontWeightRegular];
        _value.textColor = FlowDimColor();
        _value.textAlignment = NSTextAlignmentRight;
        [_value.widthAnchor constraintGreaterThanOrEqualToConstant:48].active = YES;
        UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:@[ slider, _value ]];
        stack.alignment = UIStackViewAlignmentCenter;
        stack.spacing = 6;
        return stack;
    }
    if ([_type isEqualToString:@"stepper"]) {
        UIStackView *stack = [UIStackView new];
        stack.alignment = UIStackViewAlignmentCenter;
        stack.spacing = 4;
        UIButton *less = [self stepButton:@"minus" step:-1 label:FlowText(spec, @"lessLabel")];
        UIButton *more = [self stepButton:@"plus" step:1 label:FlowText(spec, @"moreLabel")];
        UIButton *reset = [UIButton buttonWithType:UIButtonTypeSystem];
        reset.accessibilityHint = FlowText(spec, @"resetLabel");
        [reset addTarget:self action:@selector(resetStep) forControlEvents:UIControlEventTouchUpInside];
        [reset.widthAnchor constraintGreaterThanOrEqualToConstant:68].active = YES;
        _control = reset;
        for (UIView *view in @[ less, reset, more ]) [stack addArrangedSubview:view];
        return stack;
    }
    return nil;
}

- (UIButton *)stepButton:(NSString *)symbol step:(NSInteger)step label:(NSString *)label {
    UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
    UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(NO);
    configuration.image = FlowSymbol(symbol, 14, UIImageSymbolWeightSemibold);
    button.configuration = configuration;
    button.accessibilityLabel = label;
    button.tag = step;
    [button addTarget:self action:@selector(stepped:) forControlEvents:UIControlEventTouchUpInside];
    [NSLayoutConstraint activateConstraints:@[
        [button.widthAnchor constraintEqualToConstant:46],
        [button.heightAnchor constraintEqualToConstant:34],
    ]];
    return button;
}

- (void)apply:(NSDictionary *)spec {
    if ([spec isEqual:_spec]) return;
    _spec = spec;
    if ([_type isEqualToString:@"switch"]) {
        UISwitch *control = (UISwitch *)_control;
        BOOL on = FlowFlag(spec, @"on");
        // An answer to an earlier flip must not undo a newer one still on its way to the page.
        BOOL waiting = _flipped && NSProcessInfo.processInfo.systemUptime - _flippedAt < 1;
        if (!waiting || _flipped.boolValue == on) {
            _flipped = nil;
            if (control.on != on) [control setOn:on animated:self.window != nil];
        }
    } else if ([_type isEqualToString:@"segmented"]) {
        ((UISegmentedControl *)_control).selectedSegmentIndex = [self indexOfChosen];
    } else if ([_type isEqualToString:@"picker"]) {
        [self applyPicker];
    } else if ([_type isEqualToString:@"slider"]) {
        UISlider *slider = (UISlider *)_control;
        if (!slider.isTracking) slider.value = FlowNumber(spec, @"value");
        _value.text = FlowText(spec, @"valueLabel");
    } else if ([_type isEqualToString:@"stepper"]) {
        UIButtonConfiguration *configuration = [UIButtonConfiguration plainButtonConfiguration];
        configuration.contentInsets = NSDirectionalEdgeInsetsZero;
        configuration.baseForegroundColor = UIColor.labelColor;
        configuration.attributedTitle = [[NSAttributedString alloc]
            initWithString:FlowText(spec, @"valueLabel") ?: @""
                attributes:@{NSFontAttributeName : [UIFont monospacedDigitSystemFontOfSize:16 weight:UIFontWeightMedium]}];
        ((UIButton *)_control).configuration = configuration;
    }
    _control.enabled = !FlowFlag(spec, @"disabled");
}

- (NSInteger)indexOfChosen {
    NSString *value = FlowText(_spec, @"value");
    NSArray<NSDictionary *> *options = FlowList(_spec, @"options");
    for (NSUInteger i = 0; i < options.count; i++) {
        if ([FlowText(options[i], @"value") isEqualToString:value]) return (NSInteger)i;
    }
    return UISegmentedControlNoSegment;
}

- (void)applyPicker {
    UIButton *button = (UIButton *)_control;
    NSString *chosen = FlowText(_spec, @"value");
    NSString *title = @"";
    NSMutableArray<UIMenuElement *> *items = [NSMutableArray array];
    __weak FlowSheetRow *row = self;
    for (NSDictionary *option in FlowList(_spec, @"options")) {
        NSString *value = FlowText(option, @"value") ?: @"";
        NSString *label = FlowText(option, @"label") ?: @"";
        UIAction *action = [UIAction actionWithTitle:label image:nil identifier:nil handler:^(__kindof UIAction *_) { [row emit:value]; }];
        action.subtitle = FlowText(option, @"detail");
        if ([value isEqualToString:chosen]) {
            action.state = UIMenuElementStateOn;
            title = label;
        }
        [items addObject:action];
    }
    UIButtonConfiguration *configuration = [UIButtonConfiguration plainButtonConfiguration];
    configuration.contentInsets = NSDirectionalEdgeInsetsMake(8, 8, 8, 0);
    configuration.baseForegroundColor = FlowDimColor();
    configuration.attributedTitle = FlowButtonTitle(title, 17, UIFontWeightRegular);
    configuration.image = FlowSymbol(@"chevron.up.chevron.down", 12, UIImageSymbolWeightSemibold);
    configuration.imagePlacement = NSDirectionalRectEdgeTrailing;
    configuration.imagePadding = 5;
    button.configuration = configuration;
    button.menu = [UIMenu menuWithTitle:@"" children:items];
    button.accessibilityValue = title;
}

- (void)switched:(UISwitch *)sender {
    _flipped = @(sender.on);
    _flippedAt = NSProcessInfo.processInfo.systemUptime;
    [self emit:_flipped];
}

- (void)segmentPicked:(UISegmentedControl *)sender {
    NSArray<NSDictionary *> *options = FlowList(_spec, @"options");
    if (sender.selectedSegmentIndex < 0 || sender.selectedSegmentIndex >= (NSInteger)options.count) return;
    [self emit:FlowText(options[sender.selectedSegmentIndex], @"value") ?: @""];
}

- (void)slid:(UISlider *)sender {
    double step = FlowNumber(_spec, @"step");
    double value = step > 0 ? round(sender.value / step) * step : sender.value;
    if (value == FlowNumber(_spec, @"value")) return;
    [self emit:@(value)];
}

- (void)stepped:(UIButton *)sender { [self emit:@(sender.tag)]; }
- (void)resetStep { [self emit:@0]; }
@end

#pragma mark - Equalizer curve

/// The equalizer's response from left (low) to right (high); each point is a height from 0 to 1.
@interface FlowCurveView : UIView
@property(nonatomic, copy) NSArray<NSNumber *> *points;
@end

@implementation FlowCurveView
- (instancetype)initWithFrame:(CGRect)frame {
    if ((self = [super initWithFrame:frame])) {
        self.opaque = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)setPoints:(NSArray<NSNumber *> *)points {
    if ([points isEqual:_points]) return;
    _points = [points copy];
    [self setNeedsDisplay];
}

- (void)drawRect:(CGRect)rect {
    CGSize size = self.bounds.size;
    UIBezierPath *grid = [UIBezierPath bezierPath];
    for (int i = 1; i < 6; i++) {
        [grid moveToPoint:CGPointMake(size.width * i / 6, 0)];
        [grid addLineToPoint:CGPointMake(size.width * i / 6, size.height)];
    }
    [grid moveToPoint:CGPointMake(0, size.height / 2)];
    [grid addLineToPoint:CGPointMake(size.width, size.height / 2)];
    [[UIColor.labelColor colorWithAlphaComponent:0.1] setStroke];
    [grid stroke];

    if (_points.count < 2) return;
    UIBezierPath *line = [UIBezierPath bezierPath];
    CGFloat room = size.height - 6;
    for (NSUInteger i = 0; i < _points.count; i++) {
        CGPoint point = CGPointMake(size.width * i / (_points.count - 1), 3 + room * (1 - _points[i].doubleValue));
        i == 0 ? [line moveToPoint:point] : [line addLineToPoint:point];
    }
    UIBezierPath *area = [line copy];
    [area addLineToPoint:CGPointMake(size.width, size.height)];
    [area addLineToPoint:CGPointMake(0, size.height)];
    [area closePath];
    [[UIColor.labelColor colorWithAlphaComponent:0.1] setFill];
    [area fill];
    line.lineWidth = 2.5;
    line.lineJoinStyle = kCGLineJoinRound;
    [UIColor.labelColor setStroke];
    [line stroke];
}
@end

#pragma mark - Sheet

@interface FlowGlassSheet : UIViewController <UISheetPresentationControllerDelegate>
@property(nonatomic, copy) NSDictionary *spec;
- (void)apply:(NSDictionary *)spec;
- (void)addGlass API_AVAILABLE(ios(26.0));
@end

static FlowGlassSheet *gSheet;

@implementation FlowGlassSheet {
    UILabel *_titleLabel;
    UILabel *_subtitleLabel;
    UIButton *_leading;
    UIStackView *_header;
    UIScrollView *_scroll;
    UIStackView *_content;
    FlowCurveView *_curve;
    UIScrollView *_chipScroll;
    UIStackView *_chips;
    NSMutableDictionary<NSString *, FlowSheetRow *> *_rows;
    NSString *_structure;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    _rows = [NSMutableDictionary dictionary];

    _titleLabel = [UILabel new];
    _titleLabel.font = [UIFont systemFontOfSize:17 weight:UIFontWeightSemibold];
    _titleLabel.textAlignment = NSTextAlignmentCenter;
    _titleLabel.accessibilityTraits = UIAccessibilityTraitHeader;
    _subtitleLabel = [UILabel new];
    _subtitleLabel.font = [UIFont systemFontOfSize:13];
    _subtitleLabel.textColor = FlowDimColor();
    _subtitleLabel.textAlignment = NSTextAlignmentCenter;
    UIStackView *titles = [[UIStackView alloc] initWithArrangedSubviews:@[ _titleLabel, _subtitleLabel ]];
    titles.axis = UILayoutConstraintAxisVertical;
    titles.spacing = 1;

    _leading = [self roundButton:nil action:@selector(leadingTapped)];
    UIButton *close = [self roundButton:@"xmark" action:@selector(closeTapped)];
    close.accessibilityLabel = FlowText(_spec, @"closeLabel");
    _header = [[UIStackView alloc] initWithArrangedSubviews:@[ _leading, titles, close ]];
    _header.alignment = UIStackViewAlignmentCenter;
    _header.spacing = 10;
    _header.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:_header];

    _scroll = [UIScrollView new];
    _scroll.translatesAutoresizingMaskIntoConstraints = NO;
    _scroll.showsVerticalScrollIndicator = NO;
    _scroll.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    [self.view addSubview:_scroll];
    _content = [UIStackView new];
    _content.axis = UILayoutConstraintAxisVertical;
    _content.spacing = 14;
    _content.translatesAutoresizingMaskIntoConstraints = NO;
    [_scroll addSubview:_content];

    UILayoutGuide *content = _scroll.contentLayoutGuide;
    UILayoutGuide *frame = _scroll.frameLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [_header.topAnchor constraintEqualToAnchor:self.view.topAnchor constant:18],
        [_header.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:kSheetMargin],
        [_header.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-kSheetMargin],
        [_scroll.topAnchor constraintEqualToAnchor:_header.bottomAnchor constant:2],
        [_scroll.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [_scroll.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [_scroll.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
        [_content.topAnchor constraintEqualToAnchor:content.topAnchor constant:12],
        [_content.bottomAnchor constraintEqualToAnchor:content.bottomAnchor constant:-24],
        [_content.leadingAnchor constraintEqualToAnchor:frame.leadingAnchor constant:kSheetMargin],
        [_content.trailingAnchor constraintEqualToAnchor:frame.trailingAnchor constant:-kSheetMargin],
    ]];
    [self apply:_spec];
}

- (void)addGlass {
    UIGlassEffect *effect = [UIGlassEffect effectWithStyle:UIGlassEffectStyleRegular];
    // A bright cover would otherwise leave white text on a pale sheet.
    BOOL dark = self.overrideUserInterfaceStyle == UIUserInterfaceStyleDark;
    effect.tintColor = [UIColor colorWithWhite:dark ? 0.08 : 1 alpha:0.32];
    UIVisualEffectView *glass = [[UIVisualEffectView alloc] initWithEffect:effect];
    glass.frame = self.view.bounds;
    glass.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    glass.cornerConfiguration = [UICornerConfiguration configurationWithUniformRadius:[UICornerRadius fixedRadius:kSheetRadius]];
    [self.view insertSubview:glass atIndex:0];
}

- (UIButton *)roundButton:(NSString *)symbol action:(SEL)action {
    UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
    UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(NO);
    configuration.image = FlowSymbol(symbol, 16, UIImageSymbolWeightSemibold);
    button.configuration = configuration;
    [button addTarget:self action:action forControlEvents:UIControlEventTouchUpInside];
    [NSLayoutConstraint activateConstraints:@[
        [button.widthAnchor constraintEqualToConstant:44],
        [button.heightAnchor constraintEqualToConstant:44],
    ]];
    return button;
}

/// What the sheet is made of, without its values: while it is unchanged, controls update in place.
- (NSString *)structureOf:(NSDictionary *)spec {
    NSMutableString *structure = [NSMutableString string];
    for (NSDictionary *tile in FlowList(spec, @"tiles")) [structure appendFormat:@"t%@,", FlowText(tile, @"id")];
    [structure appendFormat:@"c%d", FlowList(spec, @"curve").count > 0];
    for (NSDictionary *chip in FlowList(spec, @"chips")) [structure appendFormat:@"p%@%@,", FlowText(chip, @"id"), FlowText(chip, @"label")];
    for (NSArray *group in FlowList(spec, @"groups")) {
        [structure appendString:@"|"];
        for (NSDictionary *row in group) [structure appendFormat:@"%@:%@,", FlowText(row, @"id"), FlowText(row, @"type")];
    }
    return structure;
}

- (void)apply:(NSDictionary *)spec {
    _spec = [spec copy];
    if (!self.isViewLoaded) return;
    _titleLabel.text = FlowText(spec, @"title");
    _subtitleLabel.text = FlowText(spec, @"subtitle");
    _subtitleLabel.hidden = _subtitleLabel.text.length == 0;
    NSDictionary *leading = [spec[@"leading"] isKindOfClass:NSDictionary.class] ? spec[@"leading"] : nil;
    _leading.alpha = leading ? 1 : 0;
    _leading.accessibilityLabel = FlowText(leading, @"label");
    UIButtonConfiguration *configuration = _leading.configuration;
    configuration.image = FlowSymbol(FlowText(leading, @"symbol"), 16, UIImageSymbolWeightSemibold);
    _leading.configuration = configuration;

    NSString *structure = [self structureOf:spec];
    BOOL changed = ![structure isEqualToString:_structure];
    if (changed) {
        _structure = structure;
        void (^rebuild)(void) = ^{ [self rebuild]; };
        if (self.view.window) {
            [UIView transitionWithView:_content duration:0.2 options:UIViewAnimationOptionTransitionCrossDissolve animations:rebuild completion:nil];
        } else {
            rebuild();
        }
    }
    _curve.points = FlowList(spec, @"curve");
    [self applyChips];
    for (NSArray *group in FlowList(spec, @"groups")) {
        for (NSDictionary *row in group) [_rows[FlowText(row, @"id") ?: @""] apply:row];
    }
    if (changed && self.view.window) {
        if (@available(iOS 16.0, *)) {
            [self.sheetPresentationController animateChanges:^{ [self.sheetPresentationController invalidateDetents]; }];
        }
    }
}

- (void)rebuild {
    for (UIView *view in _content.arrangedSubviews) [view removeFromSuperview];
    [_rows removeAllObjects];
    _curve = nil;
    _chips = nil;
    _chipScroll = nil;
    NSArray *tiles = FlowList(_spec, @"tiles");
    if (tiles.count > 0) [_content addArrangedSubview:[self makeTiles:tiles]];
    if (FlowList(_spec, @"curve").count > 0) {
        _curve = [FlowCurveView new];
        [_curve.heightAnchor constraintEqualToConstant:112].active = YES;
        [_content addArrangedSubview:_curve];
    }
    if (FlowList(_spec, @"chips").count > 0) [_content addArrangedSubview:[self makeChips]];
    for (NSArray *group in FlowList(_spec, @"groups")) {
        if (group.count > 0) [_content addArrangedSubview:[self makeGroup:group]];
    }
}

- (UIView *)makeTiles:(NSArray<NSDictionary *> *)tiles {
    UIStackView *row = [UIStackView new];
    row.distribution = UIStackViewDistributionFillEqually;
    for (NSUInteger i = 0; i < tiles.count; i++) {
        UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem];
        UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(NO);
        configuration.image = FlowSymbol(FlowText(tiles[i], @"symbol"), 19, UIImageSymbolWeightMedium);
        button.configuration = configuration;
        button.tag = (NSInteger)i;
        button.accessibilityLabel = FlowText(tiles[i], @"label");
        [button addTarget:self action:@selector(tileTapped:) forControlEvents:UIControlEventTouchUpInside];
        [NSLayoutConstraint activateConstraints:@[
            [button.widthAnchor constraintEqualToConstant:54],
            [button.heightAnchor constraintEqualToConstant:54],
        ]];
        UILabel *label = [UILabel new];
        label.text = FlowText(tiles[i], @"label");
        label.font = [UIFont systemFontOfSize:12 weight:UIFontWeightMedium];
        label.textColor = FlowDimColor();
        label.adjustsFontSizeToFitWidth = YES;
        label.minimumScaleFactor = 0.75;
        label.isAccessibilityElement = NO;
        UIStackView *tile = [[UIStackView alloc] initWithArrangedSubviews:@[ button, label ]];
        tile.axis = UILayoutConstraintAxisVertical;
        tile.alignment = UIStackViewAlignmentCenter;
        tile.spacing = 6;
        [row addArrangedSubview:tile];
    }
    return row;
}

- (UIView *)makeChips {
    _chips = [UIStackView new];
    _chips.spacing = 8;
    _chips.translatesAutoresizingMaskIntoConstraints = NO;
    for (NSUInteger i = 0; i < FlowList(_spec, @"chips").count; i++) {
        UIButton *chip = [UIButton buttonWithType:UIButtonTypeSystem];
        chip.tag = (NSInteger)i;
        [chip addTarget:self action:@selector(chipTapped:) forControlEvents:UIControlEventTouchUpInside];
        [chip.heightAnchor constraintEqualToConstant:36].active = YES;
        [_chips addArrangedSubview:chip];
    }
    _chipScroll = [UIScrollView new];
    _chipScroll.showsHorizontalScrollIndicator = NO;
    _chipScroll.clipsToBounds = NO;
    [_chipScroll addSubview:_chips];
    [NSLayoutConstraint activateConstraints:@[
        [_chips.topAnchor constraintEqualToAnchor:_chipScroll.contentLayoutGuide.topAnchor],
        [_chips.bottomAnchor constraintEqualToAnchor:_chipScroll.contentLayoutGuide.bottomAnchor],
        [_chips.leadingAnchor constraintEqualToAnchor:_chipScroll.contentLayoutGuide.leadingAnchor],
        [_chips.trailingAnchor constraintEqualToAnchor:_chipScroll.contentLayoutGuide.trailingAnchor],
        [_chipScroll.heightAnchor constraintEqualToAnchor:_chips.heightAnchor],
    ]];
    return _chipScroll;
}

- (void)applyChips {
    NSArray<NSDictionary *> *specs = FlowList(_spec, @"chips");
    for (UIButton *chip in _chips.arrangedSubviews) {
        NSDictionary *spec = specs[(NSUInteger)chip.tag];
        BOOL selected = FlowFlag(spec, @"selected");
        if (chip.configuration && chip.selected == selected) continue;
        UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(selected);
        configuration.contentInsets = NSDirectionalEdgeInsetsMake(0, 15, 0, 15);
        configuration.attributedTitle = FlowButtonTitle(FlowText(spec, @"label") ?: @"", 15, UIFontWeightMedium);
        chip.selected = selected;
        chip.configuration = configuration;
        if (selected) {
            dispatch_async(dispatch_get_main_queue(), ^{
              [self->_chipScroll scrollRectToVisible:CGRectInset(chip.frame, -40, 0) animated:self.view.window != nil];
            });
        }
    }
}

- (UIView *)makeGroup:(NSArray<NSDictionary *> *)group {
    UIStackView *stack = [UIStackView new];
    stack.axis = UILayoutConstraintAxisVertical;
    stack.backgroundColor = [UIColor.labelColor colorWithAlphaComponent:0.08];
    stack.layer.cornerRadius = kRowHeight / 2;
    stack.layer.cornerCurve = kCACornerCurveContinuous;
    for (NSUInteger i = 0; i < group.count; i++) {
        FlowSheetRow *row = [[FlowSheetRow alloc] initWithSpec:group[i] first:i == 0];
        _rows[FlowText(group[i], @"id") ?: @""] = row;
        [stack addArrangedSubview:row];
    }
    return stack;
}

/// The height that shows everything, so the large size never ends in empty space.
- (CGFloat)fullHeight {
    [self.view layoutIfNeeded];
    CGFloat width = self.view.bounds.size.width - 2 * kSheetMargin;
    CGSize fitted = [_content systemLayoutSizeFittingSize:CGSizeMake(width, 0)
                            withHorizontalFittingPriority:UILayoutPriorityRequired
                                  verticalFittingPriority:UILayoutPriorityFittingSizeLevel];
    return CGRectGetMaxY(_header.frame) + 2 + 12 + fitted.height + 12;
}

- (void)tap:(NSString *)identifier { FlowEmit(@{@"type" : @"tap", @"id" : identifier ?: @""}); }
- (void)leadingTapped { [self tap:FlowText(_spec[@"leading"], @"id")]; }
- (void)closeTapped { flow_player_glass_dismiss_sheet(); }
- (void)tileTapped:(UIButton *)sender { [self tap:FlowText(FlowList(_spec, @"tiles")[(NSUInteger)sender.tag], @"id")]; }
- (void)chipTapped:(UIButton *)sender { [self tap:FlowText(FlowList(_spec, @"chips")[(NSUInteger)sender.tag], @"id")]; }

- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
    gSheet = nil;
    FlowEmit(@{@"type" : @"sheetDismissed"});
}
@end

void flow_player_glass_apply_sheet(UIViewController *root, const char *json) {
    NSDictionary *spec = FlowParse(json);
    if (!spec || !root) return;
    if (gSheet) {
        [gSheet apply:spec];
        return;
    }
    UIViewController *presenter = root;
    while (presenter.presentedViewController) presenter = presenter.presentedViewController;
    FlowGlassSheet *sheet = [FlowGlassSheet new];
    sheet.spec = spec;
    sheet.overrideUserInterfaceStyle = FlowFlag(spec, @"dark") ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight;
    sheet.modalPresentationStyle = UIModalPresentationPageSheet;
    UISheetPresentationController *presentation = sheet.sheetPresentationController;
    presentation.delegate = sheet;
    presentation.prefersGrabberVisible = YES;
    presentation.prefersScrollingExpandsWhenScrolledToEdge = YES;
    if (@available(iOS 16.0, *)) {
        __weak FlowGlassSheet *weakSheet = sheet;
        CGFloat half = FlowNumber(spec, @"height");
        NSString *halfId = @"half", *fullId = @"full";
        presentation.detents = @[
            [UISheetPresentationControllerDetent customDetentWithIdentifier:halfId
                                                                   resolver:^CGFloat(id<UISheetPresentationControllerDetentResolutionContext> context) {
                                                                     return MIN(half, context.maximumDetentValue);
                                                                   }],
            [UISheetPresentationControllerDetent customDetentWithIdentifier:fullId
                                                                   resolver:^CGFloat(id<UISheetPresentationControllerDetentResolutionContext> context) {
                                                                     return MIN(weakSheet.fullHeight, context.maximumDetentValue - 8);
                                                                   }],
        ];
        // The player stays bright behind the sheet, so a change to the lyrics shows at once.
        presentation.largestUndimmedDetentIdentifier = fullId;
    } else {
        presentation.detents = @[ UISheetPresentationControllerDetent.mediumDetent, UISheetPresentationControllerDetent.largeDetent ];
        presentation.largestUndimmedDetentIdentifier = UISheetPresentationControllerDetentIdentifierLarge;
    }
    if (@available(iOS 26.1, *)) {
        // The system's own sheet glass turns milky over a dark player, and a glass `backgroundEffect`
        // loses its blur once the sheet is up. So the system draws none and the sheet brings its glass.
        for (UISheetPresentationControllerDetent *detent in presentation.detents) {
            detent.backgroundEffect = [UIColorEffect effectWithColor:UIColor.clearColor];
        }
        [sheet addGlass];
    } else if (@available(iOS 26.0, *)) {
        // The system's glass has to do.
    } else {
        sheet.view.backgroundColor = UIColor.secondarySystemBackgroundColor;
    }
    gSheet = sheet;
    [presenter presentViewController:sheet animated:YES completion:nil];
}

void flow_player_glass_dismiss_sheet(void) {
    FlowGlassSheet *sheet = gSheet;
    if (!sheet) return;
    gSheet = nil;
    [sheet dismissViewControllerAnimated:YES completion:^{ FlowEmit(@{@"type" : @"sheetDismissed"}); }];
}

#pragma mark - Logo

/// LOGO_SHAPE_PATH and LOGO_GLYPH_PATH from src/lib/brand/logo.ts, in their 24-unit box.
UIImage *flow_brand_logo(double red, double green, double blue, double height) {
    static const CGFloat left = 1.96, top = 4.77, width = 20.08, tall = 15.22;
    CGFloat scale = height / tall;
    UIBezierPath *shape = [UIBezierPath bezierPath];
    [shape moveToPoint:CGPointMake(21.58, 7.16)];
    const CGFloat curves[][6] = {
        {21.33, 6.22, 20.59, 5.48, 19.65, 5.23}, {17.96, 4.77, 12, 4.77, 12, 4.77},      {12, 4.77, 6.04, 4.77, 4.35, 5.23},
        {3.41, 5.48, 2.67, 6.22, 2.42, 7.16},    {1.96, 8.85, 1.96, 12.38, 1.96, 12.38}, {1.96, 12.38, 1.96, 15.91, 2.42, 17.6},
        {2.67, 18.54, 3.41, 19.28, 4.35, 19.53}, {6.04, 19.99, 12, 19.99, 12, 19.99},    {12, 19.99, 17.96, 19.99, 19.65, 19.53},
        {20.59, 19.28, 21.33, 18.54, 21.58, 17.6}, {22.04, 15.91, 22.04, 12.38, 22.04, 12.38}, {22.04, 12.38, 22.04, 8.85, 21.58, 7.16},
    };
    for (size_t i = 0; i < sizeof(curves) / sizeof(curves[0]); i++) {
        const CGFloat *c = curves[i];
        [shape addCurveToPoint:CGPointMake(c[4], c[5]) controlPoint1:CGPointMake(c[0], c[1]) controlPoint2:CGPointMake(c[2], c[3])];
    }
    [shape closePath];
    UIBezierPath *glyph = [UIBezierPath bezierPath];
    const CGFloat corners[][2] = {{10, 7}, {18, 7}, {17.2, 9.5}, {12.8, 9.5}, {12.2, 11.5}, {16, 11.5}, {15.2, 14}, {11.5, 14}, {10.5, 17}, {7.5, 17}};
    for (size_t i = 0; i < sizeof(corners) / sizeof(corners[0]); i++) {
        CGPoint point = CGPointMake(corners[i][0], corners[i][1]);
        i == 0 ? [glyph moveToPoint:point] : [glyph addLineToPoint:point];
    }
    [glyph closePath];

    // A pale accent (such as a monochrome theme's) takes a dark F, as the web logo does.
    BOOL pale = 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.6;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(width * scale, height)];
    UIImage *image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
      CGContextScaleCTM(context.CGContext, scale, scale);
      CGContextTranslateCTM(context.CGContext, -left, -top);
      [[UIColor colorWithRed:red green:green blue:blue alpha:1] setFill];
      [shape fill];
      [(pale ? UIColor.blackColor : UIColor.whiteColor) setFill];
      [glyph fill];
    }];
    return [image imageWithRenderingMode:UIImageRenderingModeAlwaysOriginal];
}

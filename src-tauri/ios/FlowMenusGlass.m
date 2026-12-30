#import "FlowMenusGlass.h"
#import "FlowDevice.h"
#import "FlowGlassShared.h"

#pragma mark - Menu

/// An invisible button whose menu is opened from code; it removes itself with the menu.
@interface FlowMenuAnchor : UIButton
@end

@implementation FlowMenuAnchor
- (void)contextMenuInteraction:(UIContextMenuInteraction *)interaction
       willEndForConfiguration:(UIContextMenuConfiguration *)configuration
                      animator:(id<UIContextMenuInteractionAnimating>)animator {
    [super contextMenuInteraction:interaction willEndForConfiguration:configuration animator:animator];
    FlowEmit(@{@"type" : @"menuClosed"});
    if (animator) {
        [animator addCompletion:^{ [self removeFromSuperview]; }];
    } else {
        [self removeFromSuperview];
    }
}
@end

BOOL flow_menus_show(UIViewController *root, const char *json) {
    NSDictionary *spec = FlowParse(json);
    if (!spec || !root.view) return NO;
    if (@available(iOS 17.4, *)) {
        FlowMenuAnchor *anchor = [FlowMenuAnchor buttonWithType:UIButtonTypeCustom];
        anchor.frame = CGRectMake(FlowNumber(spec, @"x"), FlowNumber(spec, @"y"), FlowNumber(spec, @"w"), FlowNumber(spec, @"h"));
        anchor.overrideUserInterfaceStyle = FlowFlag(spec, @"dark") ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight;
        anchor.isAccessibilityElement = NO;
        anchor.menu = [UIMenu menuWithTitle:FlowText(spec, @"title") ?: @"" children:FlowMenu(FlowList(spec, @"sections")).children];
        anchor.showsMenuAsPrimaryAction = YES;
        anchor.preferredMenuElementOrder = UIContextMenuConfigurationElementOrderFixed;
        [root.view addSubview:anchor];
        [root.view layoutIfNeeded];
        [anchor performPrimaryAction];
        return YES;
    }
    return NO;
}

#pragma mark - Pictures

static NSCache<NSString *, UIImage *> *FlowPictures(void) {
    static NSCache *cache;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ cache = [NSCache new]; cache.countLimit = 200; });
    return cache;
}

/// Loads a picture once; `done` runs on the main thread, right away when it is already here.
static void FlowLoadPicture(NSString *address, void (^done)(UIImage *)) {
    UIImage *held = [FlowPictures() objectForKey:address];
    if (held) {
        done(held);
        return;
    }
    NSURL *url = [NSURL URLWithString:address];
    if (!url) return;
    [[NSURLSession.sharedSession dataTaskWithURL:url
                               completionHandler:^(NSData *data, NSURLResponse *_, NSError *__) {
                                 UIImage *image = [[UIImage imageWithData:data] imageByPreparingForDisplay];
                                 if (!image) return;
                                 [FlowPictures() setObject:image forKey:address];
                                 dispatch_async(dispatch_get_main_queue(), ^{ done(image); });
                               }] resume];
}

#pragma mark - List row

/// Quieter than a title, yet readable on glass, where the system's secondary label is too faint.
static UIColor *FlowQuietColor(void) { return [UIColor.labelColor colorWithAlphaComponent:0.74]; }

@interface FlowListCell : UITableViewCell
- (void)apply:(NSDictionary *)spec;
@end

@implementation FlowListCell {
    UIImageView *_picture;
    UILabel *_title;
    UILabel *_subtitle;
    UIImageView *_mark;
    UIView *_dot;
    NSLayoutConstraint *_pictureWidth;
    NSLayoutConstraint *_pictureHeight;
    NSString *_address;
}

- (instancetype)initWithStyle:(UITableViewCellStyle)style reuseIdentifier:(NSString *)identifier {
    if (!(self = [super initWithStyle:style reuseIdentifier:identifier])) return nil;
    _picture = [UIImageView new];
    _picture.clipsToBounds = YES;
    _picture.layer.cornerRadius = 11;
    _picture.layer.cornerCurve = kCACornerCurveContinuous;
    _picture.backgroundColor = UIColor.quaternarySystemFillColor;
    _picture.tintColor = UIColor.secondaryLabelColor;
    _pictureWidth = [_picture.widthAnchor constraintEqualToConstant:86];
    _pictureHeight = [_picture.heightAnchor constraintEqualToConstant:48];
    _title = [UILabel new];
    _title.font = [UIFont systemFontOfSize:15 weight:UIFontWeightMedium];
    _title.numberOfLines = 2;
    _subtitle = [UILabel new];
    _subtitle.font = [UIFont systemFontOfSize:13];
    _subtitle.textColor = FlowQuietColor();
    UIStackView *texts = [[UIStackView alloc] initWithArrangedSubviews:@[ _title, _subtitle ]];
    texts.axis = UILayoutConstraintAxisVertical;
    texts.spacing = 2;
    [texts setContentHuggingPriority:UILayoutPriorityDefaultLow forAxis:UILayoutConstraintAxisHorizontal];
    _mark = [UIImageView new];
    [_mark setContentHuggingPriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    [_mark setContentCompressionResistancePriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    _dot = [UIView new];
    _dot.backgroundColor = UIColor.systemRedColor;
    _dot.layer.cornerRadius = 4.5;
    UIStackView *row = [[UIStackView alloc] initWithArrangedSubviews:@[ _picture, texts, _mark, _dot ]];
    row.alignment = UIStackViewAlignmentCenter;
    row.spacing = 12;
    row.translatesAutoresizingMaskIntoConstraints = NO;
    [self.contentView addSubview:row];
    NSLayoutConstraint *bottom = [row.bottomAnchor constraintEqualToAnchor:self.contentView.bottomAnchor constant:-9];
    bottom.priority = UILayoutPriorityRequired - 1;
    [NSLayoutConstraint activateConstraints:@[
        _pictureWidth,
        _pictureHeight,
        [_dot.widthAnchor constraintEqualToConstant:9],
        [_dot.heightAnchor constraintEqualToConstant:9],
        [row.topAnchor constraintEqualToAnchor:self.contentView.topAnchor constant:9],
        bottom,
        [row.leadingAnchor constraintEqualToAnchor:self.contentView.leadingAnchor constant:10],
        [row.trailingAnchor constraintEqualToAnchor:self.contentView.trailingAnchor constant:-16],
    ]];
    return self;
}

- (void)updateConfigurationUsingState:(UICellConfigurationState *)state {
    UIBackgroundConfiguration *background = [UIBackgroundConfiguration listGroupedCellConfiguration];
    background.backgroundColor = [UIColor.labelColor colorWithAlphaComponent:state.highlighted ? 0.16 : 0.08];
    self.backgroundConfiguration = background;
}

- (void)apply:(NSDictionary *)spec {
    _title.text = FlowText(spec, @"title");
    _subtitle.text = FlowText(spec, @"subtitle");
    _subtitle.hidden = _subtitle.text.length == 0;
    BOOL square = [FlowText(spec, @"shape") isEqualToString:@"square"];
    _pictureWidth.constant = square ? 48 : 86;

    NSString *mark = FlowText(spec, @"mark");
    _dot.hidden = ![mark isEqualToString:@"unread"];
    BOOL on = [mark isEqualToString:@"on"];
    _mark.hidden = !on && ![mark isEqualToString:@"off"];
    if (!_mark.hidden) {
        _mark.image = FlowSymbol(on ? @"checkmark.circle.fill" : @"circle", 24, on ? UIImageSymbolWeightRegular : UIImageSymbolWeightLight);
        _mark.tintColor = on ? UIColor.labelColor : UIColor.tertiaryLabelColor;
    }
    self.accessibilityTraits = on ? UIAccessibilityTraitButton | UIAccessibilityTraitSelected : UIAccessibilityTraitButton;

    NSString *address = FlowText(spec, @"image");
    if (address && [address isEqualToString:_address] && _picture.contentMode == UIViewContentModeScaleAspectFill) return;
    _address = address;
    _picture.contentMode = UIViewContentModeCenter;
    _picture.image = FlowSymbol(FlowText(spec, @"symbol"), 19, UIImageSymbolWeightRegular);
    if (!address) return;
    __weak FlowListCell *cell = self;
    FlowLoadPicture(address, ^(UIImage *image) {
      FlowListCell *row = cell;
      if (!row || ![row->_address isEqualToString:address]) return;
      row->_picture.contentMode = UIViewContentModeScaleAspectFill;
      row->_picture.image = image;
    });
}
@end

#pragma mark - List sheet

static const CGFloat kListMargin = 16;
/// How much of the surface colour the glass carries, so that text stays readable over bright pictures.
static const CGFloat kGlassTint = 0.42;
static const CGFloat kListFade = 26;


@interface FlowListSheet : UIViewController <UISheetPresentationControllerDelegate, UITableViewDelegate>
@property(nonatomic, copy) NSDictionary *spec;
- (void)apply:(NSDictionary *)spec;
@end

static FlowListSheet *gList;
/// The page's number for the list that was closed last: a late update must not open it again.
static double gClosedSession = -1;
/// Queued replacement sheet when another sheet opens while the previous one is still dismissing.
static NSDictionary *gPendingListSpec;
static __weak UIViewController *gPendingListRoot;

static void FlowPresentListSheet(UIViewController *root, NSDictionary *spec);

static void FlowListClosed(FlowListSheet *sheet) {
    if (gList != sheet) return;
    double closedSession = FlowNumber(sheet.spec, @"session");
    gClosedSession = closedSession;
    gList = nil;
    FlowEmit(@{@"type" : @"listDismissed", @"session" : @(closedSession)});
    NSDictionary *pendingSpec = gPendingListSpec;
    UIViewController *pendingRoot = gPendingListRoot;
    gPendingListSpec = nil;
    gPendingListRoot = nil;
    if (pendingSpec && pendingRoot) {
        dispatch_async(dispatch_get_main_queue(), ^{
          if (!gList && FlowNumber(pendingSpec, @"session") != gClosedSession) {
              FlowPresentListSheet(pendingRoot, pendingSpec);
          }
        });
    }
}

@implementation FlowListSheet {
    UILabel *_titleLabel;
    UILabel *_subtitleLabel;
    UIButton *_leading;
    UIButton *_close;
    UITableView *_table;
    UIView *_list;
    CAGradientLayer *_listFade;
    UITableViewDiffableDataSource<NSString *, NSString *> *_source;
    NSMutableDictionary<NSString *, NSDictionary *> *_rows;
    NSArray<NSString *> *_headings;
    UIButton *_footer;
    UIStackView *_empty;
    UILabel *_emptyTitle;
    UILabel *_emptyBody;
    UIView *_notice;
    UILabel *_noticeLabel;
    UIButton *_noticeButton;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.clearColor;
    _rows = [NSMutableDictionary dictionary];
    [self buildTable];
    [self buildHeader];
    [self buildFooter];
    [self buildNotice];
    [self apply:_spec];
}

#pragma mark Parts

- (UILabel *)label:(CGFloat)size weight:(UIFontWeight)weight color:(UIColor *)color {
    UILabel *label = [UILabel new];
    label.font = [UIFont systemFontOfSize:size weight:weight];
    label.textColor = color;
    label.textAlignment = NSTextAlignmentCenter;
    return label;
}

- (void)buildHeader {
    _titleLabel = [self label:17 weight:UIFontWeightSemibold color:UIColor.labelColor];
    _titleLabel.accessibilityTraits = UIAccessibilityTraitHeader;
    _subtitleLabel = [self label:13 weight:UIFontWeightRegular color:FlowQuietColor()];
    UIStackView *titles = [[UIStackView alloc] initWithArrangedSubviews:@[ _titleLabel, _subtitleLabel ]];
    titles.axis = UILayoutConstraintAxisVertical;
    titles.spacing = 1;
    titles.translatesAutoresizingMaskIntoConstraints = NO;

    _leading = [UIButton buttonWithType:UIButtonTypeSystem];
    [_leading addTarget:self action:@selector(leadingTapped) forControlEvents:UIControlEventTouchUpInside];
    _close = [UIButton buttonWithType:UIButtonTypeSystem];
    UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(NO);
    configuration.image = FlowSymbol(@"xmark", 16, UIImageSymbolWeightSemibold);
    _close.configuration = configuration;
    [_close addTarget:self action:@selector(closeTapped) forControlEvents:UIControlEventTouchUpInside];

    UIView *view = self.view;
    for (UIView *part in @[ titles, _leading, _close ]) {
        part.translatesAutoresizingMaskIntoConstraints = NO;
        [view addSubview:part];
    }
    NSLayoutConstraint *room = [titles.widthAnchor constraintEqualToAnchor:view.widthAnchor];
    room.priority = UILayoutPriorityDefaultLow;
    [NSLayoutConstraint activateConstraints:@[
        [_close.topAnchor constraintEqualToAnchor:view.topAnchor constant:18],
        [_close.trailingAnchor constraintEqualToAnchor:view.trailingAnchor constant:-kListMargin],
        [_close.widthAnchor constraintEqualToConstant:44],
        [_close.heightAnchor constraintEqualToConstant:44],
        [_leading.leadingAnchor constraintEqualToAnchor:view.leadingAnchor constant:kListMargin],
        [_leading.centerYAnchor constraintEqualToAnchor:_close.centerYAnchor],
        [_leading.heightAnchor constraintEqualToConstant:40],
        [titles.centerYAnchor constraintEqualToAnchor:_close.centerYAnchor],
        [titles.centerXAnchor constraintEqualToAnchor:view.centerXAnchor],
        [titles.leadingAnchor constraintGreaterThanOrEqualToAnchor:_leading.trailingAnchor constant:10],
        [titles.trailingAnchor constraintLessThanOrEqualToAnchor:_close.leadingAnchor constant:-10],
        room,
        [_list.topAnchor constraintEqualToAnchor:_close.bottomAnchor constant:8],
    ]];
}

- (void)buildTable {
    _table = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStyleInsetGrouped];
    _table.backgroundColor = UIColor.clearColor;
    _table.delegate = self;
    _table.showsVerticalScrollIndicator = NO;
    _table.rowHeight = UITableViewAutomaticDimension;
    _table.estimatedRowHeight = 68;
    _table.sectionHeaderTopPadding = 4;
    _table.separatorInset = UIEdgeInsetsMake(0, 10, 0, 16);
    _table.directionalLayoutMargins = NSDirectionalEdgeInsetsMake(0, kListMargin, 0, kListMargin);
    _table.translatesAutoresizingMaskIntoConstraints = NO;
    [_table registerClass:FlowListCell.class forCellReuseIdentifier:@"row"];
    __weak FlowListSheet *sheet = self;
    _source = [[UITableViewDiffableDataSource alloc]
        initWithTableView:_table
             cellProvider:^UITableViewCell *(UITableView *table, NSIndexPath *path, NSString *identifier) {
               FlowListCell *cell = [table dequeueReusableCellWithIdentifier:@"row" forIndexPath:path];
               FlowListSheet *owner = sheet;
               if (owner) [cell apply:owner->_rows[identifier] ?: @{}];
               return cell;
             }];
    _source.defaultRowAnimation = UITableViewRowAnimationFade;
    _list = [UIView new];
    _list.translatesAutoresizingMaskIntoConstraints = NO;
    [_list addSubview:_table];
    [self.view addSubview:_list];

    _emptyTitle = [self label:17 weight:UIFontWeightSemibold color:UIColor.labelColor];
    _emptyBody = [self label:15 weight:UIFontWeightRegular color:FlowQuietColor()];
    _emptyBody.numberOfLines = 0;
    _empty = [[UIStackView alloc] initWithArrangedSubviews:@[ _emptyTitle, _emptyBody ]];
    _empty.axis = UILayoutConstraintAxisVertical;
    _empty.spacing = 6;
    _empty.hidden = YES;
    _empty.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:_empty];
    [NSLayoutConstraint activateConstraints:@[
        [_table.topAnchor constraintEqualToAnchor:_list.topAnchor],
        [_table.bottomAnchor constraintEqualToAnchor:_list.bottomAnchor],
        [_table.leadingAnchor constraintEqualToAnchor:_list.leadingAnchor],
        [_table.trailingAnchor constraintEqualToAnchor:_list.trailingAnchor],
        [_list.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [_list.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [_empty.topAnchor constraintEqualToAnchor:_list.topAnchor constant:72],
        [_empty.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:44],
        [_empty.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-44],
    ]];
}

- (void)buildFooter {
    NSDictionary *spec = [_spec[@"footer"] isKindOfClass:NSDictionary.class] ? _spec[@"footer"] : nil;
    if (!spec) {
        [_list.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor].active = YES;
        return;
    }
    UIButtonConfiguration *configuration = [UIButtonConfiguration filledButtonConfiguration];
    configuration.cornerStyle = UIButtonConfigurationCornerStyleCapsule;
    // Fixed colours: over glass, the system's own turn see-through and the name would vanish.
    BOOL dark = FlowFlag(_spec, @"dark");
    configuration.baseBackgroundColor = [UIColor colorWithWhite:dark ? 0.96 : 0.1 alpha:1];
    configuration.baseForegroundColor = [UIColor colorWithWhite:dark ? 0.08 : 1 alpha:1];
    configuration.image = FlowSymbol(FlowText(spec, @"symbol"), 17, UIImageSymbolWeightSemibold);
    configuration.imagePadding = 8;
    configuration.attributedTitle = FlowButtonTitle(FlowText(spec, @"label") ?: @"", 17, UIFontWeightSemibold);
    _footer = [UIButton buttonWithType:UIButtonTypeSystem];
    _footer.configuration = configuration;
    _footer.translatesAutoresizingMaskIntoConstraints = NO;
    [_footer addTarget:self action:@selector(footerTapped) forControlEvents:UIControlEventTouchUpInside];
    [self.view addSubview:_footer];
    [NSLayoutConstraint activateConstraints:@[
        [_footer.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor constant:kListMargin],
        [_footer.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor constant:-kListMargin],
        [_footer.heightAnchor constraintEqualToConstant:54],
        [_footer.bottomAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.bottomAnchor constant:-6],
        [_list.bottomAnchor constraintEqualToAnchor:_footer.topAnchor constant:-4],
    ]];
    // The list runs out above the button instead of ending in a hard edge.
    _listFade = [CAGradientLayer layer];
    _listFade.colors = @[ (id)UIColor.blackColor.CGColor, (id)UIColor.clearColor.CGColor ];
    _list.layer.mask = _listFade;
    _table.contentInset = UIEdgeInsetsMake(0, 0, kListFade, 0);
}

/// A short message over the list, such as "Notification removed" with its Undo.
- (void)buildNotice {
    UIVisualEffect *effect;
    if (@available(iOS 26.0, *)) {
        UIGlassEffect *glass = [UIGlassEffect effectWithStyle:UIGlassEffectStyleRegular];
        // Dense enough to be read over the row it covers.
        glass.tintColor = [self surfaceWithAlpha:0.8];
        effect = glass;
    } else {
        effect = [UIBlurEffect effectWithStyle:UIBlurEffectStyleSystemMaterial];
    }
    UIVisualEffectView *glass = [[UIVisualEffectView alloc] initWithEffect:effect];
    if (@available(iOS 26.0, *)) {
        glass.cornerConfiguration = [UICornerConfiguration capsuleConfiguration];
    } else {
        glass.layer.cornerRadius = 24;
        glass.clipsToBounds = YES;
    }
    _noticeLabel = [self label:15 weight:UIFontWeightMedium color:UIColor.labelColor];
    _noticeButton = [UIButton buttonWithType:UIButtonTypeSystem];
    [_noticeButton addTarget:self action:@selector(noticeTapped) forControlEvents:UIControlEventTouchUpInside];
    [_noticeButton setContentCompressionResistancePriority:UILayoutPriorityRequired forAxis:UILayoutConstraintAxisHorizontal];
    UIStackView *row = [[UIStackView alloc] initWithArrangedSubviews:@[ _noticeLabel, _noticeButton ]];
    row.alignment = UIStackViewAlignmentCenter;
    row.spacing = 14;
    row.translatesAutoresizingMaskIntoConstraints = NO;
    [glass.contentView addSubview:row];
    glass.translatesAutoresizingMaskIntoConstraints = NO;
    glass.alpha = 0;
    glass.hidden = YES;
    _notice = glass;
    [self.view addSubview:glass];
    NSLayoutYAxisAnchor *floor = _footer ? _footer.topAnchor : self.view.safeAreaLayoutGuide.bottomAnchor;
    [NSLayoutConstraint activateConstraints:@[
        [row.leadingAnchor constraintEqualToAnchor:glass.contentView.leadingAnchor constant:20],
        [row.trailingAnchor constraintEqualToAnchor:glass.contentView.trailingAnchor constant:-20],
        [row.topAnchor constraintEqualToAnchor:glass.contentView.topAnchor],
        [row.bottomAnchor constraintEqualToAnchor:glass.contentView.bottomAnchor],
        [glass.heightAnchor constraintEqualToConstant:48],
        [glass.centerXAnchor constraintEqualToAnchor:self.view.centerXAnchor],
        [glass.widthAnchor constraintLessThanOrEqualToAnchor:self.view.widthAnchor constant:-2 * kListMargin],
        [glass.bottomAnchor constraintEqualToAnchor:floor constant:-12],
    ]];
}

#pragma mark Values

- (void)apply:(NSDictionary *)spec {
    _spec = [spec copy];
    if (!self.isViewLoaded) return;
    _titleLabel.text = FlowText(spec, @"title");
    _subtitleLabel.text = FlowText(spec, @"subtitle");
    _subtitleLabel.hidden = _subtitleLabel.text.length == 0;
    _close.accessibilityLabel = FlowText(spec, @"closeLabel");
    NSDictionary *leading = [spec[@"leading"] isKindOfClass:NSDictionary.class] ? spec[@"leading"] : nil;
    _leading.hidden = leading == nil;
    if (leading) {
        UIButtonConfiguration *configuration = FlowGlassButtonConfiguration(NO);
        configuration.contentInsets = NSDirectionalEdgeInsetsMake(0, 15, 0, 15);
        configuration.attributedTitle = FlowButtonTitle(FlowText(leading, @"label") ?: @"", 15, UIFontWeightSemibold);
        _leading.configuration = configuration;
    }
    [self applyRows];
    [self applyNotice];
    [self tintForHeight];
}

- (void)applyRows {
    NSDiffableDataSourceSnapshot<NSString *, NSString *> *snapshot = [NSDiffableDataSourceSnapshot new];
    NSMutableDictionary<NSString *, NSDictionary *> *rows = [NSMutableDictionary dictionary];
    NSMutableArray<NSString *> *headings = [NSMutableArray array];
    NSMutableArray<NSString *> *changed = [NSMutableArray array];
    for (NSDictionary *section in FlowList(_spec, @"sections")) {
        NSMutableArray<NSString *> *identifiers = [NSMutableArray array];
        for (NSDictionary *row in FlowList(section, @"rows")) {
            NSString *identifier = FlowText(row, @"id");
            if (!identifier || rows[identifier]) continue;
            rows[identifier] = row;
            [identifiers addObject:identifier];
            if (_rows[identifier] && ![_rows[identifier] isEqual:row]) [changed addObject:identifier];
        }
        if (identifiers.count == 0) continue;
        NSString *name = FlowText(section, @"id") ?: @"";
        [headings addObject:FlowText(section, @"title") ?: @""];
        [snapshot appendSectionsWithIdentifiers:@[ name ]];
        [snapshot appendItemsWithIdentifiers:identifiers intoSectionWithIdentifier:name];
    }
    _rows = rows;
    _headings = headings;
    [snapshot reconfigureItemsWithIdentifiers:changed];
    [_source applySnapshot:snapshot animatingDifferences:self.view.window != nil];

    NSDictionary *empty = rows.count == 0 && [_spec[@"empty"] isKindOfClass:NSDictionary.class] ? _spec[@"empty"] : nil;
    _emptyTitle.text = FlowText(empty, @"title");
    _emptyBody.text = FlowText(empty, @"body");
    _empty.hidden = empty == nil;
}

- (void)applyNotice {
    NSDictionary *notice = [_spec[@"notice"] isKindOfClass:NSDictionary.class] ? _spec[@"notice"] : nil;
    if (notice) {
        NSString *text = FlowText(notice, @"text");
        if (_notice.hidden || ![text isEqualToString:_noticeLabel.text]) {
            UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, text);
        }
        _noticeLabel.text = text;
        NSString *action = FlowText(notice, @"action");
        _noticeButton.hidden = action == nil;
        UIButtonConfiguration *configuration = [UIButtonConfiguration plainButtonConfiguration];
        configuration.contentInsets = NSDirectionalEdgeInsetsMake(10, 0, 10, 0);
        configuration.baseForegroundColor = UIColor.labelColor;
        configuration.attributedTitle = FlowButtonTitle(action ?: @"", 15, UIFontWeightBold);
        _noticeButton.configuration = configuration;
        _notice.hidden = NO;
    }
    BOOL shown = notice != nil;
    [UIView animateWithDuration:0.2
        delay:0
        options:UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction
        animations:^{ self->_notice.alpha = shown ? 1 : 0; }
        completion:^(BOOL finished) {
          if (finished && !shown) self->_notice.hidden = YES;
        }];
}

#pragma mark Glass to solid

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    [self tintForHeight];
    if (!_listFade) return;
    CGRect bounds = _list.bounds;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    _listFade.frame = bounds;
    _listFade.locations = @[ @(MAX(0, 1 - kListFade / MAX(1, bounds.size.height))), @1 ];
    [CATransaction commit];
}

- (UIColor *)surfaceWithAlpha:(CGFloat)alpha {
    NSArray<NSNumber *> *surface = FlowList(_spec, @"surface");
    if (surface.count < 3) return UIColor.clearColor;
    return [UIColor colorWithRed:surface[0].doubleValue / 255
                           green:surface[1].doubleValue / 255
                            blue:surface[2].doubleValue / 255
                           alpha:alpha];
}

/// Glass at the first size; pulled up, the app's own surface colour comes in with the finger.
- (void)tintForHeight {
    if (@available(iOS 26.0, *)) {
    } else {
        return; // No glass to leave: the sheet is solid from the start.
    }
    UIView *container = self.sheetPresentationController.containerView;
    if (!container) return;
    CGFloat half = FlowNumber(_spec, @"height") + container.safeAreaInsets.bottom;
    CGFloat full = container.bounds.size.height - container.safeAreaInsets.top - 20;
    CGFloat pulled = full > half ? (self.view.bounds.size.height - half) / (full - half) : 1;
    pulled = MAX(0, MIN(1, pulled));
    CGFloat eased = pulled * pulled * (3 - 2 * pulled);
    self.view.backgroundColor = [self surfaceWithAlpha:kGlassTint + (1 - kGlassTint) * eased];
}

#pragma mark Table

- (UIView *)tableView:(UITableView *)table viewForHeaderInSection:(NSInteger)section {
    NSString *heading = section < (NSInteger)_headings.count ? _headings[(NSUInteger)section] : @"";
    if (heading.length == 0) return nil;
    UITableViewHeaderFooterView *view = [UITableViewHeaderFooterView new];
    UIListContentConfiguration *content = [UIListContentConfiguration groupedHeaderConfiguration];
    content.text = heading;
    content.textProperties.font = [UIFont systemFontOfSize:14 weight:UIFontWeightSemibold];
    content.textProperties.color = FlowQuietColor();
    content.textProperties.transform = UIListContentTextTransformNone;
    view.contentConfiguration = content;
    return view;
}

- (CGFloat)tableView:(UITableView *)table heightForHeaderInSection:(NSInteger)section {
    BOOL named = section < (NSInteger)_headings.count && _headings[(NSUInteger)section].length > 0;
    return named ? 36 : 4;
}

- (CGFloat)tableView:(UITableView *)table heightForFooterInSection:(NSInteger)section { return 8; }
- (UIView *)tableView:(UITableView *)table viewForFooterInSection:(NSInteger)section { return [UIView new]; }

- (NSDictionary *)rowAt:(NSIndexPath *)path {
    NSString *identifier = [_source itemIdentifierForIndexPath:path];
    return identifier ? _rows[identifier] : nil;
}

- (void)tableView:(UITableView *)table didSelectRowAtIndexPath:(NSIndexPath *)path {
    [table deselectRowAtIndexPath:path animated:YES];
    NSString *identifier = FlowText([self rowAt:path], @"id");
    if (!identifier) return;
    flow_device_haptic(0);
    [self tap:[@"row:" stringByAppendingString:identifier]];
}

- (UISwipeActionsConfiguration *)tableView:(UITableView *)table trailingSwipeActionsConfigurationForRowAtIndexPath:(NSIndexPath *)path {
    NSDictionary *row = [self rowAt:path];
    NSMutableArray<UIContextualAction *> *actions = [NSMutableArray array];
    __weak FlowListSheet *sheet = self;
    for (NSDictionary *spec in FlowList(row, @"swipe")) {
        NSString *identifier = [NSString stringWithFormat:@"%@:%@", FlowText(spec, @"id"), FlowText(row, @"id")];
        UIContextualAction *action = [UIContextualAction contextualActionWithStyle:UIContextualActionStyleNormal
                                                                             title:nil
                                                                           handler:^(UIContextualAction *_, UIView *__, void (^done)(BOOL)) {
                                                                             [sheet tap:identifier];
                                                                             done(YES);
                                                                           }];
        action.image = FlowSymbol(FlowText(spec, @"symbol"), 18, UIImageSymbolWeightMedium);
        action.image.accessibilityLabel = FlowText(spec, @"label");
        action.accessibilityLabel = FlowText(spec, @"label");
        action.backgroundColor = [UIColor colorWithDynamicProvider:^UIColor *(UITraitCollection *traits) {
          return [UIColor colorWithWhite:traits.userInterfaceStyle == UIUserInterfaceStyleDark ? 0.36 : 0.55 alpha:1];
        }];
        [actions addObject:action];
    }
    return actions.count > 0 ? [UISwipeActionsConfiguration configurationWithActions:actions] : nil;
}

- (UIContextMenuConfiguration *)tableView:(UITableView *)table
contextMenuConfigurationForRowAtIndexPath:(NSIndexPath *)path
                                    point:(CGPoint)point {
    NSDictionary *row = [self rowAt:path];
    NSArray<NSDictionary *> *swipes = FlowList(row, @"swipe");
    if (swipes.count == 0) return nil;
    NSString *rowId = FlowText(row, @"id");
    if (!rowId.length) return nil;
    __weak FlowListSheet *sheet = self;
    return [UIContextMenuConfiguration
        configurationWithIdentifier:nil
                    previewProvider:nil
                     actionProvider:^UIMenu *(NSArray<UIMenuElement *> *_) {
                       NSMutableArray<UIAction *> *primary = [NSMutableArray array];
                       NSMutableArray<UIAction *> *destructive = [NSMutableArray array];
                       for (NSDictionary *spec in swipes.reverseObjectEnumerator) {
                           NSString *actionId = FlowText(spec, @"id");
                           NSString *label = FlowText(spec, @"label");
                           if (!actionId.length || !label.length) continue;
                           NSString *identifier = [NSString stringWithFormat:@"%@:%@", actionId, rowId];
                           UIImage *image = FlowSymbol(FlowText(spec, @"symbol"), 16, UIImageSymbolWeightRegular);
                           UIAction *action = [UIAction actionWithTitle:label
                                                                  image:image
                                                             identifier:nil
                                                                handler:^(__kindof UIAction *__) {
                                                                  [sheet tap:identifier];
                                                                }];
                           if ([actionId isEqualToString:@"dismiss"]) {
                               action.attributes = UIMenuElementAttributesDestructive;
                               [destructive addObject:action];
                           } else {
                               [primary addObject:action];
                           }
                       }
                       [primary addObjectsFromArray:destructive];
                       return [UIMenu menuWithTitle:@"" children:primary];
                     }];
}

#pragma mark Taps

- (void)tap:(NSString *)identifier { FlowEmit(@{@"type" : @"tap", @"id" : identifier ?: @""}); }
- (void)leadingTapped { [self tap:FlowText(_spec[@"leading"], @"id")]; }
- (void)noticeTapped { [self tap:@"notice"]; }
- (void)closeTapped { flow_list_sheet_dismiss(); }

/// The footer asks for a name first.
- (void)footerTapped {
    NSDictionary *footer = _spec[@"footer"];
    UIAlertController *prompt = [UIAlertController alertControllerWithTitle:FlowText(footer, @"label")
                                                                    message:nil
                                                             preferredStyle:UIAlertControllerStyleAlert];
    prompt.overrideUserInterfaceStyle = self.overrideUserInterfaceStyle;
    UIAlertAction *create = [UIAlertAction actionWithTitle:FlowText(footer, @"confirm")
                                                     style:UIAlertActionStyleDefault
                                                   handler:^(UIAlertAction *_) {
                                                     NSString *name = prompt.textFields.firstObject.text ?: @"";
                                                     FlowEmit(@{@"type" : @"tap", @"id" : FlowText(footer, @"id") ?: @"", @"value" : name});
                                                   }];
    create.enabled = NO;
    [prompt addTextFieldWithConfigurationHandler:^(UITextField *field) {
      field.placeholder = FlowText(footer, @"placeholder");
      field.autocapitalizationType = UITextAutocapitalizationTypeSentences;
      field.returnKeyType = UIReturnKeyDone;
      [field addAction:[UIAction actionWithHandler:^(UIAction *change) {
               NSString *text = ((UITextField *)change.sender).text;
               create.enabled = [text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet].length > 0;
             }]
          forControlEvents:UIControlEventEditingChanged];
    }];
    [prompt addAction:[UIAlertAction actionWithTitle:FlowText(_spec, @"cancel") style:UIAlertActionStyleCancel handler:nil]];
    [prompt addAction:create];
    prompt.preferredAction = create;
    [self presentViewController:prompt animated:YES completion:nil];
}

- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController { FlowListClosed(self); }
@end

static void FlowPresentListSheet(UIViewController *root, NSDictionary *spec) {
    UIViewController *presenter = root;
    while (presenter.presentedViewController && !presenter.presentedViewController.isBeingDismissed) {
        presenter = presenter.presentedViewController;
    }
    FlowListSheet *sheet = [FlowListSheet new];
    sheet.spec = spec;
    sheet.overrideUserInterfaceStyle = FlowFlag(spec, @"dark") ? UIUserInterfaceStyleDark : UIUserInterfaceStyleLight;
    sheet.modalPresentationStyle = UIModalPresentationPageSheet;
    UISheetPresentationController *presentation = sheet.sheetPresentationController;
    presentation.delegate = sheet;
    // The glass belongs to the presentation, which would follow the system's appearance, not the app's.
    if (@available(iOS 17.0, *)) presentation.traitOverrides.userInterfaceStyle = sheet.overrideUserInterfaceStyle;
    presentation.prefersGrabberVisible = YES;
    presentation.prefersScrollingExpandsWhenScrolledToEdge = YES;
    if (@available(iOS 16.0, *)) {
        CGFloat half = FlowNumber(spec, @"height");
        presentation.detents = @[
            [UISheetPresentationControllerDetent customDetentWithIdentifier:@"half"
                                                                   resolver:^CGFloat(id<UISheetPresentationControllerDetentResolutionContext> context) {
                                                                     return MIN(half, context.maximumDetentValue);
                                                                   }],
            UISheetPresentationControllerDetent.largeDetent,
        ];
    } else {
        presentation.detents = @[ UISheetPresentationControllerDetent.mediumDetent, UISheetPresentationControllerDetent.largeDetent ];
    }
    if (@available(iOS 26.0, *)) {
    } else {
        presentation.preferredCornerRadius = 32;
        sheet.view.backgroundColor = UIColor.secondarySystemBackgroundColor;
    }
    gList = sheet;
    [presenter presentViewController:sheet animated:YES completion:nil];
}

void flow_list_sheet_apply(UIViewController *root, const char *json) {
    NSDictionary *spec = FlowParse(json);
    if (!spec || !root) return;
    double session = FlowNumber(spec, @"session");
    if (session == gClosedSession) return;
    if (gList) {
        if (gList.isBeingDismissed) {
            gPendingListSpec = spec;
            gPendingListRoot = root;
            return;
        }
        if (FlowNumber(gList.spec, @"session") != session) {
            gPendingListSpec = spec;
            gPendingListRoot = root;
            FlowListSheet *previous = gList;
            [previous dismissViewControllerAnimated:YES completion:^{ FlowListClosed(previous); }];
            return;
        }
        [gList apply:spec];
        return;
    }
    gPendingListSpec = nil;
    gPendingListRoot = nil;
    FlowPresentListSheet(root, spec);
}

void flow_list_sheet_dismiss(void) {
    gPendingListSpec = nil;
    gPendingListRoot = nil;
    FlowListSheet *sheet = gList;
    if (!sheet || sheet.isBeingDismissed) return;
    [sheet dismissViewControllerAnimated:YES completion:^{ FlowListClosed(sheet); }];
}

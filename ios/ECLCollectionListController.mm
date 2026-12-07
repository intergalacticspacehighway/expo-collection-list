// Copyright (c) intergalacticspacehighway. MIT license.

#import "ECLCollectionListController.h"

#import <ExpoModulesCore/ContentOriginRegistry.h>
#import <ExpoModulesCore/ExpoFabricViewObjC.h>
#import <React/RCTEventDispatcherProtocol.h>
#import <React/RCTScrollEvent.h>
#import <jsi/jsi.h>
#import <react/featureflags/ReactNativeFeatureFlags.h>
#import <react/renderer/components/scrollview/ScrollEvent.h>
#import <react/renderer/core/EventEmitter.h>

#import <algorithm>
#import <cmath>
#import <map>
#import <unordered_map>
#import <vector>

using namespace facebook;

static NSString *const ECLReuseIdentifier = @"ECLCollectionListHostCell";

// The mean measured height replaces the estimate only after it moves by more
// than this, so that each measurement does not move every unmeasured item.
static const CGFloat ECLEstimateTolerance = 0.5;

// Render ahead while the list scrolls. See `_updateRenderRange`.
static const CGFloat ECLDirectionalMinSpeed = 300; // points per second
static const CGFloat ECLAheadFactor = 1.5;
static const CGFloat ECLBehindFactor = 0.5;
static const CGFloat ECLLookaheadSeconds = 0.25;
static const CGFloat ECLMaxLookaheadFactor = 2;
static const NSTimeInterval ECLAsyncRequestTimeout = 0.3;
static const NSTimeInterval ECLVelocityMaxAge = 0.1;
static const NSTimeInterval ECLVelocityMinInterval = 0.004;

namespace {

struct IndexRange {
  NSInteger first{0};
  NSInteger last{-1};

  bool isEmpty() const
  {
    return last < first;
  }

  NSInteger size() const
  {
    return isEmpty() ? 0 : last - first + 1;
  }

  bool contains(const IndexRange &other) const
  {
    return other.isEmpty() || (!isEmpty() && first <= other.first && last >= other.last);
  }

  bool operator==(const IndexRange &other) const
  {
    return first == other.first && last == other.last;
  }
};

const IndexRange kEmptyRange{};

} // namespace

#pragma mark - Events

/*
 * Event dispatch through the event emitter of the Expo Fabric view.
 */
@interface ExpoFabricViewObjC (ECLCollectionList)
- (BOOL)ecl_hasEventEmitter;
- (void)ecl_dispatchSyncRenderRangeChangeWithFirst:(int)first last:(int)last;
- (void)ecl_dispatchScrollEvent:(const std::string &)type
                        payload:(std::shared_ptr<const react::ScrollEvent>)payload
                         unique:(BOOL)unique;
@end

@implementation ExpoFabricViewObjC (ECLCollectionList)

- (BOOL)ecl_hasEventEmitter
{
  return _eventEmitter != nullptr;
}

- (void)ecl_dispatchSyncRenderRangeChangeWithFirst:(int)first last:(int)last
{
  if (!_eventEmitter) {
    return;
  }
  const react::EventEmitter &emitter = *_eventEmitter;
  // A discrete event renders in React's sync lane, and `experimental_flushSync`
  // asks the event beat to run it on the main thread before the frame commits.
  emitter.experimental_flushSync([&emitter, first, last]() {
    emitter.dispatchEvent(
        "renderRangeChange",
        [first, last](jsi::Runtime &runtime) {
          auto payload = jsi::Object(runtime);
          payload.setProperty(runtime, "first", first);
          payload.setProperty(runtime, "last", last);
          payload.setProperty(runtime, "sync", true);
          return payload;
        },
        react::RawEvent::Category::Discrete);
  });
}

- (void)ecl_dispatchScrollEvent:(const std::string &)type
                        payload:(std::shared_ptr<const react::ScrollEvent>)payload
                         unique:(BOOL)unique
{
  if (!_eventEmitter) {
    return;
  }
  // The same event types and payloads as a React Native `ScrollView`, so that
  // `Animated.event` and Reanimated scroll handlers can read them.
  if (unique) {
    // A newer scroll event replaces one that JavaScript did not receive yet.
    _eventEmitter->dispatchUniqueEvent(type, std::move(payload));
  } else {
    _eventEmitter->dispatchEvent(type, std::move(payload));
  }
}

@end

#pragma mark - Scroll events

namespace {

enum class ECLScrollEventType {
  Scroll,
  BeginDrag,
  EndDrag,
  MomentumBegin,
  MomentumEnd,
};

} // namespace

#pragma mark - Layout

@protocol ECLCollectionListLayoutSource <NSObject>
- (NSInteger)layoutItemCount;
- (CGFloat)layoutTopOfItemAtIndex:(NSInteger)index;
- (CGFloat)layoutContentHeight;
- (NSInteger)layoutIndexOfItemAtOffset:(CGFloat)offset;
@end

/*
 * A single column layout. It reads item positions from the list, which keeps
 * them as prefix sums of item heights.
 *
 * Sticky items are pinned as in `UICollectionViewFlowLayout` with
 * `sectionHeadersPinToVisibleBounds`: the last sticky item whose top is above
 * the top of the visible rect moves down to that top, above the other items,
 * until the next sticky item pushes it up.
 */
@interface ECLCollectionListLayout : UICollectionViewLayout
@property (nonatomic, weak) id<ECLCollectionListLayoutSource> source;
// Sorted, unique indices of the sticky items.
@property (nonatomic) std::vector<NSInteger> stickyIndices;
@end

@implementation ECLCollectionListLayout {
  // The item that the last layout pass pinned, or -1.
  NSInteger _pinnedIndex;
}

- (instancetype)init
{
  if ((self = [super init]) != nil) {
    _pinnedIndex = -1;
  }
  return self;
}

/*
 * Returns the position in `_stickyIndices` of the sticky item to pin when the
 * top of the visible rect is at `offset`, or -1.
 */
- (NSInteger)_pinnedStickyPositionForOffset:(CGFloat)offset
{
  NSInteger count = [_source layoutItemCount];
  NSInteger position = -1;
  // There are few sticky items, so a binary search over their tops is enough.
  NSInteger low = 0;
  NSInteger high = (NSInteger)_stickyIndices.size();
  while (low < high) {
    NSInteger middle = (low + high) / 2;
    NSInteger index = _stickyIndices[middle];
    if (index < count && [_source layoutTopOfItemAtIndex:index] <= offset) {
      position = middle;
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  if (position >= 0 && _stickyIndices[position] >= count) {
    return -1;
  }
  return position;
}

- (NSInteger)_pinnedIndexForOffset:(CGFloat)offset
{
  NSInteger position = [self _pinnedStickyPositionForOffset:offset];
  return position >= 0 ? _stickyIndices[position] : -1;
}

/*
 * Moves the attributes of the pinned item to the top of the visible rect, or
 * above the next sticky item.
 */
- (void)_pinAttributes:(UICollectionViewLayoutAttributes *)attributes atStickyPosition:(NSInteger)position
{
  CGFloat offset = [self _stickyOffset];
  CGRect frame = attributes.frame;
  CGFloat y = std::max(offset, frame.origin.y);
  NSInteger count = [_source layoutItemCount];
  if (position + 1 < (NSInteger)_stickyIndices.size() && _stickyIndices[position + 1] < count) {
    CGFloat nextTop = [_source layoutTopOfItemAtIndex:_stickyIndices[position + 1]];
    y = std::min(y, nextTop - frame.size.height);
  }
  frame.origin.y = y;
  attributes.frame = frame;
  attributes.zIndex = 1;
}

- (CGFloat)_stickyOffset
{
  return self.collectionView.bounds.origin.y + self.collectionView.adjustedContentInset.top;
}

- (CGSize)collectionViewContentSize
{
  return CGSizeMake(self.collectionView.bounds.size.width, [_source layoutContentHeight]);
}

- (UICollectionViewLayoutAttributes *)_attributesForItemAtIndex:(NSInteger)index width:(CGFloat)width
{
  UICollectionViewLayoutAttributes *attributes = [UICollectionViewLayoutAttributes
      layoutAttributesForCellWithIndexPath:[NSIndexPath indexPathForItem:index inSection:0]];
  CGFloat top = [_source layoutTopOfItemAtIndex:index];
  CGFloat bottom = [_source layoutTopOfItemAtIndex:index + 1];
  attributes.frame = CGRectMake(0, top, width, std::max<CGFloat>(0, bottom - top));
  return attributes;
}

- (NSArray<UICollectionViewLayoutAttributes *> *)layoutAttributesForElementsInRect:(CGRect)rect
{
  NSInteger count = [_source layoutItemCount];
  if (count == 0) {
    return @[];
  }
  CGFloat width = self.collectionView.bounds.size.width;
  CGFloat maxY = CGRectGetMaxY(rect);
  NSMutableArray<UICollectionViewLayoutAttributes *> *result = [NSMutableArray new];
  for (NSInteger index = [_source layoutIndexOfItemAtOffset:CGRectGetMinY(rect)]; index < count; index++) {
    if ([_source layoutTopOfItemAtIndex:index] >= maxY) {
      break;
    }
    [result addObject:[self _attributesForItemAtIndex:index width:width]];
  }
  if (_stickyIndices.empty()) {
    return result;
  }
  NSInteger position = [self _pinnedStickyPositionForOffset:[self _stickyOffset]];
  _pinnedIndex = position >= 0 ? _stickyIndices[position] : -1;
  if (position < 0) {
    return result;
  }
  // The pinned item is in the visible rect, even if its own position is not.
  UICollectionViewLayoutAttributes *pinned = nil;
  for (UICollectionViewLayoutAttributes *attributes in result) {
    if (attributes.indexPath.item == _pinnedIndex) {
      pinned = attributes;
      break;
    }
  }
  if (pinned == nil) {
    pinned = [self _attributesForItemAtIndex:_pinnedIndex width:width];
    [result addObject:pinned];
  }
  [self _pinAttributes:pinned atStickyPosition:position];
  if (!CGRectIntersectsRect(pinned.frame, rect)) {
    [result removeObject:pinned];
  }
  return result;
}

- (UICollectionViewLayoutAttributes *)layoutAttributesForItemAtIndexPath:(NSIndexPath *)indexPath
{
  if (indexPath.item < 0 || indexPath.item >= [_source layoutItemCount]) {
    return nil;
  }
  UICollectionViewLayoutAttributes *attributes =
      [self _attributesForItemAtIndex:indexPath.item width:self.collectionView.bounds.size.width];
  if (!_stickyIndices.empty()) {
    NSInteger position = [self _pinnedStickyPositionForOffset:[self _stickyOffset]];
    if (position >= 0 && _stickyIndices[position] == indexPath.item) {
      [self _pinAttributes:attributes atStickyPosition:position];
    }
  }
  return attributes;
}

- (BOOL)shouldInvalidateLayoutForBoundsChange:(CGRect)newBounds
{
  // With sticky items, each scroll can move the pinned item.
  return newBounds.size.width != self.collectionView.bounds.size.width || !_stickyIndices.empty();
}

- (UICollectionViewLayoutInvalidationContext *)invalidationContextForBoundsChange:(CGRect)newBounds
{
  UICollectionViewLayoutInvalidationContext *context = [super invalidationContextForBoundsChange:newBounds];
  if (newBounds.size.width != self.collectionView.bounds.size.width || _stickyIndices.empty()) {
    return context;
  }
  // Only the item that was pinned and the item to pin change.
  NSInteger newPinnedIndex =
      [self _pinnedIndexForOffset:newBounds.origin.y + self.collectionView.adjustedContentInset.top];
  NSMutableArray<NSIndexPath *> *indexPaths = [NSMutableArray new];
  NSInteger count = [_source layoutItemCount];
  if (_pinnedIndex >= 0 && _pinnedIndex < count) {
    [indexPaths addObject:[NSIndexPath indexPathForItem:_pinnedIndex inSection:0]];
  }
  if (newPinnedIndex >= 0 && newPinnedIndex != _pinnedIndex) {
    [indexPaths addObject:[NSIndexPath indexPathForItem:newPinnedIndex inSection:0]];
  }
  if (indexPaths.count > 0) {
    [context invalidateItemsAtIndexPaths:indexPaths];
  }
  return context;
}

@end

#pragma mark - Host cell

/*
 * A `UICollectionViewCell` that hosts the view of one rendered item. A cell
 * that is reused for another index hosts that item's view instead, if it is
 * rendered, and is empty until it is.
 */
@interface ECLCollectionListHostCell : UICollectionViewCell
- (void)hostItemView:(nullable UIView *)itemView;
@end

@implementation ECLCollectionListHostCell {
  __weak UIView *_itemView;
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if ((self = [super initWithFrame:frame]) != nil) {
    self.clipsToBounds = NO;
    self.contentView.clipsToBounds = NO;
  }
  return self;
}

- (void)hostItemView:(nullable UIView *)itemView
{
  if (_itemView == itemView && itemView.superview == self.contentView) {
    return;
  }
  if (_itemView != nil && _itemView.superview == self.contentView) {
    [_itemView removeFromSuperview];
  }
  _itemView = itemView;
  if (itemView != nil) {
    // This also removes the view from the cell that hosted it before.
    [self.contentView addSubview:itemView];
  }
}

@end

#pragma mark - Collection view

/*
 * A drag that starts on a control (for example, a single line `TextInput` or a
 * `Switch`) scrolls the list, as in a React Native `ScrollView`. A plain
 * `UICollectionView` does not cancel touches in a `UIControl`, so the drag
 * would not scroll.
 */
@interface ECLCollectionView : UICollectionView
// Called after each layout. A scroll lays out the collection view too.
@property (nonatomic, copy, nullable) void (^didLayoutSubviews)(void);
@end

@implementation ECLCollectionView

- (void)layoutSubviews
{
  [super layoutSubviews];
  if (_didLayoutSubviews != nil) {
    _didLayoutSubviews();
  }
}

- (BOOL)touchesShouldCancelInContentView:(UIView *)view
{
  return YES;
}

@end

#pragma mark - Controller

typedef UIView<ECLCollectionListCell> ECLCell;

namespace {
// The position of a cell that the list gave to React Native, and the tag of the cell then.
struct PublishedOrigin {
  react::Tag tag{0};
  CGPoint origin{};
};
} // namespace

@interface ECLCollectionListController () <
    UICollectionViewDataSource,
    UICollectionViewDelegate,
    ECLCollectionListLayoutSource>
@end

@implementation ECLCollectionListController {
  __weak ExpoFabricViewObjC *_hostView;
  ECLCollectionListLayout *_layout;

  NSInteger _itemCount;
  CGFloat _estimatedItemSize;
  CGFloat _prerenderRatio;

  // Measured height of each item, or a negative value if it is not measured.
  std::vector<CGFloat> _heights;
  // `_tops[i]` is the top of item `i`; `_tops[_itemCount]` is the content height.
  std::vector<CGFloat> _tops;
  // First index of `_tops` that is out of date, or `NSIntegerMax`.
  NSInteger _topsDirtyFrom;
  CGFloat _measuredSum;
  NSInteger _measuredCount;
  // The height used for items that are not measured.
  CGFloat _appliedEstimate;

  // Mounted cells by item index.
  std::map<NSInteger, __strong ECLCell *> _cellsByIndex;
  NSMutableSet<ECLCell *> *_mountedCells;
  // The positions of the mounted cells that React Native knows, by cell. See
  // `_publishCellOrigins`.
  std::unordered_map<const void *, PublishedOrigin> _publishedOrigins;
  // Cells whose height changed since the last layout update.
  NSMutableSet<ECLCell *> *_resizedCells;
  BOOL _needsReloadData;
  BOOL _needsRemapCells;
  // Mounted cells changed indices (for example, when a cell shows another
  // item), and the map from indices to cells is old until the layout update
  // maps them again.
  BOOL _cellIndicesChanged;
  BOOL _needsLayoutUpdate;
  CGFloat _lastWidth;

  // Last range requests. A request is not sent again until the mounted cells
  // change, so that a request JavaScript does not fulfill does not repeat
  // every frame.
  IndexRange _lastSyncRequest;
  IndexRange _lastAsyncRequest;
  // When the last asynchronous request was sent, or 0 when the mounted cells
  // changed after it. See `_updateRenderRange`.
  NSTimeInterval _asyncRequestTime;
  // The scroll velocity in points per second, positive when the user scrolls
  // down, the time of the scroll that set it, and the offset of that scroll.
  CGFloat _scrollVelocity;
  NSTimeInterval _scrollVelocityTime;
  CGFloat _velocityOffset;

  // Item that `scrollToIndex` scrolled to, or -1. Its position is an estimate
  // until it is measured, so the list scrolls to it again after each layout
  // update until the user scrolls.
  NSInteger _scrollTargetIndex;
  // Item that an animated `scrollToIndex` scrolls to, or -1. When the
  // animation ends, it becomes the scroll target.
  NSInteger _animatedTargetIndex;
  // Where the target item goes in the visible rect, as `viewPosition` and
  // `viewOffset` in a `FlatList`: 0 is the top, 1 the bottom.
  CGFloat _targetViewPosition;
  CGFloat _targetViewOffset;
  // When the end of the content is within this distance before an update that
  // makes the content taller, the list goes to the end, or -1.
  CGFloat _autoscrollToEndThreshold;
  // The `initialScrollIndex` prop, or -1, and whether the list went to it.
  NSInteger _initialScrollIndex;
  BOOL _didApplyInitialScrollIndex;
  // The `initialScrollAtEnd` prop. It replaces `initialScrollIndex`.
  BOOL _initialScrollAtEnd;
  // The `initialScrollOffset` prop, or NaN.
  CGFloat _initialScrollOffset;
  // Whether the list sent `onLoad`: the first items on the screen are mounted.
  BOOL _didSendLoad;
  // The adjusted content inset when the offset was last checked.
  // See `scrollViewDidChangeAdjustedContentInset:`.
  CGFloat _lastAdjustedInsetTop;
  CGFloat _lastAdjustedInsetBottom;

  // Scroll events, as in a React Native `ScrollView`.
  NSTimeInterval _scrollEventThrottle;
  NSTimeInterval _lastScrollEventTime;
  BOOL _scrollEventsEnabled;
  BOOL _sentScrollEventInDrag;
  BOOL _isUserTriggeredScrolling;

  // `onEndReached` and `onStartReached`: the threshold in visible lengths (or
  // -1 when there is no callback), and the item count for which the event was
  // sent, or -1. The event is sent again when the item count changes, or after
  // the list leaves the threshold.
  CGFloat _endThreshold;
  CGFloat _startThreshold;
  NSInteger _sentEndForItemCount;
  NSInteger _sentStartForItemCount;

  // `onViewableRangeChange`: the fraction of the item (or of the visible area,
  // in area mode) that must be visible, or -1 when there is no callback.
  CGFloat _viewabilityThreshold;
  BOOL _viewabilityAreaMode;
  IndexRange _lastViewableRange;
  BOOL _hasSentViewableRange;

  // Items inserted at `_pendingInsertIndex`, from the `itemsInserted` prop. The
  // next layout update moves the heights and keeps the visible items in place.
  NSInteger _lastInsertId;
  NSInteger _pendingInsertIndex;
  NSInteger _pendingInsertCount;
}

- (instancetype)initWithHostView:(UIView *)hostView
{
  if ((self = [super init]) != nil) {
    NSAssert(
        [hostView isKindOfClass:[ExpoFabricViewObjC class]],
        @"ECLCollectionListController needs an Expo Fabric view (the New Architecture).");
    _hostView = (ExpoFabricViewObjC *)hostView;

    _layout = [ECLCollectionListLayout new];
    _layout.source = self;

    ECLCollectionView *collectionView = [[ECLCollectionView alloc] initWithFrame:hostView.bounds
                                                            collectionViewLayout:_layout];
    __weak ECLCollectionListController *weakSelf = self;
    collectionView.didLayoutSubviews = ^{
      [weakSelf _publishCellOrigins];
    };
    _collectionView = collectionView;
    _collectionView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _collectionView.backgroundColor = [UIColor clearColor];
    _collectionView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    _collectionView.delaysContentTouches = NO;
    // The prerender rect replaces cell prefetching: JavaScript renders items
    // ahead of time, and native only hosts them.
    _collectionView.prefetchingEnabled = NO;
    _collectionView.dataSource = self;
    _collectionView.delegate = self;
    [_collectionView registerClass:[ECLCollectionListHostCell class] forCellWithReuseIdentifier:ECLReuseIdentifier];
    [hostView addSubview:_collectionView];

    _mountedCells = [NSMutableSet new];
    _resizedCells = [NSMutableSet new];
    _estimatedItemSize = 50;
    _prerenderRatio = 1;
    _scrollEventsEnabled = YES;
    _initialScrollIndex = -1;
    _initialScrollOffset = NAN;
    _endThreshold = -1;
    _startThreshold = -1;
    _viewabilityThreshold = -1;
    _autoscrollToEndThreshold = -1;
    [self _resetState];
  }
  return self;
}

- (void)_resetState
{
  _itemCount = 0;
  _heights.clear();
  _tops.assign(1, 0);
  _topsDirtyFrom = NSIntegerMax;
  _measuredSum = 0;
  _measuredCount = 0;
  _appliedEstimate = _estimatedItemSize;
  _cellsByIndex.clear();
  [_mountedCells removeAllObjects];
  [_resizedCells removeAllObjects];
  _needsReloadData = NO;
  _needsRemapCells = NO;
  _cellIndicesChanged = NO;
  _needsLayoutUpdate = NO;
  _lastWidth = 0;
  _lastSyncRequest = kEmptyRange;
  _lastAsyncRequest = kEmptyRange;
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  _didApplyInitialScrollIndex = NO;
  _didSendLoad = NO;
  _sentEndForItemCount = -1;
  _sentStartForItemCount = -1;
  _lastViewableRange = kEmptyRange;
  _hasSentViewableRange = NO;
  _pendingInsertCount = 0;
}

#pragma mark - Props

- (void)setItemCount:(NSInteger)itemCount
{
  itemCount = std::max<NSInteger>(0, itemCount);
  if (itemCount == _itemCount) {
    return;
  }
  for (NSInteger index = itemCount; index < _itemCount; index++) {
    [self _setMeasuredHeight:-1 atIndex:index];
  }
  _itemCount = itemCount;
  _heights.resize(itemCount, -1);
  [self _invalidateTopsFromIndex:0];
  _needsReloadData = YES;
  // Cells can mount before the list receives the new item count, so their
  // heights are recorded again in the next layout update.
  _needsRemapCells = YES;
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  [self _setNeedsLayoutUpdate];
}

- (void)setEstimatedItemSize:(CGFloat)estimatedItemSize
{
  if (estimatedItemSize > 0 && estimatedItemSize != _estimatedItemSize) {
    _estimatedItemSize = estimatedItemSize;
    [self _invalidateTopsFromIndex:0];
    [self _setNeedsLayoutUpdate];
  }
}

- (void)setPrerenderRatio:(CGFloat)prerenderRatio
{
  _prerenderRatio = std::max<CGFloat>(0, prerenderRatio);
}

- (void)setInitialScrollIndex:(NSInteger)initialScrollIndex
{
  // As in a `FlatList`, the list uses the value only for its first layout.
  _initialScrollIndex = initialScrollIndex;
}

- (void)setInitialScrollAtEnd:(BOOL)initialScrollAtEnd
{
  // Used only for the first layout, as `initialScrollIndex`.
  _initialScrollAtEnd = initialScrollAtEnd;
}

- (void)setScrollEventsEnabled:(BOOL)scrollEventsEnabled
{
  _scrollEventsEnabled = scrollEventsEnabled;
}

- (void)setScrollEventThrottle:(double)scrollEventThrottle
{
  // As in a React Native `ScrollView`: the value is in milliseconds, and a
  // value of one frame (at 60 Hz) or less sends an event for each scroll.
  NSTimeInterval seconds = scrollEventThrottle / 1000.0;
  if (seconds < 0) {
    _scrollEventThrottle = INFINITY;
  } else if (seconds <= 1.0 / 60.0) {
    _scrollEventThrottle = 0;
  } else {
    _scrollEventThrottle = seconds;
  }
}

- (void)setStickyHeaderIndices:(NSArray<NSNumber *> *)stickyHeaderIndices
{
  std::vector<NSInteger> indices;
  indices.reserve(stickyHeaderIndices.count);
  for (NSNumber *index in stickyHeaderIndices) {
    if (index.integerValue >= 0) {
      indices.push_back(index.integerValue);
    }
  }
  std::sort(indices.begin(), indices.end());
  indices.erase(std::unique(indices.begin(), indices.end()), indices.end());
  if (indices == _layout.stickyIndices) {
    return;
  }
  _layout.stickyIndices = indices;
  [_layout invalidateLayout];
}

- (void)setOnEndReachedThreshold:(CGFloat)threshold
{
  _endThreshold = threshold;
  _sentEndForItemCount = -1;
  [self _setNeedsLayoutUpdate];
}

- (void)setOnStartReachedThreshold:(CGFloat)threshold
{
  _startThreshold = threshold;
  _sentStartForItemCount = -1;
  [self _setNeedsLayoutUpdate];
}

- (void)setViewabilityThreshold:(CGFloat)threshold
{
  _viewabilityThreshold = threshold;
  _hasSentViewableRange = NO;
  [self _setNeedsLayoutUpdate];
}

- (void)setViewabilityAreaMode:(BOOL)areaMode
{
  _viewabilityAreaMode = areaMode;
  _hasSentViewableRange = NO;
  [self _setNeedsLayoutUpdate];
}

- (void)setAutoscrollToEndThreshold:(CGFloat)threshold
{
  _autoscrollToEndThreshold = threshold;
}

- (void)setItemsInsertedWithId:(NSInteger)insertId atIndex:(NSInteger)index count:(NSInteger)count
{
  if (insertId == _lastInsertId) {
    return;
  }
  _lastInsertId = insertId;
  if (count <= 0 || index < 0) {
    return;
  }
  _pendingInsertIndex = index;
  _pendingInsertCount = count;
  [self _setNeedsLayoutUpdate];
}

- (void)setInitialScrollOffset:(CGFloat)offset
{
  _initialScrollOffset = offset;
}

- (void)setContentInset:(UIEdgeInsets)inset
{
  UIEdgeInsets vertical = UIEdgeInsetsMake(inset.top, 0, inset.bottom, 0);
  if (!UIEdgeInsetsEqualToEdgeInsets(vertical, _collectionView.contentInset)) {
    // `scrollViewDidChangeAdjustedContentInset:` keeps the list at its start.
    _collectionView.contentInset = vertical;
  }
}

- (void)setScrollIndicatorInsets:(UIEdgeInsets)inset
{
  _collectionView.verticalScrollIndicatorInsets = UIEdgeInsetsMake(inset.top, 0, inset.bottom, 0);
}

- (void)setAutomaticallyAdjustsScrollIndicatorInsets:(BOOL)adjusts
{
  _collectionView.automaticallyAdjustsScrollIndicatorInsets = adjusts;
}

- (void)setContentInsetAdjustmentBehavior:(UIScrollViewContentInsetAdjustmentBehavior)behavior
{
  _collectionView.contentInsetAdjustmentBehavior = behavior;
}

- (void)setKeyboardDismissMode:(UIScrollViewKeyboardDismissMode)mode
{
  _collectionView.keyboardDismissMode = mode;
}

- (void)setShowsVerticalScrollIndicator:(BOOL)showsVerticalScrollIndicator
{
  _collectionView.showsVerticalScrollIndicator = showsVerticalScrollIndicator;
}

#pragma mark - Cells

- (void)mountCell:(ECLCell *)cell
{
  [_mountedCells addObject:cell];
  [self _mapCell:cell];
  [self _cellsDidChange];
}

- (void)unmountCell:(ECLCell *)cell
{
  [self _unpublishOriginOfCell:cell];
  auto it = _cellsByIndex.find(cell.itemIndex);
  if (it != _cellsByIndex.end() && it->second == cell) {
    _cellsByIndex.erase(it);
  }
  [_mountedCells removeObject:cell];
  [_resizedCells removeObject:cell];
  [cell removeFromSuperview];
  [self _cellsDidChange];
}

- (void)cellDidChangeIndex:(ECLCell *)cell
{
  // Indices can move in any order within a transaction (for example, when an
  // item is inserted above the others, or when a cell shows another item).
  // Map them again in the layout update. The collection view does not reload:
  // the visible cells host their new item views.
  _needsRemapCells = YES;
  _cellIndicesChanged = YES;
  [self _cellsDidChange];
}

- (void)cellDidChangeHeight:(ECLCell *)cell
{
  // Expo applies props after layout, so the index of the cell can still
  // change in this transaction. The height is recorded in the layout update.
  [_resizedCells addObject:cell];
  [self _setNeedsLayoutUpdate];
}

- (void)_mapCell:(ECLCell *)cell
{
  NSInteger index = cell.itemIndex;
  if (index < 0) {
    return;
  }
  _cellsByIndex[index] = cell;
  if (index < _itemCount) {
    [self _setMeasuredHeight:cell.bounds.size.height atIndex:index];
    [self _hostCellIfVisible:cell];
  }
}

- (void)_remapCellsIfNeeded
{
  if (!_needsRemapCells) {
    return;
  }
  _needsRemapCells = NO;
  _cellIndicesChanged = NO;
  _cellsByIndex.clear();
  for (ECLCell *cell in _mountedCells) {
    [self _mapCell:cell];
  }
  if (_needsReloadData) {
    return;
  }
  // A visible cell can host an item view that now belongs to another index,
  // or to no index.
  for (NSIndexPath *indexPath in _collectionView.indexPathsForVisibleItems) {
    auto hostCell = (ECLCollectionListHostCell *)[_collectionView cellForItemAtIndexPath:indexPath];
    auto it = _cellsByIndex.find(indexPath.item);
    [hostCell hostItemView:it != _cellsByIndex.end() ? it->second : nil];
  }
}

- (void)_recordResizedCells
{
  for (ECLCell *cell in _resizedCells) {
    auto it = _cellsByIndex.find(cell.itemIndex);
    if (it != _cellsByIndex.end() && it->second == cell) {
      [self _setMeasuredHeight:cell.bounds.size.height atIndex:cell.itemIndex];
    }
  }
  [_resizedCells removeAllObjects];
}

- (void)_hostCellIfVisible:(ECLCell *)cell
{
  auto hostCell = (ECLCollectionListHostCell *)[_collectionView
      cellForItemAtIndexPath:[NSIndexPath indexPathForItem:cell.itemIndex inSection:0]];
  [hostCell hostItemView:cell];
}

- (void)_cellsDidChange
{
  _lastSyncRequest = kEmptyRange;
  _lastAsyncRequest = kEmptyRange;
  _asyncRequestTime = 0;
  [self _setNeedsLayoutUpdate];
}

- (void)_setNeedsLayoutUpdate
{
  _needsLayoutUpdate = YES;
  // Mounting ends before Core Animation lays out the frame, so the update is
  // applied in the same frame.
  [_hostView setNeedsLayout];
}

#pragma mark - Heights

- (void)_setMeasuredHeight:(CGFloat)height atIndex:(NSInteger)index
{
  if (index < 0 || index >= (NSInteger)_heights.size()) {
    return;
  }
  CGFloat oldHeight = _heights[index];
  if (oldHeight == height) {
    return;
  }
  if (oldHeight >= 0) {
    _measuredSum -= oldHeight;
    _measuredCount--;
  }
  if (height >= 0) {
    _measuredSum += height;
    _measuredCount++;
  }
  _heights[index] = height;
  [self _invalidateTopsFromIndex:index];
}

/*
 * Moves the heights of the items at and after the insert index by the insert
 * count. The new items are not measured. `setItemCount:` has already added the
 * new items at the end of `_heights`.
 */
- (BOOL)_applyPendingInsert
{
  NSInteger index = _pendingInsertIndex;
  NSInteger count = _pendingInsertCount;
  _pendingInsertCount = 0;
  if (count <= 0 || index + count > _itemCount || (NSInteger)_heights.size() != _itemCount) {
    return NO;
  }
  _heights.insert(_heights.begin() + index, count, -1);
  _heights.resize(_itemCount);
  _measuredSum = 0;
  _measuredCount = 0;
  for (CGFloat height : _heights) {
    if (height >= 0) {
      _measuredSum += height;
      _measuredCount++;
    }
  }
  [self _invalidateTopsFromIndex:index];
  return YES;
}

- (void)_invalidateTopsFromIndex:(NSInteger)index
{
  _topsDirtyFrom = std::min(_topsDirtyFrom, index);
}

- (void)_updateTopsIfNeeded
{
  CGFloat estimate = _measuredCount > 0 ? _measuredSum / _measuredCount : _estimatedItemSize;
  if (std::abs(estimate - _appliedEstimate) > ECLEstimateTolerance) {
    _appliedEstimate = estimate;
    _topsDirtyFrom = 0;
  }
  if (_topsDirtyFrom == NSIntegerMax) {
    return;
  }
  NSInteger from = std::min<NSInteger>(_topsDirtyFrom, std::min<NSInteger>(_itemCount, (NSInteger)_tops.size() - 1));
  _tops.resize(_itemCount + 1);
  _tops[0] = 0;
  for (NSInteger index = from; index < _itemCount; index++) {
    CGFloat height = _heights[index];
    _tops[index + 1] = _tops[index] + (height >= 0 ? height : _appliedEstimate);
  }
  _topsDirtyFrom = NSIntegerMax;
}

/*
 * Only the layout update applies height changes to `_tops`, because it moves
 * the content offset by the same amount in the same step. Everything else reads
 * the positions as they are, so that content does not move before the update
 * (for example, when hosting a cell asks the layout for positions). The
 * positions are built here only the first time.
 */
- (void)_ensureTops
{
  if (_tops.size() <= 1) {
    [self _updateTopsIfNeeded];
  }
}

#pragma mark - ECLCollectionListLayoutSource

- (NSInteger)layoutItemCount
{
  return _itemCount;
}

- (CGFloat)layoutTopOfItemAtIndex:(NSInteger)index
{
  [self _ensureTops];
  return _tops[std::clamp<NSInteger>(index, 0, (NSInteger)_tops.size() - 1)];
}

- (CGFloat)layoutContentHeight
{
  [self _ensureTops];
  return _tops.back();
}

- (NSInteger)layoutIndexOfItemAtOffset:(CGFloat)offset
{
  [self _ensureTops];
  NSInteger count = (NSInteger)_tops.size() - 1;
  if (count <= 0) {
    return 0;
  }
  // The first item whose bottom is below `offset`.
  auto it = std::upper_bound(_tops.begin() + 1, _tops.end(), offset);
  return std::clamp<NSInteger>(it - (_tops.begin() + 1), 0, count - 1);
}

- (NSInteger)_indexOfLastItemAboveOffset:(CGFloat)offset
{
  NSInteger index = [self layoutIndexOfItemAtOffset:offset];
  while (index > 0 && _tops[index] >= offset) {
    index--;
  }
  return index;
}

#pragma mark - Host view

- (void)hostDidLayoutSubviews
{
  CGFloat width = _hostView.bounds.size.width;
  if (width != _lastWidth) {
    _lastWidth = width;
    // Mounted items measure again at the new width. Other measurements are
    // out of date.
    for (NSInteger index = 0; index < _itemCount; index++) {
      if (_cellsByIndex.find(index) == _cellsByIndex.end()) {
        [self _setMeasuredHeight:-1 atIndex:index];
      }
    }
    _needsLayoutUpdate = YES;
  }
  [self _applyInitialScrollIndexIfNeeded];
  [self _applyLayoutUpdateIfNeeded];
  [self _updateRenderRange];
  [self _updateEdgesAndViewability];
  [self _sendLoadIfReady];
}

/*
 * Sends `onListLoad` once, when the list has its first position and the items
 * on the screen are mounted.
 */
- (void)_sendLoadIfReady
{
  ExpoFabricViewObjC *hostView = _hostView;
  if (_didSendLoad || (_itemCount > 0 && !_didApplyInitialScrollIndex) || hostView.window == nil ||
      ![hostView ecl_hasEventEmitter]) {
    return;
  }
  CGRect bounds = _collectionView.bounds;
  if (bounds.size.height <= 0 || bounds.size.width <= 0) {
    return;
  }
  if (_itemCount > 0 &&
      ![self _isRangeMounted:[self _rangeOfItemsFromOffset:bounds.origin.y
                                                   toOffset:bounds.origin.y + bounds.size.height]]) {
    return;
  }
  _didSendLoad = YES;
  [hostView dispatchEvent:@"onListLoad" payload:@{}];
}

/*
 * Goes to `initialScrollIndex` (or the end, with `initialScrollAtEnd`) in the
 * first layout that has items and a size,
 * before the first frame shows. The item is the scroll target, so the list
 * stays at it while measured heights replace the estimates.
 */
- (void)_applyInitialScrollIndexIfNeeded
{
  if (_didApplyInitialScrollIndex || _itemCount == 0 || _collectionView.bounds.size.height <= 0) {
    return;
  }
  _didApplyInitialScrollIndex = YES;
  if (_initialScrollAtEnd) {
    // The bottom of the last cell at the bottom of the visible rect: the end of the content, also
    // when the last item is taller than the list.
    [self _setScrollTarget:_itemCount - 1 viewPosition:1 viewOffset:0];
    _needsLayoutUpdate = YES;
    return;
  }
  if (_initialScrollIndex < 0) {
    if (!std::isnan(_initialScrollOffset)) {
      _collectionView.contentOffset = CGPointMake(
          0, std::clamp<CGFloat>(_initialScrollOffset, [self _minContentOffset], [self _maxContentOffset]));
    }
    return;
  }
  [self _setScrollTarget:std::min(_initialScrollIndex, _itemCount - 1) viewPosition:0 viewOffset:0];
  _needsLayoutUpdate = YES;
}

- (void)dealloc
{
  for (const auto &entry : _publishedOrigins) {
    expo::ContentOriginRegistry::clear(entry.second.tag);
  }
}

#pragma mark - Cell positions for React Native

/*
 * React Native measures views (`measure`, `measureInWindow`, and the touch
 * areas of `Pressable` and `TextInput`) from its own layout, in which every
 * cell is at the top of the list. The list gives React Native the real
 * position of each mounted cell, relative to the list view, through the
 * content origin of the Expo view. The position changes on each scroll.
 */
- (void)_publishCellOrigins
{
  UIView *hostView = _hostView;
  if (hostView == nil) {
    return;
  }
  // Content position 0 of the collection view, in the coordinates of the list view.
  CGPoint contentOrigin = [_collectionView convertPoint:CGPointZero toView:hostView];
  for (ECLCell *cell in _mountedCells) {
    auto tag = (react::Tag)cell.tag;
    if (tag <= 0) {
      continue;
    }
    CGPoint origin;
    NSInteger index = cell.itemIndex;
    if ([cell isDescendantOfView:_collectionView]) {
      // A hosted cell, also the pinned sticky item.
      origin = [cell convertPoint:CGPointZero toView:hostView];
    } else if (index >= 0 && index < (NSInteger)_tops.size()) {
      // A cell that is not on the screen is where the layout puts its item.
      origin = CGPointMake(contentOrigin.x, contentOrigin.y + _tops[index]);
    } else {
      continue;
    }
    auto &published = _publishedOrigins[(__bridge const void *)cell];
    if (published.tag == tag && std::abs(published.origin.x - origin.x) < 0.01 &&
        std::abs(published.origin.y - origin.y) < 0.01) {
      continue;
    }
    if (published.tag != 0 && published.tag != tag) {
      expo::ContentOriginRegistry::clear(published.tag);
    }
    published.tag = tag;
    published.origin = origin;
    expo::ContentOriginRegistry::set(tag, react::Point{.x = (react::Float)origin.x, .y = (react::Float)origin.y});
  }
}

- (void)_unpublishOriginOfCell:(ECLCell *)cell
{
  // Not `cell.tag`: React Native can clear it before the cell unmounts.
  auto it = _publishedOrigins.find((__bridge const void *)cell);
  if (it != _publishedOrigins.end()) {
    expo::ContentOriginRegistry::clear(it->second.tag);
    _publishedOrigins.erase(it);
  }
}

- (void)hostDidMoveToWindow
{
  if (_hostView.window == nil && _mountedCells.count == 0) {
    // React Native can recycle the view for another list.
    [self _resetState];
    [_collectionView reloadData];
    _collectionView.contentOffset = CGPointZero;
    return;
  }
  [self _updateRenderRange];
}

/*
 * Applies item height and index changes to the collection view.
 *
 * The first visible item keeps its position on screen: when items above it
 * change height (or the estimate changes), the content offset moves by the same
 * amount, so content does not jump while the list scrolls.
 */
- (void)_applyLayoutUpdateIfNeeded
{
  if (!_needsLayoutUpdate && !_needsReloadData && !_needsRemapCells && _resizedCells.count == 0) {
    return;
  }
  _needsLayoutUpdate = NO;

  // Items inserted above others: move the heights before the cells record
  // theirs at the new indices.
  NSInteger insertIndex = _pendingInsertIndex;
  NSInteger insertCount = _pendingInsertCount;
  if (insertCount > 0 && ![self _applyPendingInsert]) {
    insertCount = 0;
  }

  [self _remapCellsIfNeeded];
  [self _recordResizedCells];

  // Find the anchor in the positions from before this update. `_tops` keeps
  // them until `_updateTopsIfNeeded` runs.
  CGFloat offsetY = _collectionView.contentOffset.y;
  NSInteger oldItemCount = (NSInteger)_tops.size() - 1;
  CGFloat oldContentHeight = _tops.back();
  CGFloat viewportHeight = _collectionView.bounds.size.height;
  // The user is at the end, and does not touch or fling the list.
  BOOL wasAtEnd = _autoscrollToEndThreshold >= 0 && oldItemCount > 0 && _didApplyInitialScrollIndex &&
      viewportHeight > 0 && !_collectionView.isTracking && !_collectionView.isDecelerating &&
      oldContentHeight + _collectionView.adjustedContentInset.bottom - (offsetY + viewportHeight) <=
          _autoscrollToEndThreshold;
  NSInteger anchorIndex = -1;
  CGFloat anchorTop = 0;
  if ((offsetY > 0 || insertCount > 0) && oldItemCount > 0 && _itemCount > 0) {
    auto it = std::upper_bound(_tops.begin() + 1, _tops.end(), offsetY);
    anchorIndex = std::clamp<NSInteger>(it - (_tops.begin() + 1), 0, oldItemCount - 1);
    anchorTop = _tops[anchorIndex];
    if (insertCount > 0) {
      // Keep the first old item after the insert in place when it is on the
      // screen (for example, below a header at the top), so that the inserted
      // items go above the screen.
      if (anchorIndex < insertIndex && insertIndex < oldItemCount &&
          _tops[insertIndex] < offsetY + _collectionView.bounds.size.height) {
        anchorIndex = insertIndex;
        anchorTop = _tops[insertIndex];
      }
      if (anchorIndex >= insertIndex) {
        anchorIndex += insertCount;
      }
    }
    if (anchorIndex >= _itemCount) {
      anchorIndex = -1;
    }
  }

  [self _updateTopsIfNeeded];
  // A scroll target on the old last item (for example, from the last update)
  // moves to the new last item. Other scroll targets stay.
  BOOL hasOtherTarget = (_scrollTargetIndex >= 0 && _scrollTargetIndex != oldItemCount - 1) || _animatedTargetIndex >= 0;
  if (wasAtEnd && _tops.back() > oldContentHeight + 0.5 && !hasOtherTarget) {
    // Items were added at the end, or the last items grew: stay at the end.
    // As a scroll target, the last item stays at the bottom while it measures,
    // until the user drags the list.
    [self _setScrollTarget:_itemCount - 1 viewPosition:1 viewOffset:0];
  }
  CGFloat delta = anchorIndex >= 0 ? _tops[anchorIndex] - anchorTop : 0;
  if (_scrollTargetIndex >= 0) {
    // The scroll target replaces the anchor.
    delta = 0;
  }

  BOOL didReloadData = _needsReloadData;
  if (_needsReloadData) {
    _needsReloadData = NO;
    [_collectionView reloadData];
    if (delta != 0) {
      _collectionView.contentOffset = CGPointMake(_collectionView.contentOffset.x, offsetY + delta);
    }
  } else {
    UICollectionViewLayoutInvalidationContext *context = [UICollectionViewLayoutInvalidationContext new];
    context.contentOffsetAdjustment = CGPointMake(0, delta);
    [_layout invalidateLayoutWithContext:context];
  }

  if (_scrollTargetIndex >= 0) {
    if (didReloadData) {
      // The collection view updates its content size in its next layout, and
      // then moves an offset that is out of the old content size back into it.
      // Lay it out first, so that the offset of the target stays.
      [_collectionView layoutIfNeeded];
    }
    _collectionView.contentOffset = CGPointMake(0, [self _contentOffsetForItemAtIndex:_scrollTargetIndex]);
  }
}

- (void)_setScrollTarget:(NSInteger)index viewPosition:(CGFloat)viewPosition viewOffset:(CGFloat)viewOffset
{
  _scrollTargetIndex = index;
  _animatedTargetIndex = -1;
  _targetViewPosition = viewPosition;
  _targetViewOffset = viewOffset;
}

/*
 * The content offset that puts the item at `index` at the target position, as
 * in a `FlatList`: `viewPosition` 0 puts it at the top, 0.5 in the middle and
 * 1 at the bottom, and `viewOffset` moves it down by that distance.
 */
- (CGFloat)_contentOffsetForItemAtIndex:(NSInteger)index
{
  // The visible rect is the area inside the adjusted content inset.
  UIEdgeInsets inset = _collectionView.adjustedContentInset;
  CGFloat height = _collectionView.bounds.size.height - inset.top - inset.bottom;
  CGFloat top = [self layoutTopOfItemAtIndex:index];
  CGFloat itemHeight = [self layoutTopOfItemAtIndex:index + 1] - top;
  CGFloat offset = top - inset.top - _targetViewPosition * (height - itemHeight) - _targetViewOffset;
  return std::clamp<CGFloat>(offset, [self _minContentOffset], [self _maxContentOffset]);
}

// The content offset at the start of the content, with the adjusted inset.
- (CGFloat)_minContentOffset
{
  return -_collectionView.adjustedContentInset.top;
}

// The content offset at the end of the content, with the adjusted inset.
- (CGFloat)_maxContentOffset
{
  UIEdgeInsets inset = _collectionView.adjustedContentInset;
  return std::max<CGFloat>(
      -inset.top, [self layoutContentHeight] + inset.bottom - _collectionView.bounds.size.height);
}

#pragma mark - Render range

- (IndexRange)_rangeOfItemsFromOffset:(CGFloat)top toOffset:(CGFloat)bottom
{
  CGFloat contentHeight = [self layoutContentHeight];
  top = std::clamp<CGFloat>(top, 0, contentHeight);
  bottom = std::clamp<CGFloat>(bottom, top, contentHeight);
  if (_itemCount == 0) {
    return kEmptyRange;
  }
  return {[self layoutIndexOfItemAtOffset:top], [self _indexOfLastItemAboveOffset:bottom]};
}

/*
 * Returns the run of mounted items that contains `visible`, which must be
 * mounted. JavaScript also renders the sticky item above its range, which can
 * be far from the other items, so the run does not include it.
 */
- (IndexRange)_mountedRangeAround:(IndexRange)visible
{
  NSInteger first = visible.first;
  NSInteger last = visible.last;
  auto it = _cellsByIndex.find(first);
  // Map keys are sorted, so walk to adjacent keys while they are consecutive.
  for (auto down = it; down != _cellsByIndex.begin();) {
    --down;
    if (down->first != first - 1) {
      break;
    }
    first = down->first;
  }
  for (auto up = _cellsByIndex.find(last); up != _cellsByIndex.end(); ++up) {
    if (up->first > last + 1) {
      break;
    }
    last = up->first;
  }
  return {first, last};
}

- (BOOL)_isRangeMounted:(IndexRange)range
{
  for (NSInteger index = range.first; index <= range.last; index++) {
    if (_cellsByIndex.find(index) == _cellsByIndex.end()) {
      return NO;
    }
  }
  return YES;
}

/*
 * Requests the items that the visible and prerender rects need.
 *
 * - If an item in the visible rect is not mounted, the request is synchronous:
 *   JavaScript renders the visible items on the main thread before this frame
 *   commits.
 * - Otherwise, if less than half of the prerender distance is mounted, or far
 *   more than the prerender rect is mounted, the request is asynchronous: it
 *   asks for the whole prerender rect, which also unmounts items outside it.
 *
 * At rest, the prerender rect extends by `prerenderRatio` visible heights above
 * and below. While the user scrolls, it extends 1.5 times as far ahead and half
 * as far behind, plus the distance that the list scrolls in a quarter of a
 * second (up to two more prerender distances). Rows ahead are then rendered
 * before they are needed, so the list rarely needs a synchronous render, which
 * blocks the main thread. Fewer rows behind make each commit cheaper.
 *
 * Only one asynchronous request waits for JavaScript at a time. Each request is
 * a React render and a commit, so requests that the next commit fulfills anyway
 * are not sent. A new request is sent while one waits only when the waiting
 * request does not cover the minimum range (the list scrolls faster than
 * JavaScript renders, or it changes direction), or after a timeout.
 */
- (void)_updateRenderRange
{
  ExpoFabricViewObjC *hostView = _hostView;
  if (_itemCount == 0 || hostView.window == nil || ![hostView ecl_hasEventEmitter]) {
    return;
  }
  if (!_didApplyInitialScrollIndex) {
    // Go to `initialScrollIndex` first, so that the list does not request the
    // items at the top.
    [self _applyInitialScrollIndexIfNeeded];
    [self _applyLayoutUpdateIfNeeded];
  }
  CGRect bounds = _collectionView.bounds;
  CGFloat height = bounds.size.height;
  if (height <= 0 || bounds.size.width <= 0) {
    return;
  }

  CGFloat top = bounds.origin.y;
  CGFloat bottom = top + height;
  IndexRange visible = [self _rangeOfItemsFromOffset:top toOffset:bottom];

  if (![self _isRangeMounted:visible]) {
    // Include one more item on each side, so that a small scroll in the next
    // frame does not need another synchronous request.
    IndexRange request = {std::max<NSInteger>(0, visible.first - 1), std::min(_itemCount - 1, visible.last + 1)};
    if (!(request == _lastSyncRequest)) {
      _lastSyncRequest = request;
      [hostView ecl_dispatchSyncRenderRangeChangeWithFirst:(int)request.first last:(int)request.last];
    }
    return;
  }

  if (_cellIndicesChanged) {
    // With an old map, the mounted items look fewer than they are, and the
    // request would repeat the one that the cells just fulfilled. The layout
    // update, before this frame draws, requests the items.
    return;
  }
  CGFloat prerenderDistance = height * _prerenderRatio;
  CGFloat above = prerenderDistance;
  CGFloat below = prerenderDistance;
  CGFloat velocity = [self _currentScrollVelocity];
  CGFloat speed = std::abs(velocity);
  if (speed >= ECLDirectionalMinSpeed) {
    CGFloat ahead = prerenderDistance * ECLAheadFactor +
        std::min(speed * ECLLookaheadSeconds, prerenderDistance * ECLMaxLookaheadFactor);
    CGFloat behind = prerenderDistance * ECLBehindFactor;
    above = velocity > 0 ? behind : ahead;
    below = velocity > 0 ? ahead : behind;
  }
  IndexRange prerender = [self _rangeOfItemsFromOffset:top - above toOffset:bottom + below];
  IndexRange minimum = [self _rangeOfItemsFromOffset:top - above / 2 toOffset:bottom + below / 2];
  IndexRange mounted = [self _mountedRangeAround:visible];

  BOOL needsMore = !mounted.contains(minimum);
  BOOL needsTrim = mounted.size() > 2 * prerender.size() + 4;
  // One commit adds at most one visible height (or prerender distance) of
  // items on each side, so that one frame does not mount many items. The next
  // request adds more after it commits.
  CGFloat step = std::max(prerenderDistance, height);
  IndexRange request = prerender;
  request.first = std::max(
      request.first, [self _rangeOfItemsFromOffset:_tops[mounted.first] - step toOffset:_tops[mounted.first]].first);
  request.last = std::min(
      request.last,
      [self _rangeOfItemsFromOffset:_tops[mounted.last + 1] toOffset:_tops[mounted.last + 1] + step].last);
  if (!(needsMore || needsTrim) || request == _lastAsyncRequest) {
    return;
  }
  NSTimeInterval now = CACurrentMediaTime();
  if (!_lastAsyncRequest.isEmpty() && _asyncRequestTime != 0 && now - _asyncRequestTime < ECLAsyncRequestTimeout &&
      _lastAsyncRequest.contains(minimum)) {
    // JavaScript still renders the last request, and its commit covers the
    // minimum range.
    return;
  }
  _lastAsyncRequest = request;
  _asyncRequestTime = now;
  [hostView dispatchEvent:@"onRenderRangeChange"
                  payload:@{@"first" : @(request.first), @"last" : @(request.last), @"sync" : @NO}];
}

- (void)_updateScrollVelocity
{
  UIScrollView *scrollView = _collectionView;
  CGFloat offset = scrollView.contentOffset.y;
  CGFloat delta = offset - _velocityOffset;
  _velocityOffset = offset;
  // Offset changes from layout updates and scrolls from code are not a
  // velocity.
  if (delta == 0 || !(scrollView.isDragging || scrollView.isDecelerating)) {
    return;
  }
  NSTimeInterval now = CACurrentMediaTime();
  NSTimeInterval elapsed = now - _scrollVelocityTime;
  _scrollVelocityTime = now;
  if (elapsed > ECLVelocityMaxAge) {
    // The first scroll after a pause gives no velocity.
    _scrollVelocity = 0;
    return;
  }
  CGFloat velocity = delta / std::max(elapsed, ECLVelocityMinInterval);
  _scrollVelocity =
      velocity * _scrollVelocity <= 0 ? velocity : _scrollVelocity + (velocity - _scrollVelocity) * 0.3;
}

// The scroll velocity in points per second, or 0 when the user does not scroll
// the list.
- (CGFloat)_currentScrollVelocity
{
  UIScrollView *scrollView = _collectionView;
  if (!(scrollView.isDragging || scrollView.isDecelerating) ||
      CACurrentMediaTime() - _scrollVelocityTime > ECLVelocityMaxAge) {
    return 0;
  }
  return _scrollVelocity;
}

#pragma mark - Edges and viewability

/*
 * Sends `onEndReached` and `onStartReached` when an edge of the content is
 * within its threshold, and `onViewableRangeChange` when the viewable items
 * change. The list must have gone to `initialScrollIndex` first, so that the
 * first layout at the top does not count.
 */
- (void)_updateEdgesAndViewability
{
  ExpoFabricViewObjC *hostView = _hostView;
  CGFloat height = _collectionView.bounds.size.height;
  if (!_didApplyInitialScrollIndex || _itemCount == 0 || height <= 0 || hostView.window == nil) {
    return;
  }
  CGFloat offset = _collectionView.contentOffset.y;
  CGFloat contentHeight = [self layoutContentHeight];

  if (_endThreshold >= 0) {
    CGFloat distance = contentHeight + _collectionView.adjustedContentInset.bottom - (offset + height);
    if (distance <= _endThreshold * height) {
      if (_sentEndForItemCount != _itemCount) {
        _sentEndForItemCount = _itemCount;
        [hostView dispatchEvent:@"onEndReached" payload:@{@"distance" : @(std::max<CGFloat>(0, distance))}];
      }
    } else {
      _sentEndForItemCount = -1;
    }
  }

  if (_startThreshold >= 0) {
    CGFloat distance = offset + _collectionView.adjustedContentInset.top;
    if (distance <= _startThreshold * height) {
      if (_sentStartForItemCount != _itemCount) {
        _sentStartForItemCount = _itemCount;
        [hostView dispatchEvent:@"onStartReached" payload:@{@"distance" : @(std::max<CGFloat>(0, distance))}];
      }
    } else {
      _sentStartForItemCount = -1;
    }
  }

  if (_viewabilityThreshold >= 0) {
    IndexRange viewable = [self _viewableRangeFromOffset:offset height:height];
    if (!_hasSentViewableRange || !(viewable == _lastViewableRange)) {
      _hasSentViewableRange = YES;
      _lastViewableRange = viewable;
      [hostView dispatchEvent:@"onViewableRangeChange"
                      payload:@{
                        @"first" : @(viewable.isEmpty() ? -1 : viewable.first),
                        @"last" : @(viewable.isEmpty() ? -1 : viewable.last)
                      }];
    }
  }
}

- (BOOL)_isItemViewable:(NSInteger)index offset:(CGFloat)offset height:(CGFloat)height
{
  CGFloat top = _tops[index];
  CGFloat bottom = _tops[index + 1];
  CGFloat visible = std::min(bottom, offset + height) - std::max(top, offset);
  if (visible <= 0) {
    return NO;
  }
  if ((top >= offset && bottom <= offset + height) || _viewabilityThreshold <= 0) {
    return YES;
  }
  CGFloat total = _viewabilityAreaMode ? height : bottom - top;
  return total > 0 && visible / total >= _viewabilityThreshold;
}

- (IndexRange)_viewableRangeFromOffset:(CGFloat)offset height:(CGFloat)height
{
  IndexRange visible = [self _rangeOfItemsFromOffset:offset toOffset:offset + height];
  NSInteger first = visible.first;
  NSInteger last = visible.last;
  while (first <= last && ![self _isItemViewable:first offset:offset height:height]) {
    first++;
  }
  while (last >= first && ![self _isItemViewable:last offset:offset height:height]) {
    last--;
  }
  return first <= last ? IndexRange{first, last} : kEmptyRange;
}

#pragma mark - UICollectionViewDataSource

- (NSInteger)collectionView:(UICollectionView *)collectionView numberOfItemsInSection:(NSInteger)section
{
  return _itemCount;
}

- (UICollectionViewCell *)collectionView:(UICollectionView *)collectionView
                  cellForItemAtIndexPath:(NSIndexPath *)indexPath
{
  auto hostCell = (ECLCollectionListHostCell *)[collectionView dequeueReusableCellWithReuseIdentifier:ECLReuseIdentifier
                                                                                         forIndexPath:indexPath];
  auto it = _cellsByIndex.find(indexPath.item);
  [hostCell hostItemView:it != _cellsByIndex.end() ? it->second : nil];
  return hostCell;
}

#pragma mark - UIScrollViewDelegate

- (void)scrollViewDidScroll:(UIScrollView *)scrollView
{
  [self _updateScrollVelocity];
  [self _updateRenderRange];
  [self _updateEdgesAndViewability];
  if (!_scrollEventsEnabled) {
    // The responder system needs the first scroll event of a drag to cancel a press.
    if (_isUserTriggeredScrolling && !_sentScrollEventInDrag) {
      _sentScrollEventInDrag = YES;
      [self _dispatchScrollEvent:ECLScrollEventType::Scroll];
    }
    return;
  }
  NSTimeInterval now = CACurrentMediaTime();
  if (_lastScrollEventTime == 0 || now - _lastScrollEventTime > _scrollEventThrottle) {
    _lastScrollEventTime = now;
    [self _dispatchScrollEvent:ECLScrollEventType::Scroll];
  }
}

/*
 * When the adjusted content inset changes (the `contentInset` prop, or the
 * automatic insets):
 * - A scroll target stays at its position.
 * - With `autoscrollToEndThreshold`, a list at its end stays at its end (for
 *   example, a chat when the keyboard opens).
 * - Otherwise, a list at its start stays at its start.
 */
- (void)scrollViewDidChangeAdjustedContentInset:(UIScrollView *)scrollView
{
  UIEdgeInsets inset = scrollView.adjustedContentInset;
  CGFloat oldTop = _lastAdjustedInsetTop;
  CGFloat oldBottom = _lastAdjustedInsetBottom;
  _lastAdjustedInsetTop = inset.top;
  _lastAdjustedInsetBottom = inset.bottom;
  CGFloat offset = scrollView.contentOffset.y;
  CGFloat height = scrollView.bounds.size.height;
  CGFloat contentHeight = [self layoutContentHeight];
  BOOL isUserScrolling = scrollView.isTracking || scrollView.isDecelerating;
  // The old end, when the content is taller than the area inside the old inset.
  CGFloat oldMaxOffset = contentHeight + oldBottom - height;
  if (_scrollTargetIndex >= 0) {
    scrollView.contentOffset = CGPointMake(0, [self _contentOffsetForItemAtIndex:_scrollTargetIndex]);
  } else if (
      _autoscrollToEndThreshold >= 0 && !isUserScrolling && oldMaxOffset > -oldTop && offset >= oldMaxOffset - 0.5) {
    scrollView.contentOffset = CGPointMake(0, [self _maxContentOffset]);
  } else if (!isUserScrolling && offset <= -oldTop + 0.5) {
    scrollView.contentOffset = CGPointMake(0, -inset.top);
  }
  [_hostView setNeedsLayout];
}

- (void)scrollViewWillBeginDragging:(UIScrollView *)scrollView
{
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  _lastScrollEventTime = 0;
  _sentScrollEventInDrag = NO;
  [self _dispatchScrollEvent:ECLScrollEventType::BeginDrag];
  _isUserTriggeredScrolling = YES;
}

- (void)scrollViewWillEndDragging:(UIScrollView *)scrollView
                     withVelocity:(CGPoint)velocity
              targetContentOffset:(inout CGPoint *)targetContentOffset
{
  // The deceleration starts at this velocity (in points per millisecond). The
  // list renders ahead for it before the first frame of the deceleration.
  _scrollVelocity = velocity.y * 1000;
  _scrollVelocityTime = CACurrentMediaTime();
  [self _dispatchScrollEvent:ECLScrollEventType::EndDrag velocity:velocity targetContentOffset:*targetContentOffset];
}

- (void)scrollViewDidEndDragging:(UIScrollView *)scrollView willDecelerate:(BOOL)decelerate
{
  _lastScrollEventTime = 0;
  if (!decelerate) {
    _isUserTriggeredScrolling = NO;
    [self _sendScrollEventForNativeAnimations:@"onScrollEnded"];
  }
}

- (void)scrollViewWillBeginDecelerating:(UIScrollView *)scrollView
{
  _lastScrollEventTime = 0;
  [self _dispatchScrollEvent:ECLScrollEventType::MomentumBegin];
}

- (void)scrollViewDidEndDecelerating:(UIScrollView *)scrollView
{
  _lastScrollEventTime = 0;
  [self _dispatchScrollEvent:ECLScrollEventType::MomentumEnd];
  _isUserTriggeredScrolling = NO;
  [self _sendScrollEventForNativeAnimations:@"onScrollEnded"];
}

- (BOOL)scrollViewShouldScrollToTop:(UIScrollView *)scrollView
{
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  return YES;
}

- (void)scrollViewDidEndScrollingAnimation:(UIScrollView *)scrollView
{
  // As in a React Native `ScrollView`, an animated scroll ends with a scroll
  // event and a momentum end event.
  _lastScrollEventTime = 0;
  [self _dispatchScrollEvent:ECLScrollEventType::Scroll];
  [self _dispatchScrollEvent:ECLScrollEventType::MomentumEnd];
  if (_animatedTargetIndex < 0) {
    return;
  }
  // Item heights that were measured during the animation moved the target.
  // Go to its position now, and keep it there as heights change, as a scroll
  // without animation does.
  _scrollTargetIndex = _animatedTargetIndex;
  _animatedTargetIndex = -1;
  CGFloat offset = [self _contentOffsetForItemAtIndex:_scrollTargetIndex];
  if (std::fabs(offset - scrollView.contentOffset.y) > 0.5) {
    scrollView.contentOffset = CGPointMake(0, offset);
  }
}

#pragma mark - Scroll events

- (void)_dispatchScrollEvent:(ECLScrollEventType)type
{
  [self _dispatchScrollEvent:type velocity:CGPointZero targetContentOffset:CGPointZero];
}

/*
 * Sends a scroll event with the payload of a React Native `ScrollView` event.
 */
- (void)_dispatchScrollEvent:(ECLScrollEventType)type
                    velocity:(CGPoint)velocity
         targetContentOffset:(CGPoint)targetContentOffset
{
  ExpoFabricViewObjC *hostView = _hostView;
  if (hostView == nil || ![hostView ecl_hasEventEmitter]) {
    return;
  }
  UIScrollView *scrollView = _collectionView;
  react::ScrollEvent metrics;
  metrics.contentSize = {scrollView.contentSize.width, scrollView.contentSize.height};
  metrics.contentOffset = {scrollView.contentOffset.x, scrollView.contentOffset.y};
  UIEdgeInsets inset = scrollView.contentInset;
  metrics.contentInset = {.left = inset.left, .top = inset.top, .right = inset.right, .bottom = inset.bottom};
  metrics.containerSize = {scrollView.bounds.size.width, scrollView.bounds.size.height};
  metrics.zoomScale = scrollView.zoomScale;
  metrics.timestamp = CACurrentMediaTime();
  metrics.responderIgnoreScroll = !_isUserTriggeredScrolling;

  switch (type) {
    case ECLScrollEventType::Scroll:
      [hostView ecl_dispatchScrollEvent:"scroll" payload:std::make_shared<react::ScrollEvent>(metrics) unique:YES];
      [self _sendScrollEventForNativeAnimations:@"onScroll"];
      break;
    case ECLScrollEventType::BeginDrag:
      [hostView ecl_dispatchScrollEvent:"scrollBeginDrag"
                                payload:std::make_shared<react::ScrollEvent>(metrics)
                                 unique:NO];
      break;
    case ECLScrollEventType::EndDrag: {
      auto endDrag = std::make_shared<react::ScrollEndDragEvent>(metrics);
      endDrag->velocity = {velocity.x, velocity.y};
      endDrag->targetContentOffset = {targetContentOffset.x, targetContentOffset.y};
      [hostView ecl_dispatchScrollEvent:"scrollEndDrag" payload:endDrag unique:NO];
      break;
    }
    case ECLScrollEventType::MomentumBegin:
      [hostView ecl_dispatchScrollEvent:"momentumScrollBegin"
                                payload:std::make_shared<react::ScrollEvent>(metrics)
                                 unique:NO];
      break;
    case ECLScrollEventType::MomentumEnd:
      [hostView ecl_dispatchScrollEvent:"momentumScrollEnd"
                                payload:std::make_shared<react::ScrollEvent>(metrics)
                                 unique:NO];
      break;
  }
}

/*
 * Without C++ Animated, native `Animated.event` handlers receive scroll events
 * from the legacy event dispatcher, as for a React Native `ScrollView`.
 */
- (void)_sendScrollEventForNativeAnimations:(NSString *)eventName
{
  if (react::ReactNativeFeatureFlags::cxxNativeAnimatedEnabled()) {
    return;
  }
  UIScrollView *scrollView = _collectionView;
  RCTScrollEvent *event = [[RCTScrollEvent alloc] initWithEventName:eventName
                                                           reactTag:@(_hostView.tag)
                                            scrollViewContentOffset:scrollView.contentOffset
                                             scrollViewContentInset:scrollView.contentInset
                                              scrollViewContentSize:scrollView.contentSize
                                                    scrollViewFrame:scrollView.frame
                                                scrollViewZoomScale:scrollView.zoomScale
                                                           userData:nil
                                                      coalescingKey:0];
  [[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
                                                      object:nil
                                                    userInfo:@{@"event" : event}];
}

#pragma mark - Commands

- (void)scrollToIndex:(NSInteger)index
                 animated:(BOOL)animated
             viewPosition:(CGFloat)viewPosition
               viewOffset:(CGFloat)viewOffset
{
  if (_itemCount == 0) {
    return;
  }
  index = std::clamp<NSInteger>(index, 0, _itemCount - 1);
  _targetViewPosition = std::clamp<CGFloat>(viewPosition, 0, 1);
  _targetViewOffset = viewOffset;
  if (!animated) {
    _scrollTargetIndex = index;
    _animatedTargetIndex = -1;
    [_collectionView setContentOffset:CGPointMake(0, [self _contentOffsetForItemAtIndex:index]) animated:NO];
    return;
  }

  // The animation goes to the estimated position of the item. The position
  // can change while the animation runs, so the list goes to the item again
  // when the animation ends (see `scrollViewDidEndScrollingAnimation:`).
  _scrollTargetIndex = -1;
  _animatedTargetIndex = index;
  CGFloat target = [self _contentOffsetForItemAtIndex:index];
  CGFloat offset = _collectionView.contentOffset.y;
  CGFloat height = _collectionView.bounds.size.height;
  if (std::fabs(target - offset) <= 0.5) {
    // There is no animation, so the animation does not end.
    _scrollTargetIndex = index;
    _animatedTargetIndex = -1;
    return;
  }
  // A long animation passes many items that are not rendered. Jump without
  // animation to one screen from the target, and animate only that screen.
  if (height > 0 && std::fabs(target - offset) > 2 * height) {
    CGFloat start = target > offset ? target - height : target + height;
    [_collectionView setContentOffset:CGPointMake(0, std::max<CGFloat>([self _minContentOffset], start)) animated:NO];
  }
  [_collectionView setContentOffset:CGPointMake(0, target) animated:YES];
}

- (void)scrollToOffset:(CGFloat)offset animated:(BOOL)animated
{
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  [_collectionView
      setContentOffset:CGPointMake(
                           0, std::clamp<CGFloat>(offset, [self _minContentOffset], [self _maxContentOffset]))
              animated:animated];
}

@end

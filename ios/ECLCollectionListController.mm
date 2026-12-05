// Copyright (c) intergalacticspacehighway. MIT license.

#import "ECLCollectionListController.h"

#import <ExpoModulesCore/ExpoFabricViewObjC.h>
#import <React/RCTScrollViewComponentView.h>
#import <jsi/jsi.h>
#import <react/renderer/core/EventEmitter.h>

#import <objc/runtime.h>

#import <algorithm>
#import <cmath>
#import <map>
#import <vector>

using namespace facebook;

// The mean measured height replaces the estimate only after it moves by more
// than this, so that each measurement does not change the estimated space.
static const CGFloat ECLEstimateTolerance = 0.5;

// Moves smaller than this are not corrected, so that rounding does not move
// the scroll position.
static const CGFloat ECLAnchorTolerance = 0.25;

// A mounted item goes into the host view when it is nearer than this to the
// visible rect, and out of it when it is farther than the detach distance, in
// heights of the scroll view.
static const CGFloat ECLAttachDistance = 0.5;
static const CGFloat ECLDetachDistance = 1;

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
- (void)ecl_dispatchSyncRenderRangeChangeWithFirst:(int)first
                                              last:(int)last
                                               top:(double)top
                                            bottom:(double)bottom
                                         keepFirst:(int)keepFirst
                                          keepLast:(int)keepLast
                                           keepTop:(double)keepTop
                                        keepBottom:(double)keepBottom;
@end

@implementation ExpoFabricViewObjC (ECLCollectionList)

- (BOOL)ecl_hasEventEmitter
{
  return _eventEmitter != nullptr;
}

- (void)ecl_dispatchSyncRenderRangeChangeWithFirst:(int)first
                                              last:(int)last
                                               top:(double)top
                                            bottom:(double)bottom
                                         keepFirst:(int)keepFirst
                                          keepLast:(int)keepLast
                                           keepTop:(double)keepTop
                                        keepBottom:(double)keepBottom
{
  if (!_eventEmitter) {
    return;
  }
  const react::EventEmitter &emitter = *_eventEmitter;
  // A discrete event renders in React's sync lane, and `experimental_flushSync`
  // asks the event beat to run it on the main thread before the frame commits.
  emitter.experimental_flushSync([&]() {
    emitter.dispatchEvent(
        "renderRangeChange",
        [=](jsi::Runtime &runtime) {
          auto payload = jsi::Object(runtime);
          payload.setProperty(runtime, "first", first);
          payload.setProperty(runtime, "last", last);
          payload.setProperty(runtime, "top", top);
          payload.setProperty(runtime, "bottom", bottom);
          payload.setProperty(runtime, "keepFirst", keepFirst);
          payload.setProperty(runtime, "keepLast", keepLast);
          payload.setProperty(runtime, "keepTop", keepTop);
          payload.setProperty(runtime, "keepBottom", keepBottom);
          payload.setProperty(runtime, "sync", true);
          return payload;
        },
        react::RawEvent::Category::Discrete);
  });
}

@end

#pragma mark - Clipping

@interface UIView (ECLClipping)
- (void)updateClippedSubviewsWithClipRect:(CGRect)clipRect relativeToView:(UIView *)clipView;
@end

/*
 * The scroll view sends `updateClippedSubviewsWithClipRect:relativeToView:`
 * (for `removeClippedSubviews`) to every view in its content after each mount
 * and after each scroll of 50 points. Each view converts the rect and sends it
 * to its subviews, so with many items this takes much of each frame. The list
 * does not send it to its items: a view in an item that sets
 * `removeClippedSubviews` does not clip again when the list scrolls.
 */
static void ECLUpdateClippedSubviews(UIView *self, SEL _cmd, CGRect clipRect, UIView *clipView) {}

static void ECLInstallClipping(Class hostClass)
{
  SEL selector = @selector(updateClippedSubviewsWithClipRect:relativeToView:);
  Method method = class_getInstanceMethod(hostClass, selector);
  if (method != nullptr) {
    // Adds the method to the host class only. It fails if the class has it.
    class_addMethod(hostClass, selector, (IMP)ECLUpdateClippedSubviews, method_getTypeEncoding(method));
  }
}

#pragma mark - Cell frames

typedef UIView<ECLCollectionListCell> ECLCell;

@interface ECLCollectionListController ()
- (void)_cellFrameDidChange;
@end

/*
 * Fabric sets the frame of a view with `center` and `bounds`. An item that is
 * not in the host view does not lay out, so the cell class tells the
 * controller about each change of its frame. The added methods call the
 * methods of the superclass.
 */
static IMP ECLSuperSetCenter = nullptr;
static IMP ECLSuperSetBounds = nullptr;

static void ECLCellSetCenter(UIView<ECLCollectionListCell> *self, SEL _cmd, CGPoint center)
{
  BOOL changed = !CGPointEqualToPoint(self.center, center);
  ((void (*)(id, SEL, CGPoint))ECLSuperSetCenter)(self, _cmd, center);
  if (changed) {
    [self.controller _cellFrameDidChange];
  }
}

static void ECLCellSetBounds(UIView<ECLCollectionListCell> *self, SEL _cmd, CGRect bounds)
{
  BOOL changed = !CGSizeEqualToSize(self.bounds.size, bounds.size);
  ((void (*)(id, SEL, CGRect))ECLSuperSetBounds)(self, _cmd, bounds);
  if (changed) {
    [self.controller _cellFrameDidChange];
  }
}

static void ECLInstallCellFrameObserver(Class cellClass)
{
  static NSMutableSet<Class> *installedClasses = [NSMutableSet new];
  if ([installedClasses containsObject:cellClass]) {
    return;
  }
  [installedClasses addObject:cellClass];
  Class superclass = class_getSuperclass(cellClass);
  SEL setCenter = @selector(setCenter:);
  SEL setBounds = @selector(setBounds:);
  IMP superSetCenter = class_getMethodImplementation(superclass, setCenter);
  IMP superSetBounds = class_getMethodImplementation(superclass, setBounds);
  // All cells have the same superclass methods (the `UIView` methods). If a
  // class has other methods, its frames are read only when the host lays out.
  if ((ECLSuperSetCenter != nullptr && ECLSuperSetCenter != superSetCenter) ||
      (ECLSuperSetBounds != nullptr && ECLSuperSetBounds != superSetBounds)) {
    return;
  }
  ECLSuperSetCenter = superSetCenter;
  ECLSuperSetBounds = superSetBounds;
  class_addMethod(
      cellClass,
      setCenter,
      (IMP)ECLCellSetCenter,
      method_getTypeEncoding(class_getInstanceMethod(superclass, setCenter)));
  class_addMethod(
      cellClass,
      setBounds,
      (IMP)ECLCellSetBounds,
      method_getTypeEncoding(class_getInstanceMethod(superclass, setBounds)));
}

#pragma mark - Controller

static BOOL ECLIsInVerticalRange(CGRect frame, CGRect rect)
{
  return CGRectGetMaxY(frame) >= CGRectGetMinY(rect) && CGRectGetMinY(frame) <= CGRectGetMaxY(rect);
}

@interface ECLCollectionListController () <UIScrollViewDelegate>
@end

@implementation ECLCollectionListController {
  __weak ExpoFabricViewObjC *_hostView;
  __weak RCTScrollViewComponentView *_scrollComponentView;
  __weak UIScrollView *_scrollView;

  NSInteger _itemCount;
  CGFloat _estimatedItemSize;
  CGFloat _prerenderRatio;

  // Measured height of each item, or a negative value if it is not measured.
  std::vector<CGFloat> _heights;
  // `_sums[i]` is the height of the items before item `i`, with the estimate
  // for items that are not measured. It gives the space for items that are
  // not rendered.
  std::vector<CGFloat> _sums;
  // First index of `_sums` that is out of date, or `NSIntegerMax`.
  NSInteger _sumsDirtyFrom;
  CGFloat _measuredSum;
  NSInteger _measuredCount;
  // The height used for items that are not measured.
  CGFloat _appliedEstimate;

  // Mounted cells, and the mounted cells with an index by index.
  NSMutableSet<ECLCell *> *_mountedCells;
  std::map<NSInteger, __strong ECLCell *> _cellsByIndex;
  CGFloat _lastWidth;

  // The first visible item, and its top in the scroll view's content. When
  // the item moves (because items above it changed), the scroll position
  // moves by the same amount.
  __weak ECLCell *_anchorCell;
  CGFloat _anchorTop;
  // True from a change to the cells until the host lays out. The anchor does
  // not change in between, so that the layout sees how far it moved.
  BOOL _cellsChanged;

  // Last range requests. A request is not sent again until the mounted cells
  // change, so that a request JavaScript does not fulfill does not repeat
  // every frame.
  IndexRange _lastSyncRequest;
  IndexRange _lastAsyncRequest;

  // Item that `scrollToIndex` scrolled to, or -1. Its position is an estimate
  // until it is rendered, so the list scrolls to it again after each layout
  // until something else scrolls the list.
  NSInteger _scrollTargetIndex;
  CGFloat _scrollTargetOffset;
  // Item that an animated `scrollToIndex` scrolls to, or -1. When the
  // animation ends, it becomes the scroll target.
  NSInteger _animatedTargetIndex;
  // True while the controller sets the content offset.
  BOOL _isSettingOffset;

  // The text input that has focus. Its item stays in the host view.
  __weak UIView *_focusedView;
}

- (instancetype)initWithHostView:(UIView *)hostView
{
  if ((self = [super init]) != nil) {
    NSAssert(
        [hostView isKindOfClass:[ExpoFabricViewObjC class]],
        @"ECLCollectionListController needs an Expo Fabric view (the New Architecture).");
    _hostView = (ExpoFabricViewObjC *)hostView;
    ECLInstallClipping([hostView class]);
    _mountedCells = [NSMutableSet new];
    _estimatedItemSize = 50;
    _prerenderRatio = 1;
    [self _resetState];
    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    for (NSNotificationName name in @[ UITextFieldTextDidBeginEditingNotification, UITextViewTextDidBeginEditingNotification ]) {
      [center addObserver:self selector:@selector(_textInputDidBeginEditing:) name:name object:nil];
    }
  }
  return self;
}

- (void)dealloc
{
  [_scrollComponentView.scrollViewDelegateSplitter removeDelegate:self];
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  for (ECLCell *cell in _mountedCells) {
    cell.controller = nil;
  }
}

- (void)_textInputDidBeginEditing:(NSNotification *)notification
{
  if ([notification.object isKindOfClass:[UIView class]]) {
    _focusedView = notification.object;
  }
}

- (void)_resetState
{
  _itemCount = 0;
  _heights.clear();
  _sums.assign(1, 0);
  _sumsDirtyFrom = NSIntegerMax;
  _measuredSum = 0;
  _measuredCount = 0;
  _appliedEstimate = _estimatedItemSize;
  _cellsByIndex.clear();
  for (ECLCell *cell in _mountedCells) {
    cell.controller = nil;
  }
  [_mountedCells removeAllObjects];
  _lastWidth = 0;
  _anchorCell = nil;
  _anchorTop = 0;
  _lastSyncRequest = kEmptyRange;
  _lastAsyncRequest = kEmptyRange;
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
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
  [self _invalidateSumsFromIndex:0];
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
  [self _cellsDidChange];
}

- (void)setEstimatedItemSize:(CGFloat)estimatedItemSize
{
  if (estimatedItemSize > 0 && estimatedItemSize != _estimatedItemSize) {
    _estimatedItemSize = estimatedItemSize;
    [self _invalidateSumsFromIndex:0];
    [self _cellsDidChange];
  }
}

- (void)setPrerenderRatio:(CGFloat)prerenderRatio
{
  _prerenderRatio = std::max<CGFloat>(0, prerenderRatio);
}

#pragma mark - Cells

/*
 * The host does not add a mounted cell to its subviews. The controller adds it
 * when it is near the visible rect (see `_updateAttachedCells`).
 */
- (void)cellDidMount:(ECLCell *)cell
{
  ECLInstallCellFrameObserver([cell class]);
  cell.controller = self;
  [_mountedCells addObject:cell];
  // Fabric sets the frame before it mounts the cell. A cell that a synchronous
  // request renders is visible in this frame, so it goes into the host view
  // now, before the host lays out.
  CGRect attachRect;
  CGRect detachRect;
  [self _getAttachRect:&attachRect detachRect:&detachRect];
  if (ECLIsInVerticalRange(cell.frame, attachRect)) {
    [_hostView addSubview:cell];
  }
  [self _cellsDidChange];
}

- (void)cellDidUnmount:(ECLCell *)cell
{
  if (cell.controller == self) {
    cell.controller = nil;
  }
  [_mountedCells removeObject:cell];
  if (cell.superview == _hostView) {
    [cell removeFromSuperview];
  }
  [self _cellsDidChange];
}

- (void)cellDidChange:(ECLCell *)cell
{
  // Expo applies props after layout, so cells are read again when the host
  // lays out, after the transaction.
  [self _cellsDidChange];
}

- (void)_cellFrameDidChange
{
  [self _cellsDidChange];
}

- (void)_cellsDidChange
{
  _lastSyncRequest = kEmptyRange;
  _lastAsyncRequest = kEmptyRange;
  _cellsChanged = YES;
  // Mounting ends before Core Animation lays out the frame, so the host lays
  // out in the same frame.
  [_hostView setNeedsLayout];
}

/*
 * Maps the mounted cells by index and records their heights.
 */
- (void)_readCells
{
  _cellsByIndex.clear();
  for (ECLCell *cell in _mountedCells) {
    NSInteger index = cell.itemIndex;
    if (index < 0 || index >= _itemCount) {
      continue;
    }
    _cellsByIndex[index] = cell;
    [self _setMeasuredHeight:cell.frame.size.height atIndex:index];
  }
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
  [self _invalidateSumsFromIndex:index];
}

- (void)_invalidateSumsFromIndex:(NSInteger)index
{
  _sumsDirtyFrom = std::min(_sumsDirtyFrom, index);
}

- (const std::vector<CGFloat> &)_sums
{
  CGFloat estimate = _measuredCount > 0 ? _measuredSum / _measuredCount : _estimatedItemSize;
  if (std::abs(estimate - _appliedEstimate) > ECLEstimateTolerance) {
    _appliedEstimate = estimate;
    _sumsDirtyFrom = 0;
  }
  if ((NSInteger)_sums.size() != _itemCount + 1) {
    _sumsDirtyFrom = 0;
  }
  if (_sumsDirtyFrom != NSIntegerMax) {
    NSInteger from = std::min<NSInteger>(_sumsDirtyFrom, std::min<NSInteger>(_itemCount, (NSInteger)_sums.size() - 1));
    _sums.resize(_itemCount + 1);
    _sums[0] = 0;
    for (NSInteger index = std::max<NSInteger>(0, from); index < _itemCount; index++) {
      CGFloat height = _heights[index];
      _sums[index + 1] = _sums[index] + (height >= 0 ? height : _appliedEstimate);
    }
    _sumsDirtyFrom = NSIntegerMax;
  }
  return _sums;
}

#pragma mark - Positions

/*
 * Positions are in the host view. Rendered items are where Yoga put them.
 * Items above and below them are where the measured heights and the estimate
 * put them, starting from the nearest rendered item.
 */

- (CGFloat)_topOfItemAtIndex:(NSInteger)index
{
  const auto &sums = [self _sums];
  index = std::clamp<NSInteger>(index, 0, _itemCount);
  if (_cellsByIndex.empty()) {
    return sums[index];
  }
  NSInteger first = _cellsByIndex.begin()->first;
  NSInteger last = _cellsByIndex.rbegin()->first;
  if (index < first) {
    CGFloat top = CGRectGetMinY(_cellsByIndex.begin()->second.frame) - (sums[first] - sums[index]);
    return index == 0 ? 0 : std::max<CGFloat>(0, top);
  }
  if (index > last) {
    return CGRectGetMaxY(_cellsByIndex.rbegin()->second.frame) + (sums[index] - sums[last + 1]);
  }
  auto it = _cellsByIndex.find(index);
  if (it != _cellsByIndex.end()) {
    return CGRectGetMinY(it->second.frame);
  }
  // A rendered range always has every item. Use the estimate if it does not.
  return sums[index];
}

/*
 * Returns the item at `offset`: the first item whose bottom is below it.
 */
- (NSInteger)_indexOfItemAtOffset:(CGFloat)offset
{
  if (_itemCount == 0) {
    return 0;
  }
  const auto &sums = [self _sums];
  auto search = [&](NSInteger from, NSInteger to, CGFloat sum) {
    // The last index in [from, to] whose top (in `sums`) is at or above `sum`.
    auto it = std::upper_bound(sums.begin() + from, sums.begin() + to + 1, sum);
    return std::clamp<NSInteger>((it - sums.begin()) - 1, from, to);
  };
  if (_cellsByIndex.empty()) {
    return search(0, _itemCount - 1, offset);
  }
  NSInteger first = _cellsByIndex.begin()->first;
  NSInteger last = _cellsByIndex.rbegin()->first;
  CGFloat renderedTop = CGRectGetMinY(_cellsByIndex.begin()->second.frame);
  CGFloat renderedBottom = CGRectGetMaxY(_cellsByIndex.rbegin()->second.frame);
  if (offset < renderedTop) {
    if (first == 0) {
      return 0;
    }
    return search(0, first - 1, sums[first] - (renderedTop - offset));
  }
  if (offset >= renderedBottom) {
    if (last == _itemCount - 1) {
      return last;
    }
    return search(last + 1, _itemCount - 1, sums[last + 1] + (offset - renderedBottom));
  }
  for (const auto &[index, cell] : _cellsByIndex) {
    if (CGRectGetMaxY(cell.frame) > offset) {
      return index;
    }
  }
  return last;
}

- (CGFloat)_spaceBelowItemAtIndex:(NSInteger)index
{
  const auto &sums = [self _sums];
  index = std::clamp<NSInteger>(index, -1, _itemCount - 1);
  return sums[_itemCount] - sums[index + 1];
}

#pragma mark - Scroll view

- (void)_attachToScrollView
{
  RCTScrollViewComponentView *scrollComponentView =
      [RCTScrollViewComponentView findScrollViewComponentViewForView:_hostView];
  if (scrollComponentView == _scrollComponentView) {
    return;
  }
  [_scrollComponentView.scrollViewDelegateSplitter removeDelegate:self];
  _scrollComponentView = scrollComponentView;
  _scrollView = scrollComponentView.scrollView;
  [scrollComponentView.scrollViewDelegateSplitter addDelegate:self];
}

- (void)_setContentOffsetY:(CGFloat)y animated:(BOOL)animated
{
  UIScrollView *scrollView = _scrollView;
  _isSettingOffset = YES;
  [scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, y) animated:animated];
  _isSettingOffset = NO;
}

- (CGFloat)_contentOffsetForItemAtIndex:(NSInteger)index
{
  UIScrollView *scrollView = _scrollView;
  CGFloat top = [_hostView convertPoint:CGPointMake(0, [self _topOfItemAtIndex:index]) toView:scrollView].y;
  UIEdgeInsets inset = scrollView.adjustedContentInset;
  CGFloat minOffset = -inset.top;
  CGFloat maxOffset = std::max(minOffset, scrollView.contentSize.height + inset.bottom - scrollView.bounds.size.height);
  return std::clamp(top - inset.top, minOffset, maxOffset);
}

/*
 * The first visible item becomes the anchor.
 */
- (void)_updateAnchor
{
  UIScrollView *scrollView = _scrollView;
  ExpoFabricViewObjC *hostView = _hostView;
  _anchorCell = nil;
  if (scrollView == nil || _cellsByIndex.empty()) {
    return;
  }
  CGFloat visibleTop = [scrollView convertPoint:scrollView.bounds.origin toView:hostView].y;
  for (const auto &[index, cell] : _cellsByIndex) {
    if (CGRectGetMaxY(cell.frame) > visibleTop) {
      _anchorCell = cell;
      _anchorTop = [hostView convertPoint:cell.frame.origin toView:scrollView].y;
      return;
    }
  }
}

#pragma mark - Host view

- (void)hostDidMoveToWindow
{
  if (_hostView.window == nil) {
    if (_mountedCells.count == 0) {
      // React Native can recycle the view for another list.
      [self _resetState];
    }
    return;
  }
  [self _attachToScrollView];
  [_hostView setNeedsLayout];
}

- (void)hostDidLayoutSubviews
{
  ExpoFabricViewObjC *hostView = _hostView;
  CGFloat width = hostView.bounds.size.width;
  if (width != _lastWidth) {
    _lastWidth = width;
    // Mounted items measure again at the new width. Other measurements are
    // out of date.
    for (NSInteger index = 0; index < _itemCount; index++) {
      [self _setMeasuredHeight:-1 atIndex:index];
    }
  }
  [self _readCells];
  _cellsChanged = NO;

  UIScrollView *scrollView = _scrollView;
  if (scrollView != nil) {
    if (_scrollTargetIndex >= 0) {
      // The scroll target replaces the anchor.
      _scrollTargetOffset = [self _contentOffsetForItemAtIndex:_scrollTargetIndex];
      if (std::fabs(_scrollTargetOffset - scrollView.contentOffset.y) > ECLAnchorTolerance) {
        [self _setContentOffsetY:_scrollTargetOffset animated:NO];
      }
    } else if (_animatedTargetIndex < 0) {
      // Setting the offset would stop an animation, so the anchor waits for it.
      ECLCell *anchor = _anchorCell;
      if (anchor != nil && [_mountedCells containsObject:anchor]) {
        CGFloat top = [hostView convertPoint:anchor.frame.origin toView:scrollView].y;
        CGFloat delta = top - _anchorTop;
        if (std::fabs(delta) > ECLAnchorTolerance) {
          [self _setContentOffsetY:scrollView.contentOffset.y + delta animated:NO];
        }
      }
    }
  }
  [self _updateAnchor];
  [self _updateAttachedCells];
  [self _updateRenderRange];
}

#pragma mark - Attached cells

/*
 * Gives the rect near the visible rect, in the host view, where mounted cells
 * go into the host view, and the rect outside of which they go out of it.
 */
- (void)_getAttachRect:(CGRect *)attachRect detachRect:(CGRect *)detachRect
{
  ExpoFabricViewObjC *hostView = _hostView;
  UIScrollView *scrollView = _scrollView;
  CGRect visible;
  CGFloat height;
  if (hostView.window != nil && scrollView != nil && scrollView.bounds.size.height > 0) {
    visible = [scrollView convertRect:scrollView.bounds toView:hostView];
    height = scrollView.bounds.size.height;
  } else {
    // Until the list is in a scroll view, the items at the top are visible.
    height = hostView.window.bounds.size.height ?: UIScreen.mainScreen.bounds.size.height;
    visible = CGRectMake(0, 0, hostView.bounds.size.width, height);
  }
  *attachRect = CGRectInset(visible, 0, -height * ECLAttachDistance);
  *detachRect = CGRectInset(visible, 0, -height * ECLDetachDistance);
}

/*
 * Adds the mounted cells near the visible rect to the host view, and removes
 * the cells far from it. The order of the subviews is not important, because
 * items do not overlap.
 */
- (void)_updateAttachedCells
{
  ExpoFabricViewObjC *hostView = _hostView;
  if (hostView == nil) {
    return;
  }
  CGRect attachRect;
  CGRect detachRect;
  [self _getAttachRect:&attachRect detachRect:&detachRect];
  UIView *focusedView = _focusedView;
  for (ECLCell *cell in _mountedCells) {
    CGRect frame = cell.frame;
    if (cell.superview != hostView) {
      if (ECLIsInVerticalRange(frame, attachRect)) {
        [hostView addSubview:cell];
      }
    } else if (!ECLIsInVerticalRange(frame, detachRect)) {
      // A text input that has focus loses it when it goes out of the window.
      if (focusedView == nil || !focusedView.isFirstResponder || ![focusedView isDescendantOfView:cell]) {
        [cell removeFromSuperview];
      }
    }
  }
}

#pragma mark - Render range

- (IndexRange)_rangeOfItemsFromOffset:(CGFloat)top toOffset:(CGFloat)bottom
{
  if (_itemCount == 0 || bottom < top) {
    return kEmptyRange;
  }
  return {[self _indexOfItemAtOffset:top], [self _indexOfItemAtOffset:bottom]};
}

- (IndexRange)_renderedRange
{
  if (_cellsByIndex.empty()) {
    return kEmptyRange;
  }
  return {_cellsByIndex.begin()->first, _cellsByIndex.rbegin()->first};
}

/*
 * Sends a range request. A synchronous request also gives the range that
 * rendered items can stay in (`keep`): JavaScript keeps the rendered items
 * next to the request, but not outside it.
 */
- (void)_dispatchRange:(IndexRange)range sync:(BOOL)sync keep:(IndexRange)keep
{
  ExpoFabricViewObjC *hostView = _hostView;
  double top = [self _topOfItemAtIndex:range.first];
  double bottom = [self _spaceBelowItemAtIndex:range.last];
  if (sync) {
    [hostView ecl_dispatchSyncRenderRangeChangeWithFirst:(int)range.first
                                                    last:(int)range.last
                                                     top:top
                                                  bottom:bottom
                                               keepFirst:(int)keep.first
                                                keepLast:(int)keep.last
                                                 keepTop:[self _topOfItemAtIndex:keep.first]
                                              keepBottom:[self _spaceBelowItemAtIndex:keep.last]];
  } else {
    [hostView dispatchEvent:@"onRenderRangeChange"
                    payload:@{
                      @"first" : @(range.first),
                      @"last" : @(range.last),
                      @"top" : @(top),
                      @"bottom" : @(bottom),
                      @"sync" : @NO
                    }];
  }
}

/*
 * Requests the items that the visible and prerender rects need.
 *
 * - If rendered items do not cover the visible rect, the request is
 *   synchronous: JavaScript renders the visible items on the main thread
 *   before this frame commits.
 * - Otherwise, if less than half of the prerender distance is rendered, or far
 *   more than the prerender rect is rendered, the request is asynchronous: it
 *   asks for the whole prerender rect, which also unmounts items outside it.
 */
- (void)_updateRenderRange
{
  ExpoFabricViewObjC *hostView = _hostView;
  UIScrollView *scrollView = _scrollView;
  if (_itemCount == 0 || hostView.window == nil || scrollView == nil || ![hostView ecl_hasEventEmitter]) {
    return;
  }
  CGFloat height = scrollView.bounds.size.height;
  if (height <= 0 || hostView.bounds.size.width <= 0) {
    return;
  }

  // The visible rect in the host view.
  CGRect visible = [scrollView convertRect:scrollView.bounds toView:hostView];
  CGFloat top = std::max<CGFloat>(0, CGRectGetMinY(visible));
  CGFloat bottom = std::min(CGRectGetMaxY(visible), hostView.bounds.size.height);
  if (bottom <= top) {
    // The list is not visible.
    return;
  }

  IndexRange rendered = [self _renderedRange];
  BOOL covered = !rendered.isEmpty();
  if (covered && rendered.first > 0) {
    covered = CGRectGetMinY(_cellsByIndex.begin()->second.frame) <= top + 0.5;
  }
  if (covered && rendered.last < _itemCount - 1) {
    covered = CGRectGetMaxY(_cellsByIndex.rbegin()->second.frame) >= bottom - 0.5;
  }

  CGFloat prerenderDistance = height * _prerenderRatio;
  IndexRange prerender = [self _rangeOfItemsFromOffset:top - prerenderDistance toOffset:bottom + prerenderDistance];

  if (!covered) {
    IndexRange visibleRange = [self _rangeOfItemsFromOffset:top toOffset:bottom];
    // Include one more item on each side, so that a small scroll in the next
    // frame does not need another synchronous request.
    IndexRange request = {
        std::max<NSInteger>(0, visibleRange.first - 1), std::min(_itemCount - 1, visibleRange.last + 1)};
    if (!(request == _lastSyncRequest)) {
      _lastSyncRequest = request;
      // Rendered items outside the prerender rect unmount in the same update,
      // so that synchronous updates do not make the rendered range larger and
      // slower to render.
      IndexRange keep = {std::min(request.first, prerender.first), std::max(request.last, prerender.last)};
      [self _dispatchRange:request sync:YES keep:keep];
    }
    return;
  }

  IndexRange minimum = [self _rangeOfItemsFromOffset:top - prerenderDistance / 2
                                            toOffset:bottom + prerenderDistance / 2];

  BOOL needsMore = !rendered.contains(minimum);
  BOOL needsTrim = rendered.size() > 2 * prerender.size() + 4;
  if ((needsMore || needsTrim) && !(prerender == _lastAsyncRequest)) {
    _lastAsyncRequest = prerender;
    [self _dispatchRange:prerender sync:NO keep:prerender];
  }
}

#pragma mark - UIScrollViewDelegate

- (void)scrollViewDidScroll:(UIScrollView *)scrollView
{
  if (scrollView != _scrollView) {
    return;
  }
  if (_scrollTargetIndex >= 0 && !_isSettingOffset &&
      std::fabs(scrollView.contentOffset.y - _scrollTargetOffset) > 1) {
    // Something else scrolled the list (for example, a tap on the status bar).
    _scrollTargetIndex = -1;
  }
  // The frames of the cells are current, so the cells that become visible go
  // into the host view in this frame, also when the host must lay out.
  [self _updateAttachedCells];
  if (!_cellsChanged) {
    [self _updateAnchor];
    [self _updateRenderRange];
  }
}

- (void)scrollViewWillBeginDragging:(UIScrollView *)scrollView
{
  _scrollTargetIndex = -1;
  _animatedTargetIndex = -1;
}

- (void)scrollViewDidEndScrollingAnimation:(UIScrollView *)scrollView
{
  if (scrollView != _scrollView || _animatedTargetIndex < 0) {
    return;
  }
  // Item heights that were measured during the animation moved the target.
  // Go to its position now, and keep it there as heights change, as a scroll
  // without animation does.
  _scrollTargetIndex = _animatedTargetIndex;
  _animatedTargetIndex = -1;
  _scrollTargetOffset = [self _contentOffsetForItemAtIndex:_scrollTargetIndex];
  if (std::fabs(_scrollTargetOffset - scrollView.contentOffset.y) > ECLAnchorTolerance) {
    [self _setContentOffsetY:_scrollTargetOffset animated:NO];
  }
}

#pragma mark - Commands

- (void)scrollToIndex:(NSInteger)index animated:(BOOL)animated
{
  if (_itemCount == 0) {
    return;
  }
  index = std::clamp<NSInteger>(index, 0, _itemCount - 1);
  UIScrollView *scrollView = _scrollView;
  if (scrollView == nil || scrollView.bounds.size.height <= 0) {
    // The next layout scrolls to the target, when the list is in a scroll view.
    _scrollTargetIndex = index;
    _animatedTargetIndex = -1;
    [_hostView setNeedsLayout];
    return;
  }
  CGFloat target = [self _contentOffsetForItemAtIndex:index];
  if (!animated) {
    _scrollTargetIndex = index;
    _scrollTargetOffset = target;
    _animatedTargetIndex = -1;
    [self _setContentOffsetY:target animated:NO];
    return;
  }

  // The animation goes to the estimated position of the item. The position
  // can change while the animation runs, so the list goes to the item again
  // when the animation ends (see `scrollViewDidEndScrollingAnimation:`).
  _scrollTargetIndex = -1;
  _animatedTargetIndex = index;
  CGFloat offset = scrollView.contentOffset.y;
  CGFloat height = scrollView.bounds.size.height;
  if (std::fabs(target - offset) <= 0.5) {
    // There is no animation, so the animation does not end.
    _scrollTargetIndex = index;
    _scrollTargetOffset = target;
    _animatedTargetIndex = -1;
    return;
  }
  // A long animation passes many items that are not rendered. Jump without
  // animation to one screen from the target, and animate only that screen.
  if (height > 0 && std::fabs(target - offset) > 2 * height) {
    CGFloat start = target > offset ? target - height : target + height;
    [self _setContentOffsetY:start animated:NO];
  }
  [self _setContentOffsetY:target animated:YES];
}

@end

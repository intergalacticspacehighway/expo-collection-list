// Copyright (c) intergalacticspacehighway. MIT license.

#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/*
 * A native view that holds one rendered item: the `<CollectionListCell>`
 * component view.
 */
@protocol ECLCollectionListCell <NSObject>
// Index of the item that the cell renders, or -1.
@property (nonatomic, readonly) NSInteger itemIndex;
@end

/*
 * Scrolls a list with a `UICollectionView`, and asks JavaScript for the items
 * that it needs.
 *
 * The list does not add the item views as subviews; it hosts each one in the
 * `UICollectionViewCell` for its index. Item positions come from the measured
 * height of each rendered item and an estimate for the others.
 *
 * When an item in the visible rect is not rendered, the list asks JavaScript
 * to render it with a synchronous event: React renders and mounts it on the
 * main thread before Core Animation commits the frame. Items in the prerender
 * rect are requested with an asynchronous event.
 *
 * The list sends the scroll events of a React Native `ScrollView` (`onScroll`,
 * `onScrollBeginDrag`, `onScrollEndDrag`, `onMomentumScrollBegin` and
 * `onMomentumScrollEnd`), with the same payloads.
 */
@interface ECLCollectionListController : NSObject

/*
 * `hostView` must be the Expo Fabric view of the list. The controller adds the
 * collection view to it and dispatches `onRenderRangeChange` through it.
 */
- (instancetype)initWithHostView:(UIView *)hostView NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

@property (nonatomic, readonly) UICollectionView *collectionView;

- (void)setItemCount:(NSInteger)itemCount NS_SWIFT_NAME(setItemCount(_:));
- (void)setEstimatedItemSize:(CGFloat)estimatedItemSize NS_SWIFT_NAME(setEstimatedItemSize(_:));
- (void)setPrerenderRatio:(CGFloat)prerenderRatio NS_SWIFT_NAME(setPrerenderRatio(_:));
- (void)setShowsVerticalScrollIndicator:(BOOL)showsVerticalScrollIndicator
    NS_SWIFT_NAME(setShowsVerticalScrollIndicator(_:));
// Indices of the items that stick to the top of the list, as in a React
// Native `ScrollView`.
- (void)setStickyHeaderIndices:(NSArray<NSNumber *> *)stickyHeaderIndices
    NS_SWIFT_NAME(setStickyHeaderIndices(_:));
// The index to show at the top of the list in its first layout, or -1, as in a
// `FlatList`.
- (void)setInitialScrollIndex:(NSInteger)initialScrollIndex NS_SWIFT_NAME(setInitialScrollIndex(_:));
- (void)setInitialScrollAtEnd:(BOOL)initialScrollAtEnd NS_SWIFT_NAME(setInitialScrollAtEnd(_:));
// The minimum time between two `onScroll` events, in milliseconds, as in a
// React Native `ScrollView`.
- (void)setScrollEventThrottle:(double)scrollEventThrottle NS_SWIFT_NAME(setScrollEventThrottle(_:));
// Whether JavaScript has an `onScroll`. Without one, the list sends only the
// first scroll event of each drag, which the responder system needs.
- (void)setScrollEventsEnabled:(BOOL)scrollEventsEnabled NS_SWIFT_NAME(setScrollEventsEnabled(_:));
// Distances from the end and the start, in visible lengths, at which the list
// sends `onEndReached` and `onStartReached`, or -1 for no event.
- (void)setOnEndReachedThreshold:(CGFloat)threshold NS_SWIFT_NAME(setOnEndReachedThreshold(_:));
- (void)setOnStartReachedThreshold:(CGFloat)threshold NS_SWIFT_NAME(setOnStartReachedThreshold(_:));
// The fraction of an item (or, in area mode, of the visible area) that must be
// visible for the item to be viewable, or -1 for no `onViewableRangeChange`.
- (void)setViewabilityThreshold:(CGFloat)threshold NS_SWIFT_NAME(setViewabilityThreshold(_:));
- (void)setViewabilityAreaMode:(BOOL)areaMode NS_SWIFT_NAME(setViewabilityAreaMode(_:));
// When the end of the content is within this distance before an update that
// makes the content taller, the list goes to the end, or -1.
- (void)setAutoscrollToEndThreshold:(CGFloat)threshold NS_SWIFT_NAME(setAutoscrollToEndThreshold(_:));
// `count` items were inserted at `index`. The id changes for each insert. The
// items on the screen keep their position.
// The content offset of the first layout when there is no initial scroll
// index, or NaN.
- (void)setInitialScrollOffset:(CGFloat)offset NS_SWIFT_NAME(setInitialScrollOffset(_:));
// As in a React Native `ScrollView`. Only the top and bottom of `contentInset`
// are used. Offsets, `scrollToIndex` and the end and start distances use the
// adjusted content inset, which also has the automatic insets.
- (void)setContentInset:(UIEdgeInsets)inset NS_SWIFT_NAME(setContentInset(_:));
- (void)setScrollIndicatorInsets:(UIEdgeInsets)inset NS_SWIFT_NAME(setScrollIndicatorInsets(_:));
- (void)setAutomaticallyAdjustsScrollIndicatorInsets:(BOOL)adjusts
    NS_SWIFT_NAME(setAutomaticallyAdjustsScrollIndicatorInsets(_:));
- (void)setContentInsetAdjustmentBehavior:(UIScrollViewContentInsetAdjustmentBehavior)behavior
    NS_SWIFT_NAME(setContentInsetAdjustmentBehavior(_:));
- (void)setKeyboardDismissMode:(UIScrollViewKeyboardDismissMode)mode NS_SWIFT_NAME(setKeyboardDismissMode(_:));
- (void)setItemsInsertedWithId:(NSInteger)insertId
                       atIndex:(NSInteger)index
                         count:(NSInteger)count NS_SWIFT_NAME(setItemsInserted(id:index:count:));

- (void)mountCell:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(mountCell(_:));
- (void)unmountCell:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(unmountCell(_:));
- (void)cellDidChangeIndex:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(cellDidChangeIndex(_:));
- (void)cellDidChangeHeight:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(cellDidChangeHeight(_:));

- (void)hostDidLayoutSubviews;
- (void)hostDidMoveToWindow;

// Scrolls so that the item at `index` is at `viewPosition` in the visible rect
// (0 is the top, 1 the bottom), moved down by `viewOffset`, as in a `FlatList`.
- (void)scrollToIndex:(NSInteger)index
             animated:(BOOL)animated
         viewPosition:(CGFloat)viewPosition
           viewOffset:(CGFloat)viewOffset NS_SWIFT_NAME(scrollToIndex(_:animated:viewPosition:viewOffset:));
- (void)scrollToOffset:(CGFloat)offset animated:(BOOL)animated NS_SWIFT_NAME(scrollToOffset(_:animated:));

@end

NS_ASSUME_NONNULL_END

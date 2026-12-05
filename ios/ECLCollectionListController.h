// Copyright (c) intergalacticspacehighway. MIT license.

#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@class ECLCollectionListController;

/*
 * A native view that holds one rendered item: the `<CollectionListCell>`
 * component view.
 */
@protocol ECLCollectionListCell <NSObject>
// Index of the item that the cell renders, or -1.
@property (nonatomic, readonly) NSInteger itemIndex;
// The controller of the list that the cell is mounted in. The controller sets it.
@property (nonatomic, weak, nullable) ECLCollectionListController *controller;
@end

/*
 * Watches the React Native `ScrollView` that the list is in, and asks
 * JavaScript for the items that it needs.
 *
 * The host view is a child of the scroll view's content. Its children are the
 * rendered items, and Yoga lays them out one below the other, with padding
 * above and below for the items that are not rendered. The controller does
 * not move views. It keeps the measured height of each item, gives JavaScript
 * the padding for each range, and changes the scroll position when items
 * above the visible rect change height.
 *
 * Mounted items are in the host view only when they are near the visible
 * rect, as in a `UICollectionView`. A view that goes into or out of a window
 * takes much time (for example, each `UIControl`), so items that are rendered
 * ahead do not go into the window until the list scrolls near them.
 *
 * When the visible rect is not covered by rendered items, the controller asks
 * JavaScript to render them with a synchronous event: React renders and mounts
 * them on the main thread before Core Animation commits the frame. Items in the
 * prerender rect are requested with an asynchronous event.
 */
@interface ECLCollectionListController : NSObject

/*
 * `hostView` must be the Expo Fabric view of the list. The controller
 * dispatches `onRenderRangeChange` through it.
 */
- (instancetype)initWithHostView:(UIView *)hostView NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;

- (void)setItemCount:(NSInteger)itemCount NS_SWIFT_NAME(setItemCount(_:));
- (void)setEstimatedItemSize:(CGFloat)estimatedItemSize NS_SWIFT_NAME(setEstimatedItemSize(_:));
- (void)setPrerenderRatio:(CGFloat)prerenderRatio NS_SWIFT_NAME(setPrerenderRatio(_:));

- (void)cellDidMount:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(cellDidMount(_:));
- (void)cellDidUnmount:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(cellDidUnmount(_:));
// The cell's index changed. Frame changes are found without a call.
- (void)cellDidChange:(UIView<ECLCollectionListCell> *)cell NS_SWIFT_NAME(cellDidChange(_:));

- (void)hostDidLayoutSubviews;
- (void)hostDidMoveToWindow;

- (void)scrollToIndex:(NSInteger)index animated:(BOOL)animated NS_SWIFT_NAME(scrollToIndex(_:animated:));

@end

NS_ASSUME_NONNULL_END

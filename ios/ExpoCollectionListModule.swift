// Copyright (c) intergalacticspacehighway. MIT license.

import ExpoModulesCore

public class ExpoCollectionListModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoCollectionList")

    View(CollectionListView.self) {
      Events(
        "onRenderRangeChange",
        "onScroll",
        "onScrollBeginDrag",
        "onScrollEndDrag",
        "onMomentumScrollBegin",
        "onMomentumScrollEnd",
        "onEndReached",
        "onStartReached",
        "onViewableRangeChange"
      )

      Prop("itemCount") { (view: CollectionListView, itemCount: Int) in
        view.controller.setItemCount(itemCount)
      }

      Prop("estimatedItemSize") { (view: CollectionListView, size: Double?) in
        view.controller.setEstimatedItemSize(CGFloat(size ?? 50))
      }

      Prop("prerenderRatio") { (view: CollectionListView, ratio: Double?) in
        view.controller.setPrerenderRatio(CGFloat(ratio ?? 1))
      }

      Prop("scrollEventThrottle") { (view: CollectionListView, throttle: Double?) in
        view.controller.setScrollEventThrottle(throttle ?? 0)
      }

      Prop("scrollEventsEnabled") { (view: CollectionListView, enabled: Bool?) in
        view.controller.setScrollEventsEnabled(enabled ?? true)
      }

      Prop("initialScrollIndex") { (view: CollectionListView, index: Int?) in
        view.controller.setInitialScrollIndex(index ?? -1)
      }

      Prop("stickyHeaderIndices") { (view: CollectionListView, indices: [Int]?) in
        view.controller.setStickyHeaderIndices((indices ?? []).map { NSNumber(value: $0) })
      }

      Prop("onEndReachedThreshold") { (view: CollectionListView, threshold: Double?) in
        view.controller.setOnEndReachedThreshold(CGFloat(threshold ?? -1))
      }

      Prop("onStartReachedThreshold") { (view: CollectionListView, threshold: Double?) in
        view.controller.setOnStartReachedThreshold(CGFloat(threshold ?? -1))
      }

      Prop("viewabilityThreshold") { (view: CollectionListView, threshold: Double?) in
        view.controller.setViewabilityThreshold(CGFloat(threshold ?? -1))
      }

      Prop("viewabilityAreaMode") { (view: CollectionListView, areaMode: Bool?) in
        view.controller.setViewabilityAreaMode(areaMode ?? false)
      }

      Prop("autoscrollToEndThreshold") { (view: CollectionListView, threshold: Double?) in
        view.controller.setAutoscrollToEndThreshold(CGFloat(threshold ?? -1))
      }

      // [id, index, count]
      Prop("itemsInserted") { (view: CollectionListView, insert: [Int]?) in
        guard let insert, insert.count == 3 else {
          return
        }
        view.controller.setItemsInserted(id: insert[0], index: insert[1], count: insert[2])
      }

      Prop("showsVerticalScrollIndicator") { (view: CollectionListView, shows: Bool?) in
        view.controller.setShowsVerticalScrollIndicator(shows ?? true)
      }

      AsyncFunction("scrollToIndex") {
        (view: CollectionListView, index: Int, animated: Bool, viewPosition: Double, viewOffset: Double) in
        view.controller.scrollToIndex(
          index, animated: animated, viewPosition: CGFloat(viewPosition), viewOffset: CGFloat(viewOffset))
      }

      AsyncFunction("scrollToOffset") { (view: CollectionListView, offset: Double, animated: Bool) in
        view.controller.scrollToOffset(CGFloat(offset), animated: animated)
      }
    }
  }
}

public class ExpoCollectionListCellModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoCollectionListCell")

    View(CollectionListCellView.self) {
      Prop("index") { (view: CollectionListCellView, index: Int) in
        view.setItemIndex(index)
      }
    }
  }
}

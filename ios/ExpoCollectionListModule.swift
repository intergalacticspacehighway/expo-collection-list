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
        "onMomentumScrollEnd"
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

      Prop("initialScrollIndex") { (view: CollectionListView, index: Int?) in
        view.controller.setInitialScrollIndex(index ?? -1)
      }

      Prop("stickyHeaderIndices") { (view: CollectionListView, indices: [Int]?) in
        view.controller.setStickyHeaderIndices((indices ?? []).map { NSNumber(value: $0) })
      }

      Prop("showsVerticalScrollIndicator") { (view: CollectionListView, shows: Bool?) in
        view.controller.setShowsVerticalScrollIndicator(shows ?? true)
      }

      AsyncFunction("scrollToIndex") { (view: CollectionListView, index: Int, animated: Bool) in
        view.controller.scrollToIndex(index, animated: animated)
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

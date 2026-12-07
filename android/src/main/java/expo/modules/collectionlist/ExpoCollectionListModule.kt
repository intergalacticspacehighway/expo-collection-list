// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExpoCollectionListModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoCollectionList")

    View(CollectionListView::class) {
      // The list sends the scroll events with the React Native `ScrollEvent`, which has the same
      // event names.
      Events(
        "onRenderRangeChange",
        "onScroll",
        "onScrollBeginDrag",
        "onScrollEndDrag",
        "onMomentumScrollBegin",
        "onMomentumScrollEnd",
        "onEndReached",
        "onStartReached",
        "onViewableRangeChange",
        "onListLoad",
      )

      Prop("itemCount") { view: CollectionListView, itemCount: Int ->
        view.setItemCount(itemCount)
      }

      Prop("estimatedItemSize") { view: CollectionListView, size: Double? ->
        view.setEstimatedItemSize((size ?: 50.0).toFloat())
      }

      Prop("prerenderRatio") { view: CollectionListView, ratio: Double? ->
        view.setPrerenderRatio((ratio ?: 1.0).toFloat())
      }

      Prop("scrollEventThrottle") { view: CollectionListView, throttle: Int? ->
        view.setScrollEventThrottle(throttle ?: 0)
      }

      Prop("scrollEventsEnabled") { view: CollectionListView, enabled: Boolean? ->
        view.scrollEventsEnabled = enabled ?: true
      }

      Prop("initialScrollIndex") { view: CollectionListView, index: Int? ->
        view.setInitialScrollIndex(index ?: -1)
      }
      Prop("initialScrollAtEnd") { view: CollectionListView, atEnd: Boolean? ->
        view.setInitialScrollAtEnd(atEnd ?: false)
      }

      Prop("stickyHeaderIndices") { view: CollectionListView, indices: List<Int>? ->
        view.setStickyHeaderIndices(indices ?: emptyList())
      }

      Prop("onEndReachedThreshold") { view: CollectionListView, threshold: Double? ->
        view.setOnEndReachedThreshold((threshold ?: -1.0).toFloat())
      }

      Prop("onStartReachedThreshold") { view: CollectionListView, threshold: Double? ->
        view.setOnStartReachedThreshold((threshold ?: -1.0).toFloat())
      }

      Prop("viewabilityThreshold") { view: CollectionListView, threshold: Double? ->
        view.setViewabilityThreshold((threshold ?: -1.0).toFloat())
      }

      Prop("viewabilityAreaMode") { view: CollectionListView, areaMode: Boolean? ->
        view.setViewabilityAreaMode(areaMode ?: false)
      }

      Prop("autoscrollToEndThreshold") { view: CollectionListView, threshold: Double? ->
        view.setAutoscrollToEndThreshold((threshold ?: -1.0).toFloat())
      }

      // [id, index, count]
      Prop("itemsInserted") { view: CollectionListView, insert: List<Int>? ->
        if (insert != null && insert.size == 3) {
          view.setItemsInserted(insert[0], insert[1], insert[2])
        }
      }

      Prop("initialScrollOffset") { view: CollectionListView, offset: Double? ->
        view.setInitialScrollOffset(offset?.toFloat() ?: -1f)
      }

      Prop("showsVerticalScrollIndicator") { view: CollectionListView, shows: Boolean? ->
        view.setShowsVerticalScrollIndicator(shows ?: true)
      }

      AsyncFunction("scrollToIndex") {
        view: CollectionListView, index: Int, animated: Boolean, viewPosition: Double, viewOffset: Double ->
        view.scrollToIndex(index, animated, viewPosition.toFloat(), viewOffset.toFloat())
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("scrollToOffset") { view: CollectionListView, offset: Double, animated: Boolean ->
        view.scrollToOffset(offset.toFloat(), animated)
      }.runOnQueue(Queues.MAIN)

      // The list hosts each item view in the RecyclerView item for its index, not as a direct
      // child, so it keeps the React children itself.
      GroupView<CollectionListView> {
        AddChildView { parent, child: CollectionListCellView, index ->
          parent.addCell(child, index)
        }
        GetChildCount { parent ->
          parent.cellCount
        }
        GetChildViewAt { parent, index ->
          parent.cellAt(index)
        }
        RemoveChildView { parent, child: CollectionListCellView ->
          parent.removeCell(child)
        }
        RemoveChildViewAt { parent, index ->
          parent.removeCellAt(index)
        }
      }
    }
  }
}

class ExpoCollectionListCellModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoCollectionListCell")

    View(CollectionListCellView::class) {
      Prop("index") { view: CollectionListCellView, index: Int ->
        view.setItemIndex(index)
      }
    }
  }
}

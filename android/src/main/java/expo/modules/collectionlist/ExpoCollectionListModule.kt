// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import android.view.View
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExpoCollectionListModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoCollectionList")

    View(CollectionListView::class) {
      Events("onRenderRangeChange")

      Prop("itemCount") { view: CollectionListView, itemCount: Int ->
        view.setItemCount(itemCount)
      }

      Prop("estimatedItemSize") { view: CollectionListView, size: Double? ->
        view.setEstimatedItemSize((size ?: 50.0).toFloat())
      }

      Prop("prerenderRatio") { view: CollectionListView, ratio: Double? ->
        view.setPrerenderRatio((ratio ?: 1.0).toFloat())
      }

      AsyncFunction("scrollToIndex") { view: CollectionListView, index: Int, animated: Boolean ->
        view.scrollToIndex(index, animated)
      }.runOnQueue(Queues.MAIN)

      // The children are the rendered items. The list must know when they mount and unmount.
      GroupView<CollectionListView> {
        AddChildView { parent, child: View, index ->
          parent.addView(child, index)
          (child as? CollectionListCellView)?.let { parent.cellDidMount(it) }
        }
        GetChildCount { parent ->
          parent.childCount
        }
        GetChildViewAt { parent, index ->
          parent.getChildAt(index)
        }
        RemoveChildView { parent, child: View ->
          (child as? CollectionListCellView)?.let { parent.cellDidUnmount(it) }
          parent.removeView(child)
        }
        RemoveChildViewAt { parent, index ->
          val child = parent.getChildAt(index)
          (child as? CollectionListCellView)?.let { parent.cellDidUnmount(it) }
          parent.removeViewAt(index)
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

// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * The native view of one rendered item. Fabric lays out the view and its children, so it does not
 * do an Android layout pass.
 */
class CollectionListCellView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var itemIndex: Int = -1
    private set

  internal var list: CollectionListView? = null

  fun setItemIndex(index: Int) {
    if (index == itemIndex) {
      return
    }
    itemIndex = index
    list?.cellDidChange()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    // Fabric lays out the children. The list must know when an item moves or changes height, to
    // keep the visible item in place.
    if (changed) {
      list?.cellDidChange()
    }
  }
}

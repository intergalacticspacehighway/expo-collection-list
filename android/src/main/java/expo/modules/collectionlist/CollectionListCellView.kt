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

  /**
   * True after Fabric lays out the view for the first time. Until then, its height is 0. This is not
   * `isLaidOut`: Android clears that when the view is detached, and the list moves cells between
   * RecyclerView items, but Fabric does not lay out a moved cell again.
   */
  internal var hasLayout = false
    private set

  fun setItemIndex(index: Int) {
    if (index == itemIndex) {
      return
    }
    itemIndex = index
    list?.cellDidChangeIndex(this)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    // Fabric lays out the children.
    hasLayout = true
  }

  override fun requestLayout() {
    // Fabric lays out this view. The request must not reach the list item.
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (h != oldh) {
      list?.cellDidChangeHeight(this)
    }
  }
}

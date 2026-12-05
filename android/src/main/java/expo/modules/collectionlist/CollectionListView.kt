// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import android.animation.ValueAnimator
import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.animation.DecelerateInterpolator
import android.widget.ScrollView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.views.scroll.ReactScrollViewHelper
import com.facebook.react.views.scroll.ScrollEventType
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.TreeMap
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The native view of `<CollectionList>`.
 *
 * It is in the content of a React Native `ScrollView`, and its children are `<CollectionListCell>`
 * views, one for each rendered item. Yoga lays them out one below the other, with padding above and
 * below for the items that are not rendered. This view does not move views. It keeps the measured
 * height of each item, gives JavaScript the padding for each range, and changes the scroll position
 * when items above the visible rect change height.
 *
 * When rendered items do not cover the visible rect, the list asks JavaScript to render them with a
 * synchronous event, which React renders and mounts on the UI thread before the frame draws. Items
 * in the prerender rect are requested with an asynchronous event.
 */
class CollectionListView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onRenderRangeChange by EventDispatcher<Map<String, Any>>()

  private var itemCount = 0
  private var estimatedItemSize = PixelUtil.toPixelFromDIP(50f)
  private var prerenderRatio = 1f

  // Measured height of each item in pixels, or -1 if it is not measured.
  private var heights = IntArray(0)
  private var measuredSum = 0L
  private var measuredCount = 0
  // `sums[i]` is the height of the items before item `i`, with the estimate for items that are not
  // measured. It gives the space for items that are not rendered.
  private var sums = FloatArray(1)
  private var sumsDirtyFrom = Int.MAX_VALUE
  private var appliedEstimate = estimatedItemSize

  // Mounted cells, and the mounted cells with an index by index.
  private val mountedCells = LinkedHashSet<CollectionListCellView>()
  private val cellsByIndex = TreeMap<Int, CollectionListCellView>()
  private var lastWidth = 0
  // True from a change to the cells until the next update.
  private var cellsChanged = false

  private var scrollView: ScrollView? = null
  private var lastScrollY = 0
  private var lastScrollDelta = 0

  // The first visible item, and its top in the scroll view's content. When the item moves (because
  // items above it changed), the scroll position moves by the same amount.
  private var anchorCell: CollectionListCellView? = null
  private var anchorTop = 0

  // Last range requests. A request is not sent again until the mounted cells change, so that a
  // request that JavaScript does not fulfill does not repeat every frame.
  private var lastSyncRequest: IntRange? = null
  private var lastAsyncRequest: IntRange? = null

  // The item that `scrollToIndex` scrolled to, or -1. Its position is an estimate until it is
  // rendered, so the list scrolls to it again after each update until something else scrolls it.
  private var scrollTargetIndex = -1
  private var scrollTargetOffset = 0
  private var scrollAnimator: ValueAnimator? = null

  // `requestLayout` can run in the superclass constructor, before the fields above exist.
  private var isInitialized = false

  // Applies updates in each frame, before it draws.
  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    // A synchronous request mounts cells during the update. Update again, so that the frame draws
    // them and keeps the anchor in place.
    var passes = 0
    do {
      cellsChanged = false
      update()
      passes++
    } while (cellsChanged && passes < MAX_UPDATE_PASSES)
    true
  }

  private val scrollListener =
    object : ReactScrollViewHelper.ScrollListener {
      override fun onScroll(
        scrollView: ViewGroup?,
        scrollEventType: ScrollEventType?,
        xVelocity: Float,
        yVelocity: Float,
      ) {
        if (scrollView === this@CollectionListView.scrollView && scrollEventType == ScrollEventType.BEGIN_DRAG) {
          // The user scrolls the list.
          scrollTargetIndex = -1
          scrollAnimator?.cancel()
        }
      }

      override fun onLayout(scrollView: ViewGroup?) = Unit
    }

  init {
    isInitialized = true
  }

  // MARK: - Props

  fun setItemCount(count: Int) {
    val newCount = max(0, count)
    if (newCount == itemCount) {
      return
    }
    for (index in newCount until itemCount) {
      setMeasuredHeight(index, -1)
    }
    heights =
      heights.copyOf(newCount).also { array ->
        for (index in itemCount until newCount) {
          array[index] = -1
        }
      }
    itemCount = newCount
    sumsDirtyFrom = 0
    scrollTargetIndex = -1
    cellsDidChange()
  }

  fun setEstimatedItemSize(size: Float) {
    if (size > 0) {
      estimatedItemSize = PixelUtil.toPixelFromDIP(size)
      sumsDirtyFrom = 0
      cellsDidChange()
    }
  }

  fun setPrerenderRatio(ratio: Float) {
    prerenderRatio = max(0f, ratio)
  }

  // MARK: - Cells

  internal fun cellDidMount(cell: CollectionListCellView) {
    mountedCells.add(cell)
    cell.list = this
    cellsDidChange()
  }

  internal fun cellDidUnmount(cell: CollectionListCellView) {
    mountedCells.remove(cell)
    cell.list = null
    cellsDidChange()
  }

  internal fun cellDidChange() {
    // Fabric lays out the cell, and Expo applies props after layout, so cells are read again in the
    // next update.
    cellsDidChange()
  }

  private fun cellsDidChange() {
    if (!isInitialized) {
      return
    }
    lastSyncRequest = null
    lastAsyncRequest = null
    cellsChanged = true
    // React Native views do not pass layout requests up to the window, so an invalidation makes sure
    // that a traversal runs, and the pre-draw listener updates in this frame.
    invalidate()
  }

  /** Maps the mounted cells by index and records their heights. */
  private fun readCells() {
    cellsByIndex.clear()
    for (cell in mountedCells) {
      val index = cell.itemIndex
      if (index in 0 until itemCount) {
        cellsByIndex[index] = cell
        setMeasuredHeight(index, cell.height)
      }
    }
  }

  // MARK: - Heights

  private fun setMeasuredHeight(index: Int, height: Int) {
    if (index < 0 || index >= heights.size) {
      return
    }
    val oldHeight = heights[index]
    if (oldHeight == height) {
      return
    }
    if (oldHeight >= 0) {
      measuredSum -= oldHeight
      measuredCount--
    }
    if (height >= 0) {
      measuredSum += height
      measuredCount++
    }
    heights[index] = height
    sumsDirtyFrom = min(sumsDirtyFrom, index)
  }

  private fun sums(): FloatArray {
    val estimate = if (measuredCount > 0) measuredSum.toFloat() / measuredCount else estimatedItemSize
    // The mean measured height replaces the estimate only after it moves by more than a pixel, so
    // that each measurement does not change the estimated space.
    if (abs(estimate - appliedEstimate) > 1f) {
      appliedEstimate = estimate
      sumsDirtyFrom = 0
    }
    if (sums.size != itemCount + 1) {
      sums = sums.copyOf(itemCount + 1)
      sumsDirtyFrom = 0
    }
    if (sumsDirtyFrom != Int.MAX_VALUE) {
      sums[0] = 0f
      for (index in min(sumsDirtyFrom, itemCount) until itemCount) {
        val height = heights[index]
        sums[index + 1] = sums[index] + if (height >= 0) height.toFloat() else appliedEstimate
      }
      sumsDirtyFrom = Int.MAX_VALUE
    }
    return sums
  }

  // MARK: - Positions

  // Positions are in pixels in this view. Rendered items are where Yoga put them. Items above and
  // below them are where the measured heights and the estimate put them, starting from the nearest
  // rendered item.

  private fun topOfItem(index: Int): Float {
    val sums = sums()
    val i = index.coerceIn(0, itemCount)
    if (cellsByIndex.isEmpty()) {
      return sums[i]
    }
    val first = cellsByIndex.firstKey()
    val last = cellsByIndex.lastKey()
    return when {
      i < first -> if (i == 0) 0f else max(0f, cellsByIndex.firstEntry()!!.value.top - (sums[first] - sums[i]))
      i > last -> cellsByIndex.lastEntry()!!.value.bottom + (sums[i] - sums[last + 1])
      else -> cellsByIndex[i]?.top?.toFloat() ?: sums[i]
    }
  }

  /** Returns the item at `offset`: the first item whose bottom is below it. */
  private fun indexOfItemAt(offset: Float): Int {
    if (itemCount == 0) {
      return 0
    }
    val sums = sums()
    // The last index in [from, to] whose top (in `sums`) is at or above `sum`.
    fun search(from: Int, to: Int, sum: Float): Int {
      var low = from
      var high = to
      while (low < high) {
        val mid = (low + high + 1) ushr 1
        if (sums[mid] <= sum) low = mid else high = mid - 1
      }
      return low
    }
    if (cellsByIndex.isEmpty()) {
      return search(0, itemCount - 1, offset)
    }
    val first = cellsByIndex.firstKey()
    val last = cellsByIndex.lastKey()
    val renderedTop = cellsByIndex.firstEntry()!!.value.top
    val renderedBottom = cellsByIndex.lastEntry()!!.value.bottom
    return when {
      offset < renderedTop -> if (first == 0) 0 else search(0, first - 1, sums[first] - (renderedTop - offset))
      offset >= renderedBottom ->
        if (last == itemCount - 1) last else search(last + 1, itemCount - 1, sums[last + 1] + (offset - renderedBottom))
      else -> cellsByIndex.entries.firstOrNull { it.value.bottom > offset }?.key ?: last
    }
  }

  private fun spaceBelowItem(index: Int): Float {
    val sums = sums()
    val i = index.coerceIn(-1, itemCount - 1)
    return sums[itemCount] - sums[i + 1]
  }

  // MARK: - Scroll view

  private fun findScrollView(): ScrollView? {
    var parent = parent
    while (parent != null) {
      if (parent is ScrollView) {
        return parent
      }
      parent = parent.parent
    }
    return null
  }

  /** The top of this view in the scroll view's content. */
  private fun topInScrollContent(scrollView: ScrollView): Int {
    var top = 0
    var view: View = this
    while (view.parent !== scrollView) {
      top += view.top
      view = view.parent as? View ?: return top
    }
    return top + view.top
  }

  private fun scrollListTo(y: Int, preserveMomentum: Boolean) {
    val scrollView = scrollView ?: return
    val smooth = scrollView as? ReactScrollViewHelper.HasSmoothScroll
    if (preserveMomentum && smooth != null) {
      smooth.scrollToPreservingMomentum(scrollView.scrollX, y)
    } else {
      scrollView.scrollTo(scrollView.scrollX, y)
    }
    lastScrollY = scrollView.scrollY
  }

  /**
   * Stops a fling. `ScrollView` has no method for it: `smoothScrollBy` starts an animation if the
   * last scroll was more than 250 ms ago, and stops the current one otherwise. The first call can
   * start an animation of length zero, which would keep the scroll position, so the second call
   * stops it.
   */
  private fun stopFling(scrollView: ScrollView) {
    scrollView.smoothScrollBy(0, 0)
    scrollView.smoothScrollBy(0, 0)
  }

  private fun contentOffsetForItem(index: Int, scrollView: ScrollView): Int {
    val top = topInScrollContent(scrollView) + topOfItem(index).roundToInt()
    val content = scrollView.getChildAt(0)
    val maxOffset = max(0, (content?.height ?: 0) - scrollView.height + scrollView.paddingBottom)
    return top.coerceIn(0, maxOffset)
  }

  /** The first visible item becomes the anchor. */
  private fun updateAnchor(scrollView: ScrollView) {
    anchorCell = null
    val hostTop = topInScrollContent(scrollView)
    val visibleTop = scrollView.scrollY - hostTop
    for (cell in cellsByIndex.values) {
      if (cell.bottom > visibleTop) {
        anchorCell = cell
        anchorTop = hostTop + cell.top
        return
      }
    }
  }

  // MARK: - Updates

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(preDrawListener)
    ReactScrollViewHelper.addScrollListener(scrollListener)
    scrollView = null
    cellsDidChange()
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(preDrawListener)
    ReactScrollViewHelper.removeScrollListener(scrollListener)
    scrollAnimator?.cancel()
    scrollView = null
    super.onDetachedFromWindow()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    // Fabric lays out the cells.
    if (changed) {
      cellsDidChange()
    }
  }

  private fun update() {
    if (width != lastWidth) {
      lastWidth = width
      // Mounted items measure again at the new width. Other measurements are out of date.
      for (index in 0 until itemCount) {
        setMeasuredHeight(index, -1)
      }
    }
    readCells()
    val scrollView = scrollView ?: findScrollView()?.also { scrollView = it; lastScrollY = it.scrollY } ?: return

    val scrollY = scrollView.scrollY
    if (scrollY != lastScrollY) {
      lastScrollDelta = scrollY - lastScrollY
      lastScrollY = scrollY
      if (scrollTargetIndex >= 0 && scrollTargetOffset >= 0 && scrollAnimator == null && abs(scrollY - scrollTargetOffset) > 1) {
        // Something else scrolled the list.
        scrollTargetIndex = -1
      }
    } else {
      lastScrollDelta = 0
    }

    if (scrollAnimator != null) {
      // The animation moves to the item. The anchor waits for it.
    } else if (scrollTargetIndex >= 0) {
      // The scroll target replaces the anchor.
      scrollTargetOffset = contentOffsetForItem(scrollTargetIndex, scrollView)
      if (scrollTargetOffset != scrollView.scrollY) {
        scrollListTo(scrollTargetOffset, preserveMomentum = false)
      }
    } else {
      val anchor = anchorCell
      if (anchor != null && anchor.parent === this && mountedCells.contains(anchor)) {
        val delta = topInScrollContent(scrollView) + anchor.top - anchorTop
        if (delta != 0) {
          scrollListTo(scrollView.scrollY + delta, preserveMomentum = true)
        }
      }
    }
    updateAnchor(scrollView)
    updateRenderRange(scrollView)
  }

  // MARK: - Render range

  private fun rangeOfItems(top: Float, bottom: Float): IntRange = indexOfItemAt(top)..indexOfItemAt(bottom)

  /**
   * Sends a range request. A synchronous request also gives the range that rendered items can stay
   * in (`keep`): JavaScript keeps the rendered items next to the request, but not outside it.
   */
  private fun dispatchRange(range: IntRange, sync: Boolean, keep: IntRange = range) {
    val top = PixelUtil.toDIPFromPixel(topOfItem(range.first)).toDouble()
    val bottom = PixelUtil.toDIPFromPixel(spaceBelowItem(range.last)).toDouble()
    if (sync) {
      val reactContext = context as? ReactContext ?: return
      val surfaceId = UIManagerHelper.getSurfaceId(this)
      val keepTop = PixelUtil.toDIPFromPixel(topOfItem(keep.first)).toDouble()
      val keepBottom = PixelUtil.toDIPFromPixel(spaceBelowItem(keep.last)).toDouble()
      UIManagerHelper.getEventDispatcher(reactContext)
        ?.dispatchEvent(
          SyncRenderRangeChangeEvent(
            surfaceId, id, range.first, range.last, top, bottom, keep.first, keep.last, keepTop, keepBottom
          )
        )
    } else {
      onRenderRangeChange(
        mapOf("first" to range.first, "last" to range.last, "top" to top, "bottom" to bottom, "sync" to false)
      )
    }
  }

  /**
   * Requests the items that the visible and prerender rects need.
   *
   * - If rendered items do not cover the visible rect, the request is synchronous.
   * - Otherwise, if less than half of the prerender distance is rendered, or far more than the
   *   prerender rect is rendered, the request is asynchronous: it asks for the whole prerender rect,
   *   which also unmounts items outside it.
   */
  private fun updateRenderRange(scrollView: ScrollView) {
    if (itemCount == 0 || scrollView.height <= 0 || width <= 0) {
      return
    }
    val visibleTop = (scrollView.scrollY - topInScrollContent(scrollView)).toFloat()
    // A fling moves the scroll view when it draws, after this update. Cover the distance that it
    // moved in the last frame too, in the direction that it moves. After a slow frame that distance
    // is large, and a larger request makes the next frame slower, so it is at most one screen.
    val ahead = min(abs(lastScrollDelta) * 1.5f, scrollView.height.toFloat())
    val top = max(0f, visibleTop - if (lastScrollDelta < 0) ahead else 0f)
    val bottom = min(height.toFloat(), visibleTop + scrollView.height + if (lastScrollDelta > 0) ahead else 0f)
    if (bottom <= top) {
      // The list is not visible.
      return
    }

    var covered = cellsByIndex.isNotEmpty()
    if (covered && cellsByIndex.firstKey() > 0) {
      covered = cellsByIndex.firstEntry()!!.value.top <= top + 1
    }
    if (covered && cellsByIndex.lastKey() < itemCount - 1) {
      covered = cellsByIndex.lastEntry()!!.value.bottom >= bottom - 1
    }

    val distance = scrollView.height * prerenderRatio
    val prerender = rangeOfItems(top - distance, bottom + distance)

    if (!covered) {
      // Synchronous updates render in the next frame, and during a fling the asynchronous prerender
      // does not commit between them. Also request half a screen in the direction of the scroll, so
      // that the next frames do not need a synchronous update each.
      val extra = scrollView.height * SYNC_AHEAD_RATIO
      val visible = rangeOfItems(
        max(0f, top - if (lastScrollDelta < 0) extra else 0f),
        min(height.toFloat(), bottom + if (lastScrollDelta > 0) extra else 0f),
      )
      // Include one more item on each side, so that a small scroll does not need another
      // synchronous request.
      val request = max(0, visible.first - 1)..min(itemCount - 1, visible.last + 1)
      if (request != lastSyncRequest) {
        lastSyncRequest = request
        // Rendered items outside the prerender rect unmount in the same update, so that
        // synchronous updates do not make the rendered range larger and slower to render.
        val keep = min(request.first, prerender.first)..max(request.last, prerender.last)
        dispatchRange(request, sync = true, keep = keep)
      }
      return
    }

    val minimum = rangeOfItems(top - distance / 2, bottom + distance / 2)
    val renderedFirst = cellsByIndex.firstKey()
    val renderedLast = cellsByIndex.lastKey()
    val needsMore = renderedFirst > minimum.first || renderedLast < minimum.last
    val renderedSize = renderedLast - renderedFirst + 1
    val prerenderSize = prerender.last - prerender.first + 1
    val needsTrim = renderedSize > 2 * prerenderSize + 4
    if ((needsMore || needsTrim) && prerender != lastAsyncRequest) {
      lastAsyncRequest = prerender
      dispatchRange(prerender, sync = false)
    }
  }

  // MARK: - Commands

  fun scrollToIndex(index: Int, animated: Boolean) {
    if (itemCount == 0) {
      return
    }
    val target = index.coerceIn(0, itemCount - 1)
    scrollAnimator?.cancel()
    val scrollView = scrollView ?: findScrollView()?.also { scrollView = it }
    scrollView?.let { stopFling(it) }
    if (scrollView == null || scrollView.height == 0 || !animated) {
      // The next update scrolls to the target, also when the list is not laid out yet.
      scrollTargetIndex = target
      scrollTargetOffset = -1
      cellsDidChange()
      return
    }

    // A long animation passes many items that are not rendered. Jump without animation to one
    // screen from the target, and animate only that screen.
    scrollTargetIndex = -1
    val offset = scrollView.scrollY
    val estimate = contentOffsetForItem(target, scrollView)
    val screen = scrollView.height
    if (screen > 0 && abs(estimate - offset) > 2 * screen) {
      scrollListTo(if (estimate > offset) estimate - screen else estimate + screen, preserveMomentum = false)
    }
    // The animation goes to the position of the item in each frame, which changes as items above it
    // render, and then keeps the item there.
    val start = scrollView.scrollY
    scrollAnimator =
      ValueAnimator.ofFloat(0f, 1f).apply {
        duration = SCROLL_ANIMATION_MS
        interpolator = DecelerateInterpolator(1.5f)
        addUpdateListener { animator ->
          val end = contentOffsetForItem(target, scrollView)
          scrollListTo((start + (end - start) * animator.animatedFraction).roundToInt(), preserveMomentum = false)
        }
        addListener(
          object : android.animation.AnimatorListenerAdapter() {
            private var cancelled = false

            override fun onAnimationCancel(animation: android.animation.Animator) {
              cancelled = true
            }

            override fun onAnimationEnd(animation: android.animation.Animator) {
              if (scrollAnimator === animation) {
                scrollAnimator = null
              }
              if (!cancelled) {
                scrollTargetIndex = target
                scrollTargetOffset = contentOffsetForItem(target, scrollView)
                cellsDidChange()
              }
            }
          }
        )
        start()
      }
  }
}

private const val MAX_UPDATE_PASSES = 3
private const val SYNC_AHEAD_RATIO = 0.5f
private const val SCROLL_ANIMATION_MS = 350L

/**
 * The synchronous render range request. React Native dispatches a synchronous event with a discrete
 * priority on the UI thread (`EventEmitter::experimental_flushSync`).
 */
private class SyncRenderRangeChangeEvent(
  surfaceId: Int,
  viewTag: Int,
  private val first: Int,
  private val last: Int,
  private val top: Double,
  private val bottom: Double,
  private val keepFirst: Int,
  private val keepLast: Int,
  private val keepTop: Double,
  private val keepBottom: Double,
) : Event<SyncRenderRangeChangeEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = "topRenderRangeChange"

  override fun canCoalesce(): Boolean = false

  override fun getEventData(): WritableMap =
    Arguments.createMap().apply {
      putInt("first", first)
      putInt("last", last)
      putDouble("top", top)
      putDouble("bottom", bottom)
      putInt("keepFirst", keepFirst)
      putInt("keepLast", keepLast)
      putDouble("keepTop", keepTop)
      putDouble("keepBottom", keepBottom)
      putBoolean("sync", true)
    }

  override fun experimental_isSynchronous(): Boolean = true
}

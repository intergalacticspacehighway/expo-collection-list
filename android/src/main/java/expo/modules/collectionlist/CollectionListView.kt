// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.LinearSmoothScroller
import androidx.recyclerview.widget.RecyclerView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.NativeGestureUtil
import com.facebook.react.views.scroll.ScrollEvent
import com.facebook.react.views.scroll.ScrollEventType
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.jni.fabric.NativeStatePropsGetter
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
 * A `RecyclerView` scrolls the list. Its children are `<CollectionListCell>` views, one for each
 * rendered item. The list does not add them as children; it hosts each one in the RecyclerView item
 * for its index. Items that are not rendered have an estimated height.
 *
 * When an item in the visible rect is not rendered, the list asks JavaScript to render it with a
 * synchronous event, which React renders and mounts on the UI thread. Items in the prerender rect
 * are requested with an asynchronous event.
 *
 * The list sends the scroll events of a React Native `ScrollView` (`onScroll`, `onScrollBeginDrag`,
 * `onScrollEndDrag`, `onMomentumScrollBegin` and `onMomentumScrollEnd`), with the same payloads.
 */
class CollectionListView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onRenderRangeChange by EventDispatcher<Map<String, Any>>()
  private val onEndReached by EventDispatcher<Map<String, Any>>()
  private val onStartReached by EventDispatcher<Map<String, Any>>()
  private val onViewableRangeChange by EventDispatcher<Map<String, Any>>()
  private val onListLoad by EventDispatcher<Map<String, Any>>()

  private val recyclerView: RecyclerView = ListRecyclerView(context)
  private val layoutManager = ListLayoutManager(context)
  private val adapter = Adapter()

  private var itemCount = 0
  private var estimatedItemSize = PixelUtil.toPixelFromDIP(50f)
  private var prerenderRatio = 1f

  // Measured height of each item in pixels, or -1 if it is not measured.
  private var heights = IntArray(0)
  private var measuredSum = 0L
  private var measuredCount = 0

  // React children, in order, and the mounted cells by item index.
  private val reactChildren = ArrayList<CollectionListCellView>()
  private val cellsByIndex = TreeMap<Int, CollectionListCellView>()
  // Cells whose height changed since the last update.
  private val resizedCells = HashSet<CollectionListCellView>()
  // The positions of the mounted cells that React Native knows. See `publishCellOrigins`.
  private val publishedOrigins = HashMap<CollectionListCellView, PublishedOrigin>()
  // Scratch state of `publishCellOrigins`, kept to not allocate in each frame.
  private val offscreenCells = ArrayList<CollectionListCellView>()
  private var originX = 0f
  private var originY = 0f
  private var needsRemapCells = false
  // True when mounted cells changed indices (for example, when a cell shows another item) and the
  // map from indices to cells is old. The next update maps them again, before the frame draws.
  private var cellIndicesChanged = false
  private var needsReloadData = false
  private var needsLayout = false

  // Last range requests. A request is not sent again until the mounted cells change, so that a
  // request that JavaScript does not fulfill does not repeat every frame.
  private var lastSyncRequest: IntRange? = null
  // Direction of the last scroll: negative when the content moves down (the user scrolls up).
  private var lastScrollDy = 0
  private var lastAsyncRequest: IntRange? = null
  // When the last asynchronous request was sent (`System.nanoTime`), or 0 when the mounted cells
  // changed after it. See `updateRenderRange`.
  private var asyncRequestTime = 0L
  // The scroll velocity in pixels per second, positive when the user scrolls down, and the time of
  // the scroll that set it.
  private var scrollVelocity = 0f
  private var scrollVelocityTime = 0L

  // The item that a scroll without animation goes to, until the user drags the list. Items above it
  // can change height after the scroll, so the list moves to it again after each update.
  private var scrollTargetIndex = -1
  // Where the target item goes in the visible rect, as `viewPosition` and `viewOffset` (in pixels)
  // in a `FlatList`: 0 is the top, 1 the bottom.
  private var targetViewPosition = 0f
  private var targetViewOffset = 0f

  // When the last item is within this distance (in pixels) of the bottom before an update that adds
  // items at the end or changes the last item, the list goes to the end, or -1.
  private var autoscrollToEndThreshold = -1f
  // The item count of the last update, which the RecyclerView children still use.
  private var laidOutItemCount = 0

  // The `initialScrollIndex` prop, or -1, and whether the list went to it.
  private var initialScrollIndex = -1
  private var didApplyInitialScrollIndex = false
  // The `initialScrollAtEnd` prop. It replaces `initialScrollIndex`.
  private var initialScrollAtEnd = false
  // The `initialScrollOffset` prop in pixels, or -1.
  private var initialScrollOffset = -1f
  // Whether the list sent `onListLoad`: the first items on the screen are mounted.
  private var didSendLoad = false

  // Scroll events, as in a React Native `ScrollView`.
  private var scrollEventThrottle = 0
  // Whether JavaScript has an `onScroll`. Without one, only the first scroll event of each drag is
  // sent: the responder system needs it, and other events cost time on the UI and JS threads.
  internal var scrollEventsEnabled = true
  private var sentScrollEventInDrag = false
  private var lastScrollEventTime = 0L
  private var lastScrollEventOffset = 0
  private var flingVelocityX = 0f
  private var flingVelocityY = 0f
  private var scrollState = RecyclerView.SCROLL_STATE_IDLE
  private var isMomentumScrolling = false

  // `onEndReached` and `onStartReached`: the threshold in visible lengths (or -1 when there is no
  // callback), and the item count for which the event was sent, or -1. The event is sent again when
  // the item count changes, or after the list leaves the threshold.
  private var endThreshold = -1f
  private var startThreshold = -1f
  private var sentEndForItemCount = -1
  private var sentStartForItemCount = -1

  // `onViewableRangeChange`: the fraction of the item (or of the visible area, in area mode) that
  // must be visible, or -1 when there is no callback.
  private var viewabilityThreshold = -1f
  private var viewabilityAreaMode = false
  private var lastViewableRange: IntRange? = null
  private var hasSentViewableRange = false

  // Items inserted at `pendingInsertIndex`, from the `itemsInserted` prop. The next update moves the
  // heights and keeps the visible items in place.
  private var lastInsertId = 0
  private var pendingInsertIndex = 0
  private var pendingInsertCount = 0

  // `requestLayout` can run in the superclass constructor, before the fields above exist.
  private var isInitialized = false
  // True while `applyUpdates` runs. It lays out the RecyclerView itself, so the layout requests that
  // it causes must not schedule another update.
  private var isApplyingUpdates = false
  // True when the positions of the cells can have changed since they were last given to React
  // Native: after a scroll, a layout pass in the window, or a change to the cells.
  private var originsDirty = true

  // Any layout pass in the window can move cells (for example, when an item changes height).
  private val globalLayoutListener = ViewTreeObserver.OnGlobalLayoutListener { originsDirty = true }

  // Applies updates in the frame that requested them, before it draws.
  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    // An update can change the heights of cells again (for example, when cells mount during the
    // update). Apply those changes too, so that the frame draws the items at their real heights.
    var passes = 0
    while (hasPendingUpdates() && passes < MAX_UPDATE_PASSES) {
      applyUpdates()
      passes++
    }
    if (originsDirty) {
      originsDirty = false
      publishCellOrigins()
    }
    true
  }

  init {
    recyclerView.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    recyclerView.layoutManager = layoutManager
    recyclerView.adapter = adapter
    // Items change height when they render. They must not animate.
    recyclerView.itemAnimator = null
    recyclerView.setHasFixedSize(true)
    recyclerView.isVerticalScrollBarEnabled = true
    recyclerView.addOnScrollListener(
      object : RecyclerView.OnScrollListener() {
        override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
          originsDirty = true
          if (dy != 0) {
            lastScrollDy = dy
            updateScrollVelocity(dy)
          }
          updateRenderRange()
          dispatchScrollEvent()
          updateEdgesAndViewability()
        }

        override fun onScrollStateChanged(recyclerView: RecyclerView, newState: Int) {
          if (newState == RecyclerView.SCROLL_STATE_DRAGGING) {
            scrollTargetIndex = -1
          }
          scrollStateDidChange(newState)
        }
      }
    )
    // `fling` gives the velocity of the drag when it ends. The fling continues.
    recyclerView.onFlingListener =
      object : RecyclerView.OnFlingListener() {
        override fun onFling(velocityX: Int, velocityY: Int): Boolean {
          flingVelocityX = velocityX.toFloat()
          flingVelocityY = velocityY.toFloat()
          // The fling starts at this velocity. The list renders ahead for it before the first frame
          // of the fling.
          scrollVelocity = flingVelocityY
          scrollVelocityTime = System.nanoTime()
          return false
        }
      }
    addView(recyclerView)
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
    heights = heights.copyOf(newCount).also { array ->
      for (index in itemCount until newCount) {
        array[index] = -1
      }
    }
    itemCount = newCount
    // Cells can mount before the list receives the new item count, so their heights are recorded
    // again in the next update.
    needsRemapCells = true
    needsReloadData = true
    scheduleUpdate()
  }

  fun setEstimatedItemSize(size: Float) {
    if (size > 0) {
      estimatedItemSize = PixelUtil.toPixelFromDIP(size)
      scheduleUpdate()
    }
  }

  fun setPrerenderRatio(ratio: Float) {
    prerenderRatio = max(0f, ratio)
  }

  fun setInitialScrollIndex(index: Int) {
    // As in a `FlatList`, the list uses the value only for its first layout.
    initialScrollIndex = index
  }

  fun setInitialScrollAtEnd(atEnd: Boolean) {
    // Used only for the first layout, as `initialScrollIndex`.
    initialScrollAtEnd = atEnd
  }

  /**
   * Goes to `initialScrollIndex` (or the end, with `initialScrollAtEnd`) before the first layout
   * that has items. Props can arrive in any
   * order, so this runs at layout time, after all of them. The item is the scroll target, so the
   * list stays at it while measured heights replace the estimates.
   */
  private fun applyInitialScrollIndexIfNeeded() {
    if (didApplyInitialScrollIndex || itemCount == 0) {
      return
    }
    didApplyInitialScrollIndex = true
    if (initialScrollAtEnd) {
      // The bottom of the last cell at the bottom of the list: the end of the content, also when the
      // last item is taller than the list.
      val last = itemCount - 1
      setScrollTarget(last, 1f, 0f)
      layoutManager.scrollToPositionWithOffset(last, targetOffset(last))
      return
    }
    if (initialScrollIndex < 0) {
      if (initialScrollOffset >= 0) {
        scrollToOffsetWithoutAnimation(initialScrollOffset.toLong())
      }
      return
    }
    val target = min(initialScrollIndex, itemCount - 1)
    setScrollTarget(target, 0f, 0f)
    layoutManager.scrollToPositionWithOffset(target, targetOffset(target))
  }

  fun setInitialScrollOffset(offset: Float) {
    initialScrollOffset = if (offset >= 0) PixelUtil.toPixelFromDIP(offset) else -1f
  }

  fun setAutoscrollToEndThreshold(threshold: Float) {
    autoscrollToEndThreshold = if (threshold >= 0) PixelUtil.toPixelFromDIP(threshold) else -1f
  }

  private fun setScrollTarget(index: Int, viewPosition: Float, viewOffset: Float) {
    scrollTargetIndex = index
    targetViewPosition = viewPosition
    targetViewOffset = viewOffset
  }

  /**
   * The offset from the top of the list that puts the item at `index` at the target position, as in
   * a `FlatList`: `viewPosition` 0 puts it at the top, 0.5 in the middle and 1 at the bottom, and
   * `viewOffset` moves it down by that distance.
   */
  private fun targetOffset(index: Int): Int {
    val viewport = recyclerView.height - recyclerView.paddingTop - recyclerView.paddingBottom
    return ((viewport - heightOfItem(index)) * targetViewPosition + targetViewOffset).roundToInt()
  }

  /** True if the last item of the last update ends within the autoscroll threshold of the bottom. */
  private fun isAtEnd(): Boolean {
    if (autoscrollToEndThreshold < 0 || laidOutItemCount == 0 || recyclerView.scrollState != RecyclerView.SCROLL_STATE_IDLE) {
      return false
    }
    val last = layoutManager.findViewByPosition(laidOutItemCount - 1) ?: return false
    val bottom = recyclerView.height - recyclerView.paddingBottom
    return layoutManager.getDecoratedBottom(last) - bottom <= autoscrollToEndThreshold
  }

  fun setScrollEventThrottle(throttle: Int) {
    scrollEventThrottle = throttle
  }

  fun setStickyHeaderIndices(indices: List<Int>) {
    val sorted = indices.filter { it >= 0 }.distinct().sorted().toIntArray()
    if (!sorted.contentEquals(layoutManager.stickyIndices)) {
      layoutManager.stickyIndices = sorted
      recyclerView.requestLayout()
    }
  }

  fun setOnEndReachedThreshold(threshold: Float) {
    endThreshold = threshold
    sentEndForItemCount = -1
    scheduleUpdate()
  }

  fun setOnStartReachedThreshold(threshold: Float) {
    startThreshold = threshold
    sentStartForItemCount = -1
    scheduleUpdate()
  }

  fun setViewabilityThreshold(threshold: Float) {
    viewabilityThreshold = threshold
    hasSentViewableRange = false
    scheduleUpdate()
  }

  fun setViewabilityAreaMode(areaMode: Boolean) {
    viewabilityAreaMode = areaMode
    hasSentViewableRange = false
    scheduleUpdate()
  }

  /** `count` items were inserted at `index`. The id changes for each insert. */
  fun setItemsInserted(insertId: Int, index: Int, count: Int) {
    if (insertId == lastInsertId) {
      return
    }
    lastInsertId = insertId
    if (count <= 0 || index < 0) {
      return
    }
    pendingInsertIndex = index
    pendingInsertCount = count
    needsReloadData = true
    scheduleUpdate()
  }

  fun setShowsVerticalScrollIndicator(shows: Boolean) {
    recyclerView.isVerticalScrollBarEnabled = shows
  }

  // MARK: - React children

  val cellCount: Int
    get() = reactChildren.size

  fun cellAt(index: Int): View? = reactChildren.getOrNull(index)

  fun addCell(cell: CollectionListCellView, index: Int) {
    reactChildren.add(min(index, reactChildren.size), cell)
    cell.list = this
    originsDirty = true
    mapCell(cell)
    cellsDidChange()
  }

  fun removeCellAt(index: Int) {
    reactChildren.getOrNull(index)?.let { removeCell(it) }
  }

  fun removeCell(cell: CollectionListCellView) {
    unpublishOrigin(cell)
    originsDirty = true
    reactChildren.remove(cell)
    if (cellsByIndex[cell.itemIndex] === cell) {
      cellsByIndex.remove(cell.itemIndex)
    }
    resizedCells.remove(cell)
    cell.list = null
    (cell.parent as? ItemContainer)?.host(null)
    cellsDidChange()
  }

  internal fun cellDidChangeIndex(cell: CollectionListCellView) {
    // Indices can move in any order within a transaction (for example, when an item is inserted
    // above the others, or when a cell shows another item). They are mapped again in the next
    // update. The RecyclerView does not reload: its items host their new cells.
    needsRemapCells = true
    cellIndicesChanged = true
    cellsDidChange()
  }

  internal fun cellDidChangeHeight(cell: CollectionListCellView) {
    // The index of the cell can still change in this transaction, so the height is recorded in the
    // next update.
    resizedCells.add(cell)
    scheduleUpdate()
  }

  private fun mapCell(cell: CollectionListCellView) {
    val index = cell.itemIndex
    if (index < 0) {
      return
    }
    cellsByIndex[index] = cell
    if (index < itemCount) {
      setMeasuredHeight(index, measuredHeightOf(cell))
      if (index == layoutManager.pinnedIndex) {
        layoutManager.stickyContainer?.host(cell)
      } else {
        val holder = recyclerView.findViewHolderForAdapterPosition(index) as? Holder
        holder?.container?.host(cell)
      }
    }
  }

  /**
   * The cell that a RecyclerView item hosts. The pinned sticky item has two RecyclerView items: the
   * pinned one hosts the cell, and the one in the list keeps only the height of the item.
   */
  private fun cellForContainer(container: ItemContainer, index: Int): CollectionListCellView? =
    if (index == layoutManager.pinnedIndex && !container.isSticky) null else cellsByIndex[index]

  private fun cellsDidChange() {
    lastSyncRequest = null
    lastAsyncRequest = null
    asyncRequestTime = 0L
    scheduleUpdate()
  }

  // MARK: - Heights

  /**
   * The height of a cell, or -1 if Fabric has not laid it out yet. A cell mounts before its layout,
   * so its height is 0 until then. Recording that 0 would make the estimate for the other items 0,
   * and the RecyclerView would then lay out every item to fill the screen. `onSizeChanged` records
   * the real height after the layout.
   */
  private fun measuredHeightOf(cell: CollectionListCellView): Int = if (cell.hasLayout) cell.height else -1

  /** Returns true if the height changed. */
  private fun setMeasuredHeight(index: Int, height: Int): Boolean {
    if (index < 0 || index >= heights.size) {
      return false
    }
    val oldHeight = heights[index]
    if (oldHeight == height) {
      return false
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
    return true
  }

  /**
   * Moves the heights of the items at and after the insert index by the insert count. The new items
   * are not measured. `setItemCount` has already added the new items at the end of `heights`.
   */
  private fun applyPendingInsert(index: Int, count: Int): Boolean {
    if (count <= 0 || index + count > itemCount || heights.size != itemCount) {
      return false
    }
    val moved = IntArray(itemCount)
    for (i in 0 until index) {
      moved[i] = heights[i]
    }
    for (i in index until index + count) {
      moved[i] = -1
    }
    for (i in index + count until itemCount) {
      moved[i] = heights[i - count]
    }
    heights = moved
    measuredSum = 0L
    measuredCount = 0
    for (height in heights) {
      if (height >= 0) {
        measuredSum += height
        measuredCount++
      }
    }
    return true
  }

  private fun estimatedHeight(): Int =
    if (measuredCount > 0) (measuredSum / measuredCount).toInt() else estimatedItemSize.roundToInt()

  internal fun heightOfItem(index: Int): Int {
    val height = heights.getOrElse(index) { -1 }
    return if (height >= 0 && cellsByIndex.containsKey(index)) height else estimatedHeight()
  }

  // MARK: - Updates

  private fun scheduleUpdate() {
    if (!isInitialized) {
      return
    }
    needsLayout = true
    // React Native views do not pass layout requests up to the window, so an invalidation makes
    // sure that a traversal runs, and the pre-draw listener applies the update in this frame.
    invalidate()
  }

  override fun requestLayout() {
    super.requestLayout()
    if (!isApplyingUpdates) {
      scheduleUpdate()
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(preDrawListener)
    viewTreeObserver.addOnGlobalLayoutListener(globalLayoutListener)
    originsDirty = true
    scheduleUpdate()
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(preDrawListener)
    viewTreeObserver.removeOnGlobalLayoutListener(globalLayoutListener)
    // The next frame after the list attaches again gives the positions again.
    for (published in publishedOrigins.values) {
      originRegistry.clearContentOrigin(published.tag)
    }
    publishedOrigins.clear()
    super.onDetachedFromWindow()
  }

  // MARK: - Cell positions for React Native

  /**
   * React Native measures views (`measure`, `measureInWindow`, and the touch areas of `Pressable`
   * and `TextInput`) from its own layout, in which every cell is at the top of the list. The list
   * gives React Native the real position of each mounted cell, relative to the list view, through
   * the content origin of the Expo view. It runs before each frame draws, so it also follows scrolls.
   */
  private fun publishCellOrigins() {
    if (reactChildren.isEmpty()) {
      return
    }
    // Cells that are not in the view tree are where the layout puts their items, from the first item
    // on the screen. Their positions come from one pass over the heights, after this loop.
    val offscreen = offscreenCells
    offscreen.clear()
    for (cell in reactChildren) {
      val tag = cell.id
      if (tag <= 0) {
        continue
      }
      if (cell.parent == null || !originInList(cell)) {
        if (cell.itemIndex in 0 until itemCount) {
          offscreen.add(cell)
        }
        continue
      }
      publishOrigin(cell, tag, originX, originY)
    }
    if (offscreen.isEmpty()) {
      return
    }
    val anchor = (0 until layoutManager.listChildCount)
      .firstNotNullOfOrNull { (layoutManager.getChildAt(it) as? ItemContainer)?.takeUnless { container -> container.isSticky } }
    if (anchor == null) {
      offscreen.clear()
      return
    }
    val anchorPosition = layoutManager.getPosition(anchor)
    val top = recyclerView.top + layoutManager.getDecoratedTop(anchor).toFloat()
    offscreen.sortBy { it.itemIndex }
    // The total height of the items above each cell, and above the anchor, in one pass over the
    // mounted cells in index order.
    val estimate = estimatedHeight()
    val keys = cellsByIndex.keys.iterator()
    var key = if (keys.hasNext()) keys.next() else Int.MAX_VALUE
    var delta = 0L
    fun sumBefore(end: Int): Long {
      while (key < end) {
        val height = heights.getOrElse(key) { -1 }
        if (height >= 0) {
          delta += height - estimate
        }
        key = if (keys.hasNext()) keys.next() else Int.MAX_VALUE
      }
      return estimate.toLong() * end + delta
    }
    // The anchor can be below some of the cells, so its sum is computed in the same pass.
    var anchorSum = -1L
    val sums = LongArray(offscreen.size)
    for (i in offscreen.indices) {
      val index = offscreen[i].itemIndex
      if (anchorSum < 0 && anchorPosition <= index) {
        anchorSum = sumBefore(anchorPosition)
      }
      sums[i] = sumBefore(index)
    }
    if (anchorSum < 0) {
      anchorSum = sumBefore(anchorPosition)
    }
    val x = recyclerView.left.toFloat()
    for (i in offscreen.indices) {
      val cell = offscreen[i]
      publishOrigin(cell, cell.id, x, top + (sums[i] - anchorSum).toFloat())
    }
    offscreen.clear()
  }

  /** Gives React Native the position of a cell, in pixels relative to the list, if it changed. */
  private fun publishOrigin(cell: CollectionListCellView, tag: Int, xInPixels: Float, yInPixels: Float) {
    val x = PixelUtil.toDIPFromPixel(xInPixels)
    val y = PixelUtil.toDIPFromPixel(yInPixels)
    val published = publishedOrigins[cell]
    if (published != null && published.tag == tag && published.x == x && published.y == y) {
      return
    }
    if (published != null && published.tag != tag) {
      originRegistry.clearContentOrigin(published.tag)
    }
    if (published != null) {
      published.tag = tag
      published.x = x
      published.y = y
    } else {
      publishedOrigins[cell] = PublishedOrigin(tag, x, y)
    }
    originRegistry.setContentOrigin(tag, x.toDouble(), y.toDouble())
  }

  /**
   * Sets `originX` and `originY` to the position of a cell that is in the view tree of the list, in
   * pixels, and returns true. Returns false if the cell is not in the view tree of the list.
   */
  private fun originInList(cell: CollectionListCellView): Boolean {
    var x = 0f
    var y = 0f
    var view: View = cell
    while (view !== this) {
      x += view.left + view.translationX
      y += view.top + view.translationY
      val parent = view.parent as? View ?: return false
      x -= parent.scrollX
      y -= parent.scrollY
      view = parent
    }
    originX = x
    originY = y
    return true
  }

  private fun unpublishOrigin(cell: CollectionListCellView) {
    // Not `cell.id`: React Native can change it before the cell is removed.
    publishedOrigins.remove(cell)?.let { originRegistry.clearContentOrigin(it.tag) }
  }

  /**
   * Applies cell, index and height changes, and lays out the RecyclerView.
   *
   * One item keeps its position on screen, so content does not jump. When the list scrolls up, it
   * is the first fully visible item that did not change, and items that render above it grow
   * upwards. Otherwise, it is the first visible item.
   */
  private fun hasPendingUpdates(): Boolean =
    needsLayout || needsRemapCells || needsReloadData || resizedCells.isNotEmpty()

  private fun applyUpdates() {
    if (!hasPendingUpdates()) {
      return
    }
    originsDirty = true
    needsLayout = false
    isApplyingUpdates = true
    try {
      applyPendingUpdates()
    } finally {
      isApplyingUpdates = false
    }
    updateRenderRange()
    updateEdgesAndViewability()
    sendLoadIfReady()
  }

  /** Sends `onListLoad` once, when the list has its first position and the items on the screen are mounted. */
  private fun sendLoadIfReady() {
    if (didSendLoad || !isAttachedToWindow || recyclerView.height <= 0) {
      return
    }
    if (itemCount > 0) {
      if (!didApplyInitialScrollIndex) {
        return
      }
      val first = layoutManager.findFirstVisibleItemPosition()
      val last = layoutManager.findLastVisibleItemPosition()
      if (first == RecyclerView.NO_POSITION || last == RecyclerView.NO_POSITION || !isRangeMounted(first..last)) {
        return
      }
    }
    didSendLoad = true
    onListLoad(mapOf())
  }

  private fun applyPendingUpdates() {
    val wasAtEnd = didApplyInitialScrollIndex && isAtEnd()
    applyInitialScrollIndexIfNeeded()
    // Items inserted above others: move the heights before the cells record theirs at the new
    // indices. The RecyclerView still has the old positions until the data reloads.
    val insertIndex = pendingInsertIndex
    var insertCount = pendingInsertCount
    pendingInsertCount = 0
    if (insertCount > 0 && !applyPendingInsert(insertIndex, insertCount)) {
      insertCount = 0
    }
    if (insertCount > 0 && scrollTargetIndex >= insertIndex) {
      scrollTargetIndex += insertCount
    }
    val changedIndices = HashSet<Int>()
    if (needsRemapCells) {
      needsRemapCells = false
      cellIndicesChanged = false
      cellsByIndex.clear()
      for (cell in reactChildren) {
        val index = cell.itemIndex
        if (index in 0 until itemCount && setMeasuredHeight(index, measuredHeightOf(cell))) {
          changedIndices.add(index)
        }
        mapCell(cell)
      }
      resizedCells.clear()
      if (!needsReloadData) {
        // An item can host a cell that now belongs to another index, or to no index.
        for (childIndex in 0 until recyclerView.childCount) {
          val container = recyclerView.getChildAt(childIndex) as? ItemContainer ?: continue
          val position = recyclerView.getChildAdapterPosition(container)
          if (position != RecyclerView.NO_POSITION) {
            container.host(cellForContainer(container, position))
          }
        }
        layoutManager.stickyContainer?.let { sticky ->
          sticky.host(cellForContainer(sticky, layoutManager.pinnedIndex))
        }
      }
    } else {
      for (cell in resizedCells) {
        val index = cell.itemIndex
        if (cellsByIndex[index] === cell && setMeasuredHeight(index, measuredHeightOf(cell))) {
          changedIndices.add(index)
        }
      }
      resizedCells.clear()
    }

    // A scroll target on the old last item (for example, from the last update) moves to the new
    // last item. Other scroll targets stay.
    val hasOtherTarget = scrollTargetIndex >= 0 && scrollTargetIndex != laidOutItemCount - 1 + insertCount
    if (wasAtEnd && !hasOtherTarget && (itemCount > laidOutItemCount || (itemCount - 1) in changedIndices)) {
      // Items were added at the end, or the last item changed: stay at the end. As a scroll target,
      // the last item stays at the bottom while it measures, until the user drags the list.
      setScrollTarget(itemCount - 1, 1f, 0f)
    }
    laidOutItemCount = itemCount

    if (changedIndices.isNotEmpty() || needsReloadData) {
      if (scrollTargetIndex in 0 until itemCount) {
        // The scroll target replaces the anchor.
        layoutManager.scrollToPositionWithOffset(scrollTargetIndex, targetOffset(scrollTargetIndex))
      } else {
        keepAnchor(changedIndices, insertIndex, insertCount)
      }
    }
    if (needsReloadData) {
      needsReloadData = false
      adapter.notifyDataSetChanged()
    } else {
      for (index in changedIndices) {
        recyclerView.findViewHolderForAdapterPosition(index)?.itemView?.requestLayout()
      }
      if (layoutManager.pinnedIndex in changedIndices) {
        // The item in the list for the pinned index can be far above, so lay out the pinned item.
        recyclerView.requestLayout()
      }
    }

    if (width > 0 && height > 0) {
      measureAndLayout()
    }
  }

  /**
   * Keeps one item in place. The children have the positions from before this update, so a position
   * at or after an insert moves by the insert count.
   */
  private fun keepAnchor(changedIndices: Set<Int>, insertIndex: Int = 0, insertCount: Int = 0) {
    fun newPosition(position: Int): Int =
      if (insertCount > 0 && position >= insertIndex) position + insertCount else position
    // The pinned sticky item is the last child. It is not in the order of the list.
    val childCount = layoutManager.listChildCount
    if (insertCount > 0) {
      // Keep the first old item after the insert in place when it is on the screen (for example,
      // below a header at the top), so that the inserted items go above the screen. Otherwise keep
      // the first visible item.
      var anchor: View? = null
      for (childIndex in 0 until childCount) {
        val child = recyclerView.getChildAt(childIndex) ?: continue
        val position = recyclerView.getChildAdapterPosition(child)
        if (position == RecyclerView.NO_POSITION || layoutManager.getDecoratedBottom(child) <= recyclerView.paddingTop) {
          continue
        }
        if (anchor == null) {
          anchor = child
        }
        if (position >= insertIndex) {
          anchor = child
          break
        }
      }
      anchor?.let { child ->
        val position = recyclerView.getChildAdapterPosition(child)
        layoutManager.scrollToPositionWithOffset(newPosition(position), layoutManager.getDecoratedTop(child) - recyclerView.paddingTop)
      }
      return
    }
    if (lastScrollDy >= 0 || recyclerView.scrollState == RecyclerView.SCROLL_STATE_IDLE) {
      if (childCount == 0) {
        return
      }
      val child = recyclerView.getChildAt(0) ?: return
      val position = recyclerView.getChildAdapterPosition(child)
      if (position != RecyclerView.NO_POSITION) {
        layoutManager.scrollToPositionWithOffset(position, layoutManager.getDecoratedTop(child) - recyclerView.paddingTop)
      }
      return
    }
    for (childIndex in 0 until childCount) {
      val child = recyclerView.getChildAt(childIndex)
      val position = recyclerView.getChildAdapterPosition(child)
      if (position == RecyclerView.NO_POSITION || position in changedIndices) {
        continue
      }
      val top = layoutManager.getDecoratedTop(child)
      if (top >= recyclerView.paddingTop || childIndex == childCount - 1) {
        layoutManager.scrollToPositionWithOffset(position, top - recyclerView.paddingTop)
        return
      }
    }
  }

  // MARK: - Render range

  private fun isRangeMounted(range: IntRange): Boolean = range.all { cellsByIndex.containsKey(it) }

  /** Returns the range from `first` to `last`, extended by `above` and `below` pixels. */
  private fun extendRange(first: Int, last: Int, above: Float, below: Float): IntRange {
    var start = first
    var covered = 0f
    while (start > 0 && covered < above) {
      start--
      covered += heightOfItem(start)
    }
    var end = last
    covered = 0f
    while (end < itemCount - 1 && covered < below) {
      end++
      covered += heightOfItem(end)
    }
    return start..end
  }

  private fun updateScrollVelocity(dy: Int) {
    val now = System.nanoTime()
    val elapsed = now - scrollVelocityTime
    scrollVelocityTime = now
    if (elapsed > VELOCITY_MAX_AGE_NANOS) {
      // The first scroll after a pause gives no velocity.
      scrollVelocity = 0f
      return
    }
    // A layout can scroll more than once in a frame, so the time is at least a few milliseconds.
    val velocity = dy * 1e9f / max(elapsed, VELOCITY_MIN_INTERVAL_NANOS)
    scrollVelocity =
      if (velocity * scrollVelocity <= 0f) velocity else scrollVelocity + (velocity - scrollVelocity) * 0.3f
  }

  /**
   * The scroll velocity in pixels per second, or 0 when the list did not scroll recently. Layout
   * changes do not count: the RecyclerView reports them as scrolls of 0.
   */
  private fun currentScrollVelocity(): Float =
    if (System.nanoTime() - scrollVelocityTime > VELOCITY_MAX_AGE_NANOS) 0f else scrollVelocity

  /**
   * Requests the items that the visible and prerender rects need.
   *
   * - If an item in the visible rect is not mounted, the request is synchronous.
   * - Otherwise, if less than half of the prerender distance is mounted, or far more than the
   *   prerender rect is mounted, the request is asynchronous: it asks for the whole prerender rect,
   *   which also unmounts items outside it.
   *
   * At rest, the prerender rect extends by `prerenderRatio` visible heights above and below. While
   * the list scrolls, it extends 1.5 times as far ahead and half as far behind, plus the distance
   * that the list scrolls in a quarter of a second (up to two more prerender distances). Rows ahead
   * are then rendered before they are needed, so the list rarely needs a synchronous render, which
   * blocks the UI thread. Fewer rows behind make each commit cheaper.
   *
   * Only one asynchronous request waits for JavaScript at a time. Each request is a React render
   * and a commit, so requests that the next commit fulfills anyway are not sent. A new request is
   * sent while one waits only when the waiting request does not cover the minimum range (the list
   * scrolls faster than JavaScript renders, or it changes direction), or after a timeout.
   */
  internal fun updateRenderRange() {
    if (itemCount == 0 || !isAttachedToWindow || recyclerView.height <= 0) {
      return
    }
    if (!didApplyInitialScrollIndex) {
      // The first layout goes to `initialScrollIndex`. Do not request the items at the top before it.
      return
    }
    val first = layoutManager.findFirstVisibleItemPosition()
    val last = layoutManager.findLastVisibleItemPosition()
    if (first == RecyclerView.NO_POSITION || last == RecyclerView.NO_POSITION) {
      return
    }

    if (!isRangeMounted(first..last)) {
      // Include one more item on each side, so that a small scroll does not need another
      // synchronous request.
      val request = max(0, first - 1)..min(itemCount - 1, last + 1)
      if (request != lastSyncRequest) {
        lastSyncRequest = request
        dispatchSyncRenderRangeChange(request)
      }
      return
    }

    if (cellIndicesChanged) {
      // With an old map, the mounted items look fewer than they are, and the request would repeat
      // the one that the cells just fulfilled. The next update requests the items.
      return
    }
    val distance = recyclerView.height * prerenderRatio
    val velocity = currentScrollVelocity()
    var above = distance
    var below = distance
    if (abs(velocity) >= PixelUtil.toPixelFromDIP(DIRECTIONAL_MIN_SPEED_DP)) {
      val ahead = distance * AHEAD_FACTOR + min(abs(velocity) * LOOKAHEAD_SECONDS, distance * MAX_LOOKAHEAD_FACTOR)
      val behind = distance * BEHIND_FACTOR
      above = if (velocity > 0) behind else ahead
      below = if (velocity > 0) ahead else behind
    }
    val prerender = extendRange(first, last, above, below)
    val minimum = extendRange(first, last, above / 2, below / 2)
    // The run of mounted items that contains the visible items. JavaScript also renders the sticky
    // item above its range, which can be far from the other items, so the run does not include it.
    var mountedFirst = first
    while (cellsByIndex.containsKey(mountedFirst - 1)) {
      mountedFirst--
    }
    var mountedLast = last
    while (cellsByIndex.containsKey(mountedLast + 1)) {
      mountedLast++
    }
    val needsMore = mountedFirst > minimum.first || mountedLast < minimum.last
    val mountedSize = mountedLast - mountedFirst + 1
    val prerenderSize = prerender.last - prerender.first + 1
    val needsTrim = mountedSize > 2 * prerenderSize + 4
    // One commit adds at most one visible height (or prerender distance) of items on each side, so
    // that one frame does not mount many items. The next request adds more after it commits.
    val step = max(distance, recyclerView.height.toFloat())
    val request =
      max(prerender.first, extendRange(mountedFirst, mountedFirst, step, 0f).first)..
        min(prerender.last, extendRange(mountedLast, mountedLast, 0f, step).last)
    if (!(needsMore || needsTrim) || request == lastAsyncRequest) {
      return
    }
    val now = System.nanoTime()
    val waiting = lastAsyncRequest
    if (
      waiting != null &&
      asyncRequestTime != 0L &&
      now - asyncRequestTime < ASYNC_REQUEST_TIMEOUT_NANOS &&
      waiting.first <= minimum.first &&
      waiting.last >= minimum.last
    ) {
      return
    }
    lastAsyncRequest = request
    asyncRequestTime = now
    onRenderRangeChange(mapOf("first" to request.first, "last" to request.last, "sync" to false))
  }

  private fun dispatchSyncRenderRangeChange(range: IntRange) {
    val reactContext = context as? ReactContext ?: return
    val surfaceId = UIManagerHelper.getSurfaceId(this)
    UIManagerHelper.getEventDispatcher(reactContext)
      ?.dispatchEvent(SyncRenderRangeChangeEvent(surfaceId, id, range.first, range.last))
  }

  // MARK: - Edges and viewability

  /**
   * Sends `onEndReached` and `onStartReached` when an edge of the content is within its threshold,
   * and `onViewableRangeChange` when the viewable items change. The list must have gone to
   * `initialScrollIndex` first, so that the first layout at the top does not count.
   */
  private fun updateEdgesAndViewability() {
    val viewport = recyclerView.height - recyclerView.paddingTop - recyclerView.paddingBottom
    if (!didApplyInitialScrollIndex || itemCount == 0 || viewport <= 0 || !isAttachedToWindow) {
      return
    }
    if (endThreshold >= 0 || startThreshold >= 0) {
      val offset = contentOffsetY().toLong()
      if (endThreshold >= 0) {
        val distance = sumOfHeights(itemCount) - (offset + viewport)
        if (distance <= endThreshold * viewport) {
          if (sentEndForItemCount != itemCount) {
            sentEndForItemCount = itemCount
            onEndReached(mapOf("distance" to PixelUtil.toDIPFromPixel(max(0L, distance).toFloat()).toDouble()))
          }
        } else {
          sentEndForItemCount = -1
        }
      }
      if (startThreshold >= 0) {
        if (offset <= startThreshold * viewport) {
          if (sentStartForItemCount != itemCount) {
            sentStartForItemCount = itemCount
            onStartReached(mapOf("distance" to PixelUtil.toDIPFromPixel(offset.toFloat()).toDouble()))
          }
        } else {
          sentStartForItemCount = -1
        }
      }
    }
    if (viewabilityThreshold >= 0) {
      val viewable = viewableRange(viewport)
      if (!hasSentViewableRange || viewable != lastViewableRange) {
        hasSentViewableRange = true
        lastViewableRange = viewable
        onViewableRangeChange(mapOf("first" to (viewable?.first ?: -1), "last" to (viewable?.last ?: -1)))
      }
    }
  }

  /** The range of items whose visible part passes the viewability threshold, or null. */
  private fun viewableRange(viewport: Int): IntRange? {
    val top = recyclerView.paddingTop
    val bottom = top + viewport
    var first = -1
    var last = -1
    // The pinned sticky item is the last child. It is not in the order of the list.
    for (childIndex in 0 until layoutManager.listChildCount) {
      val child = recyclerView.getChildAt(childIndex) ?: continue
      val position = recyclerView.getChildAdapterPosition(child)
      if (position == RecyclerView.NO_POSITION) {
        continue
      }
      val childTop = layoutManager.getDecoratedTop(child)
      val childBottom = layoutManager.getDecoratedBottom(child)
      val visible = min(childBottom, bottom) - max(childTop, top)
      if (visible <= 0) {
        continue
      }
      val isViewable =
        (childTop >= top && childBottom <= bottom) ||
          viewabilityThreshold <= 0f ||
          run {
            val total = if (viewabilityAreaMode) viewport else childBottom - childTop
            total > 0 && visible.toFloat() / total >= viewabilityThreshold
          }
      if (isViewable) {
        if (first < 0 || position < first) {
          first = position
        }
        last = max(last, position)
      }
    }
    return if (first >= 0) first..last else null
  }

  // MARK: - Scroll events

  /**
   * Sends the drag and momentum events from the scroll state, as a React Native `ScrollView` does:
   * a drag that ends sends `onScrollEndDrag`, then `onMomentumScrollBegin`, and the scroll that
   * stops after it sends `onMomentumScrollEnd`. An animated `scrollToIndex` sends only
   * `onMomentumScrollEnd` when it stops.
   */
  private fun scrollStateDidChange(newState: Int) {
    val oldState = scrollState
    scrollState = newState
    if (newState == oldState) {
      return
    }
    if (newState == RecyclerView.SCROLL_STATE_DRAGGING) {
      if (isMomentumScrolling) {
        // A drag stops the momentum scroll.
        isMomentumScrolling = false
        dispatchScrollEvent(ScrollEventType.MOMENTUM_END)
      }
      flingVelocityX = 0f
      flingVelocityY = 0f
      lastScrollEventTime = 0L
      sentScrollEventInDrag = false
      dispatchScrollEvent(ScrollEventType.BEGIN_DRAG)
      return
    }
    if (oldState == RecyclerView.SCROLL_STATE_DRAGGING) {
      // A React Native `ScrollView` gives the velocity of the finger in pixels per millisecond.
      // A fling moves the content against the finger.
      val velocityX = -flingVelocityX / 1000f
      val velocityY = -flingVelocityY / 1000f
      dispatchScrollEvent(ScrollEventType.END_DRAG, velocityX, velocityY)
      dispatchScrollEvent(ScrollEventType.MOMENTUM_BEGIN, velocityX, velocityY)
      isMomentumScrolling = true
    }
    if (newState == RecyclerView.SCROLL_STATE_IDLE) {
      // The last scroll event has the final position.
      lastScrollEventTime = 0L
      dispatchScrollEvent()
      if (isMomentumScrolling || oldState == RecyclerView.SCROLL_STATE_SETTLING) {
        isMomentumScrolling = false
        dispatchScrollEvent(ScrollEventType.MOMENTUM_END)
      }
    }
  }

  /** Sends `onScroll`, at most once in each `scrollEventThrottle` milliseconds. */
  private fun dispatchScrollEvent() {
    if (!scrollEventsEnabled) {
      if (scrollState != RecyclerView.SCROLL_STATE_DRAGGING || sentScrollEventInDrag) {
        return
      }
      sentScrollEventInDrag = true
    }
    val now = System.currentTimeMillis()
    if (lastScrollEventTime != 0L && scrollEventThrottle >= max(17L, now - lastScrollEventTime)) {
      return
    }
    val offset = contentOffsetY()
    val elapsed = now - lastScrollEventTime
    val velocityY =
      if (lastScrollEventTime != 0L && elapsed > 0) (offset - lastScrollEventOffset).toFloat() / elapsed else 0f
    lastScrollEventTime = now
    lastScrollEventOffset = offset
    dispatchScrollEvent(ScrollEventType.SCROLL, 0f, velocityY, offset)
  }

  private fun dispatchScrollEvent(
    type: ScrollEventType,
    velocityX: Float = 0f,
    velocityY: Float = 0f,
    offset: Int = contentOffsetY(),
  ) {
    val reactContext = context as? ReactContext ?: return
    val eventDispatcher = UIManagerHelper.getEventDispatcher(reactContext) ?: return
    val padding = recyclerView.paddingTop + recyclerView.paddingBottom
    val contentHeight = min(Int.MAX_VALUE.toLong(), sumOfHeights(itemCount) + padding).toInt()
    eventDispatcher.dispatchEvent(
      ScrollEvent.obtain(
        UIManagerHelper.getSurfaceId(this),
        id,
        type,
        0f,
        offset.toFloat(),
        velocityX,
        velocityY,
        recyclerView.width,
        contentHeight,
        recyclerView.width,
        recyclerView.height,
      )
    )
  }

  /**
   * The scroll position in pixels: the space above the first visible item (with the heights that
   * the RecyclerView lays out) minus the part of that item above the top.
   */
  private fun contentOffsetY(): Int {
    val first = layoutManager.findFirstVisibleItemPosition()
    if (first == RecyclerView.NO_POSITION) {
      return 0
    }
    val view = layoutManager.findViewByPosition(first) ?: return 0
    val offset = sumOfHeights(first) - (layoutManager.getDecoratedTop(view) - recyclerView.paddingTop)
    return offset.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()
  }

  /** The total height of the items before `end`, as `heightOfItem` gives them. */
  private fun sumOfHeights(end: Int): Long {
    val estimate = estimatedHeight()
    var sum = estimate.toLong() * end
    for (index in cellsByIndex.headMap(end).keys) {
      val height = heights.getOrElse(index) { -1 }
      if (height >= 0) {
        sum += height - estimate
      }
    }
    return sum
  }

  // MARK: - Commands

  fun scrollToIndex(index: Int, animated: Boolean, viewPosition: Float = 0f, viewOffset: Float = 0f) {
    if (itemCount == 0) {
      return
    }
    val target = index.coerceIn(0, itemCount - 1)
    // An animated scroll goes to the estimated position only. Moving the target while the animation
    // runs would make it jump.
    setScrollTarget(if (animated) -1 else target, viewPosition.coerceIn(0f, 1f), PixelUtil.toPixelFromDIP(viewOffset))
    if (animated) {
      recyclerView.stopScroll()
      // A smooth scroll moves at a fixed speed and lays out every item that it passes, so a far
      // target takes a long time. Jump without animation to about one screen from the target, and
      // animate only the rest.
      val first = layoutManager.findFirstVisibleItemPosition()
      val last = layoutManager.findLastVisibleItemPosition()
      if (first != RecyclerView.NO_POSITION && last != RecyclerView.NO_POSITION) {
        val screen = last - first + 1
        val start =
          when {
            target > last + screen -> target - screen
            target < first - screen -> target + screen
            else -> -1
          }
        if (start >= 0) {
          layoutManager.scrollToPositionWithOffset(start, 0)
          if (width > 0 && height > 0) {
            measureAndLayout()
          }
        }
      }
      val position = targetViewPosition
      val offset = targetViewOffset
      val scroller = object : LinearSmoothScroller(context) {
        // The distance that puts the view at the target position in the box of the list.
        override fun calculateDtToFit(viewStart: Int, viewEnd: Int, boxStart: Int, boxEnd: Int, snapPreference: Int): Int {
          val desiredStart = boxStart + ((boxEnd - boxStart) - (viewEnd - viewStart)) * position + offset
          return desiredStart.roundToInt() - viewStart
        }
      }
      scroller.targetPosition = target
      layoutManager.startSmoothScroll(scroller)
    } else {
      recyclerView.stopScroll()
      layoutManager.scrollToPositionWithOffset(target, targetOffset(target))
    }
  }

  /** Scrolls to `offset` (in dp) from the top of the content. */
  fun scrollToOffset(offset: Float, animated: Boolean) {
    if (itemCount == 0) {
      return
    }
    setScrollTarget(-1, 0f, 0f)
    recyclerView.stopScroll()
    val target = max(0f, PixelUtil.toPixelFromDIP(offset)).toLong()
    if (animated) {
      recyclerView.smoothScrollBy(0, (target - contentOffsetY()).coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt())
      return
    }
    scrollToOffsetWithoutAnimation(target)
  }

  /** Scrolls to `target` pixels from the top of the content, with the estimated heights. */
  private fun scrollToOffsetWithoutAnimation(target: Long) {
    // The last item whose top is at or above the offset.
    var low = 0
    var high = itemCount - 1
    while (low < high) {
      val middle = (low + high + 1) / 2
      if (sumOfHeights(middle) <= target) {
        low = middle
      } else {
        high = middle - 1
      }
    }
    layoutManager.scrollToPositionWithOffset(low, -(target - sumOfHeights(low)).toInt())
  }

  // MARK: - RecyclerView

  /**
   * A `LinearLayoutManager` that pins sticky items, as `StickyHeadersLinearLayoutManager` (Doist)
   * does.
   *
   * The pinned item is a second RecyclerView item for the same position, added as the last child,
   * so it draws above the other items and receives touches first. A drag on it still scrolls the
   * list. It is detached while `LinearLayoutManager` lays out, scrolls and finds items, so that
   * `LinearLayoutManager` sees only the items in list order. The RecyclerView ignores it, so it is
   * not scrapped or recycled with the other items.
   */
  private inner class ListLayoutManager(context: Context) : LinearLayoutManager(context) {
    var stickyIndices = IntArray(0)
    // The pinned sticky item, or -1.
    var pinnedIndex = -1
      private set
    var stickyContainer: ItemContainer? = null
      private set

    /** The number of children in list order, without the pinned item. */
    val listChildCount: Int
      get() {
        val sticky = stickyContainer
        return if (sticky != null && sticky.parent != null) childCount - 1 else childCount
      }

    override fun supportsPredictiveItemAnimations(): Boolean = false

    override fun onLayoutCompleted(state: RecyclerView.State?) {
      super.onLayoutCompleted(state)
      updateRenderRange()
      sendLoadIfReady()
    }

    private inline fun <T> withoutSticky(block: () -> T): T {
      val sticky = stickyContainer
      if (sticky == null || sticky.parent == null) {
        return block()
      }
      detachView(sticky)
      try {
        return block()
      } finally {
        attachView(sticky)
      }
    }

    override fun onLayoutChildren(recycler: RecyclerView.Recycler, state: RecyclerView.State) {
      applyInitialScrollIndexIfNeeded()
      if (state.didStructureChange() || state.itemCount == 0) {
        // Positions changed. The pinned item is created again for its new position.
        removeSticky(recycler)
      }
      withoutSticky { super.onLayoutChildren(recycler, state) }
      if (!state.isPreLayout) {
        updateSticky(recycler, state)
      }
    }

    override fun scrollVerticallyBy(dy: Int, recycler: RecyclerView.Recycler, state: RecyclerView.State): Int {
      val scrolled = withoutSticky { super.scrollVerticallyBy(dy, recycler, state) }
      updateSticky(recycler, state)
      return scrolled
    }

    override fun findFirstVisibleItemPosition(): Int = withoutSticky { super.findFirstVisibleItemPosition() }

    override fun findLastVisibleItemPosition(): Int = withoutSticky { super.findLastVisibleItemPosition() }

    override fun findFirstCompletelyVisibleItemPosition(): Int =
      withoutSticky { super.findFirstCompletelyVisibleItemPosition() }

    override fun findLastCompletelyVisibleItemPosition(): Int =
      withoutSticky { super.findLastCompletelyVisibleItemPosition() }

    override fun computeVerticalScrollOffset(state: RecyclerView.State): Int =
      withoutSticky { super.computeVerticalScrollOffset(state) }

    override fun computeVerticalScrollExtent(state: RecyclerView.State): Int =
      withoutSticky { super.computeVerticalScrollExtent(state) }

    override fun computeVerticalScrollRange(state: RecyclerView.State): Int =
      withoutSticky { super.computeVerticalScrollRange(state) }

    /**
     * Returns the sticky item to pin: the last sticky item at or above the item at the top of the
     * list, or -1.
     */
    private fun findPinnedIndex(state: RecyclerView.State): Int {
      if (stickyIndices.isEmpty() || state.itemCount == 0) {
        return -1
      }
      var topPosition = RecyclerView.NO_POSITION
      for (childIndex in 0 until listChildCount) {
        val child = getChildAt(childIndex) ?: continue
        if (getDecoratedBottom(child) > paddingTop) {
          topPosition = getPosition(child)
          break
        }
      }
      if (topPosition == RecyclerView.NO_POSITION) {
        return -1
      }
      // The last sticky index that is not after `topPosition`.
      var low = 0
      var high = stickyIndices.size
      while (low < high) {
        val middle = (low + high) / 2
        if (stickyIndices[middle] <= topPosition) low = middle + 1 else high = middle
      }
      val index = if (low > 0) stickyIndices[low - 1] else -1
      return if (index < state.itemCount) index else -1
    }

    private fun updateSticky(recycler: RecyclerView.Recycler, state: RecyclerView.State) {
      val index = findPinnedIndex(state)
      if (index != pinnedIndex) {
        removeSticky(recycler)
      }
      if (index < 0) {
        return
      }
      var sticky = stickyContainer
      if (sticky == null) {
        // Set first, so that binding the item in the list for this index does not take the cell.
        pinnedIndex = index
        sticky = recycler.getViewForPosition(index) as ItemContainer
        addView(sticky)
        ignoreView(sticky)
        sticky.isSticky = true
        stickyContainer = sticky
        sticky.host(cellsByIndex[index])
      }
      // The container takes the height of its item, which can change without a change of the
      // measure specs. Measure it again each time.
      sticky.forceLayout()
      measureChildWithMargins(sticky, 0, 0)
      val height = getDecoratedMeasuredHeight(sticky)
      // The next sticky item pushes the pinned item up.
      var top = paddingTop
      val next = stickyIndices.firstOrNull { it > index } ?: -1
      if (next >= 0) {
        findViewByPosition(next)?.let { top = min(top, getDecoratedTop(it) - height) }
      }
      layoutDecoratedWithMargins(sticky, paddingLeft, top, width - paddingRight, top + height)
    }

    private fun removeSticky(recycler: RecyclerView.Recycler) {
      val sticky = stickyContainer ?: return
      val index = pinnedIndex
      stickyContainer = null
      pinnedIndex = -1
      sticky.isSticky = false
      stopIgnoringView(sticky)
      if (sticky.parent == null) {
        attachView(sticky)
      }
      removeAndRecycleView(sticky, recycler)
      // The item in the list takes the cell back.
      val cell = cellsByIndex[index] ?: return
      (findViewByPosition(index) as? ItemContainer)?.host(cell)
    }
  }

  /**
   * A RecyclerView item that hosts the view of one rendered item. Fabric lays out that view, so
   * the container does not lay out its child; it only takes the height of its item.
   */
  internal inner class ItemContainer(context: Context) : ViewGroup(context) {
    var index = -1
    // True for the item that the layout manager pins at the top.
    var isSticky = false

    fun host(cell: CollectionListCellView?) {
      val current = if (childCount > 0) getChildAt(0) else null
      if (current === cell) {
        return
      }
      if (current != null) {
        removeViewInLayout(current)
      }
      if (cell != null) {
        (cell.parent as? ItemContainer)?.host(null)
        addViewInLayout(cell, 0, generateDefaultLayoutParams(), true)
      }
      requestLayout()
      invalidate()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), heightOfItem(index))
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
      // Fabric lays out the item view.
    }

    override fun generateDefaultLayoutParams(): LayoutParams =
      LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
  }

  private class Holder(val container: ItemContainer) : RecyclerView.ViewHolder(container)

  private inner class Adapter : RecyclerView.Adapter<Holder>() {
    override fun getItemCount(): Int = this@CollectionListView.itemCount

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
      val container = ItemContainer(parent.context)
      container.layoutParams =
        RecyclerView.LayoutParams(RecyclerView.LayoutParams.MATCH_PARENT, RecyclerView.LayoutParams.WRAP_CONTENT)
      return Holder(container)
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
      holder.container.index = position
      holder.container.host(cellForContainer(holder.container, position))
    }

    // RecyclerView can bind a holder ahead of time (prefetch) and attach it later without binding it
    // again. The cell of its item can mount in between, so the holder takes it when it attaches.
    override fun onViewAttachedToWindow(holder: Holder) {
      val index = holder.container.index
      holder.container.host(cellForContainer(holder.container, index))
    }

    override fun onViewRecycled(holder: Holder) {
      holder.container.host(null)
      holder.container.index = -1
    }
  }
}

private const val MAX_UPDATE_PASSES = 3

// Render ahead while the list scrolls. See `updateRenderRange`.
private const val DIRECTIONAL_MIN_SPEED_DP = 300f
private const val AHEAD_FACTOR = 1.5f
private const val BEHIND_FACTOR = 0.5f
private const val LOOKAHEAD_SECONDS = 0.25f
private const val MAX_LOOKAHEAD_FACTOR = 2f
private const val ASYNC_REQUEST_TIMEOUT_NANOS = 300_000_000L
private const val VELOCITY_MAX_AGE_NANOS = 100_000_000L
private const val VELOCITY_MIN_INTERVAL_NANOS = 4_000_000L

/**
 * The synchronous render range request. React Native dispatches a synchronous event with a discrete
 * priority on the UI thread (`EventEmitter::experimental_flushSync`).
 */
/**
 * A RecyclerView that takes the touch from JavaScript when the user drags it, as a React Native
 * `ScrollView` does. Then the view under the finger (for example, a `Pressable` or a `TextInput`
 * in an item) gets a cancel, and no press when the finger lifts. With the React Native feature
 * flag `shouldTriggerResponderTransferOnScrollAndroid`, the scroll events do this in JavaScript.
 */
private class ListRecyclerView(context: Context) : RecyclerView(context) {
  private var isDragging = false

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    if (!super.onInterceptTouchEvent(event)) {
      return false
    }
    if (!isDragging) {
      isDragging = true
      if (!ReactNativeFeatureFlags.shouldTriggerResponderTransferOnScrollAndroid()) {
        NativeGestureUtil.notifyNativeGestureStarted(this, event)
      }
    }
    return true
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val handled = super.onTouchEvent(event)
    val action = event.actionMasked
    if ((action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) && isDragging) {
      isDragging = false
      if (!ReactNativeFeatureFlags.shouldTriggerResponderTransferOnScrollAndroid()) {
        NativeGestureUtil.notifyNativeGestureEnded(this, event)
      }
    }
    return handled
  }
}

/** The position of a cell, in dp, that the list gave to React Native, and the tag of the cell then. */
private class PublishedOrigin(var tag: Int, var x: Float, var y: Float)

private val originRegistry = NativeStatePropsGetter()

private class SyncRenderRangeChangeEvent(
  surfaceId: Int,
  viewTag: Int,
  private val first: Int,
  private val last: Int,
) : Event<SyncRenderRangeChangeEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = "topRenderRangeChange"

  override fun canCoalesce(): Boolean = false

  override fun getEventData(): WritableMap =
    Arguments.createMap().apply {
      putInt("first", first)
      putInt("last", last)
      putBoolean("sync", true)
    }

  override fun experimental_isSynchronous(): Boolean = true
}

// Copyright (c) intergalacticspacehighway. MIT license.

package expo.modules.collectionlist

import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.LinearSmoothScroller
import androidx.recyclerview.widget.RecyclerView
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType
import com.facebook.react.uimanager.events.BatchEventDispatchedListener
import com.facebook.react.uimanager.events.Event
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.TreeMap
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
 */
class CollectionListView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onRenderRangeChange by EventDispatcher<Map<String, Any>>()

  private val recyclerView = RecyclerView(context)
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
  private var needsRemapCells = false
  private var needsReloadData = false
  private var needsLayout = false

  // Last range requests. A request is not sent again until the mounted cells change, so that a
  // request that JavaScript does not fulfill does not repeat every frame.
  private var lastSyncRequest: IntRange? = null
  // Direction of the last scroll: negative when the content moves down (the user scrolls up).
  private var lastScrollDy = 0
  private var lastAsyncRequest: IntRange? = null

  // The item that a scroll without animation goes to, until the user drags the list. Items above it
  // can change height after the scroll, so the list moves to it again after each update.
  private var scrollTargetIndex = -1

  // `requestLayout` can run in the superclass constructor, before the fields above exist.
  private var isInitialized = false

  // Applies updates in the frame that requested them, before it draws.
  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    // An update can mount items synchronously, and those items change the heights again. Apply
    // those changes too, so that the frame draws the items at their real heights.
    var passes = 0
    while (hasPendingUpdates() && passes < MAX_UPDATE_PASSES) {
      applyUpdates()
      passes++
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
          if (dy != 0) {
            lastScrollDy = dy
          }
          updateRenderRange()
        }

        override fun onScrollStateChanged(recyclerView: RecyclerView, newState: Int) {
          if (newState == RecyclerView.SCROLL_STATE_DRAGGING) {
            scrollTargetIndex = -1
          }
        }
      }
    )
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
    mapCell(cell)
    cellsDidChange()
  }

  fun removeCellAt(index: Int) {
    reactChildren.getOrNull(index)?.let { removeCell(it) }
  }

  fun removeCell(cell: CollectionListCellView) {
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
    // above the others). They are mapped again in the next update.
    needsRemapCells = true
    needsReloadData = true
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
      setMeasuredHeight(index, cell.height)
      val holder = recyclerView.findViewHolderForAdapterPosition(index) as? Holder
      holder?.container?.host(cell)
    }
  }

  private fun cellsDidChange() {
    lastSyncRequest = null
    lastAsyncRequest = null
    scheduleUpdate()
  }

  // MARK: - Heights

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
    scheduleUpdate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(preDrawListener)
    scheduleUpdate()
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(preDrawListener)
    super.onDetachedFromWindow()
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
    needsLayout = false

    val changedIndices = HashSet<Int>()
    if (needsRemapCells) {
      needsRemapCells = false
      cellsByIndex.clear()
      for (cell in reactChildren) {
        val index = cell.itemIndex
        if (index in 0 until itemCount && setMeasuredHeight(index, cell.height)) {
          changedIndices.add(index)
        }
        mapCell(cell)
      }
      resizedCells.clear()
    } else {
      for (cell in resizedCells) {
        val index = cell.itemIndex
        if (cellsByIndex[index] === cell && setMeasuredHeight(index, cell.height)) {
          changedIndices.add(index)
        }
      }
      resizedCells.clear()
    }

    if (scrollTargetIndex in 0 until itemCount) {
      // The scroll target replaces the anchor.
      layoutManager.scrollToPositionWithOffset(scrollTargetIndex, 0)
    } else if (changedIndices.isNotEmpty() || needsReloadData) {
      keepAnchor(changedIndices)
    }
    if (needsReloadData) {
      needsReloadData = false
      adapter.notifyDataSetChanged()
    } else {
      for (index in changedIndices) {
        recyclerView.findViewHolderForAdapterPosition(index)?.itemView?.requestLayout()
      }
    }

    if (width > 0 && height > 0) {
      measureAndLayout()
    }
    updateRenderRange()
  }

  private fun keepAnchor(changedIndices: Set<Int>) {
    if (lastScrollDy >= 0 || recyclerView.scrollState == RecyclerView.SCROLL_STATE_IDLE) {
      val child = recyclerView.getChildAt(0) ?: return
      val position = recyclerView.getChildAdapterPosition(child)
      if (position != RecyclerView.NO_POSITION) {
        layoutManager.scrollToPositionWithOffset(position, layoutManager.getDecoratedTop(child) - recyclerView.paddingTop)
      }
      return
    }
    for (childIndex in 0 until recyclerView.childCount) {
      val child = recyclerView.getChildAt(childIndex)
      val position = recyclerView.getChildAdapterPosition(child)
      if (position == RecyclerView.NO_POSITION || position in changedIndices) {
        continue
      }
      val top = layoutManager.getDecoratedTop(child)
      if (top >= recyclerView.paddingTop || childIndex == recyclerView.childCount - 1) {
        layoutManager.scrollToPositionWithOffset(position, top - recyclerView.paddingTop)
        return
      }
    }
  }

  // MARK: - Render range

  private fun isRangeMounted(range: IntRange): Boolean = range.all { cellsByIndex.containsKey(it) }

  /** Returns the range from `first` to `last`, extended by `distance` pixels on each side. */
  private fun extendRange(first: Int, last: Int, distance: Float): IntRange {
    var start = first
    var covered = 0f
    while (start > 0 && covered < distance) {
      start--
      covered += heightOfItem(start)
    }
    var end = last
    covered = 0f
    while (end < itemCount - 1 && covered < distance) {
      end++
      covered += heightOfItem(end)
    }
    return start..end
  }

  /**
   * Requests the items that the visible and prerender rects need.
   *
   * - If an item in the visible rect is not mounted, the request is synchronous.
   * - Otherwise, if less than half of the prerender distance is mounted, or far more than the
   *   prerender rect is mounted, the request is asynchronous: it asks for the whole prerender rect,
   *   which also unmounts items outside it.
   */
  internal fun updateRenderRange() {
    if (itemCount == 0 || !isAttachedToWindow || recyclerView.height <= 0) {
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

    val distance = recyclerView.height * prerenderRatio
    val prerender = extendRange(first, last, distance)
    val minimum = extendRange(first, last, distance / 2)
    val mountedFirst = cellsByIndex.firstKey()
    val mountedLast = cellsByIndex.lastKey()
    val needsMore = mountedFirst > minimum.first || mountedLast < minimum.last
    val mountedSize = mountedLast - mountedFirst + 1
    val prerenderSize = prerender.last - prerender.first + 1
    val needsTrim = mountedSize > 2 * prerenderSize + 4
    if ((needsMore || needsTrim) && prerender != lastAsyncRequest) {
      lastAsyncRequest = prerender
      onRenderRangeChange(mapOf("first" to prerender.first, "last" to prerender.last, "sync" to false))
    }
  }

  private fun dispatchSyncRenderRangeChange(range: IntRange) {
    val reactContext = context as? ReactContext ?: return
    val surfaceId = UIManagerHelper.getSurfaceId(this)
    UIManagerHelper.getEventDispatcher(reactContext)
      ?.dispatchEvent(SyncRenderRangeChangeEvent(surfaceId, id, range.first, range.last))
    // A synchronous event only requests an event beat. React Native runs that beat in the next
    // `TIMERS_EVENTS` frame callback, which is one or more frames later. Run it now, so that React
    // renders and mounts the items on the UI thread before this frame draws.
    eventBeatListener(reactContext)?.onBatchEventDispatched()
  }

  // MARK: - Commands

  fun scrollToIndex(index: Int, animated: Boolean) {
    if (itemCount == 0) {
      return
    }
    val target = index.coerceIn(0, itemCount - 1)
    // An animated scroll goes to the estimated position only. Moving the target while the animation
    // runs would make it jump.
    scrollTargetIndex = if (animated) -1 else target
    if (animated) {
      val scroller = object : LinearSmoothScroller(context) {
        override fun getVerticalSnapPreference(): Int = SNAP_TO_START
      }
      scroller.targetPosition = target
      layoutManager.startSmoothScroll(scroller)
    } else {
      recyclerView.stopScroll()
      layoutManager.scrollToPositionWithOffset(target, 0)
    }
  }

  // MARK: - RecyclerView

  private inner class ListLayoutManager(context: Context) : LinearLayoutManager(context) {
    override fun supportsPredictiveItemAnimations(): Boolean = false

    override fun onLayoutCompleted(state: RecyclerView.State?) {
      super.onLayoutCompleted(state)
      updateRenderRange()
    }
  }

  /**
   * A RecyclerView item that hosts the view of one rendered item. Fabric lays out that view, so
   * the container does not lay out its child; it only takes the height of its item.
   */
  internal inner class ItemContainer(context: Context) : ViewGroup(context) {
    var index = -1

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
      holder.container.host(cellsByIndex[position])
    }

    // RecyclerView can bind a holder ahead of time (prefetch) and attach it later without binding it
    // again. The cell of its item can mount in between, so the holder takes it when it attaches.
    override fun onViewAttachedToWindow(holder: Holder) {
      val index = holder.container.index
      holder.container.host(cellsByIndex[index])
    }

    override fun onViewRecycled(holder: Holder) {
      holder.container.host(null)
      holder.container.index = -1
    }
  }
}

private const val MAX_UPDATE_PASSES = 3

private var cachedEventBeatListener: BatchEventDispatchedListener? = null
private var cachedEventBeatUIManager: Any? = null

/**
 * Returns the listener that ticks React Native's event beats (`EventBeatManager`), which
 * `FabricUIManager` keeps in a private field. Returns null if it is not available, and then
 * synchronous requests render when React Native runs the beat.
 */
private fun eventBeatListener(reactContext: ReactContext): BatchEventDispatchedListener? {
  val uiManager = UIManagerHelper.getUIManager(reactContext, UIManagerType.FABRIC) ?: return null
  if (cachedEventBeatUIManager === uiManager) {
    return cachedEventBeatListener
  }
  cachedEventBeatUIManager = uiManager
  cachedEventBeatListener =
    try {
      uiManager.javaClass.declaredFields
        .firstOrNull { BatchEventDispatchedListener::class.java.isAssignableFrom(it.type) }
        ?.apply { isAccessible = true }
        ?.get(uiManager) as? BatchEventDispatchedListener
    } catch (e: Exception) {
      null
    }
  return cachedEventBeatListener
}

/**
 * The synchronous render range request. React Native dispatches a synchronous event with a discrete
 * priority on the UI thread (`EventEmitter::experimental_flushSync`).
 */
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

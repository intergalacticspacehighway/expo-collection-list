import { requireNativeView } from 'expo';
import * as React from 'react';
import {
  memo,
  startTransition,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { FlatList, Platform, StyleSheet } from 'react-native';
import type {
  GestureResponderEvent,
  HostInstance,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleProp,
  ViewProps,
  ViewStyle,
} from 'react-native';

export type CollectionListRenderItemInfo<T> = {
  readonly item: T;
  readonly index: number;
};

export type CollectionListMethods = {
  /** Scrolls so that the item at `index` is at the top of the list. */
  scrollToIndex: (params: { index: number; animated?: boolean }) => void;
  /** Returns the native view that scrolls and sends the scroll events. */
  getScrollableNode: () => HostInstance | null;
  /** Returns the native view that scrolls and sends the scroll events. */
  getNativeScrollRef: () => HostInstance | null;
};

/** A scroll event, with the same payload as a React Native `ScrollView` event. */
export type CollectionListScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

export type CollectionListProps<T> = {
  /** The items to render. */
  data: readonly T[];
  /** Renders one item. Any React Native views can be used, and items can have any height. */
  renderItem: (info: CollectionListRenderItemInfo<T>) => React.ReactNode;
  /** Returns a stable key for an item. Default: `item.key`, then `item.id`, then the index. */
  keyExtractor?: (item: T, index: number) => string;
  /** Height used for items that are not measured yet, until the list knows the mean height. Default: 50. */
  estimatedItemSize?: number;
  /** Number of items to render before native asks for items. Default: 10. */
  initialNumToRender?: number;
  /** Distance to render ahead of the visible rect, in screen heights, above and below. Default: 1. */
  prerenderRatio?: number;
  showsVerticalScrollIndicator?: boolean;
  /**
   * Indices of the items that stick to the top of the list when the list scrolls past them, as in
   * a `ScrollView`. The next sticky item pushes the current one up.
   */
  stickyHeaderIndices?: readonly number[];
  /** Called for each scroll, at most once in each `scrollEventThrottle` milliseconds. */
  onScroll?: (event: CollectionListScrollEvent) => void;
  /** Called when the user starts to drag the list. */
  onScrollBeginDrag?: (event: CollectionListScrollEvent) => void;
  /** Called when the user stops dragging the list. The event has the `velocity`. */
  onScrollEndDrag?: (event: CollectionListScrollEvent) => void;
  /** Called when the momentum scroll starts after a drag. */
  onMomentumScrollBegin?: (event: CollectionListScrollEvent) => void;
  /** Called when the momentum scroll or an animated scroll stops. */
  onMomentumScrollEnd?: (event: CollectionListScrollEvent) => void;
  /** Minimum time between two `onScroll` events, in milliseconds, as in a `ScrollView`. Default: 0 (each frame). */
  scrollEventThrottle?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: React.Ref<CollectionListMethods>;
};

type ScrollEventProps = Pick<
  CollectionListProps<unknown>,
  | 'onScroll'
  | 'onScrollBeginDrag'
  | 'onScrollEndDrag'
  | 'onMomentumScrollBegin'
  | 'onMomentumScrollEnd'
  | 'scrollEventThrottle'
>;

type RenderRange = { readonly first: number; readonly last: number };

type RenderRangeChangeEvent = {
  nativeEvent: { first: number; last: number; sync: boolean };
};

type NativeListProps = ViewProps &
  ScrollEventProps & {
    itemCount: number;
    estimatedItemSize?: number;
    prerenderRatio?: number;
    showsVerticalScrollIndicator?: boolean;
    stickyHeaderIndices?: readonly number[];
    onRenderRangeChange: (event: RenderRangeChangeEvent) => void;
    ref?: React.Ref<NativeListMethods>;
  };

// The ref of an Expo native view: the view functions, and the React Native view.
type NativeListMethods = {
  scrollToIndex: (index: number, animated: boolean) => Promise<void>;
  getNativeRef: () => HostInstance | null;
};

type NativeCellProps = ViewProps & { index: number };

// iOS and Android have the native views. Other platforms render a `FlatList`.
const hasNativeList = Platform.OS === 'ios' || Platform.OS === 'android';
const NativeList: React.ComponentType<NativeListProps> | null = hasNativeList
  ? requireNativeView('ExpoCollectionList')
  : null;
const NativeCell: React.ComponentType<NativeCellProps> | null = hasNativeList
  ? requireNativeView('ExpoCollectionListCell')
  : null;

/**
 * Merges a range that native needs synchronously into the rendered range.
 *
 * Items that are rendered and adjacent to the requested range stay rendered,
 * so a synchronous update only renders the missing items. If the ranges do not
 * touch (for example, after a jump), the rendered range is replaced, so the
 * synchronous update never renders the items between them.
 */
function mergeRange(prev: RenderRange, next: RenderRange): RenderRange {
  if (next.first <= prev.last + 1 && next.last >= prev.first - 1) {
    const first = Math.min(prev.first, next.first);
    const last = Math.max(prev.last, next.last);
    return first === prev.first && last === prev.last ? prev : { first, last };
  }
  return next;
}

/** Returns the largest value in `sorted` that is less than `value`, or -1. */
function largestBelow(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low > 0 ? sorted[low - 1] : -1;
}

/** Distance that a touch moves before the list takes it from its items, in points. */
const SCROLL_TOUCH_SLOP = 10;

/**
 * Makes the list take the JavaScript responder when a touch starts to scroll
 * it, as a `ScrollView` does. The item that had the touch (for example, a
 * `Pressable`) then gets `onResponderTerminate` and does not call `onPress`
 * when the finger lifts.
 *
 * A `ScrollView` does this from its `onScroll` events. This list uses touch
 * moves instead, because a Reanimated scroll handler can keep the scroll
 * events away from the JavaScript responder system.
 */
function useScrollResponder() {
  const start = useRef<{ x: number; y: number } | null>(null);
  return useMemo(
    () => ({
      onTouchStart: (event: GestureResponderEvent) => {
        const { pageX, pageY, touches } = event.nativeEvent;
        start.current = touches.length <= 1 ? { x: pageX, y: pageY } : null;
      },
      onTouchEnd: (event: GestureResponderEvent) => {
        if (event.nativeEvent.touches.length === 0) {
          start.current = null;
        }
      },
      onTouchCancel: () => {
        start.current = null;
      },
      onMoveShouldSetResponderCapture: (event: GestureResponderEvent) => {
        const origin = start.current;
        if (origin == null) {
          return false;
        }
        const dx = Math.abs(event.nativeEvent.pageX - origin.x);
        const dy = Math.abs(event.nativeEvent.pageY - origin.y);
        return dy > SCROLL_TOUCH_SLOP && dy > dx;
      },
      // The list keeps the touch until the finger lifts.
      onResponderTerminationRequest: () => false,
    }),
    []
  );
}

function isSameRange(a: RenderRange, b: RenderRange): boolean {
  return a.first === b.first && a.last === b.last;
}

function defaultKeyExtractor(item: unknown, index: number): string {
  const candidate = item as { key?: unknown; id?: unknown } | null | undefined;
  const key = candidate?.key ?? candidate?.id;
  return typeof key === 'string' || typeof key === 'number' ? String(key) : String(index);
}

type ItemProps = {
  item: unknown;
  index: number;
  renderItem: (info: CollectionListRenderItemInfo<any>) => React.ReactNode;
};

// Items that stay in the rendered range do not render again when the range changes.
const CollectionListItem = memo(function CollectionListItem({
  item,
  index,
  renderItem,
}: ItemProps) {
  const Cell = NativeCell!;
  return (
    <Cell index={index} style={styles.cell}>
      {renderItem({ item, index })}
    </Cell>
  );
});

/**
 * A vertical list backed by `UICollectionView` on iOS and `RecyclerView` on Android.
 *
 * Native owns scrolling and item positions. JavaScript renders only the items
 * that native requests:
 *
 * - When an item that is not rendered enters the visible rect, native requests
 *   it synchronously. React renders and mounts it on the main thread before the
 *   frame commits, so the list never shows a blank item, even when it scrolls
 *   fast.
 * - Items in the prerender rect are requested asynchronously and rendered in a
 *   transition, so they do not block scrolling.
 *
 * On web, this renders a `FlatList`.
 */
export default function CollectionList<T>({
  data,
  renderItem,
  keyExtractor,
  estimatedItemSize = 50,
  initialNumToRender = 10,
  prerenderRatio,
  showsVerticalScrollIndicator,
  stickyHeaderIndices,
  onScroll,
  onScrollBeginDrag,
  onScrollEndDrag,
  onMomentumScrollBegin,
  onMomentumScrollEnd,
  scrollEventThrottle,
  style,
  testID,
  ref,
}: CollectionListProps<T>) {
  const nativeRef = useRef<NativeListMethods>(null);
  const scrollResponderProps = useScrollResponder();
  const flatListRef = useRef<FlatList<T>>(null);

  const [range, setRange] = useState<RenderRange>(() => ({
    first: 0,
    last: Math.max(0, initialNumToRender - 1),
  }));

  useImperativeHandle(ref, () => {
    const getScrollableNode = () => nativeRef.current?.getNativeRef() ?? null;
    const methods: CollectionListMethods = {
      scrollToIndex: ({ index, animated }) => {
        if (nativeRef.current != null) {
          nativeRef.current.scrollToIndex(index, animated ?? true);
        } else {
          flatListRef.current?.scrollToIndex({ index, animated });
        }
      },
      getScrollableNode,
      getNativeScrollRef: getScrollableNode,
    };
    // As with a React Native `ScrollView`, the ref is the native view with the list methods.
    // `findNodeHandle`, `Animated.event` (with `useNativeDriver`) and Reanimated scroll handlers
    // then find the view that sends the scroll events.
    const host = getScrollableNode();
    return host != null ? Object.assign(host, methods) : methods;
  }, []);

  const sortedStickyIndices = useMemo(
    () =>
      stickyHeaderIndices == null || stickyHeaderIndices.length === 0
        ? undefined
        : [...new Set(stickyHeaderIndices)].sort((a, b) => a - b),
    [stickyHeaderIndices]
  );

  const scrollEventProps: ScrollEventProps = {
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    scrollEventThrottle,
  };

  const handleRenderRangeChange = useCallback((event: RenderRangeChangeEvent) => {
    const { first, last, sync } = event.nativeEvent;
    const requested = { first, last };
    if (sync) {
      // Native blocks until this commits. It must not be a transition.
      setRange((prev) => mergeRange(prev, requested));
    } else {
      startTransition(() => {
        setRange((prev) => (isSameRange(prev, requested) ? prev : requested));
      });
    }
  }, []);

  if (NativeList == null) {
    return (
      <FlatList
        {...scrollEventProps}
        data={data}
        initialNumToRender={initialNumToRender}
        keyExtractor={keyExtractor ?? defaultKeyExtractor}
        ref={flatListRef}
        renderItem={(info) => renderItem({ item: info.item, index: info.index })}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        stickyHeaderIndices={sortedStickyIndices}
        style={style}
        testID={testID}
      />
    );
  }

  const itemCount = data.length;
  const first = Math.min(range.first, itemCount);
  const last = Math.min(range.last, itemCount - 1);
  const getKey = keyExtractor ?? defaultKeyExtractor;

  const items: React.ReactNode[] = [];
  const pushItem = (index: number) => {
    const item = data[index];
    items.push(
      <CollectionListItem
        index={index}
        item={item}
        key={getKey(item, index)}
        renderItem={renderItem}
      />
    );
  };
  // The sticky item above the rendered range can be pinned to the top of the list, so it is also
  // rendered. Native ignores it when it decides which items to request.
  const stickyAbove = sortedStickyIndices != null ? largestBelow(sortedStickyIndices, first) : -1;
  if (stickyAbove >= 0 && stickyAbove < itemCount) {
    pushItem(stickyAbove);
  }
  for (let index = first; index <= last; index++) {
    pushItem(index);
  }

  return (
    <NativeList
      {...scrollEventProps}
      {...scrollResponderProps}
      estimatedItemSize={estimatedItemSize}
      itemCount={itemCount}
      onRenderRangeChange={handleRenderRangeChange}
      prerenderRatio={prerenderRatio}
      ref={nativeRef}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      stickyHeaderIndices={sortedStickyIndices}
      style={style}
      testID={testID}>
      {items}
    </NativeList>
  );
}

const styles = StyleSheet.create({
  cell: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
});

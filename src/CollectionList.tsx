import { requireNativeView } from 'expo';
import * as React from 'react';
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { FlatList, I18nManager, Keyboard, Platform, StyleSheet, View } from 'react-native';
import type {
  GestureResponderEvent,
  HostInstance,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleProp,
  ViewProps,
  ViewStyle,
} from 'react-native';

import TextInputState from './textInputState';

export type CollectionListRenderItemInfo<T> = {
  readonly item: T;
  readonly index: number;
};

/** Where `scrollToIndex` and `scrollToItem` put the item, as in a `FlatList`. */
export type CollectionListScrollPosition = {
  /** Default: `true`. */
  animated?: boolean;
  /** 0 puts the item at the top of the list, 0.5 in the middle and 1 at the bottom. Default: 0. */
  viewPosition?: number;
  /** Moves the item down by this distance from that position. Default: 0. */
  viewOffset?: number;
};

export type CollectionListMethods = {
  /** Scrolls so that the item at `index` is at `viewPosition` (default: the top of the list). */
  scrollToIndex: (params: { index: number } & CollectionListScrollPosition) => void;
  /** Scrolls to the item, as `scrollToIndex` does. The item must be in `data`. */
  scrollToItem: (params: { item: any } & CollectionListScrollPosition) => void;
  /** Scrolls to the end of the content, with the footer. */
  scrollToEnd: (params?: { animated?: boolean }) => void;
  /** Scrolls to a distance from the top of the content. */
  scrollToOffset: (params: { offset: number; animated?: boolean }) => void;
  /** Returns the native view that scrolls and sends the scroll events. */
  getScrollableNode: () => HostInstance | null;
  /** Returns the native view that scrolls and sends the scroll events. */
  getNativeScrollRef: () => HostInstance | null;
};

/** A scroll event, with the same payload as a React Native `ScrollView` event. */
export type CollectionListScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/** A header, footer or empty component: a component or an element, as in a `FlatList`. */
export type CollectionListComponent = React.ComponentType<any> | React.ReactElement | null;

/**
 * When an item is viewable, as in a `FlatList`. Give one of the two thresholds. Without a threshold,
 * an item is viewable when any part of it is on the screen.
 */
export type CollectionListViewabilityConfig = {
  /** Percent of the item that must be visible. A fully visible item is always viewable. */
  itemVisiblePercentThreshold?: number;
  /** Percent of the list's visible area that the item must cover. A fully visible item is always viewable. */
  viewAreaCoveragePercentThreshold?: number;
  /** Time in milliseconds that the items must stay viewable before the callback. Default: 0. */
  minimumViewTime?: number;
};

/** An item in `onViewableItemsChanged`, as the `ViewToken` of a `FlatList`. */
export type CollectionListViewToken<T> = {
  item: T;
  key: string;
  index: number;
  isViewable: boolean;
};

export type CollectionListViewableItemsChangedInfo<T> = {
  /** The items that are viewable now, in order. */
  viewableItems: CollectionListViewToken<T>[];
  /** The items that became viewable (`isViewable: true`) or stopped being viewable (`isViewable: false`). */
  changed: CollectionListViewToken<T>[];
};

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
  /**
   * Index of the item to show at the top of the list when it first shows, as in a `FlatList`. The
   * first render starts at this item, so the list does not render the top of the data first. The
   * list uses the value only for its first layout. iOS and Android only.
   */
  initialScrollIndex?: number;
  /**
   * Opens the list at the end of its content, as a chat does: the bottom of the last item (or of
   * the footer) at the bottom of the list, also when that item is taller than the list. It replaces
   * `initialScrollIndex`, and the list uses it only for its first layout. iOS and Android only.
   */
  initialScrollAtEnd?: boolean;
  /**
   * Distance to render ahead of the visible rect, in screen heights, above and below. Default: 1.
   * While the user scrolls, the list renders 1.5 times this distance ahead and half of it behind,
   * and more ahead when the list scrolls fast.
   */
  prerenderRatio?: number;
  showsVerticalScrollIndicator?: boolean;
  /**
   * Indices of the items that stick to the top of the list when the list scrolls past them, as in
   * a `ScrollView`. The next sticky item pushes the current one up.
   */
  stickyHeaderIndices?: readonly number[];
  /** Rendered between two items, not above the first item or below the last. */
  ItemSeparatorComponent?: React.ComponentType<{ leadingItem: T }> | null;
  /**
   * Keeps the end of the list on the screen, for a chat: when the end of the content is within this
   * distance before items are added at the end (or the last item grows), the list goes to the new
   * end. It stays at the end while the new items measure, until the user drags the list. When the
   * user has scrolled farther from the end, the list does not move. Off by default.
   */
  autoscrollToEndThreshold?: number;
  /** Rendered at the top of the list, above the first item. */
  ListHeaderComponent?: CollectionListComponent;
  ListHeaderComponentStyle?: StyleProp<ViewStyle>;
  /** Rendered at the bottom of the list, below the last item. */
  ListFooterComponent?: CollectionListComponent;
  ListFooterComponentStyle?: StyleProp<ViewStyle>;
  /** Rendered in place of the items when `data` is empty. The header and the footer still show. */
  ListEmptyComponent?: CollectionListComponent;
  /**
   * Called once when the end of the list comes within `onEndReachedThreshold`, as in a `FlatList`.
   * It is called again when the item count changes while the end is still near, or when the list
   * scrolls away from the end and back. It is not called when `data` is empty.
   */
  onEndReached?: (info: { distanceFromEnd: number }) => void;
  /** Distance from the end, in visible lengths of the list, at which `onEndReached` is called. Default: 2. */
  onEndReachedThreshold?: number;
  /**
   * Called once when the start of the list comes within `onStartReachedThreshold`, as in a
   * `FlatList`. Use it to load older items. When items are added at the start of `data`, the items
   * on the screen keep their position.
   */
  onStartReached?: (info: { distanceFromStart: number }) => void;
  /** Distance from the start, in visible lengths of the list, at which `onStartReached` is called. Default: 2. */
  onStartReachedThreshold?: number;
  /** Called when the viewable items change, as in a `FlatList`. */
  onViewableItemsChanged?: (info: CollectionListViewableItemsChangedInfo<T>) => void;
  /** When an item is viewable. Read when the list mounts. */
  viewabilityConfig?: CollectionListViewabilityConfig;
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
  /**
   * Whether a drag closes the keyboard, as in a `ScrollView`: `'none'` (default), `'on-drag'`, or
   * `'interactive'` (iOS only: the keyboard follows the finger).
   */
  keyboardDismissMode?: 'none' | 'on-drag' | 'interactive';
  /**
   * Whether a tap closes the keyboard, as in a `ScrollView`. `'never'`: a tap outside the focused
   * text input closes the keyboard, and the items do not get it. `'handled'`: a tap closes the
   * keyboard when no item handles it. `'always'`: taps do not close the keyboard. Default:
   * `'always'` (a `ScrollView` uses `'never'`).
   */
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  /**
   * The padding of the content, as in a `ScrollView`. Only padding is used: the top padding goes
   * above the header, the bottom padding below the footer, and the side padding into each item.
   */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /**
   * iOS only, as in a `ScrollView`. Only `top` and `bottom` are used. The content can scroll under
   * the inset, and the start and end of the list are inside it. `scrollToIndex` puts items in the
   * area inside the inset.
   */
  contentInset?: { top?: number; bottom?: number };
  /** iOS only, as in a `ScrollView`. Only `top` and `bottom` are used. */
  scrollIndicatorInsets?: { top?: number; bottom?: number };
  /** iOS only, as in a `ScrollView`. Default: `true`. */
  automaticallyAdjustsScrollIndicatorInsets?: boolean;
  /** iOS only, as in a `ScrollView`. Default: `'never'`. */
  contentInsetAdjustmentBehavior?: 'automatic' | 'scrollableAxes' | 'never' | 'always';
  /**
   * The content offset of the first layout, when there is no `initialScrollIndex`. The list uses
   * the estimated heights for items that are not measured yet. iOS and Android only.
   */
  initialScrollOffset?: number;
  /**
   * Called once, when the list has its first position (for example, at `initialScrollIndex`) and
   * the items on the screen are mounted. iOS and Android only.
   */
  onLoad?: () => void;
  /** When this value changes, the rendered items render again, as in a `FlatList`. */
  extraData?: unknown;
  onLayout?: ViewProps['onLayout'];
  onTouchStart?: ViewProps['onTouchStart'];
  onTouchMove?: ViewProps['onTouchMove'];
  onTouchEnd?: ViewProps['onTouchEnd'];
  onTouchCancel?: ViewProps['onTouchCancel'];
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: React.Ref<CollectionListMethods>;
};

type TouchProps = Pick<
  CollectionListProps<unknown>,
  'onTouchStart' | 'onTouchMove' | 'onTouchEnd' | 'onTouchCancel'
>;
type KeyboardPersistTaps = NonNullable<CollectionListProps<unknown>['keyboardShouldPersistTaps']>;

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

type EdgeReachedEvent = { nativeEvent: { distance: number } };
type ViewableRangeChangeEvent = { nativeEvent: { first: number; last: number } };

type NativeListProps = ViewProps &
  ScrollEventProps &
  ResponderProps & {
    itemCount: number;
    estimatedItemSize?: number;
    prerenderRatio?: number;
    initialScrollIndex?: number;
    initialScrollAtEnd?: boolean;
    showsVerticalScrollIndicator?: boolean;
    stickyHeaderIndices?: readonly number[];
    // [id, index, count]: `count` items were inserted at `index`. The id changes for each insert.
    itemsInserted?: readonly number[];
    onEndReachedThreshold?: number;
    onStartReachedThreshold?: number;
    viewabilityThreshold?: number;
    viewabilityAreaMode?: boolean;
    autoscrollToEndThreshold?: number;
    initialScrollOffset?: number;
    // iOS only: [top, bottom].
    contentInset?: readonly number[];
    scrollIndicatorInsets?: readonly number[];
    automaticallyAdjustsScrollIndicatorInsets?: boolean;
    contentInsetAdjustmentBehavior?: string;
    keyboardDismissMode?: string;
    // Without an `onScroll`, native sends only the first scroll event of each drag, which the
    // responder system needs.
    scrollEventsEnabled?: boolean;
    onListLoad?: () => void;
    onRenderRangeChange: (event: RenderRangeChangeEvent) => void;
    onEndReached?: (event: EdgeReachedEvent) => void;
    onStartReached?: (event: EdgeReachedEvent) => void;
    onViewableRangeChange?: (event: ViewableRangeChangeEvent) => void;
    ref?: React.Ref<NativeListMethods>;
  };

// The ref of an Expo native view: the view functions, and the React Native view.
type NativeListMethods = {
  scrollToIndex: (
    index: number,
    animated: boolean,
    viewPosition: number,
    viewOffset: number
  ) => Promise<void>;
  scrollToOffset: (offset: number, animated: boolean) => Promise<void>;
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

/**
 * The first rendered range: `initialNumToRender` items from `initialScrollIndex`. Near the end of
 * the data, the list cannot scroll the item to the top, so the range moves up to keep the same
 * number of items.
 */
function initialRange(
  itemCount: number,
  initialNumToRender: number,
  initialScrollIndex: number | undefined
): RenderRange {
  const count = Math.max(1, initialNumToRender);
  if (initialScrollIndex == null || initialScrollIndex <= 0 || itemCount === 0) {
    return { first: 0, last: count - 1 };
  }
  const index = Math.min(initialScrollIndex, itemCount - 1);
  const first = Math.max(0, Math.min(index, itemCount - count));
  return { first, last: first + count - 1 };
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
  // The index in `data`, and the index of the native cell (after the header).
  index: number;
  cellIndex: number;
  renderItem: (info: CollectionListRenderItemInfo<any>) => React.ReactNode;
  // The separator below the item, or null for the last item.
  Separator: React.ComponentType<{ leadingItem: any }> | null;
  // The cell style, with the side padding of `contentContainerStyle`.
  style: StyleProp<ViewStyle>;
  // Only read by `memo`: a new value renders the item again.
  extraData: unknown;
};

// Items that stay in the rendered range do not render again when the range changes.
const CollectionListItem = memo(function CollectionListItem({
  item,
  index,
  cellIndex,
  renderItem,
  Separator,
  style,
}: ItemProps) {
  const Cell = NativeCell!;
  return (
    <Cell index={cellIndex} style={style}>
      {renderItem({ item, index })}
      {Separator != null ? <Separator leadingItem={item} /> : null}
    </Cell>
  );
});

function renderComponent(component: CollectionListComponent | undefined): React.ReactNode {
  if (component == null) {
    return null;
  }
  if (React.isValidElement(component)) {
    return component;
  }
  const Component = component as React.ComponentType<any>;
  return <Component />;
}

type ExtraProps = {
  cellIndex: number;
  component: CollectionListComponent | undefined;
  style?: StyleProp<ViewStyle>;
  // The cell style, with the padding of `contentContainerStyle`.
  cellStyle: StyleProp<ViewStyle>;
};

// The header, the footer or the empty component, in its own native cell.
const CollectionListExtra = memo(function CollectionListExtra({
  cellIndex,
  component,
  style,
  cellStyle,
}: ExtraProps) {
  const Cell = NativeCell!;
  const content = renderComponent(component);
  return (
    <Cell index={cellIndex} style={cellStyle}>
      {style != null ? <View style={style}>{content}</View> : content}
    </Cell>
  );
});

/**
 * The native cells: the header (if any) at index 0, then the items, or the empty component when
 * `data` is empty, then the footer (if any).
 */
type CellLayout = {
  header: number;
  empty: boolean;
  dataCount: number;
  footerIndex: number;
  count: number;
};

function cellLayout(
  dataCount: number,
  hasHeader: boolean,
  hasFooter: boolean,
  hasEmpty: boolean
): CellLayout {
  const header = hasHeader ? 1 : 0;
  const empty = dataCount === 0 && hasEmpty;
  const body = empty ? 1 : dataCount;
  const footerIndex = hasFooter ? header + body : -1;
  return { header, empty, dataCount, footerIndex, count: header + body + (hasFooter ? 1 : 0) };
}

/**
 * Returns the number of items added at the start of `next`, or 0. The first item of `prev` must be
 * at that index in `next`, with the same key.
 */
function countPrepended<T>(
  prev: readonly T[],
  next: readonly T[],
  getKey: (item: T, index: number) => string
): number {
  if (prev.length === 0 || next.length <= prev.length) {
    return 0;
  }
  const firstKey = getKey(prev[0], 0);
  // Items added at the end only: the first item did not move.
  if (getKey(next[0], 0) === firstKey) {
    return 0;
  }
  const maxCount = next.length - prev.length;
  for (let count = 1; count <= maxCount; count++) {
    if (getKey(next[count], count) === firstKey) {
      return count;
    }
  }
  return 0;
}

type ContentPadding = { top: number; bottom: number; left: number; right: number };

/** The padding of `contentContainerStyle`, in points. Other styles are not used. */
function contentPadding(style: StyleProp<ViewStyle>): ContentPadding {
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const value = (padding: unknown) => (typeof padding === 'number' ? padding : undefined);
  const all = value(flat.padding) ?? 0;
  const vertical = value(flat.paddingVertical) ?? all;
  const horizontal = value(flat.paddingHorizontal) ?? all;
  const start = value(flat.paddingStart);
  const end = value(flat.paddingEnd);
  const rtl = I18nManager.isRTL;
  return {
    top: value(flat.paddingTop) ?? vertical,
    bottom: value(flat.paddingBottom) ?? vertical,
    left: (rtl ? end : start) ?? value(flat.paddingLeft) ?? horizontal,
    right: (rtl ? start : end) ?? value(flat.paddingRight) ?? horizontal,
  };
}

const NO_INSERT: readonly number[] = [0, 0, 0];
const DEFAULT_EDGE_THRESHOLD = 2;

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
export default function CollectionList<T>(props: CollectionListProps<T>) {
  const {
    data,
    renderItem,
    keyExtractor,
    estimatedItemSize = 50,
    initialNumToRender = 10,
    initialScrollIndex,
    initialScrollAtEnd = false,
    prerenderRatio,
    showsVerticalScrollIndicator,
    stickyHeaderIndices,
    ItemSeparatorComponent,
    autoscrollToEndThreshold,
    ListHeaderComponent,
    ListHeaderComponentStyle,
    ListFooterComponent,
    ListFooterComponentStyle,
    ListEmptyComponent,
    onEndReached,
    onEndReachedThreshold,
    onStartReached,
    onStartReachedThreshold,
    onViewableItemsChanged,
    viewabilityConfig,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    scrollEventThrottle,
    keyboardDismissMode,
    keyboardShouldPersistTaps = 'always',
    contentContainerStyle,
    contentInset,
    scrollIndicatorInsets,
    automaticallyAdjustsScrollIndicatorInsets,
    contentInsetAdjustmentBehavior,
    initialScrollOffset,
    extraData,
    onLayout,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    style,
    testID,
    ref,
  } = props;
  const nativeRef = useRef<NativeListMethods>(null);
  const responderProps = useScrollResponder(keyboardShouldPersistTaps, {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  });
  const padding = contentPadding(contentContainerStyle);
  const {
    top: paddingTop,
    bottom: paddingBottom,
    left: paddingLeft,
    right: paddingRight,
  } = padding;
  // Cell styles with the padding. They stay the same objects while the padding does not change,
  // so the items do not render again.
  const itemCellStyle = useMemo(
    () =>
      paddingLeft !== 0 || paddingRight !== 0
        ? [styles.cell, { paddingLeft, paddingRight }]
        : styles.cell,
    [paddingLeft, paddingRight]
  );
  const headerCellStyle = useMemo(
    () => [styles.cell, { paddingTop, paddingLeft, paddingRight }],
    [paddingTop, paddingLeft, paddingRight]
  );
  const footerCellStyle = useMemo(
    () => [styles.cell, { paddingBottom, paddingLeft, paddingRight }],
    [paddingBottom, paddingLeft, paddingRight]
  );
  const insetTop = contentInset?.top ?? 0;
  const insetBottom = contentInset?.bottom ?? 0;
  const nativeContentInset = useMemo(() => [insetTop, insetBottom], [insetTop, insetBottom]);
  const indicatorTop = scrollIndicatorInsets?.top ?? 0;
  const indicatorBottom = scrollIndicatorInsets?.bottom ?? 0;
  const nativeIndicatorInsets = useMemo(
    () => [indicatorTop, indicatorBottom],
    [indicatorTop, indicatorBottom]
  );
  const flatListRef = useRef<FlatList<T>>(null);
  const getKey: (item: T, index: number) => string = keyExtractor ?? defaultKeyExtractor;

  // The top and bottom padding of `contentContainerStyle` are in the header and footer cells.
  const layout = cellLayout(
    data.length,
    ListHeaderComponent != null || paddingTop > 0,
    ListFooterComponent != null || paddingBottom > 0,
    ListEmptyComponent != null
  );
  const layoutRef = useRef(layout);

  // The first rendered range: the last cells with `initialScrollAtEnd`, so that the list does not
  // render the top of the data first.
  const [range, setRange] = useState<RenderRange>(() =>
    initialRange(
      layout.count,
      initialNumToRender,
      initialScrollAtEnd
        ? layout.count - 1
        : initialScrollIndex != null
          ? initialScrollIndex + layout.header
          : undefined
    )
  );

  // When items are added at the start of `data`, native moves its heights and keeps the items on
  // the screen in place, and the rendered range moves with the items. This is the React pattern
  // for state that depends on the previous render.
  const [tracked, setTracked] = useState({ data, insert: NO_INSERT });
  let insert = tracked.insert;
  if (tracked.data !== data) {
    const count = countPrepended(tracked.data, data, getKey);
    if (count > 0) {
      const at = layout.header;
      insert = [tracked.insert[0] + 1, at, count];
      setRange((prev) => ({
        first: prev.first >= at ? prev.first + count : prev.first,
        last: prev.last >= at ? prev.last + count : prev.last,
      }));
    }
    setTracked({ data, insert });
  }

  // The latest props and cell layout, for the event handlers and the ref methods.
  const latest = useRef(props);
  // The FlatList fallback calls the separator with more props. `leadingItem` is the same.
  const Separator = ItemSeparatorComponent ?? null;
  useLayoutEffect(() => {
    latest.current = props;
    layoutRef.current = layout;
  });

  useImperativeHandle(ref, () => {
    const getScrollableNode = () => nativeRef.current?.getNativeRef() ?? null;
    const scrollToIndex: CollectionListMethods['scrollToIndex'] = ({
      index,
      animated,
      viewPosition,
      viewOffset,
    }) => {
      if (nativeRef.current != null) {
        nativeRef.current.scrollToIndex(
          index + layoutRef.current.header,
          animated ?? true,
          viewPosition ?? 0,
          viewOffset ?? 0
        );
      } else {
        flatListRef.current?.scrollToIndex({ index, animated, viewPosition, viewOffset });
      }
    };
    const methods: CollectionListMethods = {
      scrollToIndex,
      scrollToItem: ({ item, ...position }) => {
        const index = latest.current.data.indexOf(item);
        if (index >= 0) {
          scrollToIndex({ index, ...position });
        }
      },
      scrollToEnd: (params) => {
        const animated = params?.animated ?? true;
        if (nativeRef.current != null) {
          // The last cell at the bottom of the list. It is the footer when there is one.
          const last = layoutRef.current.count - 1;
          if (last >= 0) {
            nativeRef.current.scrollToIndex(last, animated, 1, 0);
          }
        } else {
          flatListRef.current?.scrollToEnd({ animated });
        }
      },
      scrollToOffset: ({ offset, animated }) => {
        if (nativeRef.current != null) {
          nativeRef.current.scrollToOffset(offset, animated ?? true);
        } else {
          flatListRef.current?.scrollToOffset({ offset, animated });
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
  // The sticky indices of the native cells.
  const cellStickyIndices = useMemo(() => {
    if (sortedStickyIndices == null || layout.empty) {
      return undefined;
    }
    const indices = sortedStickyIndices
      .filter((index) => index >= 0 && index < layout.dataCount)
      .map((index) => index + layout.header);
    return indices.length > 0 ? indices : undefined;
  }, [sortedStickyIndices, layout.empty, layout.dataCount, layout.header]);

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

  const handleLoad = useCallback(() => {
    latest.current.onLoad?.();
  }, []);

  // On Android, `keyboardDismissMode="on-drag"` closes the keyboard when a drag starts, as in a
  // `ScrollView`. On iOS, the scroll view does it.
  const dismissesKeyboardOnDrag = Platform.OS === 'android' && keyboardDismissMode === 'on-drag';
  const handleScrollBeginDrag = useCallback((event: CollectionListScrollEvent) => {
    Keyboard.dismiss();
    latest.current.onScrollBeginDrag?.(event);
  }, []);

  const handleEndReached = useCallback((event: EdgeReachedEvent) => {
    if (latest.current.data.length > 0) {
      latest.current.onEndReached?.({ distanceFromEnd: event.nativeEvent.distance });
    }
  }, []);

  const handleStartReached = useCallback((event: EdgeReachedEvent) => {
    if (latest.current.data.length > 0) {
      latest.current.onStartReached?.({ distanceFromStart: event.nativeEvent.distance });
    }
  }, []);

  // Viewable items. Native sends the range of viewable cells.
  const viewability = useRef<{
    range: RenderRange | null;
    timer: ReturnType<typeof setTimeout> | null;
    tokens: Map<string, CollectionListViewToken<T>>;
  }>({ range: null, timer: null, tokens: new Map() });

  const commitViewableItems = useCallback(() => {
    const state = viewability.current;
    const {
      data: items,
      onViewableItemsChanged: callback,
      keyExtractor: extractor,
    } = latest.current;
    const { header, empty } = layoutRef.current;
    const keyOf = extractor ?? defaultKeyExtractor;
    const next = new Map<string, CollectionListViewToken<T>>();
    if (state.range != null && !empty) {
      const first = Math.max(state.range.first - header, 0);
      const last = Math.min(state.range.last - header, items.length - 1);
      for (let index = first; index <= last; index++) {
        const item = items[index];
        const key = keyOf(item, index);
        next.set(key, { item, key, index, isViewable: true });
      }
    }
    const changed: CollectionListViewToken<T>[] = [];
    for (const [key, token] of state.tokens) {
      if (!next.has(key)) {
        changed.push({ ...token, isViewable: false });
      }
    }
    for (const [key, token] of next) {
      const previous = state.tokens.get(key);
      if (previous == null || previous.index !== token.index || previous.item !== token.item) {
        changed.push(token);
      }
    }
    state.tokens = next;
    if (changed.length > 0) {
      callback?.({ viewableItems: [...next.values()], changed });
    }
  }, []);

  const scheduleViewableItems = useCallback(() => {
    const state = viewability.current;
    if (state.timer != null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    const delay = latest.current.viewabilityConfig?.minimumViewTime ?? 0;
    if (delay > 0) {
      state.timer = setTimeout(() => {
        state.timer = null;
        commitViewableItems();
      }, delay);
    } else {
      commitViewableItems();
    }
  }, [commitViewableItems]);

  const handleViewableRangeChange = useCallback(
    (event: ViewableRangeChangeEvent) => {
      const { first, last } = event.nativeEvent;
      viewability.current.range = first >= 0 && last >= first ? { first, last } : null;
      scheduleViewableItems();
    },
    [scheduleViewableItems]
  );

  // The same cells can show other items after a data change.
  useEffect(() => {
    if (onViewableItemsChanged != null && viewability.current.range != null) {
      scheduleViewableItems();
    }
  }, [data, onViewableItemsChanged != null, scheduleViewableItems]);

  useEffect(() => {
    const state = viewability.current;
    return () => {
      if (state.timer != null) {
        clearTimeout(state.timer);
      }
    };
  }, []);

  if (NativeList == null) {
    return (
      <FlatList
        {...scrollEventProps}
        contentContainerStyle={contentContainerStyle}
        extraData={extraData}
        keyboardDismissMode={keyboardDismissMode}
        keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
        onLayout={onLayout}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
        ListEmptyComponent={ListEmptyComponent ?? undefined}
        ListFooterComponent={ListFooterComponent ?? undefined}
        ListFooterComponentStyle={ListFooterComponentStyle}
        ListHeaderComponent={ListHeaderComponent ?? undefined}
        ListHeaderComponentStyle={ListHeaderComponentStyle}
        ItemSeparatorComponent={Separator ?? undefined}
        data={data}
        initialNumToRender={initialNumToRender}
        keyExtractor={getKey}
        onEndReached={onEndReached}
        onEndReachedThreshold={onEndReachedThreshold}
        onStartReached={onStartReached}
        onStartReachedThreshold={onStartReachedThreshold}
        onViewableItemsChanged={onViewableItemsChanged as any}
        ref={flatListRef}
        renderItem={(info) => renderItem({ item: info.item, index: info.index })}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        stickyHeaderIndices={sortedStickyIndices}
        style={style}
        testID={testID}
        viewabilityConfig={viewabilityConfig}
      />
    );
  }

  const itemCount = layout.count;
  const first = Math.min(range.first, itemCount);
  const last = Math.min(range.last, itemCount - 1);

  const cells: React.ReactNode[] = [];
  const pushCell = (cellIndex: number) => {
    if (cellIndex < layout.header) {
      cells.push(
        <CollectionListExtra
          cellIndex={cellIndex}
          cellStyle={headerCellStyle}
          component={ListHeaderComponent}
          key="__collection_list_header__"
          style={ListHeaderComponentStyle}
        />
      );
    } else if (cellIndex === layout.footerIndex) {
      cells.push(
        <CollectionListExtra
          cellIndex={cellIndex}
          cellStyle={footerCellStyle}
          component={ListFooterComponent}
          key="__collection_list_footer__"
          style={ListFooterComponentStyle}
        />
      );
    } else if (layout.empty) {
      cells.push(
        <CollectionListExtra
          cellIndex={cellIndex}
          cellStyle={itemCellStyle}
          component={ListEmptyComponent}
          key="__collection_list_empty__"
        />
      );
    } else {
      const index = cellIndex - layout.header;
      const item = data[index];
      cells.push(
        <CollectionListItem
          cellIndex={cellIndex}
          index={index}
          item={item}
          key={getKey(item, index)}
          renderItem={renderItem}
          Separator={index < layout.dataCount - 1 ? Separator : null}
          style={itemCellStyle}
          extraData={extraData}
        />
      );
    }
  };
  // The sticky item above the rendered range can be pinned to the top of the list, so it is also
  // rendered. Native ignores it when it decides which items to request.
  const stickyAbove = cellStickyIndices != null ? largestBelow(cellStickyIndices, first) : -1;
  if (stickyAbove >= 0 && stickyAbove < itemCount) {
    pushCell(stickyAbove);
  }
  for (let cellIndex = first; cellIndex <= last; cellIndex++) {
    pushCell(cellIndex);
  }

  const viewabilityPercent =
    viewabilityConfig?.viewAreaCoveragePercentThreshold ??
    viewabilityConfig?.itemVisiblePercentThreshold ??
    0;

  return (
    <NativeList
      {...scrollEventProps}
      {...responderProps}
      onScrollBeginDrag={dismissesKeyboardOnDrag ? handleScrollBeginDrag : onScrollBeginDrag}
      onLayout={onLayout}
      onListLoad={handleLoad}
      initialScrollOffset={initialScrollOffset}
      keyboardDismissMode={keyboardDismissMode}
      contentInset={nativeContentInset}
      scrollIndicatorInsets={nativeIndicatorInsets}
      automaticallyAdjustsScrollIndicatorInsets={automaticallyAdjustsScrollIndicatorInsets}
      contentInsetAdjustmentBehavior={contentInsetAdjustmentBehavior}
      estimatedItemSize={estimatedItemSize}
      initialScrollIndex={
        initialScrollIndex != null ? initialScrollIndex + layout.header : undefined
      }
      initialScrollAtEnd={initialScrollAtEnd}
      itemCount={itemCount}
      itemsInserted={insert}
      onEndReached={onEndReached != null ? handleEndReached : undefined}
      onEndReachedThreshold={
        onEndReached != null ? (onEndReachedThreshold ?? DEFAULT_EDGE_THRESHOLD) : -1
      }
      onRenderRangeChange={handleRenderRangeChange}
      scrollEventsEnabled={onScroll != null}
      onStartReached={onStartReached != null ? handleStartReached : undefined}
      onStartReachedThreshold={
        onStartReached != null ? (onStartReachedThreshold ?? DEFAULT_EDGE_THRESHOLD) : -1
      }
      onViewableRangeChange={onViewableItemsChanged != null ? handleViewableRangeChange : undefined}
      prerenderRatio={prerenderRatio}
      ref={nativeRef}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      stickyHeaderIndices={cellStickyIndices}
      style={style}
      testID={testID}
      autoscrollToEndThreshold={autoscrollToEndThreshold ?? -1}
      viewabilityAreaMode={viewabilityConfig?.viewAreaCoveragePercentThreshold != null}
      viewabilityThreshold={onViewableItemsChanged != null ? viewabilityPercent / 100 : -1}>
      {cells}
    </NativeList>
  );
}

type ResponderProps = Pick<
  ViewProps,
  | 'onTouchStart'
  | 'onTouchMove'
  | 'onTouchEnd'
  | 'onTouchCancel'
  | 'onResponderTerminationRequest'
  | 'onStartShouldSetResponderCapture'
  | 'onStartShouldSetResponder'
  | 'onResponderRelease'
> & {
  // The React Native responder system reads this prop, but `ViewProps` does not declare it.
  onScrollShouldSetResponder?: () => boolean;
};

// A finger that moves more than this distance, in points, scrolls the list. The list then does
// not close the keyboard when the finger lifts.
const TAP_SLOP = 10;

/**
 * Whether a tap can close the keyboard, as in a `ScrollView`: a text input has focus, and the
 * keyboard can be open.
 */
function keyboardIsDismissible(): boolean {
  const focused = TextInputState.currentlyFocusedInput();
  if (focused == null || !TextInputState.isTextInput(focused)) {
    return false;
  }
  // Before Android 11, the keyboard events are not reliable.
  const eventsAreUnreliable = Platform.OS === 'android' && Number(Platform.Version) < 30;
  return eventsAreUnreliable || Keyboard.isVisible();
}

/**
 * As in a `ScrollView`: when the user drags the list, the list takes the touch from the view
 * under the finger, so that the view does not get a press when the finger lifts (for example, a
 * `Pressable` or a `TextInput` in an item). React Native offers the touch to the list on each
 * scroll event that the user causes while a finger is down.
 *
 * With `keyboardShouldPersistTaps` `'never'` or `'handled'`, the list also takes taps that close
 * the keyboard, as a `ScrollView` does.
 */
function useScrollResponder(
  persistTaps: KeyboardPersistTaps,
  touchProps: TouchProps
): ResponderProps {
  const touch = useRef({ touching: false, moved: false, x: 0, y: 0 });
  const latestTouchProps = useRef(touchProps);
  useLayoutEffect(() => {
    latestTouchProps.current = touchProps;
  });
  return useMemo(() => {
    const state = touch.current;
    const updateTouching = (event: GestureResponderEvent) => {
      state.touching = event.nativeEvent.touches.length !== 0;
    };
    const props: ResponderProps = {
      onTouchStart: (event) => {
        state.touching = true;
        state.moved = false;
        state.x = event.nativeEvent.pageX;
        state.y = event.nativeEvent.pageY;
        latestTouchProps.current.onTouchStart?.(event);
      },
      onTouchMove: (event) => {
        updateTouching(event);
        const { pageX, pageY } = event.nativeEvent;
        if (Math.abs(pageX - state.x) > TAP_SLOP || Math.abs(pageY - state.y) > TAP_SLOP) {
          state.moved = true;
        }
        latestTouchProps.current.onTouchMove?.(event);
      },
      onTouchEnd: (event) => {
        updateTouching(event);
        latestTouchProps.current.onTouchEnd?.(event);
      },
      onTouchCancel: (event) => {
        state.touching = false;
        latestTouchProps.current.onTouchCancel?.(event);
      },
      onScrollShouldSetResponder: () => {
        if (state.touching) {
          state.moved = true;
        }
        return state.touching;
      },
      // The list takes the touch only when it scrolls, and a `ScrollView` keeps the touch after
      // it scrolls.
      onResponderTerminationRequest: () => false,
    };
    if (persistTaps === 'always') {
      return props;
    }
    const tapsOutsideFocusedInput = (event: GestureResponderEvent) =>
      keyboardIsDismissible() && event.target !== TextInputState.currentlyFocusedInput();
    const onResponderRelease = (event: GestureResponderEvent) => {
      updateTouching(event);
      const focused = TextInputState.currentlyFocusedInput();
      if (focused != null && !state.moved && keyboardIsDismissible() && event.target !== focused) {
        TextInputState.blurTextInput(focused);
      }
    };
    return persistTaps === 'never'
      ? // The list takes the tap before the items, so that the tap only closes the keyboard.
        { ...props, onStartShouldSetResponderCapture: tapsOutsideFocusedInput, onResponderRelease }
      : // The list takes the tap when no item takes it.
        { ...props, onStartShouldSetResponder: tapsOutsideFocusedInput, onResponderRelease };
  }, [persistTaps]);
}

const styles = StyleSheet.create({
  cell: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
});

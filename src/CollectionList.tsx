import { requireNativeView } from 'expo';
import * as React from 'react';
import { memo, startTransition, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, Platform, ScrollView } from 'react-native';
import type { ScrollViewProps, ViewProps } from 'react-native';

type ScrollViewRef = React.ComponentRef<typeof ScrollView>;

export type CollectionListRenderItemInfo<T> = {
  readonly item: T;
  readonly index: number;
};

export type CollectionListMethods = {
  /** Scrolls so that the item at `index` is at the top of the list. */
  scrollToIndex: (params: { index: number; animated?: boolean }) => void;
  /** Scrolls to the last item. */
  scrollToEnd: (params?: { animated?: boolean }) => void;
  /** Scrolls to a content offset. */
  scrollToOffset: (params: { offset: number; animated?: boolean }) => void;
  /** Returns the scroll view that the list renders in. */
  getScrollRef: () => ScrollViewRef | null;
};

export type CollectionListProps<T> = Omit<ScrollViewProps, 'children' | 'horizontal'> & {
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
  /**
   * Renders the scroll view. Default: a React Native `ScrollView`. The element must render a React
   * Native `ScrollView` (for example, `KeyboardAwareScrollView` from
   * `react-native-keyboard-controller`). The list adds its ref and its children.
   */
  renderScrollComponent?: (props: ScrollViewProps) => React.ReactElement;
  ref?: React.Ref<CollectionListMethods>;
};

/**
 * The rendered items, and the space above and below them. Native measures the
 * items, so it gives the space for the items that are not rendered.
 */
type RenderRange = {
  readonly first: number;
  readonly last: number;
  readonly top: number;
  readonly bottom: number;
};

type RenderRangeChangeEvent = {
  nativeEvent: RenderRange & {
    sync: boolean;
    // Synchronous requests only: the range that rendered items can stay in,
    // and the space above and below it.
    keepFirst?: number;
    keepLast?: number;
    keepTop?: number;
    keepBottom?: number;
  };
};

type NativeListProps = ViewProps & {
  itemCount: number;
  estimatedItemSize?: number;
  prerenderRatio?: number;
  onRenderRangeChange: (event: RenderRangeChangeEvent) => void;
  ref?: React.Ref<NativeListMethods>;
};

type NativeListMethods = {
  scrollToIndex: (index: number, animated: boolean) => Promise<void>;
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
 * so a synchronous update only renders the missing items. The space above
 * comes from the range that starts first, and the space below from the range
 * that ends last. If the ranges do not touch (for example, after a jump), the
 * rendered range is replaced, so the synchronous update never renders the
 * items between them.
 */
function mergeRange(prev: RenderRange, next: RenderRange): RenderRange {
  if (next.first <= prev.last + 1 && next.last >= prev.first - 1) {
    const start = next.first < prev.first ? next : prev;
    const end = next.last > prev.last ? next : prev;
    if (start === prev && end === prev) {
      return prev;
    }
    return { first: start.first, top: start.top, last: end.last, bottom: end.bottom };
  }
  return next;
}

/**
 * Removes the rendered items outside `keep`, so that synchronous updates do not
 * make the rendered range larger and slower to render.
 */
function clampRange(range: RenderRange, keep: RenderRange): RenderRange {
  const clampFirst = range.first < keep.first;
  const clampLast = range.last > keep.last;
  if (!clampFirst && !clampLast) {
    return range;
  }
  return {
    first: clampFirst ? keep.first : range.first,
    top: clampFirst ? keep.top : range.top,
    last: clampLast ? keep.last : range.last,
    bottom: clampLast ? keep.bottom : range.bottom,
  };
}

function isSameRange(a: RenderRange, b: RenderRange): boolean {
  return a.first === b.first && a.last === b.last && a.top === b.top && a.bottom === b.bottom;
}

function defaultKeyExtractor(item: unknown, index: number): string {
  const candidate = item as { key?: unknown; id?: unknown } | null | undefined;
  const key = candidate?.key ?? candidate?.id;
  return typeof key === 'string' || typeof key === 'number' ? String(key) : String(index);
}

function defaultRenderScrollComponent(props: ScrollViewProps): React.ReactElement {
  return <ScrollView {...props} />;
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
  return <Cell index={index}>{renderItem({ item, index })}</Cell>;
});

/**
 * A vertical list that renders in a React Native `ScrollView`.
 *
 * The scroll view scrolls, and Yoga lays out the rendered items one below the
 * other, so their positions are the real positions (for `measure`, touches,
 * and libraries that read layout). Space above and below the rendered items
 * stands for the items that are not rendered.
 *
 * A native view in the scroll view watches the scroll position and asks
 * JavaScript for the items that it needs:
 *
 * - When the visible rect is not covered by rendered items, native requests
 *   them synchronously. React renders and mounts them on the main thread before
 *   the frame is drawn, so the list never shows a blank area, even when it
 *   scrolls fast.
 * - Items in the prerender rect are requested asynchronously and rendered in a
 *   transition, so they do not block scrolling.
 * - When items above the visible rect change height, native moves the scroll
 *   position by the same amount in the same frame, so content does not jump.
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
  renderScrollComponent = defaultRenderScrollComponent,
  ref,
  ...scrollViewProps
}: CollectionListProps<T>) {
  const nativeRef = useRef<NativeListMethods>(null);
  const scrollRef = useRef<ScrollViewRef>(null);
  const flatListRef = useRef<FlatList<T>>(null);
  const itemCount = data.length;

  const [range, setRange] = useState<RenderRange>(() => {
    const last = Math.min(itemCount, initialNumToRender) - 1;
    return { first: 0, last, top: 0, bottom: Math.max(0, itemCount - last - 1) * estimatedItemSize };
  });

  const itemCountRef = useRef(itemCount);
  itemCountRef.current = itemCount;

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: ({ index, animated }) => {
        if (nativeRef.current != null) {
          nativeRef.current.scrollToIndex(index, animated ?? true);
        } else {
          flatListRef.current?.scrollToIndex({ index, animated });
        }
      },
      scrollToEnd: (params) => {
        const animated = params?.animated ?? true;
        if (nativeRef.current != null) {
          nativeRef.current.scrollToIndex(itemCountRef.current - 1, animated);
        } else {
          flatListRef.current?.scrollToEnd({ animated });
        }
      },
      scrollToOffset: ({ offset, animated }) => {
        if (scrollRef.current != null) {
          scrollRef.current.scrollTo({ y: offset, animated: animated ?? true });
        } else {
          flatListRef.current?.scrollToOffset({ offset, animated });
        }
      },
      getScrollRef: () => scrollRef.current,
    }),
    []
  );

  const handleRenderRangeChange = useCallback((event: RenderRangeChangeEvent) => {
    const { first, last, top, bottom, sync, keepFirst, keepLast, keepTop, keepBottom } =
      event.nativeEvent;
    const requested = { first, last, top, bottom };
    if (sync) {
      const keep =
        keepFirst != null && keepLast != null && keepTop != null && keepBottom != null
          ? { first: keepFirst, last: keepLast, top: keepTop, bottom: keepBottom }
          : null;
      // Native blocks until this commits. It must not be a transition.
      setRange((prev) => {
        const merged = mergeRange(prev, requested);
        return keep != null ? clampRange(merged, keep) : merged;
      });
    } else {
      startTransition(() => {
        setRange((prev) => (isSameRange(prev, requested) ? prev : requested));
      });
    }
  }, []);

  if (NativeList == null) {
    return (
      <FlatList
        {...scrollViewProps}
        data={data}
        initialNumToRender={initialNumToRender}
        keyExtractor={keyExtractor ?? defaultKeyExtractor}
        ref={flatListRef}
        renderItem={(info) => renderItem({ item: info.item, index: info.index })}
      />
    );
  }

  const first = Math.min(range.first, itemCount);
  const last = Math.min(range.last, itemCount - 1);
  // If the data got shorter, nothing is below the last item until native
  // gives the new space.
  const bottom = last < range.last ? 0 : range.bottom;
  const getKey = keyExtractor ?? defaultKeyExtractor;

  const items: React.ReactNode[] = [];
  for (let index = first; index <= last; index++) {
    const item = data[index];
    items.push(
      <CollectionListItem
        index={index}
        item={item}
        key={getKey(item, index)}
        renderItem={renderItem}
      />
    );
  }

  return React.cloneElement(
    renderScrollComponent(scrollViewProps),
    { ref: scrollRef } as Record<string, unknown>,
    <NativeList
      estimatedItemSize={estimatedItemSize}
      itemCount={itemCount}
      onRenderRangeChange={handleRenderRangeChange}
      prerenderRatio={prerenderRatio}
      ref={nativeRef}
      style={{ paddingTop: range.top, paddingBottom: bottom }}>
      {items}
    </NativeList>
  );
}

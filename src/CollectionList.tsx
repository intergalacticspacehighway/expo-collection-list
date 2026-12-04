import { requireNativeView } from 'expo';
import * as React from 'react';
import { memo, startTransition, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { FlatList, Platform, StyleSheet } from 'react-native';
import type { StyleProp, ViewProps, ViewStyle } from 'react-native';

export type CollectionListRenderItemInfo<T> = {
  readonly item: T;
  readonly index: number;
};

export type CollectionListMethods = {
  /** Scrolls so that the item at `index` is at the top of the list. */
  scrollToIndex: (params: { index: number; animated?: boolean }) => void;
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
  /** Distance to render ahead of the visible rect, in screen heights, above and below. Default: 1. */
  prerenderRatio?: number;
  showsVerticalScrollIndicator?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  ref?: React.Ref<CollectionListMethods>;
};

type RenderRange = { readonly first: number; readonly last: number };

type RenderRangeChangeEvent = {
  nativeEvent: { first: number; last: number; sync: boolean };
};

type NativeListProps = ViewProps & {
  itemCount: number;
  estimatedItemSize?: number;
  prerenderRatio?: number;
  showsVerticalScrollIndicator?: boolean;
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
  style,
  testID,
  ref,
}: CollectionListProps<T>) {
  const nativeRef = useRef<NativeListMethods>(null);
  const flatListRef = useRef<FlatList<T>>(null);

  const [range, setRange] = useState<RenderRange>(() => ({
    first: 0,
    last: Math.max(0, initialNumToRender - 1),
  }));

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
    }),
    []
  );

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
        data={data}
        initialNumToRender={initialNumToRender}
        keyExtractor={keyExtractor ?? defaultKeyExtractor}
        ref={flatListRef}
        renderItem={(info) => renderItem({ item: info.item, index: info.index })}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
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

  return (
    <NativeList
      estimatedItemSize={estimatedItemSize}
      itemCount={itemCount}
      onRenderRangeChange={handleRenderRangeChange}
      prerenderRatio={prerenderRatio}
      ref={nativeRef}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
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

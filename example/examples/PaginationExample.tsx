import {
  CollectionList,
  type CollectionListMethods,
  type CollectionListViewableItemsChangedInfo,
} from 'expo-collection-list';
import { memo, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type HostInstance,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Header, pick } from './shared';

// The items are numbered from FIRST_ID to LAST_ID. The list opens with the items from START_ID,
// loads older items at the start and newer items at the end, PAGE_SIZE items at a time.
const FIRST_ID = 0;
const LAST_ID = 199;
const START_ID = 100;
const PAGE_SIZE = 20;
// A fake network delay, long enough to see the loading header and footer.
const LOAD_DELAY_MS = 1500;

type Row = { id: number; text: string };

const WORDS = [
  'The list keeps the items on the screen in place when older items load above them.',
  'New items load at the end when the end comes near.',
  'Short row.',
  'This row has a longer text, so it has two or three lines, and its height is different from the rows around it.',
];

function createRows(from: number, to: number): Row[] {
  const rows: Row[] = [];
  for (let id = from; id <= to; id++) {
    rows.push({ id, text: pick(WORDS, id + 7) });
  }
  return rows;
}

// The mounted rows, for the Measure button.
const rowViews = new Map<number, HostInstance>();

function round(value: number): string {
  return value.toFixed(1);
}

type RowItemProps = { row: Row; onPress: (row: Row) => void };

const RowItem = memo(function RowItem({ row, onPress }: RowItemProps) {
  return (
    <Pressable
      // Not one accessibility element, so that the tests find the texts in the row.
      accessible={false}
      onPress={() => onPress(row)}
      ref={(view) => {
        if (view == null) {
          return;
        }
        rowViews.set(row.id, view);
        return () => {
          if (rowViews.get(row.id) === view) {
            rowViews.delete(row.id);
          }
        };
      }}
      style={styles.row}
      testID={`row-${row.id}`}>
      <Text style={styles.rowTitle}>{`Item ${row.id}`}</Text>
      <Text style={styles.rowText}>{row.text}</Text>
    </Pressable>
  );
});

function Separator() {
  return <View style={styles.separator} testID="separator" />;
}

function Loading({ label, done, testID }: { label: string; done: string | null; testID: string }) {
  return (
    <View style={styles.loading} testID={testID}>
      {done != null ? (
        <Text style={styles.loadingText}>{done}</Text>
      ) : (
        <>
          <ActivityIndicator />
          <Text style={styles.loadingText}>{label}</Text>
        </>
      )}
    </View>
  );
}

/**
 * Pagination at both ends: `onStartReached` adds older items at the start of `data` and
 * `onEndReached` adds newer items at the end. Also shows `ListHeaderComponent`,
 * `ListFooterComponent`, `ListEmptyComponent` and `onViewableItemsChanged`.
 */
export function PaginationExample({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState(() => createRows(START_ID, START_ID + 2 * PAGE_SIZE - 1));
  const [counts, setCounts] = useState({ start: 0, end: 0 });
  const [viewable, setViewable] = useState('none');
  const [measured, setMeasured] = useState('');
  const [pressed, setPressed] = useState('none');
  const onPressRow = useCallback((row: Row) => setPressed(`Item ${row.id}`), []);
  const listRef = useRef<CollectionListMethods>(null);
  const loading = useRef({ start: false, end: false });

  const firstId = rows.length > 0 ? rows[0].id : FIRST_ID;
  const lastId = rows.length > 0 ? rows[rows.length - 1].id : LAST_ID;
  const hasOlder = rows.length > 0 && firstId > FIRST_ID;
  const hasNewer = rows.length > 0 && lastId < LAST_ID;

  const onStartReached = useCallback(() => {
    setCounts((c) => ({ ...c, start: c.start + 1 }));
    if (!hasOlder || loading.current.start) {
      return;
    }
    loading.current.start = true;
    setTimeout(() => {
      loading.current.start = false;
      setRows((prev) => {
        // The rows can be cleared while the page loads.
        if (prev.length === 0) {
          return prev;
        }
        const first = prev[0].id;
        return [...createRows(Math.max(FIRST_ID, first - PAGE_SIZE), first - 1), ...prev];
      });
    }, LOAD_DELAY_MS);
  }, [hasOlder]);

  const onEndReached = useCallback(() => {
    setCounts((c) => ({ ...c, end: c.end + 1 }));
    if (!hasNewer || loading.current.end) {
      return;
    }
    loading.current.end = true;
    setTimeout(() => {
      loading.current.end = false;
      setRows((prev) => {
        if (prev.length === 0) {
          return prev;
        }
        const last = prev[prev.length - 1].id;
        return [...prev, ...createRows(last + 1, Math.min(LAST_ID, last + PAGE_SIZE))];
      });
    }, LOAD_DELAY_MS);
  }, [hasNewer]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: CollectionListViewableItemsChangedInfo<Row>) => {
      const first = viewableItems[0]?.item;
      const last = viewableItems[viewableItems.length - 1]?.item;
      setViewable(first != null && last != null ? `Item ${first.id} to Item ${last.id}` : 'none');
    },
    []
  );

  // Shows where `measureInWindow` puts Item 120 and the list, so that a test can compare them with
  // the screen.
  const measure = useCallback(() => {
    const row = rowViews.get(120);
    const list = listRef.current as unknown as HostInstance | null;
    if (row == null || list == null) {
      setMeasured('Item 120 is not mounted');
      return;
    }
    row.measureInWindow((_rowX, rowY, _rowWidth, rowHeight) => {
      list.measureInWindow((_listX, listY, _listWidth, listHeight) => {
        setMeasured(
          `Item 120 y=${round(rowY)} h=${round(rowHeight)} · List y=${round(listY)} h=${round(listHeight)}`
        );
      });
    });
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: Row }) => <RowItem onPress={onPressRow} row={item} />,
    [onPressRow]
  );

  return (
    <View style={styles.container}>
      <Header
        count={rows.length}
        listRef={listRef}
        onBack={onBack}
        subtitle="Loads at both ends · header, footer, empty"
        title="Pages"
      />
      <View style={styles.bar}>
        <Text style={styles.barText} testID="loaded">
          {rows.length > 0 ? `Loaded: Item ${firstId} to Item ${lastId}` : 'Loaded: none'}
        </Text>
        <Text style={styles.barText} testID="viewable">{`Viewable: ${viewable}`}</Text>
        <Text style={styles.barText} testID="pressed">{`Pressed: ${pressed}`}</Text>
        <Text style={styles.barText} testID="edge-counts">
          {`onStartReached: ${counts.start} · onEndReached: ${counts.end}`}
        </Text>
        <View style={styles.buttons}>
          <Pressable onPress={() => setRows([])} style={styles.button} testID="clear">
            <Text style={styles.buttonText}>Clear</Text>
          </Pressable>
          <Pressable
            onPress={() => setRows(createRows(START_ID, START_ID + 2 * PAGE_SIZE - 1))}
            style={styles.button}
            testID="reset">
            <Text style={styles.buttonText}>Reset</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              const item = rows.find((row) => row.id === 120);
              if (item != null) {
                listRef.current?.scrollToItem({ item, animated: false, viewPosition: 0.5 });
              }
            }}
            style={styles.button}
            testID="scroll-middle">
            <Text style={styles.buttonText}>Item 120 to middle</Text>
          </Pressable>
          <Pressable
            onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: false })}
            style={styles.button}
            testID="scroll-offset">
            <Text style={styles.buttonText}>Offset 0</Text>
          </Pressable>
          <Pressable onPress={measure} style={styles.button} testID="measure">
            <Text style={styles.buttonText}>Measure</Text>
          </Pressable>
        </View>
        {measured !== '' ? (
          <Text style={styles.barText} testID="measured">
            {measured}
          </Text>
        ) : null}
      </View>
      <CollectionList
        ListEmptyComponent={
          <View style={styles.empty} testID="list-empty">
            <Text style={styles.emptyText}>No items</Text>
          </View>
        }
        ListFooterComponent={
          <Loading
            done={hasNewer ? null : 'No newer items'}
            label="Loading newer items"
            testID="list-footer"
          />
        }
        ListHeaderComponent={
          <Loading
            done={hasOlder ? null : 'No older items'}
            label="Loading older items"
            testID="list-header"
          />
        }
        ItemSeparatorComponent={Separator}
        data={rows}
        estimatedItemSize={70}
        keyExtractor={(row) => String(row.id)}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        onStartReached={onStartReached}
        onStartReachedThreshold={0.5}
        onViewableItemsChanged={onViewableItemsChanged}
        ref={listRef}
        renderItem={renderItem}
        style={styles.list}
        testID="list"
        viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f2f2f7' },
  list: { flex: 1 },
  bar: {
    backgroundColor: 'white',
    borderBottomColor: '#ddd',
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 2,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  barText: { color: '#444', fontSize: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  button: {
    backgroundColor: '#e5e5ea',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  buttonText: { fontSize: 13, fontWeight: '600' },
  row: {
    backgroundColor: 'white',
    borderRadius: 10,
    marginHorizontal: 12,
    marginVertical: 4,
    padding: 12,
  },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowText: { color: '#555', fontSize: 14, marginTop: 2 },
  separator: {
    backgroundColor: '#c7c7cc',
    height: 1,
    marginHorizontal: 32,
    marginVertical: 2,
  },
  loading: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    paddingVertical: 16,
  },
  loadingText: { color: '#666', fontSize: 13 },
  empty: { alignItems: 'center', paddingVertical: 80 },
  emptyText: { color: '#888', fontSize: 16 },
});

import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Header, pick } from './shared';

const ROW_COUNT = 2_000;
// A section label (not pressable) before each group of this many threads.
const GROUP_SIZE = 10;
const INITIAL_OFFSET = 600;
// iOS only: the content inset that the Inset button turns on.
const CONTENT_INSET = { top: 120, bottom: 80 };

type Row =
  | { kind: 'section'; id: string; group: number }
  | { kind: 'thread'; id: string; index: number; title: string; preview: string };

const TITLES = ['Fix the build', 'Release notes', 'Refactor the store', 'Add tests', 'Review PR'];
const PREVIEWS = [
  'The agent finished. 3 files changed.',
  'Waiting for your answer.',
  'Running the tests…',
  'The plan is ready to review. It has five steps and changes the list component.',
];

function createRows(count: number): Row[] {
  const rows: Row[] = [];
  for (let index = 0; index < count; index++) {
    if (index % GROUP_SIZE === 0) {
      rows.push({
        kind: 'section',
        id: `section-${index / GROUP_SIZE}`,
        group: index / GROUP_SIZE,
      });
    }
    rows.push({
      kind: 'thread',
      id: `thread-${index}`,
      index,
      title: `${pick(TITLES, index)} #${index}`,
      preview: pick(PREVIEWS, index + 7),
    });
  }
  return rows;
}

/**
 * A thread list like the home screen of a chat app: a search field in the header, padding around
 * the content, taps that close the keyboard (`keyboardShouldPersistTaps="handled"`), drags that
 * close it (`keyboardDismissMode="on-drag"`), `onLoad`, `extraData` for the selected thread, and
 * `initialScrollOffset`. On iOS, the Inset button sets `contentInset`. The Taps button switches
 * `keyboardShouldPersistTaps` between `'handled'` and `'never'`.
 */
export function InboxExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createRows(ROW_COUNT), []);
  const listRef = useRef<CollectionListMethods>(null);
  const [loads, setLoads] = useState(0);
  const [searchFocused, setSearchFocused] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  // The list mounts again with `initialScrollOffset` when `atOffset` changes.
  const [atOffset, setAtOffset] = useState(false);
  const [inset, setInset] = useState(false);
  const [persistTaps, setPersistTaps] = useState<'handled' | 'never'>('handled');

  // `renderItem` does not change, so the selection reaches the items only through `extraData`. The
  // press handler writes the selection here before it sets the state.
  const [selection] = useState<{ index: number | null }>(() => ({ index: null }));
  const renderItem = useCallback(
    ({ item }: { item: Row }) => {
      if (item.kind === 'section') {
        return (
          <Text style={styles.section} testID={item.id}>
            Group {item.group}
          </Text>
        );
      }
      const isSelected = selection.index === item.index;
      return (
        <Pressable
          onPress={() => {
            selection.index = item.index;
            setSelected(item.index);
          }}
          style={({ pressed }) => [styles.thread, pressed && styles.pressed]}
          testID={item.id}>
          <Text style={styles.title}>
            {item.title}
            {isSelected ? ' ✓' : ''}
          </Text>
          <Text numberOfLines={1} style={styles.preview}>
            {item.preview}
          </Text>
        </Pressable>
      );
    },
    [selection]
  );

  const header = (
    <View style={styles.headerBox}>
      <TextInput
        onBlur={() => setSearchFocused(false)}
        onFocus={() => setSearchFocused(true)}
        placeholder="Search threads"
        placeholderTextColor="#999"
        style={styles.search}
        testID="search"
      />
      <View style={styles.buttons}>
        <Pressable
          onPress={() => setAtOffset((value) => !value)}
          style={styles.offsetButton}
          testID="toggle-offset">
          <Text style={styles.offsetText}>
            {atOffset ? 'Open at top' : `Open at ${INITIAL_OFFSET}`}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setInset((value) => !value)}
          style={styles.offsetButton}
          testID="toggle-inset">
          <Text style={styles.offsetText}>{inset ? 'No inset' : 'Inset'}</Text>
        </Pressable>
        <Pressable
          onPress={() => setPersistTaps((value) => (value === 'handled' ? 'never' : 'handled'))}
          style={styles.offsetButton}
          testID="toggle-taps">
          <Text style={styles.offsetText}>{`Taps: ${persistTaps}`}</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        listRef={listRef}
        onBack={onBack}
        subtitle={`loads: ${loads} · search: ${searchFocused ? 'focused' : 'blurred'} · selected: ${selected ?? '-'}`}
        title="Inbox"
      />
      <CollectionList
        contentContainerStyle={styles.content}
        contentInset={inset ? CONTENT_INSET : undefined}
        data={data}
        estimatedItemSize={64}
        extraData={selected}
        initialScrollOffset={atOffset ? INITIAL_OFFSET : undefined}
        key={atOffset ? 'offset' : 'top'}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps={persistTaps}
        ListHeaderComponent={header}
        onLoad={() => setLoads((count) => count + 1)}
        ref={listRef}
        renderItem={renderItem}
        style={styles.list}
        testID="list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f2f2f7' },
  list: { flex: 1 },
  content: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 24 },
  headerBox: { gap: 6, marginBottom: 8 },
  buttons: { flexDirection: 'row', gap: 8 },
  search: {
    backgroundColor: 'white',
    borderRadius: 10,
    color: '#111',
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  offsetButton: { justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  offsetText: { color: '#007aff', fontWeight: '600' },
  section: { color: '#666', fontSize: 13, fontWeight: '600', paddingBottom: 6, paddingTop: 14 },
  thread: { backgroundColor: 'white', borderRadius: 10, marginBottom: 6, padding: 12 },
  pressed: { opacity: 0.6 },
  title: { color: '#111', fontSize: 16, fontWeight: '600' },
  preview: { color: '#666', fontSize: 14, marginTop: 2 },
});

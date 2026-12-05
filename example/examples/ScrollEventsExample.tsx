import {
  CollectionList,
  type CollectionListMethods,
  type CollectionListProps,
  type CollectionListScrollEvent,
} from 'expo-collection-list';
import { type ComponentType, type Ref, useCallback, useMemo, useRef, useState } from 'react';
import { type NativeScrollEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { random } from './shared';

const ROW_COUNT = 2_000;
const LOG_SIZE = 8;

type Row = { id: string; title: string; lines: number; hue: number };

const rows: Row[] = Array.from({ length: ROW_COUNT }, (_, i) => ({
  id: String(i),
  title: `Row ${i}`,
  lines: 1 + Math.floor(random(i + 7) * 3),
  hue: Math.floor(random(i + 3) * 360),
}));

// Reanimated adds the scroll handlers to the native list view. `CollectionList` is generic, so the
// animated component is typed for this example's rows, with a Reanimated scroll handler for
// `onScroll`.
type AnimatedListProps = Omit<CollectionListProps<Row>, 'onScroll' | 'ref'> & {
  onScroll?: ReturnType<typeof useAnimatedScrollHandler>;
  ref?: Ref<CollectionListMethods | null>;
};
const AnimatedCollectionList = Animated.createAnimatedComponent(
  CollectionList
) as unknown as ComponentType<AnimatedListProps>;

type Mode = 'reanimated' | 'js';

function describe(name: string, event: NativeScrollEvent): string {
  const y = event.contentOffset.y.toFixed(0);
  const velocity = event.velocity != null ? ` v=${event.velocity.y.toFixed(2)}` : '';
  return `${name} y=${y}${velocity}`;
}

/**
 * Tests the scroll events. In Reanimated mode, `useAnimatedScrollHandler` receives all five events
 * on the UI thread: `onScroll` moves the header and the progress bar, and the other events go to
 * the log. In JavaScript mode, plain `onScroll` and drag and momentum props receive them.
 */
export function ScrollEventsExample({ onBack }: { onBack: () => void }) {
  const listRef = useRef<CollectionListMethods>(null);
  const [mode, setMode] = useState<Mode>('reanimated');
  const [log, setLog] = useState<string[]>([]);
  const [jsOffset, setJsOffset] = useState(0);

  const scrollY = useSharedValue(0);
  const progress = useSharedValue(0);
  const scrollCount = useSharedValue(0);

  const addLog = useCallback((line: string) => {
    setLog((previous) => [line, ...previous].slice(0, LOG_SIZE));
  }, []);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
      const scrollable = event.contentSize.height - event.layoutMeasurement.height;
      progress.value =
        scrollable > 0 ? Math.min(1, Math.max(0, event.contentOffset.y / scrollable)) : 0;
      scrollCount.value += 1;
      if (scrollCount.value % 60 === 0) {
        scheduleOnRN(
          addLog,
          `onScroll ×${scrollCount.value} (UI thread) y=${event.contentOffset.y.toFixed(0)}`
        );
      }
    },
    onBeginDrag: (event) => {
      scheduleOnRN(addLog, `onBeginDrag (UI thread) y=${event.contentOffset.y.toFixed(0)}`);
    },
    onEndDrag: (event) => {
      const velocity = event.velocity?.y ?? 0;
      scheduleOnRN(
        addLog,
        `onEndDrag (UI thread) y=${event.contentOffset.y.toFixed(0)} v=${velocity.toFixed(2)}`
      );
    },
    onMomentumBegin: (event) => {
      scheduleOnRN(addLog, `onMomentumBegin (UI thread) y=${event.contentOffset.y.toFixed(0)}`);
    },
    onMomentumEnd: (event) => {
      scheduleOnRN(addLog, `onMomentumEnd (UI thread) y=${event.contentOffset.y.toFixed(0)}`);
    },
  });

  const jsHandlers = useMemo(
    () => ({
      onScroll: (event: CollectionListScrollEvent) =>
        setJsOffset(event.nativeEvent.contentOffset.y),
      onScrollBeginDrag: (event: CollectionListScrollEvent) =>
        addLog(describe('onScrollBeginDrag (JS)', event.nativeEvent)),
      onScrollEndDrag: (event: CollectionListScrollEvent) =>
        addLog(describe('onScrollEndDrag (JS)', event.nativeEvent)),
      onMomentumScrollBegin: (event: CollectionListScrollEvent) =>
        addLog(describe('onMomentumScrollBegin (JS)', event.nativeEvent)),
      onMomentumScrollEnd: (event: CollectionListScrollEvent) =>
        addLog(describe('onMomentumScrollEnd (JS)', event.nativeEvent)),
    }),
    [addLog]
  );

  const headerStyle = useAnimatedStyle(() => ({
    height: interpolate(scrollY.value, [0, 120], [120, 56], Extrapolation.CLAMP),
  }));
  const bigTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 80], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(scrollY.value, [0, 120], [1, 0.8], Extrapolation.CLAMP) }],
  }));
  const progressStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.value }],
  }));

  const renderItem = useCallback(
    ({ item }: { item: Row }) => (
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: `hsl(${item.hue}, 70%, 60%)` }]} />
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{item.title}</Text>
          <Text numberOfLines={item.lines} style={styles.rowBody}>
            {'Scroll, drag and fling the list to see its scroll events. '.repeat(item.lines * 2)}
          </Text>
        </View>
      </View>
    ),
    []
  );

  const switchMode = () => {
    setLog([]);
    scrollCount.value = 0;
    setMode((current) => (current === 'reanimated' ? 'js' : 'reanimated'));
  };

  return (
    <View style={styles.screen}>
      <SafeAreaView edges={['top']} style={styles.headerSafeArea}>
        <Animated.View style={[styles.header, headerStyle]}>
          <View style={styles.headerBar}>
            <Pressable hitSlop={8} onPress={onBack} testID="back">
              <Text style={styles.back}>‹</Text>
            </Pressable>
            <Text style={styles.smallTitle}>
              {mode === 'reanimated' ? 'Reanimated' : `JS y=${jsOffset.toFixed(0)}`}
            </Text>
            <Pressable hitSlop={6} onPress={switchMode} style={styles.button}>
              <Text style={styles.buttonText}>
                {mode === 'reanimated' ? 'Use JS' : 'Use Reanimated'}
              </Text>
            </Pressable>
            <Pressable
              hitSlop={6}
              onPress={() => listRef.current?.scrollToIndex({ index: 0, animated: true })}
              style={styles.button}>
              <Text style={styles.buttonText}>Top</Text>
            </Pressable>
          </View>
          <Animated.Text style={[styles.bigTitle, bigTitleStyle]}>Scroll events</Animated.Text>
        </Animated.View>
        <View style={styles.progressTrack}>
          <Animated.View style={[styles.progressBar, progressStyle]} />
        </View>
      </SafeAreaView>
      {mode === 'reanimated' ? (
        <AnimatedCollectionList
          data={rows}
          estimatedItemSize={72}
          key="reanimated"
          onScroll={scrollHandler}
          ref={listRef}
          renderItem={renderItem}
          style={styles.list}
          testID="list"
        />
      ) : (
        <CollectionList
          {...jsHandlers}
          data={rows}
          estimatedItemSize={72}
          key="js"
          ref={listRef}
          renderItem={renderItem}
          scrollEventThrottle={16}
          style={styles.list}
          testID="list"
        />
      )}
      <SafeAreaView edges={['bottom']} style={styles.log}>
        {log.length === 0 ? (
          <Text style={styles.logLine}>Scroll the list. Events show here.</Text>
        ) : (
          log.map((line, index) => (
            <Text key={`${index}-${line}`} numberOfLines={1} style={styles.logLine}>
              {line}
            </Text>
          ))
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'white' },
  headerSafeArea: { backgroundColor: '#1f2937' },
  header: { overflow: 'hidden', paddingHorizontal: 16 },
  headerBar: { alignItems: 'center', flexDirection: 'row', gap: 8, height: 56 },
  back: { color: 'white', fontSize: 34, lineHeight: 36, marginRight: 4 },
  smallTitle: { color: 'white', flex: 1, fontSize: 16, fontWeight: '600' },
  bigTitle: { color: 'white', fontSize: 30, fontWeight: '800', transformOrigin: 'left' },
  button: {
    backgroundColor: '#374151',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  buttonText: { color: 'white', fontSize: 13, fontWeight: '600' },
  progressTrack: { backgroundColor: '#374151', height: 4 },
  progressBar: { backgroundColor: '#60a5fa', height: 4, transformOrigin: 'left' },
  list: { flex: 1 },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  dot: { borderRadius: 18, height: 36, width: 36 },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowBody: { color: '#555', fontSize: 14, marginTop: 2 },
  log: { backgroundColor: '#111827', paddingHorizontal: 12, paddingTop: 8, minHeight: 150 },
  logLine: {
    color: '#d1d5db',
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    fontSize: 11,
    lineHeight: 16,
  },
});

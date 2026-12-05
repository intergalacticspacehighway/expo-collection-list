import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Header, pick, random } from './shared';

const SECTION_COUNT = 1500;

const TOPICS = [
  'Top picks', 'New this week', 'Because you liked Photos', 'Games we love', 'Focus and work',
  'Travel', 'Health and fitness', 'Learn something new', 'Music', 'Kids',
];
const NAMES = [
  'Lumen', 'Orbit', 'Pebble', 'Quartz', 'Ripple', 'Sprout', 'Tango', 'Umbra', 'Vista', 'Willow',
  'Zephyr', 'Atlas', 'Beacon', 'Comet', 'Drift', 'Ember', 'Fable', 'Glide',
];
const KINDS = ['Photo editor', 'Puzzle game', 'Notes', 'Weather', 'Run tracker', 'Recipes'];

type App = { id: string; name: string; kind: string; hue: number; rating: number };

// Sections alternate between a horizontal carousel and a few app rows.
type StoreRow =
  | { type: 'carousel'; id: string; title: string; apps: App[] }
  | { type: 'banner'; id: string; title: string; body: string; hue: number }
  | { type: 'app'; id: string; app: App; rank: number };

function createApp(seed: number): App {
  return {
    id: `a-${seed}`,
    name: `${pick(NAMES, seed)} ${pick(NAMES, seed + 1)}`,
    kind: pick(KINDS, seed + 2),
    hue: Math.floor(random(seed + 3) * 360),
    rating: 3 + Math.round(random(seed + 4) * 20) / 10,
  };
}

function createRows(count: number): StoreRow[] {
  const rows: StoreRow[] = [];
  for (let section = 0; section < count; section++) {
    const kind = section % 3;
    if (kind === 0) {
      rows.push({
        type: 'carousel',
        id: `c-${section}`,
        title: pick(TOPICS, section),
        apps: Array.from({ length: 12 }, (_, i) => createApp(section * 100 + i)),
      });
    } else if (kind === 1) {
      rows.push({
        type: 'banner',
        id: `b-${section}`,
        title: `${pick(NAMES, section + 9)}: ${pick(TOPICS, section + 3)}`,
        body: 'A large card with an image, a title and a short description of the story.',
        hue: Math.floor(random(section + 7) * 360),
      });
    } else {
      for (let i = 0; i < 4; i++) {
        const app = createApp(section * 100 + 50 + i);
        rows.push({ type: 'app', id: `r-${section}-${i}`, app, rank: i + 1 });
      }
    }
  }
  return rows;
}

const Icon = ({ app, size }: { app: App; size: number }) => (
  <Image
    source={{ uri: `https://picsum.photos/seed/${app.id}/160/160` }}
    style={{
      backgroundColor: `hsl(${app.hue}, 60%, 60%)`,
      borderRadius: size * 0.22,
      height: size,
      width: size,
    }}
  />
);

const Carousel = memo(function Carousel({ item }: { item: Extract<StoreRow, { type: 'carousel' }> }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{item.title}</Text>
      {/* A horizontal scroll view inside a list item. */}
      <ScrollView
        contentContainerStyle={styles.carousel}
        horizontal
        showsHorizontalScrollIndicator={false}>
        {item.apps.map((app) => (
          <Pressable key={app.id} style={styles.card}>
            <Icon app={app} size={96} />
            <Text style={styles.cardName} numberOfLines={1}>
              {app.name}
            </Text>
            <Text style={styles.cardKind} numberOfLines={1}>
              {app.kind}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
});

const Banner = memo(function Banner({ item }: { item: Extract<StoreRow, { type: 'banner' }> }) {
  return (
    <View style={styles.bannerBox}>
      <View style={[styles.banner, { backgroundColor: `hsl(${item.hue}, 55%, 45%)` }]}>
        <Image source={{ uri: `https://picsum.photos/seed/${item.id}/700/360` }} style={styles.bannerImage} />
        <Text style={styles.bannerTitle}>{item.title}</Text>
        <Text style={styles.bannerBody}>{item.body}</Text>
      </View>
    </View>
  );
});

const AppRow = memo(function AppRow({ item }: { item: Extract<StoreRow, { type: 'app' }> }) {
  return (
    <View style={styles.appRow}>
      <Text style={styles.rank}>{item.rank}</Text>
      <Icon app={item.app} size={56} />
      <View style={styles.appText}>
        <Text style={styles.appName}>{item.app.name}</Text>
        <Text style={styles.cardKind}>
          {item.app.kind} · ★ {item.app.rating.toFixed(1)}
        </Text>
      </View>
      <Pressable style={styles.get}>
        <Text style={styles.getText}>GET</Text>
      </Pressable>
    </View>
  );
});

/** An app store home: horizontal carousels, large banners and ranked app rows. */
export function StoreExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createRows(SECTION_COUNT), []);
  const listRef = useRef<CollectionListMethods>(null);
  const renderItem = useCallback(({ item }: { item: StoreRow }) => {
    switch (item.type) {
      case 'carousel':
        return <Carousel item={item} />;
      case 'banner':
        return <Banner item={item} />;
      default:
        return <AppRow item={item} />;
    }
  }, []);
  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        listRef={listRef}
        onBack={onBack}
        subtitle={`${data.length.toLocaleString()} items · nested horizontal scroll views`}
        title="Store"
      />
      <CollectionList
        data={data}
        estimatedItemSize={150}
        ref={listRef}
        renderItem={renderItem}
        style={styles.list}
        testID="list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'white' },
  list: { flex: 1 },
  section: { paddingVertical: 10 },
  sectionTitle: { fontSize: 20, fontWeight: '700', paddingHorizontal: 16, marginBottom: 8 },
  carousel: { gap: 12, paddingHorizontal: 16 },
  card: { width: 96 },
  cardName: { fontSize: 13, fontWeight: '600', marginTop: 6 },
  cardKind: { fontSize: 12, color: '#8e8e93' },
  bannerBox: { padding: 16 },
  banner: { borderRadius: 14, overflow: 'hidden', paddingBottom: 14 },
  bannerImage: { height: 180, width: '100%', marginBottom: 10 },
  bannerTitle: { color: 'white', fontSize: 20, fontWeight: '700', paddingHorizontal: 14 },
  bannerBody: { color: 'white', fontSize: 14, opacity: 0.9, paddingHorizontal: 14, marginTop: 4 },
  appRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  rank: { width: 16, fontSize: 16, fontWeight: '700', color: '#333' },
  appText: { flex: 1 },
  appName: { fontSize: 16, fontWeight: '500' },
  get: { backgroundColor: '#eef', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 6 },
  getText: { color: '#007aff', fontWeight: '700' },
});

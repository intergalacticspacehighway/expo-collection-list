import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

type FeedItem = {
  id: string;
  index: number;
  author: string;
  body: string;
  hue: number;
  hasMedia: boolean;
  likes: number;
};

const WORDS = [
  'react',
  'native',
  'list',
  'scroll',
  'frame',
  'commit',
  'mount',
  'layout',
  'render',
  'cell',
  'fast',
  'smooth',
  'never',
  'blank',
  'sync',
  'main',
  'thread',
];

// Deterministic pseudo random numbers, so that each run renders the same feed.
function random(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function createFeed(count: number): FeedItem[] {
  return Array.from({ length: count }, (_, index) => {
    const wordCount = 4 + Math.floor(random(index) * 60);
    const body = Array.from(
      { length: wordCount },
      (__, word) => WORDS[Math.floor(random(index * 100 + word) * WORDS.length)]
    ).join(' ');
    return {
      id: String(index),
      index,
      author: `User ${Math.floor(random(index + 7) * 1000)}`,
      body,
      hue: Math.floor(random(index + 3) * 360),
      hasMedia: random(index + 11) > 0.6,
      likes: Math.floor(random(index + 13) * 500),
    };
  });
}

// Items can be any React Native views, with any height.
function FeedRow({ item }: { item: FeedItem }) {
  const [liked, setLiked] = useState(false);
  return (
    <View style={styles.row}>
      <View style={styles.header}>
        <View style={[styles.avatar, { backgroundColor: `hsl(${item.hue}, 70%, 55%)` }]} />
        <View style={styles.headerText}>
          <Text style={styles.author}>{item.author}</Text>
          <Text style={styles.meta}>#{item.index}</Text>
        </View>
      </View>
      <Text style={styles.body}>{item.body}</Text>
      {item.hasMedia ? (
        <Image
          source={{ uri: `https://picsum.photos/seed/${item.index}/600/320` }}
          style={[styles.media, { backgroundColor: `hsl(${item.hue}, 50%, 85%)` }]}
        />
      ) : null}
      <View style={styles.footer}>
        <Pressable onPress={() => setLiked((value) => !value)}>
          <Text style={[styles.meta, liked && styles.liked]}>♥ {item.likes + (liked ? 1 : 0)}</Text>
        </Pressable>
        <Text style={styles.meta}>Reply</Text>
        <Text style={styles.meta}>Share</Text>
      </View>
    </View>
  );
}

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.button}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  const data = useMemo(() => createFeed(5000), []);
  const listRef = useRef<CollectionListMethods>(null);

  const scrollToIndex = (index: number) => {
    listRef.current?.scrollToIndex({ index, animated: false });
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={['top']} style={styles.container}>
        <View style={styles.toolbar}>
          <Button label="Top" onPress={() => scrollToIndex(0)} />
          <Button label="Middle" onPress={() => scrollToIndex(2500)} />
          <Button label="End" onPress={() => scrollToIndex(data.length - 1)} />
        </View>
        <CollectionList
          data={data}
          estimatedItemSize={120}
          ref={listRef}
          renderItem={({ item }) => <FeedRow item={item} />}
          style={styles.list}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: 'white',
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    gap: 8,
    padding: 8,
  },
  button: {
    borderColor: '#007aff',
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  buttonText: {
    color: '#007aff',
  },
  list: {
    flex: 1,
  },
  row: {
    backgroundColor: 'white',
    borderBottomColor: '#ddd',
    borderBottomWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 6,
  },
  avatar: {
    borderRadius: 18,
    height: 36,
    marginRight: 8,
    width: 36,
  },
  headerText: {
    flex: 1,
  },
  author: {
    fontWeight: '600',
  },
  meta: {
    color: '#888',
    fontSize: 12,
  },
  liked: {
    color: '#e0245e',
  },
  body: {
    fontSize: 15,
    lineHeight: 20,
  },
  media: {
    borderRadius: 8,
    height: 160,
    marginTop: 8,
    width: '100%',
  },
  footer: {
    flexDirection: 'row',
    gap: 24,
    marginTop: 8,
  },
});

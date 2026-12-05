import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { Header, random } from './shared';

type Post = {
  id: string;
  index: number;
  author: string;
  body: string;
  hue: number;
  hasMedia: boolean;
  likes: number;
};

const WORDS = [
  'react', 'native', 'list', 'scroll', 'frame', 'commit', 'mount', 'layout', 'render',
  'cell', 'fast', 'smooth', 'never', 'blank', 'sync', 'main', 'thread',
];

const COUNT = 5000;

function createFeed(count: number): Post[] {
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

const PostRow = memo(function PostRow({ item }: { item: Post }) {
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
});

/** A social feed: text of different lengths, images in 40% of posts, and a like button. */
export function FeedExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createFeed(COUNT), []);
  const listRef = useRef<CollectionListMethods>(null);
  const renderItem = useCallback(({ item }: { item: Post }) => <PostRow item={item} />, []);
  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        listRef={listRef}
        onBack={onBack}
        subtitle={`${COUNT.toLocaleString()} posts · text, images, like button`}
        title="Feed"
      />
      <CollectionList
        data={data}
        estimatedItemSize={120}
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
  row: {
    backgroundColor: 'white',
    borderBottomColor: '#ddd',
    borderBottomWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  header: { alignItems: 'center', flexDirection: 'row', marginBottom: 6 },
  avatar: { borderRadius: 18, height: 36, marginRight: 8, width: 36 },
  headerText: { flex: 1 },
  author: { fontWeight: '600' },
  meta: { color: '#888', fontSize: 12 },
  liked: { color: '#e0245e' },
  body: { fontSize: 15, lineHeight: 20 },
  media: { borderRadius: 8, height: 160, marginTop: 8, width: '100%' },
  footer: { flexDirection: 'row', gap: 24, marginTop: 8 },
});

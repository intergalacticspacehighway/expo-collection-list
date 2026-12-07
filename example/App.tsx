import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ChatExample } from './examples/ChatExample';
import { ContactsExample } from './examples/ContactsExample';
import { FeedExample } from './examples/FeedExample';
import { FormExample } from './examples/FormExample';
import { InboxExample } from './examples/InboxExample';
import { PaginationExample } from './examples/PaginationExample';
import { PhotosExample } from './examples/PhotosExample';
import { ScrollEventsExample } from './examples/ScrollEventsExample';
import { StoreExample } from './examples/StoreExample';
import { isStatsEnabled, setStatsEnabled, StatsOverlay } from './examples/stats';

const EXAMPLES = {
  chat: {
    title: 'Chat',
    description: '10,000 messages, opens at the newest. Bubbles of different sizes, replies.',
    Component: ChatExample,
  },
  feed: {
    title: 'Feed',
    description: '5,000 posts with text of different lengths, network images and a like button.',
    Component: FeedExample,
  },
  photos: {
    title: 'Photos',
    description: '12,000 network photos in rows of 3, with a header for each month.',
    Component: PhotosExample,
  },
  contacts: {
    title: 'Contacts',
    description: '20,000 short rows with a switch, and a sticky header for each letter.',
    Component: ContactsExample,
  },
  form: {
    title: 'Form',
    description: '500 text fields: single line, email, number, and multiline fields that grow.',
    Component: FormExample,
  },
  inbox: {
    title: 'Inbox',
    description:
      'A thread list with a search field: content padding, taps and drags that close the keyboard, onLoad, extraData and initialScrollOffset.',
    Component: InboxExample,
  },
  store: {
    title: 'Store',
    description: 'Horizontal carousels inside the list, large banners and ranked app rows.',
    Component: StoreExample,
  },
  pages: {
    title: 'Pages',
    description:
      'Loads older items at the start and newer items at the end. Header, footer, empty component and viewable items.',
    Component: PaginationExample,
  },
  scroll: {
    title: 'Scroll events',
    description: 'Reanimated useAnimatedScrollHandler and JS scroll events, with an event log.',
    Component: ScrollEventsExample,
  },
} as const;

type ExampleKey = keyof typeof EXAMPLES;

function isExampleKey(value: string): value is ExampleKey {
  return value in EXAMPLES;
}

// `expo.modules.collectionlist.example://photos` opens an example directly.
function exampleFromUrl(url: string | null | undefined): ExampleKey | null {
  const key = url?.split('://')[1]?.split(/[/?#]/)[0] ?? '';
  return isExampleKey(key) ? key : null;
}

export default function App() {
  const [current, setCurrent] = useState<ExampleKey | null>(null);
  const [stats, setStats] = useState(isStatsEnabled);

  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const key = exampleFromUrl(url);
      if (key != null) {
        setCurrent(key);
      }
    });
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const key = exampleFromUrl(url);
      if (key != null) {
        setCurrent(key);
      }
    });
    return () => subscription.remove();
  }, []);

  if (current != null) {
    const { Component } = EXAMPLES[current];
    return (
      <SafeAreaProvider>
        <Component onBack={() => setCurrent(null)} />
        {stats ? <StatsOverlay /> : null}
        <StatusBar
          style={
            current === 'chat' || current === 'photos' || current === 'scroll' ? 'light' : 'dark'
          }
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>CollectionList</Text>
          <Text style={styles.subtitle}>Pick an example. Each one is a single CollectionList.</Text>
          {(Object.keys(EXAMPLES) as ExampleKey[]).map((key) => (
            <Pressable
              key={key}
              onPress={() => setCurrent(key)}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              testID={`open-${key}`}>
              <Text style={styles.cardTitle}>{EXAMPLES[key].title}</Text>
              <Text style={styles.cardText}>{EXAMPLES[key].description}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              setStatsEnabled(!stats);
              setStats(!stats);
            }}
            style={({ pressed }) => [styles.statsRow, pressed && styles.pressed]}
            testID="toggle-stats">
            <Text style={styles.statsText}>{`Item counters: ${stats ? 'on' : 'off'}`}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f2f2f7' },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 32, fontWeight: '800', marginTop: 8 },
  subtitle: { fontSize: 15, color: '#666', marginBottom: 8 },
  card: { backgroundColor: 'white', borderRadius: 12, padding: 16 },
  pressed: { opacity: 0.6 },
  cardTitle: { fontSize: 18, fontWeight: '700' },
  cardText: { fontSize: 14, color: '#555', marginTop: 4 },
  statsRow: { alignSelf: 'center', padding: 8 },
  statsText: { fontSize: 13, color: '#888' },
});

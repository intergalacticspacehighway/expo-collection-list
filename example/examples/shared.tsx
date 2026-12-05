import type { CollectionListMethods } from 'expo-collection-list';
import type { RefObject } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Deterministic pseudo random numbers, so that each run renders the same data.
export function random(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export function pick<T>(list: readonly T[], seed: number): T {
  return list[Math.floor(random(seed) * list.length)];
}

type HeaderProps = {
  title: string;
  subtitle: string;
  onBack: () => void;
  listRef: RefObject<CollectionListMethods | null>;
  count: number;
  dark?: boolean;
};

/** A header with a back button and buttons that scroll to the start and the end. */
export function Header({ title, subtitle, onBack, listRef, count, dark }: HeaderProps) {
  const color = dark ? 'white' : '#111';
  return (
    <SafeAreaView edges={['top']} style={dark ? styles.dark : styles.light}>
      <View style={styles.header}>
        <Pressable hitSlop={8} onPress={onBack} testID="back">
          <Text style={[styles.back, { color }]}>‹</Text>
        </Pressable>
        <View style={styles.titleBox}>
          <Text style={[styles.title, { color }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: dark ? '#bbb' : '#777' }]}>{subtitle}</Text>
        </View>
        <Pressable
          hitSlop={6}
          onPress={() => listRef.current?.scrollToIndex({ index: 0, animated: true })}
          style={styles.button}
          testID="scroll-top">
          <Text style={[styles.buttonText, { color }]}>Top</Text>
        </Pressable>
        <Pressable
          hitSlop={6}
          onPress={() => listRef.current?.scrollToIndex({ index: count - 1, animated: true })}
          style={styles.button}
          testID="scroll-end">
          <Text style={[styles.buttonText, { color }]}>End</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  light: {
    backgroundColor: 'white',
    borderBottomColor: '#ddd',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dark: { backgroundColor: '#111' },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    height: 52,
    paddingHorizontal: 12,
  },
  back: { fontSize: 30, marginTop: -4 },
  titleBox: { flex: 1 },
  title: { fontSize: 17, fontWeight: '600' },
  subtitle: { fontSize: 12 },
  button: { paddingHorizontal: 6, paddingVertical: 4 },
  buttonText: { fontWeight: '600' },
});

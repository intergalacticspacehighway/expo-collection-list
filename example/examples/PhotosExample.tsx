import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useCallback, useMemo, useRef } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Header, random } from './shared';

const PHOTO_COUNT = 12_000;
const COLUMNS = 3;
const GAP = 2;

type Photo = { id: number; hue: number; video: boolean; favorite: boolean };

// The list has one column, so each item is a row of photos or a month header.
type GridRow =
  | { type: 'month'; id: string; label: string; count: number }
  | { type: 'photos'; id: string; photos: Photo[] };

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December',
];

function createRows(count: number): GridRow[] {
  const rows: GridRow[] = [];
  let id = 0;
  let month = 0;
  while (id < count) {
    // 40 to 400 photos in a month.
    const inMonth = Math.min(count - id, 40 + Math.floor(random(month + 5) * 360));
    const year = 2026 - Math.floor(month / 12);
    rows.push({
      type: 'month',
      id: `m-${month}`,
      label: `${MONTHS[11 - (month % 12)]} ${year}`,
      count: inMonth,
    });
    for (let start = 0; start < inMonth; start += COLUMNS) {
      const photos: Photo[] = [];
      for (let column = 0; column < COLUMNS && start + column < inMonth; column++) {
        const photoId = id + start + column;
        photos.push({
          id: photoId,
          hue: Math.floor(random(photoId + 3) * 360),
          video: random(photoId + 17) < 0.08,
          favorite: random(photoId + 29) < 0.05,
        });
      }
      rows.push({ type: 'photos', id: `p-${id + start}`, photos });
    }
    id += inMonth;
    month++;
  }
  return rows;
}

const PhotoTile = memo(function PhotoTile({ photo, size }: { photo: Photo; size: number }) {
  return (
    <View style={{ width: size, height: size }}>
      <Image
        source={{ uri: `https://picsum.photos/seed/p${photo.id}/240/240` }}
        style={[styles.image, { backgroundColor: `hsl(${photo.hue}, 35%, 75%)` }]}
      />
      {photo.video ? <Text style={styles.duration}>0:{10 + (photo.id % 50)}</Text> : null}
      {photo.favorite ? <Text style={styles.favorite}>♥</Text> : null}
    </View>
  );
});

/** A photo library: rows of square photos from the network, with a header for each month. */
export function PhotosExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createRows(PHOTO_COUNT), []);
  const listRef = useRef<CollectionListMethods>(null);
  const { width } = useWindowDimensions();
  const size = (width - GAP * (COLUMNS - 1)) / COLUMNS;

  const renderItem = useCallback(
    ({ item }: { item: GridRow }) =>
      item.type === 'month' ? (
        <View style={styles.month}>
          <Text style={styles.monthText}>{item.label}</Text>
          <Text style={styles.monthCount}>{item.count} photos</Text>
        </View>
      ) : (
        <View style={styles.photoRow}>
          {item.photos.map((photo) => (
            <PhotoTile key={photo.id} photo={photo} size={size} />
          ))}
        </View>
      ),
    [size]
  );

  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        dark
        listRef={listRef}
        onBack={onBack}
        subtitle={`${PHOTO_COUNT.toLocaleString()} photos · ${data.length.toLocaleString()} rows`}
        title="Photos"
      />
      <CollectionList
        data={data}
        estimatedItemSize={size + GAP}
        initialNumToRender={15}
        ref={listRef}
        renderItem={renderItem}
        style={styles.list}
        testID="list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black' },
  list: { flex: 1 },
  photoRow: { flexDirection: 'row', gap: GAP, marginBottom: GAP },
  image: { width: '100%', height: '100%' },
  duration: {
    position: 'absolute',
    right: 4,
    bottom: 3,
    color: 'white',
    fontSize: 12,
    fontWeight: '600',
  },
  favorite: { position: 'absolute', left: 4, bottom: 2, color: 'white', fontSize: 13 },
  month: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 18,
    paddingBottom: 8,
  },
  monthText: { color: 'white', fontSize: 20, fontWeight: '700' },
  monthCount: { color: '#999', fontSize: 13 },
});

import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useMemo, useRef } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { Header, pick, random } from './shared';
import { countItems } from './stats';

const CONTACT_COUNT = 20_000;

const FIRST = [
  'Aisha', 'Ben', 'Carlos', 'Dana', 'Emeka', 'Fatima', 'Gabriel', 'Hana', 'Ivan', 'Jun',
  'Kofi', 'Lena', 'Mateo', 'Nia', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sven', 'Tariq',
  'Uma', 'Victor', 'Wen', 'Ximena', 'Yusuf', 'Zoe',
];
const LAST = [
  'Abara', 'Bianchi', 'Chen', 'Diallo', 'Eriksen', 'Fernandes', 'Garcia', 'Haddad', 'Ito',
  'Jensen', 'Kowalski', 'Lopez', 'Mensah', 'Nakamura', 'Okafor', 'Patel', 'Quispe', 'Rossi',
  'Silva', 'Tanaka', 'Urban', 'Varga', 'Wong', 'Xu', 'Yilmaz', 'Zhou',
];

type ContactRow =
  | { type: 'letter'; id: string; letter: string }
  | {
      type: 'contact';
      id: string;
      name: string;
      detail: string;
      hue: number;
      favorite: boolean;
    };

// The names are ASCII, so code point order is alphabetical. `localeCompare` gives the same order,
// but on Android, Hermes makes it slow: sorting 20,000 contacts with it takes seconds.
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function createRows(count: number): ContactRow[] {
  const contacts = Array.from({ length: count }, (_, i) => {
    const last = pick(LAST, i * 2 + 1);
    const first = pick(FIRST, i * 2 + 2);
    return { last, first, i };
  }).sort((a, b) => compare(a.last, b.last) || compare(a.first, b.first) || a.i - b.i);

  const rows: ContactRow[] = [];
  let letter = '';
  for (const { first, last, i } of contacts) {
    if (last[0] !== letter) {
      letter = last[0];
      rows.push({ type: 'letter', id: `l-${letter}`, letter });
    }
    const hasCompany = random(i + 41) < 0.3;
    rows.push({
      type: 'contact',
      id: `c-${i}`,
      name: `${first} ${last}`,
      detail: hasCompany
        ? `${pick(['Engineer', 'Designer', 'Manager', 'Founder'], i + 43)} at ${pick(LAST, i + 47)} Inc.`
        : `+1 (555) ${String(100 + (i % 900))}-${String(1000 + ((i * 7) % 9000))}`,
      hue: Math.floor(random(i + 3) * 360),
      favorite: random(i + 53) < 0.03,
    });
  }
  return rows;
}

const ContactItem = memo(function ContactItem({
  item,
}: {
  item: Extract<ContactRow, { type: 'contact' }>;
}) {
  const initials = item.name
    .split(' ')
    .map((part) => part[0])
    .join('');
  return (
    <View style={styles.contact}>
      <View style={[styles.avatar, { backgroundColor: `hsl(${item.hue}, 45%, 60%)` }]}>
        <Text style={styles.initials}>{initials}</Text>
      </View>
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {item.name}
          {item.favorite ? <Text style={styles.star}> ★</Text> : null}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {item.detail}
        </Text>
      </View>
      <Switch value={item.favorite} />
    </View>
  );
});

/** A long list of short rows: 20,000 contacts with a sticky header for each letter. */
export function ContactsExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createRows(CONTACT_COUNT), []);
  const stickyHeaderIndices = useMemo(
    () => data.flatMap((row, index) => (row.type === 'letter' ? [index] : [])),
    [data]
  );
  const listRef = useRef<CollectionListMethods>(null);
  const renderItem = useMemo(
    () =>
      countItems(({ item }: { item: ContactRow }) =>
        item.type === 'letter' ? (
          <Text style={styles.letter} testID={`letter-${item.letter}`}>
            {item.letter}
          </Text>
        ) : (
          <ContactItem item={item} />
        )
      ),
    []
  );
  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        listRef={listRef}
        onBack={onBack}
        subtitle={`${CONTACT_COUNT.toLocaleString()} contacts · sticky letter headers`}
        title="Contacts"
      />
      <CollectionList
        data={data}
        estimatedItemSize={60}
        initialNumToRender={20}
        ref={listRef}
        renderItem={renderItem}
        stickyHeaderIndices={stickyHeaderIndices}
        style={styles.list}
        testID="list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'white' },
  list: { flex: 1 },
  letter: {
    backgroundColor: '#f2f2f7',
    color: '#555',
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  contact: {
    alignItems: 'center',
    borderBottomColor: '#e5e5ea',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  avatar: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  initials: { color: 'white', fontWeight: '700' },
  text: { flex: 1 },
  name: { fontSize: 16, color: '#111' },
  star: { color: '#f5a623' },
  detail: { fontSize: 13, color: '#8e8e93', marginTop: 1 },
});

import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { Header } from './shared';

const FIELD_COUNT = 500;

type Field = {
  id: string;
  index: number;
  label: string;
  placeholder: string;
  multiline: boolean;
  keyboardType: KeyboardTypeOptions;
};

const KINDS: Omit<Field, 'id' | 'index'>[] = [
  { label: 'Name', placeholder: 'Your name', multiline: false, keyboardType: 'default' },
  { label: 'Email', placeholder: 'name@example.com', multiline: false, keyboardType: 'email-address' },
  { label: 'Note', placeholder: 'Type several lines. The field grows.', multiline: true, keyboardType: 'default' },
  { label: 'Amount', placeholder: '0', multiline: false, keyboardType: 'number-pad' },
];

function createFields(count: number): Field[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index),
    index,
    ...KINDS[index % KINDS.length],
  }));
}

type FieldRowProps = {
  field: Field;
  values: Map<string, string>;
  onFocusChange: (index: number, focused: boolean) => void;
};

// The text is kept outside the item (in `values`), so it is not lost when the
// item scrolls far away and unmounts.
const FieldRow = memo(function FieldRow({ field, values, onFocusChange }: FieldRowProps) {
  const [text, setText] = useState(() => values.get(field.id) ?? '');
  return (
    <View style={styles.row}>
      <Text style={styles.label}>
        {field.label} #{field.index}
      </Text>
      <TextInput
        keyboardType={field.keyboardType}
        multiline={field.multiline}
        onBlur={() => onFocusChange(field.index, false)}
        onChangeText={(value) => {
          values.set(field.id, value);
          setText(value);
        }}
        onFocus={() => onFocusChange(field.index, true)}
        placeholder={field.placeholder}
        placeholderTextColor="#999"
        style={[styles.input, field.multiline && styles.multiline]}
        testID={`field-${field.index}`}
        value={text}
      />
    </View>
  );
});

/** 500 text fields: single line, email, number and multiline fields that grow. */
export function FormExample({ onBack }: { onBack: () => void }) {
  const data = useMemo(() => createFields(FIELD_COUNT), []);
  const listRef = useRef<CollectionListMethods>(null);
  const values = useRef(new Map<string, string>()).current;
  const [focused, setFocused] = useState<number | null>(null);
  const [blurCount, setBlurCount] = useState(0);

  const onFocusChange = useCallback((index: number, isFocused: boolean) => {
    if (isFocused) {
      setFocused(index);
    } else {
      setFocused((current) => (current === index ? null : current));
      setBlurCount((count) => count + 1);
    }
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: Field }) => (
      <FieldRow field={item} onFocusChange={onFocusChange} values={values} />
    ),
    [onFocusChange, values]
  );

  return (
    <View style={styles.container}>
      <Header
        count={data.length}
        listRef={listRef}
        onBack={onBack}
        subtitle={`${focused == null ? 'No field focused' : `Focused: #${focused}`} · blurs: ${blurCount}`}
        title="Form"
      />
      <CollectionList
        data={data}
        estimatedItemSize={80}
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
  row: { paddingHorizontal: 16, paddingVertical: 8 },
  label: { fontSize: 13, color: '#666', marginBottom: 4 },
  input: {
    backgroundColor: 'white',
    borderColor: '#d1d1d6',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    color: '#111',
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  multiline: { minHeight: 44, textAlignVertical: 'top' },
});

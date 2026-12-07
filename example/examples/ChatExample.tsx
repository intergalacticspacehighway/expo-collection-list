import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createChat, MESSAGE_COUNT, type ChatItem, type Message } from './chat';
import { countItems } from './stats';

const COLORS = {
  header: '#075E54',
  background: '#ECE5DD',
  outgoing: '#DCF8C6',
  incoming: '#FFFFFF',
  meta: '#667781',
  read: '#53BDEB',
  dateChip: '#E1F2FB',
  text: '#111B21',
};

function Ticks({ status }: { status: Message['status'] }) {
  const color = status === 'read' ? COLORS.read : COLORS.meta;
  return <Text style={[styles.ticks, { color }]}>{status === 'sent' ? '✓' : '✓✓'}</Text>;
}

const MessageBubble = memo(function MessageBubble({ message }: { message: Message }) {
  const outgoing = message.outgoing;
  return (
    <View style={[styles.row, outgoing ? styles.rowOutgoing : styles.rowIncoming]}>
      <View
        testID="chat-bubble"
        style={[
          styles.bubble,
          outgoing ? styles.bubbleOutgoing : styles.bubbleIncoming,
          message.firstInGroup && (outgoing ? styles.tailOutgoing : styles.tailIncoming),
          message.emojiOnly && styles.bubbleEmoji,
        ]}>
        {!outgoing && message.firstInGroup ? (
          <Text style={[styles.sender, { color: message.senderColor }]}>{message.sender}</Text>
        ) : null}
        {message.reply ? (
          <View style={[styles.reply, { borderLeftColor: message.reply.color }]}>
            <Text style={[styles.replySender, { color: message.reply.color }]}>
              {message.reply.sender}
            </Text>
            <Text style={styles.replyText} numberOfLines={2}>
              {message.reply.text}
            </Text>
          </View>
        ) : null}
        {message.emojiOnly ? (
          <Text style={styles.emojiText}>{message.text}</Text>
        ) : (
          <Text style={styles.text}>
            {message.text}
            {/* Invisible copy of the time, so the last line of text does not overlap the time. */}
            <Text style={[styles.spacer, { color: outgoing ? COLORS.outgoing : COLORS.incoming }]}>
              {'  '}
              {message.time}
              {outgoing ? ' ✓✓' : ''}
            </Text>
          </Text>
        )}
        <View style={message.emojiOnly ? styles.metaInline : styles.meta}>
          <Text style={styles.time}>{message.time}</Text>
          {outgoing ? <Ticks status={message.status} /> : null}
        </View>
      </View>
    </View>
  );
});

const DateChip = memo(function DateChip({ label }: { label: string }) {
  return (
    <View style={styles.dateRow}>
      <Text style={styles.dateChip}>{label}</Text>
    </View>
  );
});

let sentCount = 0;

/** A new outgoing message, as the composer sends it. */
function createSentMessage(previous: ChatItem | undefined): Message {
  sentCount++;
  return {
    type: 'message',
    id: `sent-${sentCount}`,
    text: `New message ${sentCount}`,
    outgoing: true,
    sender: 'me',
    senderColor: COLORS.text,
    time: 'now',
    status: 'sent',
    firstInGroup: !(previous?.type === 'message' && previous.sender === 'me'),
    emojiOnly: false,
  };
}

const CHAT_INSET = { bottom: 120 };

/** A reply taller than the screen, as the last message. Its time is "late". */
function createLongReply(): Message {
  return {
    type: 'message',
    id: 'long-reply',
    text: Array.from({ length: 80 }, (_, line) => `Line ${line + 1} of a long reply.`).join('\n'),
    outgoing: false,
    sender: 'Ben',
    senderColor: '#1F7AEC',
    time: 'late',
    status: 'read',
    firstInGroup: true,
    emojiOnly: false,
  };
}

export function ChatExample({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState(() => createChat(MESSAGE_COUNT));
  const listRef = useRef<CollectionListMethods>(null);
  // iOS only: a bottom inset, as a keyboard or a composer that floats over the list would add.
  const [inset, setInset] = useState(false);
  // The Long button adds a reply taller than the screen at the end, and opens the chat again.
  const [longLast, setLongLast] = useState(false);
  const toggleLongLast = useCallback(() => {
    const next = !longLast;
    setLongLast(next);
    setData(next ? [...createChat(MESSAGE_COUNT), createLongReply()] : createChat(MESSAGE_COUNT));
  }, [longLast]);

  const scrollToLatest = useCallback((animated: boolean) => {
    listRef.current?.scrollToEnd({ animated });
  }, []);

  // The list stays at the end for the new message when the user is at the end. Otherwise it does
  // not move.
  const send = useCallback(() => {
    setData((prev) => [...prev, createSentMessage(prev[prev.length - 1])]);
  }, []);

  const scrollToOldest = useCallback(() => {
    listRef.current?.scrollToIndex({ index: 0, animated: false });
  }, []);

  const renderItem = useMemo(
    () =>
      countItems(({ item }: { item: ChatItem }) =>
        item.type === 'date' ? <DateChip label={item.label} /> : <MessageBubble message={item} />
      ),
    []
  );

  return (
    <View style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.headerSafe}>
        <View style={styles.header}>
          <Pressable onPress={onBack} hitSlop={8} testID="back">
            <Text style={styles.back}>‹</Text>
          </Pressable>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>EX</Text>
          </View>
          <View style={styles.headerTextBox}>
            <Text style={styles.headerTitle}>Expo Team</Text>
            <Text style={styles.headerSubtitle}>
              {MESSAGE_COUNT.toLocaleString()} messages · CollectionList
            </Text>
          </View>
          <Pressable
            onPress={scrollToOldest}
            hitSlop={8}
            style={styles.headerButton}
            testID="scroll-top">
            <Text style={styles.headerButtonText}>Top</Text>
          </Pressable>
          <Pressable
            onPress={() => setInset((value) => !value)}
            hitSlop={8}
            style={styles.headerButton}
            testID="toggle-inset">
            <Text style={styles.headerButtonText}>{inset ? 'No inset' : 'Inset'}</Text>
          </Pressable>
          <Pressable
            onPress={toggleLongLast}
            hitSlop={8}
            style={styles.headerButton}
            testID="toggle-long">
            <Text style={styles.headerButtonText}>{longLast ? 'Short' : 'Long'}</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <CollectionList
        key={longLast ? 'long' : 'short'}
        ref={listRef}
        data={data}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        estimatedItemSize={60}
        initialNumToRender={20}
        // A chat opens at the end of the newest message. The list is not inverted.
        initialScrollAtEnd
        autoscrollToEndThreshold={100}
        contentInset={inset ? CHAT_INSET : undefined}
        style={styles.list}
        testID="list"
      />

      <Pressable onPress={() => scrollToLatest(true)} style={styles.fab} testID="scroll-end">
        <Text style={styles.fabText}>⌄</Text>
      </Pressable>

      <SafeAreaView edges={['bottom']} style={styles.composerSafe}>
        <View style={styles.composer}>
          <View style={styles.input}>
            <Text style={styles.inputPlaceholder}>Message</Text>
          </View>
          <Pressable onPress={send} style={styles.send} testID="send">
            <Text style={styles.sendText}>➤</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  headerSafe: { backgroundColor: COLORS.header },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#25D366',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: 'white', fontWeight: '700' },
  back: { color: 'white', fontSize: 30, marginTop: -4 },
  headerTextBox: { flex: 1 },
  headerTitle: { color: 'white', fontSize: 17, fontWeight: '600' },
  headerSubtitle: { color: '#D0E8E4', fontSize: 12 },
  headerButton: { paddingHorizontal: 8, paddingVertical: 4 },
  headerButtonText: { color: 'white', fontWeight: '600' },
  list: { flex: 1 },
  row: { paddingHorizontal: 10, paddingVertical: 1.5, flexDirection: 'row' },
  rowOutgoing: { justifyContent: 'flex-end' },
  rowIncoming: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '80%',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingTop: 5,
    paddingBottom: 6,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 0.5,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  bubbleOutgoing: { backgroundColor: COLORS.outgoing },
  bubbleIncoming: { backgroundColor: COLORS.incoming },
  tailOutgoing: { borderTopRightRadius: 0, marginTop: 4 },
  tailIncoming: { borderTopLeftRadius: 0, marginTop: 4 },
  bubbleEmoji: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  sender: { fontSize: 13, fontWeight: '600', marginBottom: 2 },
  reply: {
    backgroundColor: 'rgba(0,0,0,0.05)',
    borderLeftWidth: 4,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 4,
  },
  replySender: { fontSize: 12.5, fontWeight: '600' },
  replyText: { fontSize: 13, color: COLORS.meta },
  text: { fontSize: 15.5, lineHeight: 21, color: COLORS.text },
  emojiText: { fontSize: 40, lineHeight: 48 },
  // Same color as the bubble, so the spacer is not visible.
  spacer: { fontSize: 11 },
  metaInline: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 3 },
  meta: {
    position: 'absolute',
    right: 7,
    bottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  time: { fontSize: 11, color: COLORS.meta },
  ticks: { fontSize: 11, fontWeight: '700', letterSpacing: -3, paddingRight: 3 },
  dateRow: { alignItems: 'center', paddingVertical: 8 },
  dateChip: {
    backgroundColor: COLORS.dateChip,
    color: '#54656F',
    fontSize: 12.5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    overflow: 'hidden',
  },
  fab: {
    position: 'absolute',
    right: 14,
    bottom: 130,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  fabText: { fontSize: 22, color: COLORS.meta, marginTop: -8 },
  composerSafe: { backgroundColor: 'transparent' },
  composer: { flexDirection: 'row', alignItems: 'center', padding: 6, gap: 6 },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'white',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  inputPlaceholder: { color: COLORS.meta, fontSize: 16 },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A884',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: { color: 'white', fontSize: 18 },
});

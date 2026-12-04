export const MESSAGE_COUNT = 10_000;

export type Message = {
  type: 'message';
  id: string;
  text: string;
  outgoing: boolean;
  sender: string;
  senderColor: string;
  time: string;
  status: 'sent' | 'delivered' | 'read';
  firstInGroup: boolean;
  emojiOnly: boolean;
  reply?: { sender: string; text: string; color: string };
};

export type DateSeparator = { type: 'date'; id: string; label: string };

export type ChatItem = Message | DateSeparator;

const PEOPLE = [
  { name: 'Aisha', color: '#E542A3' },
  { name: 'Ben', color: '#1F7AEC' },
  { name: 'Carlos', color: '#D3741C' },
  { name: 'Dana', color: '#6BCB77' },
  { name: 'Emeka', color: '#8E44AD' },
];

const SHORT = [
  'ok',
  'lol',
  'yes!',
  'on my way',
  'sounds good 👍',
  'haha true',
  'nice',
  'brb',
  'thanks!',
  'done ✅',
  'wait what',
  'see you soon',
];

const MEDIUM = [
  'Did anyone check the build from last night?',
  'I pushed a fix for the scroll jump on Android.',
  'Can we move the standup to 10:30 tomorrow?',
  'The new list does not show blank cells, even with a fast fling 🚀',
  'Lunch at the usual place? I can book a table for five.',
  'Just landed. The wifi at the airport is terrible.',
  'Reminder: the release branch is cut on Friday.',
  'I think the issue is in the layout pass, not in the render.',
];

const LONG = [
  'So I spent the whole morning on this. The problem is that the estimated height is wrong for the first frame, and then the real height comes in and everything moves. If we correct the offset by the same amount, the items on screen stay in place and nobody sees the jump.',
  'Quick summary of the meeting: we ship the beta next week, the docs need one more pass, and we want numbers from a real device before we say anything about performance. Measure on a Release build, not Debug, because Debug is much slower.',
  'Okay here is the plan for the weekend 🏕️ We leave on Saturday at 8, stop for coffee on the way, and get to the lake before noon. Bring warm clothes, it gets cold at night. Dana has the tent, Ben has the food, and I will drive.',
];

const EMOJI = ['😂', '🔥', '❤️', '👍', '🎉', '😅🙏', '🤯', '💯'];

// Deterministic pseudo random numbers, so that each run renders the same chat.
function random(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function pick<T>(list: readonly T[], seed: number): T {
  return list[Math.floor(random(seed) * list.length)];
}

function pickText(i: number): { text: string; emojiOnly: boolean } {
  const r = random(i * 3 + 1);
  if (r < 0.06) return { text: pick(EMOJI, i), emojiOnly: true };
  if (r < 0.4) return { text: pick(SHORT, i + 5), emojiOnly: false };
  if (r < 0.88) return { text: pick(MEDIUM, i + 9), emojiOnly: false };
  return { text: pick(LONG, i + 13), emojiOnly: false };
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

function formatTime(date: Date): string {
  const h = date.getHours();
  const m = date.getMinutes();
  return `${h % 12 || 12}:${m.toString().padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Creates `count` messages, oldest first, with a date separator at the start of each day. */
export function createChat(count: number): ChatItem[] {
  const items: ChatItem[] = [];
  // About 40 messages a day, so the chat covers about 250 days.
  const end = new Date(2026, 11, 4, 21, 0).getTime();
  const step = (24 * 60 * 60 * 1000) / 40;
  let time = end - count * step;
  let lastDay = '';
  let lastSender = '';

  for (let i = 0; i < count; i++) {
    time += step * (0.3 + random(i + 101) * 1.4);
    const date = new Date(Math.min(time, end));
    const day = date.toDateString();
    if (day !== lastDay) {
      items.push({ type: 'date', id: `d-${day}`, label: DAY_FORMAT.format(date) });
      lastDay = day;
      lastSender = '';
    }

    // Senders come in runs, as in a real chat.
    const outgoing = random(Math.floor(i / 3) + 7) > 0.55;
    const person = pick(PEOPLE, Math.floor(i / 2) + 17);
    const sender = outgoing ? 'me' : person.name;
    const { text, emojiOnly } = pickText(i);

    let reply: Message['reply'];
    if (!emojiOnly && random(i + 211) < 0.08) {
      const from = pick(PEOPLE, i + 223);
      reply = { sender: from.name, text: pick(MEDIUM, i + 227), color: from.color };
    }

    const age = count - i;
    items.push({
      type: 'message',
      id: `m-${i}`,
      text,
      outgoing,
      sender,
      senderColor: person.color,
      time: formatTime(date),
      status: age > 6 ? 'read' : age > 2 ? 'delivered' : 'sent',
      firstInGroup: sender !== lastSender,
      emojiOnly,
      reply,
    });
    lastSender = sender;
  }
  return items;
}

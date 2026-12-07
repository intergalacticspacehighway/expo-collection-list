import { test, type Device } from '@e2e-dev/mobile';
import { expect, type Screen } from 'e2e';

import { boxOf, openExample, tolerance, wait } from './helpers';

// The Inbox example has a search field in the list header, threads (pressable) and group labels
// (not pressable). Its header shows "loads: N · search: focused|blurred · selected: N".

/** Opens the home screen, then the Inbox example. */
async function openInbox(app: { open: () => Promise<unknown> }, screen: Screen): Promise<void> {
  await app.open();
  await screen.scrollUntilVisible(screen.getByTestId('open-inbox'));
  await openExample(screen, 'inbox');
}

/** Waits until the soft keyboard is closed. */
async function expectKeyboardClosed(device: Device): Promise<void> {
  await expect.poll(() => device.isKeyboardShown()).toBe(false);
}

test('Inbox puts the content padding around the items', async ({ app, screen }) => {
  await openInbox(app, screen);
  const list = await boxOf(screen.getByTestId('list'));
  const search = await boxOf(screen.getByTestId('search'));
  const thread = await boxOf(screen.getByTestId('thread-0'));
  const slop = tolerance(list);
  // The side padding (12) is on each item and on the header, the top padding (8) above the header.
  for (const box of [search, thread]) {
    expect(box.x - list.x).toBeGreaterThan(slop);
  }
  expect(
    Math.abs(list.x + list.width - (thread.x + thread.width) - (thread.x - list.x))
  ).toBeLessThan(slop);
  expect(search.y - list.y).toBeGreaterThan(slop);
});

test('Inbox calls onLoad once', async ({ app, screen }) => {
  await openInbox(app, screen);
  await expect(screen.getByText(/loads: 1 ·/)).toBeVisible();
  // A scroll does not call onLoad again.
  await screen.getByTestId('list').swipe({ direction: 'up' });
  await wait(1000);
  await expect(screen.getByText(/loads: 1 ·/)).toBeVisible();
});

test('Inbox renders the items again when extraData changes', async ({ app, screen }) => {
  await openInbox(app, screen);
  // `renderItem` does not change, so only `extraData` shows the check mark of the selected thread.
  await screen.getByTestId('thread-1').tap();
  await expect(screen.getByText(/selected: 1$/)).toBeVisible();
  await expect(screen.getByText(/#1 ✓/)).toBeVisible();
});

test('Inbox closes the keyboard on a tap that no item handles', async ({ app, device, screen }) => {
  await openInbox(app, screen);
  await screen.getByTestId('search').tap();
  await expect(screen.getByText(/search: focused/)).toBeVisible();

  // A pressable thread handles the tap: it is selected, and the search field keeps the focus.
  await screen.getByTestId('thread-1').tap();
  await expect(screen.getByText(/selected: 1$/)).toBeVisible();
  await expect(screen.getByText(/search: focused/)).toBeVisible();

  // A group label does not handle the tap, so the list closes the keyboard.
  await screen.getByTestId('section-0').tap();
  await expect(screen.getByText(/search: blurred/)).toBeVisible();
  await expectKeyboardClosed(device);
  await expect(screen.getByText(/selected: 1$/)).toBeVisible();
});

test('Inbox closes the keyboard when a drag starts', async ({ app, device, screen }) => {
  await openInbox(app, screen);
  await screen.getByTestId('search').tap();
  await expect(screen.getByText(/search: focused/)).toBeVisible();
  // The keyboard covers the lower part of the list, so the drag starts on a thread near the top.
  // The drag is short, so that the search field stays on the screen: on Android, a cell that
  // leaves the screen is removed, and its text input loses the focus.
  const thread = await boxOf(screen.getByTestId('thread-1'));
  const { client, selection } = device.unstable_raw;
  await client.interactions.pan({
    ...selection,
    x: thread.x + thread.width / 2,
    y: thread.y + thread.height / 2,
    dx: 0,
    dy: -thread.height * 0.6,
    durationMs: 400,
  });
  await expectKeyboardClosed(device);
  await expect(screen.getByText(/search: blurred/)).toBeVisible();
  // The drag did not select the thread.
  await expect(screen.getByText(/selected: -$/)).toBeVisible();
});

test('Inbox opens at initialScrollOffset', async ({ app, screen }) => {
  await openInbox(app, screen);
  // The list mounts again with initialScrollOffset={600}. The button is in the list header, which
  // is then above the screen.
  await screen.getByTestId('toggle-offset').tap();
  await expect(screen.getByTestId('thread-12')).toBeVisible();
  await expect(screen.getByTestId('thread-0')).toBeHidden();
  await expect(screen.getByTestId('search')).toBeHidden();
});

test(
  'Inbox keeps the start and the end of the list inside contentInset',
  { platforms: ['ios'] },
  async ({ app, screen }) => {
    await openInbox(app, screen);
    const list = await boxOf(screen.getByTestId('list'));
    const slop = tolerance(list);
    const before = await boxOf(screen.getByTestId('search'));

    // The inset is { top: 120, bottom: 80 }. A list at its start stays at its start.
    await screen.getByTestId('toggle-inset').tap();
    await wait(500);
    const after = await boxOf(screen.getByTestId('search'));
    expect(Math.abs(after.y - before.y - 120)).toBeLessThan(slop);

    // The end: the last thread, its margin (6), the bottom padding (24), then the inset (80).
    await screen.getByTestId('scroll-end').tap();
    const last = screen.getByTestId('thread-1999');
    await expect(last).toBeVisible();
    await wait(1000);
    const lastBox = await boxOf(last);
    expect(Math.abs(list.y + list.height - (lastBox.y + lastBox.height) - 110)).toBeLessThan(slop);

    // scrollToIndex({ index: 0 }) puts the first item at the top of the area inside the inset.
    await screen.getByTestId('scroll-top').tap();
    const first = screen.getByTestId('section-0');
    await expect(first).toBeVisible();
    await wait(1000);
    expect(Math.abs((await boxOf(first)).y - list.y - 120)).toBeLessThan(slop);
  }
);

test('Inbox with keyboardShouldPersistTaps="never" closes the keyboard before an item gets the tap', async ({
  app,
  device,
  screen,
}) => {
  await openInbox(app, screen);
  await screen.getByTestId('toggle-taps').tap();
  await expect(screen.getByText('Taps: never')).toBeVisible();

  await screen.getByTestId('search').tap();
  await expect(screen.getByText(/search: focused/)).toBeVisible();

  // The list takes the tap: the keyboard closes, and the thread is not selected.
  await screen.getByTestId('thread-1').tap();
  await expect(screen.getByText(/search: blurred/)).toBeVisible();
  await expectKeyboardClosed(device);
  await expect(screen.getByText(/selected: -$/)).toBeVisible();

  // Without a keyboard, the thread gets the tap.
  await screen.getByTestId('thread-1').tap();
  await expect(screen.getByText(/selected: 1$/)).toBeVisible();
});

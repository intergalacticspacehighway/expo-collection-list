import { test } from '@e2e-dev/mobile';
import { expect, type Screen } from 'e2e';

import { boxesInside, boxOf, openExample, tolerance, wait } from './helpers';

// The Pages example opens with items 100 to 139, loads 20 older items when the start is near and
// 20 newer items when the end is near, after a fake delay of 1.5 seconds.

async function openPages(screen: Screen) {
  await screen.scrollUntilVisible(screen.getByTestId('open-pages'));
  await openExample(screen, 'pages');
}

function itemTitle(screen: Screen, id: number) {
  return screen.getByText(new RegExp(`^Item ${id}$`));
}

test('Pages keeps the items in place when older items load above them', async ({ app, screen }) => {
  await app.open();
  await openPages(screen);
  const list = await boxOf(screen.getByTestId('list'));
  // At the top, onStartReached loads the older items.
  await expect(screen.getByTestId('list-header')).toBeVisible();
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 100 to Item 139');
  const before = await boxOf(itemTitle(screen, 101));

  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 80 to Item 139');
  await wait(500);
  const after = await boxOf(itemTitle(screen, 101));
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(tolerance(list));
  // The new items are above the screen, so the list did not load again.
  await expect(screen.getByTestId('edge-counts')).toContainText('onStartReached: 1 ');

  // Scroll up to the new items: the start comes near again and the next page loads.
  await screen.getByTestId('list').swipe({ direction: 'up', momentum: 'fast' });
  await screen.getByTestId('list').swipe({ direction: 'up', momentum: 'fast' });
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 60 to Item 139', {
    timeout: 15_000,
  });
});

test('Pages loads newer items at the end until the last item', async ({ app, screen }) => {
  await app.open();
  await openPages(screen);
  const list = screen.getByTestId('list');
  const done = screen.getByText('No newer items');
  for (let i = 0; i < 20 && !(await done.isVisible()); i++) {
    await list.swipe({ direction: 'down', momentum: 'fast' });
    await wait(800);
  }
  await expect(done).toBeVisible();
  await expect(screen.getByTestId('loaded')).toContainText('to Item 199');
  await expect(itemTitle(screen, 199)).toBeVisible();
});

test('Pages reports the viewable items', async ({ app, screen }) => {
  await app.open();
  await openPages(screen);

  /**
   * Checks that the first and the last viewable items in the text are on the screen. The list can
   * still move after a swipe, so the check repeats until the text and the screen agree.
   */
  async function expectViewableOnScreen(): Promise<number> {
    let first = -1;
    await expect(async () => {
      const text = (await screen.getByTestId('viewable').textContent()) ?? '';
      const match = /Viewable: Item (\d+) to Item (\d+)/.exec(text);
      expect(match, `viewable text: "${text}"`).not.toBeNull();
      first = Number(match![1]);
      const last = Number(match![2]);
      expect(last).toBeGreaterThan(first);
      await expect(itemTitle(screen, first)).toBeVisible({ timeout: 300 });
      await expect(itemTitle(screen, last)).toBeVisible({ timeout: 300 });
    }, 'the viewable items are on the screen').toPass({ timeout: 10_000 });
    return first;
  }

  const first = await expectViewableOnScreen();
  await screen.getByTestId('list').swipe({ direction: 'down' });
  const next = await expectViewableOnScreen();
  expect(next).toBeGreaterThan(first);
});

test('Pages shows the empty component, with the header and the footer', async ({ app, screen }) => {
  await app.open();
  await openPages(screen);
  await screen.getByTestId('clear').tap();
  await expect(screen.getByTestId('list-empty')).toBeVisible();
  await expect(screen.getByText('No older items')).toBeVisible();
  await expect(screen.getByText('No newer items')).toBeVisible();
  await expect(screen.getByTestId('viewable')).toHaveText('Viewable: none');

  await screen.getByTestId('reset').tap();
  await expect(itemTitle(screen, 101)).toBeVisible();
  await expect(screen.getByTestId('list-empty')).toBeHidden();
});

test('Pages scrolls an item to the middle, to an offset and to the end', async ({
  app,
  screen,
}) => {
  await app.open();
  await openPages(screen);
  // Wait for the first older page, so that the data does not change during the test.
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 80 to Item 139');
  const list = await boxOf(screen.getByTestId('list'));

  // scrollToItem with viewPosition 0.5.
  await screen.getByTestId('scroll-middle').tap();
  await expect(async () => {
    const row = await boxOf(screen.getByTestId('row-120'));
    const rowCenter = row.y + row.height / 2;
    const listCenter = list.y + list.height / 2;
    expect(Math.abs(rowCenter - listCenter)).toBeLessThanOrEqual(tolerance(list) * 2);
  }, 'item 120 is in the middle').toPass({ timeout: 5_000 });

  // scrollToOffset 0 shows the header at the top.
  await screen.getByTestId('scroll-offset').tap();
  await expect(async () => {
    const header = await boxOf(screen.getByTestId('list-header'));
    expect(Math.abs(header.y - list.y)).toBeLessThanOrEqual(tolerance(list));
  }, 'the header is at the top').toPass({ timeout: 5_000 });

  // scrollToEnd shows the footer at the bottom.
  await screen.getByTestId('scroll-end').tap();
  await expect(async () => {
    const footer = await boxOf(screen.getByTestId('list-footer'));
    const gap = list.y + list.height - (footer.y + footer.height);
    expect(Math.abs(gap)).toBeLessThanOrEqual(tolerance(list));
  }, 'the footer is at the bottom').toPass({ timeout: 10_000 });
});

test('Pages draws a separator between two items', async ({ app, device, screen }) => {
  await app.open();
  await openPages(screen);
  const list = await boxOf(screen.getByTestId('list'));
  await expect(screen.getByTestId('row-102')).toBeVisible();
  const upper = await boxOf(screen.getByTestId('row-101'));
  const lower = await boxOf(screen.getByTestId('row-102'));
  const separators = await boxesInside(device, 'separator', list);
  const slack = tolerance(list);
  const between = separators.filter(
    (box) => box.y >= upper.y + upper.height - slack && box.y + box.height <= lower.y + slack
  );
  expect(between.length).toBe(1);
});

test('Pages measures an item where it is on the screen', async ({ app, screen }) => {
  await app.open();
  await openPages(screen);
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 80 to Item 139');
  const list = await boxOf(screen.getByTestId('list'));
  // Item 120 goes to the middle of the list, far from the top of the list.
  await screen.getByTestId('scroll-middle').tap();
  await expect(async () => {
    const row = await boxOf(screen.getByTestId('row-120'));
    expect(row.y - list.y).toBeGreaterThan(list.height / 4);
  }, 'item 120 is in the middle').toPass({ timeout: 5_000 });
  const row = await boxOf(screen.getByTestId('row-120'));

  await screen.getByTestId('measure').tap();
  const text = (await screen.getByTestId('measured').textContent()) ?? '';
  const match = /Item 120 y=([\d.-]+) h=([\d.-]+) · List y=([\d.-]+) h=([\d.-]+)/.exec(text);
  expect(match, `measured text: "${text}"`).not.toBeNull();
  const [rowY, rowHeight, listY, listHeight] = match!.slice(1).map(Number);
  // `measureInWindow` gives dp, and the device gives points (iOS) or pixels (Android). The list is
  // not in a cell, so its size gives the scale.
  const scale = list.height / listHeight;
  expect(Math.abs((rowY - listY) * scale - (row.y - list.y))).toBeLessThanOrEqual(tolerance(list));
  expect(Math.abs(rowHeight * scale - row.height)).toBeLessThanOrEqual(tolerance(list));
});

test('Pages calls onPress for a press that moves a little', async ({ app, device, screen }) => {
  await app.open();
  await openPages(screen);
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 80 to Item 139');
  const list = await boxOf(screen.getByTestId('list'));
  // Item 120 goes to the middle of the list. `Pressable` measures the item to find its touch area.
  await screen.getByTestId('scroll-middle').tap();
  await expect(async () => {
    const row = await boxOf(screen.getByTestId('row-120'));
    expect(row.y - list.y).toBeGreaterThan(list.height / 4);
  }, 'item 120 is in the middle').toPass({ timeout: 5_000 });
  const row = await boxOf(screen.getByTestId('row-120'));

  // Press, move sideways by about 6 points (not a scroll), and release.
  const { client, selection } = device.unstable_raw;
  await client.interactions.pan({
    ...selection,
    x: row.x + row.width / 2,
    y: row.y + row.height / 2,
    dx: tolerance(list) * 2,
    dy: 0,
    holdMs: 150,
    durationMs: 300,
  });
  await expect(screen.getByTestId('pressed')).toHaveText('Pressed: Item 120');
});

test('Pages does not call onPress when a short drag scrolls the list', async ({
  app,
  device,
  screen,
}) => {
  await app.open();
  await openPages(screen);
  await expect(screen.getByTestId('loaded')).toHaveText('Loaded: Item 80 to Item 139');
  const list = await boxOf(screen.getByTestId('list'));
  await screen.getByTestId('scroll-middle').tap();
  await expect(async () => {
    const row = await boxOf(screen.getByTestId('row-120'));
    expect(row.y - list.y).toBeGreaterThan(list.height / 4);
  }, 'item 120 is in the middle').toPass({ timeout: 5_000 });
  const before = await boxOf(screen.getByTestId('row-120'));

  // Drag up slowly by about 25 points from the middle of the row. The finger stays inside the
  // area that `Pressable` measured when the press started, but the list scrolls, so the list
  // takes the touch, as a `ScrollView` does.
  const { client, selection } = device.unstable_raw;
  await client.interactions.pan({
    ...selection,
    x: before.x + before.width / 2,
    y: before.y + before.height / 2,
    dx: 0,
    dy: -tolerance(list) * 8,
    durationMs: 600,
  });
  await wait(1000);

  const after = await boxOf(screen.getByTestId('row-120'));
  expect(before.y - after.y).toBeGreaterThan(tolerance(list) * 3);
  await expect(screen.getByTestId('pressed')).toHaveText('Pressed: none');
});

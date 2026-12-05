import { test } from '@e2e-dev/mobile';
import { expect, type Screen } from 'e2e';

import { boxOf, openExample, tolerance, wait } from './helpers';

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

import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';

import { boxOf, openExample, openExampleWithStats, readStats, tolerance, wait } from './helpers';

test('Contacts letter headers stick to the top of the list', async ({ app, screen }) => {
  await app.open();
  await openExample(screen, 'contacts');
  const listNode = screen.getByTestId('list');
  const list = await boxOf(listNode);
  const slack = tolerance(list);

  /** Waits for the header of `letter` to show at the top of the list, with its full height. */
  async function expectPinned(letter: string) {
    const header = screen.getByTestId(`letter-${letter}`);
    await expect(header).toBeVisible();
    const box = await boxOf(header);
    expect(Math.abs(box.y - list.y), `header ${letter} is not at the top`).toBeLessThanOrEqual(
      slack
    );
    expect(box.height, `header ${letter} has no height`).toBeGreaterThan(slack * 3);
  }

  await expectPinned('A');

  // The "A" section is longer than a few screens. Its header stays at the top.
  for (let i = 0; i < 3; i++) {
    await listNode.swipe({ direction: 'down', momentum: 'fast' });
  }
  await wait(1000);
  await expectPinned('A');

  // At the end, the last header is pinned.
  await screen.getByTestId('scroll-end').tap();
  await wait(1500);
  await expectPinned('Z');

  // Back at the top, the first header shows again. It was blank on Android before a fix.
  await screen.getByTestId('scroll-top').tap();
  await wait(1500);
  await expectPinned('A');
});

test('Contacts mounts only the items near the screen', async ({ app, screen }) => {
  await app.open();
  await openExampleWithStats(screen, 'contacts');
  await expect(screen.getByTestId('letter-A')).toBeVisible();
  await wait(2000);
  const stats = await readStats(screen);
  // The list has 20,026 items. About 30 to 60 are near the screen.
  expect(stats.alive).toBeGreaterThan(5);
  expect(stats.alive).toBeLessThan(100);
  expect(stats.mounted).toBeLessThan(150);
});

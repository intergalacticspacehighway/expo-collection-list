import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';

import {
  boxesInside,
  boxOf,
  openExample,
  openExampleWithStats,
  readStats,
  tolerance,
  wait,
  type Box,
} from './helpers';

const NEWEST = /^I think the issue is in the layout pass, not in the render\./;

/**
 * Checks the bubbles that are on the screen: each bubble has a height, and no bubble overlaps the
 * next one. A cell with a wrong height overlaps the next cell, so its bubble shows cut off.
 */
function expectBubblesInOrder(bubbles: Box[], list: Box) {
  const slack = tolerance(list);
  expect(bubbles.length).toBeGreaterThan(3);
  for (const bubble of bubbles) {
    expect(bubble.height).toBeGreaterThan(slack * 5);
  }
  for (let i = 1; i < bubbles.length; i++) {
    const previousBottom = bubbles[i - 1].y + bubbles[i - 1].height;
    expect(bubbles[i].y, `bubble ${i} overlaps bubble ${i - 1}`).toBeGreaterThanOrEqual(
      previousBottom - slack
    );
  }
}

test('Chat opens at the newest message', async ({ app, device, screen }) => {
  await app.open();
  await openExample(screen, 'chat');
  await expect(screen.getByText(NEWEST)).toBeVisible();

  // The newest bubble is at the bottom of the list, not only somewhere on the screen.
  const list = await boxOf(screen.getByTestId('list'));
  const bubbles = await boxesInside(device, 'chat-bubble', list);
  const last = bubbles[bubbles.length - 1];
  const gap = list.y + list.height - (last.y + last.height);
  expect(gap).toBeGreaterThanOrEqual(-tolerance(list));
  expect(gap).toBeLessThan(tolerance(list) * 4);
  expectBubblesInOrder(bubbles, list);
});

test('Chat bubbles do not overlap while the list scrolls', async ({ app, device, screen }) => {
  await app.open();
  await openExample(screen, 'chat');
  const listNode = screen.getByTestId('list');
  const list = await boxOf(listNode);
  await expect(screen.getByText(NEWEST)).toBeVisible();
  expectBubblesInOrder(await boxesInside(device, 'chat-bubble', list), list);

  // Scroll to older messages. New cells mount and get their heights.
  for (let i = 0; i < 4; i++) {
    await listNode.swipe({ direction: 'up', momentum: 'fast' });
    await wait(500);
    expectBubblesInOrder(await boxesInside(device, 'chat-bubble', list), list);
  }

  // Jump to the oldest message and back to the newest.
  await screen.getByTestId('scroll-top').tap();
  await wait(1000);
  expectBubblesInOrder(await boxesInside(device, 'chat-bubble', list), list);
  await screen.getByTestId('scroll-end').tap();
  await expect(screen.getByText(NEWEST)).toBeVisible();
  await wait(500);
  expectBubblesInOrder(await boxesInside(device, 'chat-bubble', list), list);
});

test('Chat mounts only the items near the screen', async ({ app, screen }) => {
  await app.open();
  await openExampleWithStats(screen, 'chat');
  await expect(screen.getByText(NEWEST)).toBeVisible();
  // Let the asynchronous range requests finish.
  await wait(2000);
  const stats = await readStats(screen);
  // The chat has 10,251 items. About 20 to 60 are near the screen.
  expect(stats.alive).toBeGreaterThan(5);
  expect(stats.alive).toBeLessThan(100);
  expect(stats.mounted).toBeLessThan(150);
});

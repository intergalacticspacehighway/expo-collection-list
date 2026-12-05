import type { Device } from '@e2e-dev/mobile';
import { expect, type Locator, type Screen } from 'e2e';

export type Box = { x: number; y: number; width: number; height: number };

/** Taps the card of an example on the home screen and waits for its list. */
export async function openExample(screen: Screen, key: string): Promise<void> {
  await screen.getByTestId(`open-${key}`).tap();
  await expect(screen.getByTestId('list')).toBeVisible();
}

/**
 * Turns on the item counters (example/examples/stats.tsx) and opens an example. The app must be on
 * the home screen, just after `app.open()`, so the counters are off.
 */
export async function openExampleWithStats(screen: Screen, key: string): Promise<void> {
  const toggle = screen.getByTestId('toggle-stats');
  await screen.scrollUntilVisible(toggle);
  await toggle.tap();
  await expect(screen.getByText('Item counters: on')).toBeVisible();
  await screen.scrollUntilVisible(screen.getByTestId(`open-${key}`), { direction: 'up' });
  await openExample(screen, key);
  await expect(screen.getByTestId('stats')).toBeVisible();
}

/** Reads the counters of the stats overlay. */
export async function readStats(screen: Screen): Promise<{ alive: number; mounted: number }> {
  const text = (await screen.getByTestId('stats').textContent()) ?? '';
  const match = /alive=(\d+) mounted=(\d+)/.exec(text);
  if (match == null) {
    throw new Error(`The stats text is not valid: "${text}"`);
  }
  return { alive: Number(match[1]), mounted: Number(match[2]) };
}

/** Returns the box of the one node that `locator` matches. */
export async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box == null) {
    throw new Error('The node has no box');
  }
  return box;
}

type RawNode = { identifier?: string; rect?: Box };

/**
 * Reads the boxes of the nodes with the test id `testId` that are fully inside `container`, from
 * one snapshot of the screen. A locator reads each box in a separate snapshot, so a list that moves
 * between two reads gives boxes that do not agree. On Android, the id can have the package before
 * it (`<package>:id/<testId>`).
 */
async function readBoxesInside(device: Device, testId: string, container: Box): Promise<Box[]> {
  const { client, selection } = device.unstable_raw;
  const { nodes } = (await client.capture.snapshot({ ...selection })) as { nodes: RawNode[] };
  const bottom = container.y + container.height;
  return nodes
    .filter((node) => node.identifier === testId || node.identifier?.endsWith(`:id/${testId}`))
    .map((node) => node.rect)
    .filter(
      (box): box is Box => box != null && box.y > container.y + 1 && box.y + box.height < bottom - 1
    )
    .sort((a, b) => a.y - b.y);
}

function sameBoxes(a: Box[], b: Box[]): boolean {
  return (
    a.length === b.length &&
    a.every((box, i) => Math.abs(box.y - b[i].y) < 0.5 && Math.abs(box.height - b[i].height) < 0.5)
  );
}

/**
 * Returns the boxes of the nodes with the test id `testId` that are fully inside `container`, from
 * top to bottom. The device clips the box of a node at the edge of a scroll view, so those nodes
 * are left out. It waits until the list stops: two snapshots must give the same boxes.
 */
export async function boxesInside(device: Device, testId: string, container: Box): Promise<Box[]> {
  let previous = await readBoxesInside(device, testId, container);
  for (let attempt = 0; attempt < 20; attempt++) {
    await wait(200);
    const boxes = await readBoxesInside(device, testId, container);
    if (sameBoxes(previous, boxes)) {
      return boxes;
    }
    previous = boxes;
  }
  throw new Error(`The "${testId}" nodes did not stop moving`);
}

/**
 * The tolerance for a position, in the units of the boxes: points on iOS and pixels on Android.
 * It is about 3 points on both platforms.
 */
export function tolerance(list: Box): number {
  return list.width / 130;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';

import { boxOf, openExample, wait } from './helpers';

// The Form example has 500 text fields. Its header shows the focused field ("Focused: #3") or
// "No field focused".

test('Form does not focus a field when a drag starts on it', async ({ app, device, screen }) => {
  await app.open();
  await screen.scrollUntilVisible(screen.getByTestId('open-form'));
  await openExample(screen, 'form');
  const list = await boxOf(screen.getByTestId('list'));
  const status = screen.getByText(/^(Focused: #\d+|No field focused) ·/);

  // Without the real positions, React Native puts each field where field 0 is: every cell is at
  // the top of the list in its layout.
  const first = await boxOf(screen.getByTestId('field-0'));
  await screen.getByTestId('field-0').tap();
  await expect(status).toContainText('Focused: #0');
  const before = await boxOf(screen.getByTestId('field-3'));

  // With the keyboard open, drag up slowly from field 3 to where field 0 was, then release there.
  const { client, selection } = device.unstable_raw;
  await client.interactions.pan({
    ...selection,
    x: before.x + before.width / 2,
    y: before.y + before.height / 2,
    dx: 0,
    dy: first.y + first.height / 2 - (before.y + before.height / 2),
    durationMs: 1000,
  });
  await wait(1000);

  // The drag scrolled the list, and field 3 did not take the focus.
  const after = await boxOf(screen.getByTestId('field-3'));
  expect(before.y - after.y).toBeGreaterThan(list.height / 10);
  const text = (await status.textContent()) ?? '';
  expect(text).not.toContain('Focused: #3');
});

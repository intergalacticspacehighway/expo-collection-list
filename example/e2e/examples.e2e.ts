import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';

import { openExample, wait } from './helpers';

const EXAMPLES = [
  'chat',
  'feed',
  'photos',
  'contacts',
  'form',
  'store',
  'pages',
  'scroll',
] as const;

for (const key of EXAMPLES) {
  test(`${key} example opens, scrolls and goes back`, async ({ app, screen }) => {
    await app.open();
    await screen.scrollUntilVisible(screen.getByTestId(`open-${key}`));
    await openExample(screen, key);
    const list = screen.getByTestId('list');
    await list.swipe({ direction: 'down', momentum: 'fast' });
    await list.swipe({ direction: 'down', momentum: 'fast' });
    await list.swipe({ direction: 'up', momentum: 'fast' });
    await wait(500);
    // The app did not crash: the list and the back button are still on the screen.
    await expect(list).toBeVisible();
    await screen.getByTestId('back').tap();
    // The home screen opens at the top.
    await expect(screen.getByTestId('open-chat')).toBeVisible();
  });
}

/// <reference types="node" />

import { test, type Device } from '@e2e-dev/mobile';
import { expect } from 'e2e';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { APP_ID } from '../e2e.config';
import { openExample, wait } from './helpers';

// These checks read Android's own counters with adb, so they need no test code in the app:
// - `dumpsys meminfo` gives the number of views of the app. Each RecyclerView item is a view, so a
//   list that creates a view holder for each item has thousands.
// - `dumpsys gfxinfo` gives the frames that the app drew. An idle list draws no frames. A list that
//   lays itself out again in each frame draws a frame each time.

const PACKAGE = process.env.E2E_ANDROID_PACKAGE ?? APP_ID;
const ADB = process.env.ANDROID_HOME
  ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb')
  : 'adb';

function adb(device: Device, ...args: string[]): string {
  return execFileSync(ADB, ['-s', device.unstable_raw.deviceId, ...args], { encoding: 'utf8' });
}

function viewCount(device: Device): number {
  const match = /Views:\s+(\d+)/.exec(adb(device, 'shell', 'dumpsys', 'meminfo', PACKAGE));
  if (match == null) {
    throw new Error('dumpsys meminfo has no view count');
  }
  return Number(match[1]);
}

async function framesWhileIdle(device: Device, ms: number): Promise<number> {
  adb(device, 'shell', 'dumpsys', 'gfxinfo', PACKAGE, 'reset');
  await wait(ms);
  const match = /Total frames rendered: (\d+)/.exec(
    adb(device, 'shell', 'dumpsys', 'gfxinfo', PACKAGE)
  );
  if (match == null) {
    throw new Error('dumpsys gfxinfo has no frame count');
  }
  return Number(match[1]);
}

const CASES = [
  { key: 'chat', ready: /^I think the issue is in the layout pass/ },
  { key: 'contacts', ready: 'A' },
] as const;

for (const { key, ready } of CASES) {
  test(
    `${key}: few views on open, and no frames while idle`,
    { platforms: ['android'] },
    async ({ app, device, screen }) => {
      await app.open();
      await openExample(screen, key);
      await expect(screen.getByText(ready).first()).toBeVisible();
      await wait(1500);

      // The screen shows about 10 to 30 items. With all of them, the app has about 200 views.
      expect(viewCount(device)).toBeLessThan(1000);
      // The idle list must not lay itself out again and again.
      expect(await framesWhileIdle(device, 2000)).toBeLessThanOrEqual(2);
    }
  );
}

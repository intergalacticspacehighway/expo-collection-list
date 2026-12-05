import { mobile } from '@e2e-dev/mobile';
import type { E2EConfig } from 'e2e';

// The app id from app.json. Set E2E_IOS_BUNDLE_ID or E2E_ANDROID_PACKAGE for a build with another id.
export const APP_ID = 'expo.modules.collectionlist.example';

export default {
  tests: 'e2e/**/*.e2e.ts',
  targets: [
    {
      name: 'ios',
      engine: mobile({ platform: 'ios', device: process.env.E2E_IOS_DEVICE }),
      app: { bundleId: process.env.E2E_IOS_BUNDLE_ID ?? APP_ID },
    },
    {
      name: 'android',
      engine: mobile({ platform: 'android', device: process.env.E2E_ANDROID_DEVICE }),
      app: { bundleId: process.env.E2E_ANDROID_PACKAGE ?? APP_ID },
    },
  ],
  // One device for each platform, so the tests of a platform run one at a time.
  workers: 1,
  timeout: 180_000,
  assertionTimeout: 10_000,
  reporters: ['list', 'junit'],
} satisfies E2EConfig;

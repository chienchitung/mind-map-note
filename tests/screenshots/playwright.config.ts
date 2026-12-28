import base from '../../playwright.config';

// `npm run screenshots`: takes the home page's pictures of the app again.
export default {
  ...base,
  testDir: '.',
  testIgnore: [],
  timeout: 60_000,
  // Something to record.
  use: { ...base.use, actionTimeout: 10_000, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  webServer: { ...(base.webServer as object), cwd: '../..' },
};

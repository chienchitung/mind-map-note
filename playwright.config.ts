import { defineConfig } from '@playwright/test';

const PORT = 4173;

// Runs against a production build, so what's tested is what gets deployed.
export default defineConfig({
  testDir: './tests',
  testIgnore: 'screenshots/**',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1400, height: 900 },
    locale: 'zh-TW',
    permissions: ['clipboard-read', 'clipboard-write'],
    // The offline cache would answer requests before the tests see them.
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    timeout: 120_000,
    // A made-up address: tests must never reach the real database.
    env: { VITE_NEON_URL: 'https://ep-tests-only.c-0.nowhere.aws.neon.tech/neondb' },
  },
});

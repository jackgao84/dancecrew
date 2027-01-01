// iPad-size checks for Dance Crew. The game is served at http://127.0.0.1:4181/dancecrew/ (like GitHub Pages).
import { defineConfig, devices } from '@playwright/test';

const ipad = devices['iPad Pro 11']; // iPad user agent, touch, scale 2; the size is set below
const portrait = { width: 820, height: 1180 };
const landscape = { width: 1180, height: 820 };
const common = { ...ipad, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB', timezoneId: 'Asia/Bangkok' };

export default defineConfig({
  testDir: './tests',
  timeout: 240_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'results/report.json' }], ['html', { open: 'never', outputFolder: 'results/html' }]],
  outputDir: 'results/artifacts',
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:4181/dancecrew/',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    { name: 'webkit-portrait', use: { ...common, browserName: 'webkit', viewport: portrait, screen: portrait } },
    { name: 'webkit-landscape', use: { ...common, browserName: 'webkit', viewport: landscape, screen: landscape } },
    { name: 'chromium-portrait', use: { ...common, browserName: 'chromium', viewport: portrait, screen: portrait,
      launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } } },
    { name: 'chromium-landscape', use: { ...common, browserName: 'chromium', viewport: landscape, screen: landscape,
      launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } } },
  ],
});

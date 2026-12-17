const { defineConfig } = require('@playwright/test');
const { getDatabaseUrls } = require('./src/test-db-init');
const { testUrl: testDatabaseUrl } = getDatabaseUrls();

module.exports = defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3001',
    browserName: 'chromium',
    ...(process.env.PLAYWRIGHT_CHROME_PATH ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROME_PATH } } : {}),
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start:test',
    url: 'http://127.0.0.1:3001/login',
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      NODE_ENV: 'test',
      PORT: '3001',
      SESSION_SECRET: 'test-only-session-key-for-playwright-1234567890',
    },
  },
});
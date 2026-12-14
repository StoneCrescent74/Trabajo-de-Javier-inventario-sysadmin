const { defineConfig } = require('@playwright/test');
const config = require('./src/config');

const testDatabaseUrl = process.env.TEST_DATABASE_URL || (() => {
  const url = new URL(config.DATABASE_URL);
  url.pathname = '/inventario_test';
  return url.toString();
})();

module.exports = defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:3001',
    browserName: 'chromium',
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
      SESSION_SECRET: 'playwright-test-session-secret',
    },
  },
});
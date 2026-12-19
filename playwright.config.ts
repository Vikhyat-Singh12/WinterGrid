import { defineConfig } from '@playwright/test'
const isolated = process.env.WG_ISOLATED_TEST === '1'
const baseURL = 'http://127.0.0.1:' + (process.env.WEB_PORT || 5173)
export default defineConfig({
  testDir: 'tests/browser',
  outputDir: '.local/test-results',
  workers: 1,
  timeout: 30000,
  use: {
    baseURL,
    channel: process.env.PW_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 960 },
    trace: isolated ? 'off' : 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: baseURL + '/api/v1/health',
    reuseExistingServer: !isolated,
  },
})

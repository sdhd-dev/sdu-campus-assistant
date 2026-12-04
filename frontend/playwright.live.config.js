import { defineConfig } from '@playwright/test';
const baseURL = process.env.SDU_LIVE_URL || 'http://127.0.0.1:5173';
const url = new URL(baseURL);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Live startup smoke tests are restricted to loopback development services.');
export default defineConfig({
  testDir: './e2e-live', workers: 1, timeout: 60000,
  outputDir: '.local/playwright-live',
  use: { baseURL, channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
});

import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  workers: 2,
  outputDir: '.local/playwright',
  use: { baseURL: 'http://127.0.0.1:4173', channel: process.env.PLAYWRIGHT_CHANNEL || undefined, launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
  projects: [360, 390, 1280].map(width => ({ name: `width-${width}`, use: { viewport: { width, height: 900 } } })),
  webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: false },
});

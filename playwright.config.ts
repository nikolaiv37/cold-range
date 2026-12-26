import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e', timeout: 90000, fullyParallel: true, workers: 2, reporter: 'list',
  use: { baseURL: 'http://localhost:5199', channel: 'chrome', viewport: { width: 1440, height: 900 }, launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
});

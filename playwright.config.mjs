import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://127.0.0.1:4287',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1500, height: 900 },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4287 --strictPort',
    url: 'http://127.0.0.1:4287',
  },
})

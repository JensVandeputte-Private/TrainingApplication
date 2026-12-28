// Instellingen voor de browsertests (npm run test:e2e).
// Playwright start een kleine webserver, opent de app in een nagebootste Android-gsm en klikt erdoor.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4173/',
    // lokaal kan je een eigen Chrome gebruiken: CHROME_PATH=/pad/naar/chrome npm run test:e2e
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: { command: 'python3 -m http.server 4173', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI, stdout: 'ignore', stderr: 'ignore' },
});

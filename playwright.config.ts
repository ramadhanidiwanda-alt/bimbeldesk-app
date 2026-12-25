import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3300);
const baseURL = `http://127.0.0.1:${PORT}`;

/**
 * If the Chromium bundled with this Playwright version is not installed, use the newest
 * Playwright Chromium already in the cache (without downloading). PW_CHROMIUM overrides this choice.
 */
function chromiumLokal(): string | undefined {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  if (process.env.CI) return undefined;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const calon = readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const d of calon) for (const sub of ['chrome-linux64', 'chrome-linux']) {
    const exe = join(cache, d, sub, 'chrome');
    if (existsSync(exe)) return exe;
  }
  return undefined;
}
const executablePath = chromiumLokal();
const peluncuran = executablePath ? { launchOptions: { executablePath } } : {};

export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: 'test-results/e2e-laporan', open: 'never' }]],
  use: {
    baseURL,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    extraHTTPHeaders: { Origin: baseURL },
    ...peluncuran,
  },
  projects: [
    { name: 'pc', testIgnore: /hp\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 }, ...peluncuran } },
    { name: 'hp', testMatch: /hp\.spec\.ts/, use: { ...devices['Pixel 7'], ...peluncuran } },
  ],
  webServer: {
    command: 'npx tsx scripts/e2e-server.ts',
    url: `${baseURL}/masuk`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

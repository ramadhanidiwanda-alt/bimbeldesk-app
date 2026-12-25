import { expect, test } from '@playwright/test';
import { masukDemo } from './bantu.js';
import { langkahGantiBulan, langkahKunciAi, langkahLaporanAi } from './byok-langkah.js';

test('own AI key: add, test, see the notice, remove', async ({ page }, info) => {
  test.slow(); // one long journey with six axe checks: about 28 s on an idle machine
  await langkahKunciAi(page, nama => page.screenshot({ path: info.outputPath(`${nama}.png`), fullPage: true }));
});

test('own AI key: not offered in the demo', async ({ page }) => {
  await masukDemo(page);
  await page.goto('/pengaturan');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Own AI key')).toHaveCount(0);
});

test('reports: drafts in slices, and what each kind of AI trouble says', async ({ page }) => {
  await langkahLaporanAi(page);
});

test('reports: a run for one month never shows its drafts under another', async ({ page }) => {
  await langkahGantiBulan(page);
});

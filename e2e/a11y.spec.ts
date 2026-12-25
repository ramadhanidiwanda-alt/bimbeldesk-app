import { expect, test } from '@playwright/test';
import { periksa } from './axe.js';
import { api, daftarAkun, masukDemo, siapkanMurid } from './bantu.js';

test.describe('Accessibility (axe, WCAG A/AA)', () => {
  test('/masuk', async ({ page }) => {
    await page.goto('/masuk');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await periksa(page, '/masuk');
  });

  test('/daftar', async ({ page }) => {
    await page.goto('/daftar');
    await expect(page.getByRole('button', { name: /^Sign up/ })).toBeVisible();
    await periksa(page, '/daftar');
  });

  test('/tugas (demo)', async ({ page }) => {
    await masukDemo(page);
    await expect(page.getByText('Money in, 6 months')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await periksa(page, '/tugas');
  });

  for (const [rute, judul] of [['/murid', 'Students'], ['/uang', 'Money'], ['/keuangan', 'Finance'], ['/pengaturan', 'Settings']] as const) {
    test(`${rute} (demo)`, async ({ page }) => {
      await masukDemo(page);
      await page.goto(rute);
      await expect(page.getByRole('heading', { level: 1, name: judul })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await periksa(page, rute);
    });
  }

  test('parent portal /w/:token', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const w = await api<{ tautanPortal: string }>(page.request, 'GET', `/api/wali/${m.waliId}`);
    const token = new URL(w.tautanPortal).pathname;
    await page.goto(token);
    await expect(page.getByText(m.namaMurid).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await periksa(page, '/w/:token');
  });

});

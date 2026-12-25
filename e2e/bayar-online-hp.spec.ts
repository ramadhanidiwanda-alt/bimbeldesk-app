import { expect, test } from '@playwright/test';
import { periksa } from './axe.js';
import { api, daftarAkun } from './bantu.js';
import { mulaiBayar, tagihanDemo } from './bayar-online.js';

const tanpaGeserSamping = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('Online payment on a phone', () => {
  test('parent pays in the demo', async ({ page }) => {
    const t = await tagihanDemo(page);
    await page.goto(t.tautan);
    await expect(page.getByRole('button', { name: /^(Bayar online|Pay online), / }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await periksa(page, 'guardian page with pay button');
    expect(await tanpaGeserSamping(page)).toBe(true);
    await mulaiBayar(page, t);
    expect(await tanpaGeserSamping(page)).toBe(true);
    await page.getByRole('button', { name: /^(Pura-pura bayar|Pretend to pay)$/ }).tap();
    await expect(page.getByRole('heading', { name: /^(Pembayaran dikonfirmasi|Payment confirmed)$/ })).toBeVisible();
    await periksa(page, 'return page on a phone');
    expect((await api(page.request, 'GET', `/api/tagihan/${t.id}`)).status).toBe('lunas');
  });

  test('settings form fits and is accessible', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/pengaturan?bagian=bayar');
    await expect(page.getByLabel('Server key', { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await periksa(page, 'settings on a phone');
    expect(await tanpaGeserSamping(page)).toBe(true);
  });
});

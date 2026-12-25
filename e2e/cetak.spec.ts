import { expect, test, type Page } from '@playwright/test';
import { api, hariIni, masukDemo } from './bantu.js';

/** On paper the content starts at the left edge: the hidden sidebar must not leave its width empty. */
async function selebarKertas(page: Page, nama: string) {
  await page.emulateMedia({ media: 'print' });
  const kiri = await page.evaluate(() => {
    const semua = [...document.querySelectorAll('article')].map(a => a.getBoundingClientRect()).filter(k => k.width > 0);
    return semua.length ? Math.min(...semua.map(k => k.left)) : -1;
  });
  expect(kiri, `${nama} has a visible article`).toBeGreaterThanOrEqual(0);
  expect(kiri, `${nama} starts at the left edge`).toBeLessThan(80);
  await page.emulateMedia({ media: 'screen' });
}

test('receipts and monthly reports print without the empty space of the menu', async ({ page }) => {
  test.slow();
  await masukDemo(page);
  const [lunas] = await api(page.request, 'GET', '/api/tagihan?status=lunas');
  const kwitansi = (await api(page.request, 'GET', `/api/tagihan/${lunas.id}`)).pembayaran[0].id;
  await page.goto(`/uang/kuitansi/${kwitansi}`);
  await expect(page.getByRole('article').first()).toBeVisible();
  await selebarKertas(page, 'receipt');
  // The last day of last month.
  const lalu = hariIni(-Number(hariIni().slice(8))).slice(0, 7);
  const laporan = (await api(page.request, 'GET', `/api/laporan?periode=${lalu}`)).find((l: any) => l.status === 'disetujui');
  await page.goto(`/laporan/${laporan.id}`);
  await expect(page.getByRole('article').first()).toBeVisible();
  await selebarKertas(page, 'monthly report');
});

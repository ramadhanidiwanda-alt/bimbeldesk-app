import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { api, daftarAkun, hariIni, konfirmasi, siapkanMurid } from './bantu.js';

/** A fresh context without cookies, like a parent opening the link on their phone. */
async function bukaSebagaiWali(browser: Browser, baseURL: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
  return { ctx, page: await ctx.newPage() };
}

/** The /w/<token> path from the portal link (the public URL base may differ from the test server). */
async function jalurPortal(owner: Page, waliId: string): Promise<string> {
  const w = await api<{ tautanPortal: string }>(owner.request, 'GET', `/api/wali/${waliId}`);
  const jalur = new URL(w.tautanPortal).pathname;
  expect(jalur).toMatch(/^\/w\/[\w-]+$/);
  return jalur;
}

test.describe('Parent portal', () => {
  test('greeting, package card, and open invoices show without a session', async ({ page, browser, baseURL }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const jalur = await jalurPortal(page, m.waliId);
    const { ctx, page: wali } = await bukaSebagaiWali(browser, baseURL!);
    try {
      await wali.goto(jalur);
      await expect(wali.getByText(`Halo, ${m.namaWali}`)).toBeVisible();
      const kartu = wali.getByRole('article', { name: m.namaMurid });
      await expect(kartu).toBeVisible();
      await expect(kartu.getByText(/^Sisa\s*8\s*dari\s*8 pertemuan/)).toBeVisible();
      await expect(wali.getByRole('heading', { name: 'Tagihan' })).toBeVisible();
      await expect(wali.getByText('Rp480.000').first()).toBeVisible();
      await expect(wali.getByText('Belum bayar').first()).toBeVisible();
    } finally { await ctx.close(); }
  });

  test('request renewal: confirmation, message sent, and the owner gets a notification', async ({ page, browser, baseURL }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const jalur = await jalurPortal(page, m.waliId);
    const { ctx, page: wali } = await bukaSebagaiWali(browser, baseURL!);
    try {
      await wali.goto(jalur);
      await wali.getByRole('button', { name: 'Minta perpanjang' }).click();
      await konfirmasi(wali, 'Ya, minta perpanjang');
      await expect(wali.getByText('Permintaan perpanjang sudah dikirim.')).toBeVisible();
      await expect(wali.getByRole('button', { name: 'Minta perpanjang' })).toHaveCount(0);
    } finally { await ctx.close(); }

    await expect.poll(async () => (await api<{ jenis: string }[]>(page.request, 'GET', '/api/notifikasi')).map(n => n.jenis)).toContain('minta_perpanjang');
    await page.goto(`/murid/${m.muridId}`);
    await expect(page.getByText('The parent asked for a renewal.')).toBeVisible();
  });

  test('portal receipt has no phone number and Share does not leak the token', async ({ page, browser, baseURL }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const [t] = await api<{ id: string }[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    const bayar = await api<{ id: string; nomor: string }>(page.request, 'POST', `/api/tagihan/${t!.id}/bayar`, { jumlah: 480000, metode: 'tunai', dibayarPada: hariIni() });
    const jalur = await jalurPortal(page, m.waliId);
    const token = jalur.split('/').pop()!;

    const { ctx, page: wali } = await bukaSebagaiWali(browser, baseURL!);
    try {
      await wali.addInitScript(() => {
        (window as any).__salin = [];
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as any).__salin.push(t); } }, configurable: true });
      });
      await wali.goto(jalur);
      await wali.getByRole('link', { name: new RegExp(bayar.nomor) }).click();
      await expect(wali).toHaveURL(new RegExp(`${jalur}/kuitansi/${bayar.id}$`));
      await expect(wali.getByRole('article', { name: `Kuitansi ${bayar.nomor}` })).toBeVisible();
      await expect(wali.getByText('Lunas', { exact: true })).toBeVisible();
      const teks = await wali.locator('body').innerText();
      expect(teks).not.toMatch(/08\d{8,}/);
      expect(teks).not.toMatch(/\+?62\d{8,}/);

      await wali.getByRole('button', { name: 'Bagikan' }).click();
      await expect(wali.getByRole('button', { name: 'Tautan disalin' })).toBeVisible();
      const disalin: string[] = await wali.evaluate(() => (window as any).__salin);
      expect(disalin).toHaveLength(1);
      expect(disalin[0]).toContain(bayar.nomor);
      expect(disalin[0]).not.toContain(token);
      expect(disalin[0]).not.toContain('/w/');
    } finally { await ctx.close(); }
  });

  test('the language button on the portal switches to English and persists after a reload', async ({ page, browser, baseURL }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const jalur = await jalurPortal(page, m.waliId);
    const { ctx, page: wali } = await bukaSebagaiWali(browser, baseURL!);
    try {
      await wali.goto(jalur);
      await expect(wali.getByRole('heading', { name: 'Tagihan' })).toBeVisible();
      await wali.getByRole('group', { name: 'Bahasa' }).getByRole('button', { name: 'English' }).click();
      await expect(wali.getByRole('heading', { name: 'Invoices' })).toBeVisible();
      await expect(wali.getByText(`Hello, ${m.namaWali}`)).toBeVisible();
      await expect(wali.getByText('Unpaid').first()).toBeVisible();
      await wali.reload();
      await expect(wali.getByRole('heading', { name: 'Invoices' })).toBeVisible();
      await expect(wali.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
      await wali.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'Bahasa Indonesia' }).click();
      await expect(wali.getByRole('heading', { name: 'Tagihan' })).toBeVisible();
    } finally { await ctx.close(); }
  });

  test('an unknown token shows "Tautan ini sudah tidak berlaku"', async ({ browser, baseURL }) => {
    const { ctx, page } = await bukaSebagaiWali(browser, baseURL!);
    try {
      await page.goto('/w/token-yang-tidak-pernah-ada-0123456789');
      await expect(page.getByRole('heading', { name: 'Tautan ini sudah tidak berlaku' })).toBeVisible();
    } finally { await ctx.close(); }
  });
});

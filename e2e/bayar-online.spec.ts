import { expect, test } from '@playwright/test';
import { periksa } from './axe.js';
import { api, daftarAkun, konfirmasi, siapkanMurid, toast } from './bantu.js';
import { mulaiBayar, rupiah, tagihanDemo } from './bayar-online.js';

test.describe('Online payment', () => {
  test('owner tries sandbox, goes to production, switches off and removes the keys', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const wali = await api<{ tautanPortal: string }>(page.request, 'GET', `/api/wali/${m.waliId}`);
    const portal = new URL(wali.tautanPortal).pathname;
    const tombolWali = page.getByRole('button', { name: /^Bayar online, Rp480\.000$/ });
    await page.goto(portal);
    await expect(page.getByText(m.namaMurid).first()).toBeVisible();
    await expect(tombolWali).toHaveCount(0);

    await page.goto('/pengaturan?bagian=bayar');
    // First with sandbox keys: parents see nothing yet, and the owner tries the whole way.
    await page.getByLabel('Server key', { exact: true }).fill('SB-Mid-server-palsuUntukE2E7788');
    await page.getByLabel('Client key').fill('SB-Mid-client-palsuUntukE2E9911');
    await periksa(page, 'settings, key form');
    await page.getByRole('button', { name: 'Test and save' }).click();
    await toast(page, 'Keys saved');
    await expect(page.getByText('ends in 7788')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Parents can pay online' })).toHaveCount(0);
    await page.route('https://app.sandbox.midtrans.com/**', r => r.fulfill({ contentType: 'text/html', body: '<h1>Halaman uji</h1>' }));
    await page.getByRole('button', { name: 'Try a test payment' }).click();
    await expect(page.getByRole('heading', { name: 'Halaman uji' })).toBeVisible();
    await page.goto('/pengaturan?bagian=bayar');
    await expect(page.getByText('The test payment was confirmed by Midtrans.')).toBeVisible({ timeout: 20_000 });
    await periksa(page, 'settings, sandbox');
    expect((await api(page.request, 'GET', '/api/pembayaran')).length).toBe(0);
    await page.goto(portal);
    await expect(page.getByText(m.namaMurid).first()).toBeVisible();
    await expect(tombolWali).toHaveCount(0);

    // Then the production keys, with a separate signature key.
    await page.goto('/pengaturan?bagian=bayar');
    await page.getByRole('button', { name: 'Replace keys' }).click();
    await page.getByRole('radio', { name: 'Production (real money)' }).click();
    await page.getByLabel('Server key', { exact: true }).fill('Mid-server-palsuUntukE2E5566');
    await page.getByLabel('Client key').fill('Mid-client-palsuUntukE2E3344');
    await page.getByLabel(/^Signature Secret Key/).fill('tanda-palsuUntukE2E1122');
    await page.getByRole('button', { name: 'Test and save' }).click();
    await toast(page, 'Keys saved');
    await expect(page.getByText('ends in 5566')).toBeVisible();
    await expect(page.getByText('ends in 1122')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('palsuUntukE2E');
    const saklar = page.getByRole('switch', { name: 'Parents can pay online' });
    await expect(saklar).toBeChecked();
    await page.getByRole('button', { name: 'Test connection' }).click();
    await toast(page, 'Midtrans answers with this server key.');
    await page.waitForLoadState('networkidle');
    await periksa(page, 'settings, connected');

    await page.goto(portal);
    await expect(tombolWali).toBeVisible();

    await page.goto('/pengaturan?bagian=bayar');
    await saklar.click();
    await expect(saklar).not.toBeChecked();
    await page.goto(portal);
    await expect(page.getByText(m.namaMurid).first()).toBeVisible();
    await expect(tombolWali).toHaveCount(0);

    await page.goto('/pengaturan?bagian=bayar');
    await page.getByRole('button', { name: 'Remove keys' }).click();
    await konfirmasi(page, 'Remove keys');
    await expect(page.getByLabel('Server key', { exact: true })).toBeVisible();
  });

  test('parent pays in the demo and the institution sees an online payment', async ({ page }) => {
    const t = await tagihanDemo(page);
    await mulaiBayar(page, t);
    await periksa(page, 'simulated payment page');
    await page.getByRole('button', { name: /^(Pura-pura bayar|Pretend to pay)$/ }).click();
    await expect(page.getByRole('heading', { name: /^(Pembayaran dikonfirmasi|Payment confirmed)$/ })).toBeVisible();
    await periksa(page, 'return page');
    await page.getByRole('link', { name: /^(Kembali ke halaman wali|Back to the parent page)$/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`${t.tautan}$`));

    const d = await api(page.request, 'GET', `/api/tagihan/${t.id}`);
    expect(d.status).toBe('lunas');
    expect(d.pembayaran[0]).toMatchObject({ metode: 'online', jumlah: t.sisa });
    await page.goto(`/uang/kuitansi/${d.pembayaran[0].id}`);
    await expect(page.getByText(/^Online \(.+\)$/)).toBeVisible();
    // Confirmed by the gateway: it cannot be cancelled like a mistyped manual payment.
    await api(page.request, 'POST', `/api/pembayaran/${d.pembayaran[0].id}/batal`, { alasan: 'salah catat' }, [409]);
    expect((await api(page.request, 'GET', `/api/tagihan/${t.id}`)).status).toBe('lunas');
  });

  test('a failed payment says so and can be tried again', async ({ page }) => {
    const t = await tagihanDemo(page);
    await mulaiBayar(page, t);
    await page.getByRole('button', { name: /^(Pura-pura gagal|Pretend it fails)$/ }).click();
    await expect(page.getByRole('heading', { name: /^(Pembayaran tidak berhasil|Payment did not go through)$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Lanjutkan pembayaran|Continue to payment)$/ })).toBeVisible();
    await mulaiBayar(page, t);
    await page.getByRole('button', { name: /^(Pura-pura bayar|Pretend to pay)$/ }).click();
    await expect(page.getByRole('heading', { name: /^(Pembayaran dikonfirmasi|Payment confirmed)$/ })).toBeVisible();
  });

  test('money that arrives after a manual payment goes to the review list', async ({ page }) => {
    const t = await tagihanDemo(page);
    await mulaiBayar(page, t);
    const simulasi = page.url();
    await page.goto(`/uang/tagihan/${t.id}`);
    await expect(page.getByText(/The parent has started an online payment/)).toBeVisible();
    await api(page.request, 'POST', `/api/tagihan/${t.id}/bayar`, { jumlah: t.sisa, metode: 'tunai' });
    await page.goto(simulasi);
    await page.getByRole('button', { name: /^(Pura-pura bayar|Pretend to pay)$/ }).click();
    await expect(page.getByRole('heading', { name: /^(Uang diterima, sedang dicocokkan|Money received, being matched)$/ })).toBeVisible();

    await page.goto('/uang?tab=tinjau');
    await expect(page.getByRole('heading', { name: 'The invoice was already paid' })).toBeVisible();
    await expect(page.getByText(rupiah(t.sisa)).first()).toBeVisible();
    await expect(page.getByText('Midtrans order number')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await periksa(page, 'needs review');
    await page.getByRole('button', { name: 'Mark as handled' }).click();
    const dialog = page.getByRole('dialog', { name: 'Mark as handled' });
    await dialog.getByLabel('Note (optional)').fill('Refunded by transfer');
    await dialog.getByRole('button', { name: 'Mark as handled' }).click();
    await expect(page.getByText('Nothing to review')).toBeVisible();
    await expect(page.getByText('Refunded by transfer')).toBeVisible();
    // The old status page no longer tells the parent to wait or not to pay.
    await page.goto(simulasi.replace(/\/simulasi$/, ''));
    await expect(page.getByRole('heading', { name: /^(Lembaga sudah memeriksa pembayaran ini|The institution has looked at this payment)$/ })).toBeVisible();
    await periksa(page, 'return page, handled');
  });
});

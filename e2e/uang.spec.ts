import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { api, daftarAkun, hariIni, konfirmasi, siapkanMurid, toast, unik } from './bantu.js';

/** Connects this institute's fake WhatsApp and waits until the status is 'terhubung'. */
async function sambungWa(page: Page) {
  await api(page.request, 'POST', '/api/wa-sambung', {});
  await expect.poll(async () => (await api(page.request, 'GET', '/api/wa')).status).toBe('terhubung');
}

/** Extra invoice via the API for a given student. */
const buatTagihanApi = (page: Page, muridId: string, deskripsi: string, jumlah: number) =>
  api<{ id: string; nomor: string }>(page.request, 'POST', '/api/tagihan', { muridId, jenis: 'lain', deskripsi, jumlah, jatuhTempo: hariIni(3) });

test.describe('Money: invoices, payments, receipts', () => {
  test('create invoice: formatted amount, percentage discount, live summary, then the detail page', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto('/uang/baru');

    await page.getByRole('combobox', { name: 'Student' }).click();
    await page.getByPlaceholder('Search student or parent').fill(m.namaMurid);
    await page.getByRole('option', { name: new RegExp(m.namaMurid) }).click();
    await expect(page.getByText(`Invoice for parent: ${m.namaWali}`)).toBeVisible();

    await page.getByRole('radio', { name: 'Books', exact: true }).click();
    await page.getByLabel('Description').fill('Buku paket matematika');

    const jumlah = page.getByLabel('Amount', { exact: true });
    await jumlah.fill('150000');
    await expect(jumlah).toHaveValue('150.000');

    await page.getByRole('radio', { name: 'Percent', exact: true }).click();
    await page.getByLabel('Discount (percent)').fill('15');
    const ringkasan = page.getByRole('complementary');
    await expect(ringkasan.getByText('Rp127.500').first()).toBeVisible();
    await expect(ringkasan.getByText('-Rp22.500')).toBeVisible();

    await page.getByRole('button', { name: 'Due date' }).or(page.getByLabel('Due date')).first().click();
    await page.getByRole('button', { name: 'Today', exact: true }).click();

    await ringkasan.getByRole('button', { name: 'Create invoice' }).click();
    await konfirmasi(page, 'Create invoice');

    await expect(page).toHaveURL(/\/uang\/tagihan\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { name: /^Invoice INV-/ })).toBeVisible();
    const detail = page.getByRole('article', { name: 'Invoice details' });
    await expect(detail.getByText('Rp127.500').first()).toBeVisible();
    await expect(detail.getByText('Rp150.000')).toBeVisible();
    await expect(detail.getByText('Unpaid', { exact: true })).toBeVisible();
  });

  test('an empty amount or Rp0 cannot be submitted', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto('/uang/baru');
    await page.getByRole('combobox', { name: 'Student' }).click();
    await page.getByRole('option', { name: new RegExp(m.namaMurid) }).click();
    await page.getByLabel('Description').fill('Uji tanpa jumlah');

    const ringkasan = page.getByRole('complementary');
    await ringkasan.getByRole('button', { name: 'Create invoice' }).click();
    await expect(page.getByText('Enter the invoice amount.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await page.getByLabel('Amount', { exact: true }).fill('0');
    await ringkasan.getByRole('button', { name: 'Create invoice' }).click();
    await expect(page.getByText('Enter the invoice amount.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/uang\/baru$/);
  });

  test('record a partial payment then the final payment, receipt stamped LUNAS', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page, { harga: 480000 });
    const daftar = await api<{ id: string }[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    expect(daftar).toHaveLength(1);
    await page.goto(`/uang/tagihan/${daftar[0]!.id}`);
    const detail = page.getByRole('article', { name: 'Invoice details' });
    await expect(detail.getByText('Rp480.000').first()).toBeVisible();

    // Partial: Rp200.000 by transfer.
    await page.getByRole('button', { name: 'Record payment' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Record payment' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Amount received').fill('200000');
    await expect(dialog.getByLabel('Amount received')).toHaveValue('200.000');
    await dialog.getByRole('radio', { name: 'Transfer', exact: true }).click();
    await dialog.getByRole('button', { name: 'Record payment' }).click();
    await konfirmasi(page, 'Yes, received');
    await toast(page, /Payment Rp200\.000 recorded, receipt KW-/);

    await expect(detail.getByText('Partly paid', { exact: true })).toBeVisible();
    await expect(detail.getByText('Balance', { exact: true })).toBeVisible();
    await expect(detail.getByText('Rp280.000').first()).toBeVisible();

    // Final payment: the amount is prefilled with the balance.
    await page.getByRole('button', { name: 'Record payment' }).first().click();
    const dialog2 = page.getByRole('dialog', { name: 'Record payment' });
    await expect(dialog2.getByLabel('Amount received')).toHaveValue('280.000');
    await dialog2.getByRole('button', { name: 'Record payment' }).click();
    await konfirmasi(page, 'Yes, received');
    await expect(detail.getByText('Paid', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record payment' })).toHaveCount(0);

    // Receipts from the payment list: the first (partial) is not stamped paid, the last one is.
    // The receipt paper defaults to the parent language (Indonesian), so the stamp reads "Lunas".
    const tautan = page.locator('a[href^="/uang/kuitansi/"]');
    await expect(tautan).toHaveCount(4); // payment list + activity history
    const hrefAwal = await tautan.first().getAttribute('href');
    const hrefAkhir = await tautan.last().getAttribute('href');
    expect(hrefAkhir).not.toBe(hrefAwal);
    await tautan.last().click();
    await expect(page).toHaveURL(/\/uang\/kuitansi\//);
    await expect(page.getByRole('heading', { name: /^Kuitansi KW-/ })).toBeVisible();
    await expect(page.locator('article').getByText('Lunas', { exact: true })).toBeVisible();
    await expect(page.locator('article').getByText('Rp480.000').first()).toBeVisible();
    await page.goto(hrefAwal!);
    await expect(page.getByRole('heading', { name: /^Kuitansi KW-/ })).toBeVisible();
    await expect(page.locator('article').getByText('Lunas', { exact: true })).toHaveCount(0);
    expect(m.namaMurid).toBeTruthy();
  });

  test('cancel a payment on the receipt: reason of at least 3 letters, then the invoice is no longer paid', async ({ page }) => {
    await daftarAkun(page);
    await siapkanMurid(page, { harga: 300000 });
    const [t] = await api<{ id: string }[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    const bayar = await api<{ id: string; nomor: string }>(page.request, 'POST', `/api/tagihan/${t!.id}/bayar`, { jumlah: 300000, metode: 'tunai', dibayarPada: hariIni() });
    await page.goto(`/uang/kuitansi/${bayar.id}`);
    await expect(page.getByRole('heading', { name: `Kuitansi ${bayar.nomor}` })).toBeVisible();
    await expect(page.locator('article').getByText('Lunas', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Cancel payment' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel payment' });
    await dialog.getByLabel('Reason for cancelling').fill('ab');
    await dialog.getByRole('button', { name: 'Cancel payment' }).click();
    await expect(dialog.getByText('Enter a reason, at least 3 characters.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await dialog.getByLabel('Reason for cancelling').fill('Salah catat');
    await dialog.getByRole('button', { name: 'Cancel payment' }).click();
    await konfirmasi(page, 'Yes, cancel');
    await toast(page, 'Payment cancelled');
    await expect(page.locator('article').getByText('Dibatalkan', { exact: true })).toBeVisible();
    await expect(page.locator('article').getByText('Lunas', { exact: true })).toHaveCount(0);

    await expect.poll(async () => (await api(page.request, 'GET', `/api/tagihan/${t!.id}`)).status).toBe('belum_bayar');
    await page.goto(`/uang/tagihan/${t!.id}`);
    await expect(page.getByRole('article', { name: 'Invoice details' }).getByText('Unpaid', { exact: true })).toBeVisible();
    await expect(page.getByText('Reason: Salah catat')).toBeVisible();
  });

  test('bulk WhatsApp reminder: queued once, the second time on the same day is skipped', async ({ page }) => {
    await daftarAkun(page);
    await siapkanMurid(page);
    await sambungWa(page);
    await page.goto('/uang');

    const pilih = page.getByRole('checkbox', { name: 'Select row' }).first();
    await pilih.check();
    await page.getByRole('button', { name: /^Remind via WA \(1\)/ }).click();
    await konfirmasi(page, /Send 1 reminder/);
    await toast(page, '1 reminder queued on WhatsApp.');

    await page.getByRole('checkbox', { name: 'Select row' }).first().check();
    await page.getByRole('button', { name: /^Remind via WA \(1\)/ }).click();
    await konfirmasi(page, /Send 1 reminder/);
    await toast(page, /No reminders were sent\. Skipped: 1 already reminded today/);
  });

  test('money in: payment list and CSV export are safe from formula injection', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    const t = await buatTagihanApi(page, m.muridId, `=HYPERLINK("x")${unik()}`, 100000);
    const bayar = await api<{ id: string; nomor: string }>(page.request, 'POST', `/api/tagihan/${t.id}/bayar`, { jumlah: 100000, metode: 'transfer', dibayarPada: hariIni() });

    await page.goto('/uang?tab=masuk');
    await expect(page.getByRole('link', { name: bayar.nomor })).toBeVisible();
    await expect(page.getByText('1 payment recorded')).toBeVisible();

    const unduh = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export CSV/ }).click();
    const berkas = await unduh;
    expect(berkas.suggestedFilename()).toMatch(/^uang-masuk-.*\.csv$/);
    const isi = await readFile((await berkas.path())!, 'utf8');
    expect(isi).toContain(bayar.nomor);
    expect(isi).toContain('Transfer');
    // A cell starting with "=" must be prefixed with a quote; no raw cell may start with "=".
    expect(isi).toContain(`'=HYPERLINK`);
    for (const baris of isi.split('\r\n')) for (const sel of baris.split(',')) expect(sel.replace(/^"/, '')).not.toMatch(/^=/);
  });
  test('receipt language toggle: paper defaults to Indonesian, can be switched to English for printing', async ({ page }) => {
    await daftarAkun(page);
    await siapkanMurid(page, { harga: 250000 });
    const [t] = await api<{ id: string }[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    const bayar = await api<{ id: string; nomor: string }>(page.request, 'POST', `/api/tagihan/${t!.id}/bayar`, { jumlah: 250000, metode: 'tunai', dibayarPada: hariIni() });
    await page.goto(`/uang/kuitansi/${bayar.id}`);
    const kertas = page.locator('article');
    await expect(page.getByRole('heading', { name: `Kuitansi ${bayar.nomor}` })).toBeVisible();
    await expect(kertas.getByText('Lunas', { exact: true })).toBeVisible();
    await expect(kertas.getByText('Jumlah diterima')).toBeVisible();
    // The toolbar around the receipt stays in the app language.
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();

    await page.getByRole('radio', { name: 'English', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Receipt ${bayar.nomor}` })).toBeVisible();
    await expect(kertas.getByText('Paid', { exact: true })).toBeVisible();
    await expect(kertas.getByText('Amount received')).toBeVisible();
    await expect(kertas.getByText('Cash')).toBeVisible();

    await page.getByRole('radio', { name: 'Bahasa Indonesia', exact: true }).click();
    await expect(kertas.getByText('Tunai')).toBeVisible();
  });
});

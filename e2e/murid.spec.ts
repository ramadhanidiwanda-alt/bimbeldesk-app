import { expect, test, type Page } from '@playwright/test';
import { api, daftarAkun, nomorWali, siapkanMurid, toast, konfirmasi, unik } from './bantu.js';

const detail = (page: Page, id: string) => api(page.request, 'GET', `/api/murid/${id}`);

test.describe('Students', () => {
  test('add a student via the form with a first package', async ({ page }) => {
    await daftarAkun(page);
    const u = unik();
    const namaProgram = `Package ${u}`;
    await api(page.request, 'POST', '/api/program', { tipe: 'paket', nama: namaProgram, jumlahPertemuan: 8, masaBerlakuHari: 60, harga: 480000 });
    const nama = `Murid Baru ${u}`;

    await page.goto('/murid/baru');
    await page.getByLabel('Student name').fill(nama);
    await page.getByRole('combobox', { name: 'Grade' }).click();
    await page.getByRole('option', { name: 'Grade 4' }).click();
    await page.getByLabel('Parent name', { exact: true }).fill(`Wali ${u}`);
    await page.getByLabel('WhatsApp number').fill(nomorWali());
    await page.getByRole('combobox', { name: 'Package' }).click();
    await page.getByRole('option', { name: new RegExp(namaProgram) }).click();
    await page.getByRole('button', { name: 'Save student' }).click();

    await expect(page).toHaveURL(/\/murid\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1, name: nama })).toBeVisible();
    const kartu = page.getByRole('article', { name: namaProgram });
    await expect(kartu).toBeVisible();
    await expect(kartu).toContainText(/8\s*of 8 sessions left/);
  });

  test('an invalid WhatsApp number shows an error and does not save', async ({ page }) => {
    await daftarAkun(page);
    const u = unik();
    const nama = `Murid Salah ${u}`;
    await page.goto('/murid/baru');
    await page.getByLabel('Student name').fill(nama);
    await page.getByLabel('Parent name', { exact: true }).fill(`Wali ${u}`);
    await page.getByLabel('WhatsApp number').fill('12345678901');
    await expect(page.getByText(/Indonesian mobile numbers start with 08/)).toBeVisible();
    await page.getByRole('button', { name: 'Save student' }).click();
    await expect(page.getByText(/Invalid WhatsApp number|Indonesian mobile numbers start with 08/).first()).toBeVisible();
    await expect(page).toHaveURL(/\/murid\/baru$/);
    const daftar = await api<{ nama: string }[]>(page.request, 'GET', '/api/murid');
    expect(daftar.some(m => m.nama === nama)).toBe(false);
  });

  test('renewing a package via the confirmation creates a new invoice', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page);
    const sebelum = await api<unknown[]>(page.request, 'GET', `/api/tagihan?muridId=${d.muridId}`);
    await page.goto(`/murid/${d.muridId}`);
    await page.getByRole('button', { name: 'Renew' }).first().click();
    await konfirmasi(page, 'Yes, renew');
    await toast(page, 'Package renewed');
    await expect.poll(async () => (await api<unknown[]>(page.request, 'GET', `/api/tagihan?muridId=${d.muridId}`)).length).toBe(sebelum.length + 1);
  });

  test('quota correction via the menu: the balance increases and the page stays usable after the dialog closes', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page);
    await page.goto(`/murid/${d.muridId}`);
    await page.getByRole('button', { name: 'More package actions' }).click();
    await page.getByRole('menuitem', { name: 'Quota correction' }).click();
    const dialog = page.getByRole('dialog', { name: 'Quota correction' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Add or remove sessions').fill('2');
    await dialog.getByLabel('Reason').fill('Extra sessions from the institution');
    await dialog.getByRole('button', { name: 'Save correction' }).click();
    await toast(page, 'Quota corrected');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await detail(page, d.muridId)).paket[0].sisa).toBe(10);
    await expect(page.getByRole('article').first()).toContainText(/10\s*of 8 sessions left/);

    // The page is not locked (the dialog's pointer-events/aria-hidden have been released).
    await page.getByRole('tab', { name: 'Parent' }).click();
    await expect(page.getByRole('tab', { name: 'Parent' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Parent page link')).toBeVisible();
  });

  test('student list: search filters, the "Hampir habis" tab uses packages with <= 2 remaining', async ({ page }) => {
    await daftarAkun(page);
    const a = await siapkanMurid(page);
    const b = await siapkanMurid(page);
    await api(page.request, 'POST', `/api/paket/${b.paketId}/koreksi`, { delta: -6, alasan: 'Uji paket hampir habis' });

    await page.goto('/murid');
    await expect(page.getByText(a.namaMurid)).toBeVisible();
    await expect(page.getByText(b.namaMurid)).toBeVisible();

    await page.getByRole('searchbox', { name: 'Search student or parent name' }).fill(a.namaMurid);
    await expect(page.getByText(a.namaMurid)).toBeVisible();
    await expect(page.getByText(b.namaMurid)).toBeHidden();
    await page.getByRole('searchbox', { name: 'Search student or parent name' }).fill('');

    await page.getByRole('tab', { name: /^Running low/ }).click();
    await expect(page.getByText(b.namaMurid)).toBeVisible();
    await expect(page.getByText(a.namaMurid)).toBeHidden();
    await page.getByRole('tab', { name: /^All/ }).click();
    await expect(page.getByText(a.namaMurid)).toBeVisible();
  });

  test('the Parent tab shows the /w/ link and the Copy link button', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await daftarAkun(page);
    const d = await siapkanMurid(page);
    await page.goto(`/murid/${d.muridId}`);
    await page.getByRole('tab', { name: 'Parent' }).click();
    const tautan = page.locator('p').filter({ hasText: '/w/' }).first();
    await expect(tautan).toBeVisible();
    const teks = (await tautan.textContent())!.trim();
    await page.getByRole('button', { name: 'Copy link' }).click();
    await toast(page, 'Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(teks);
  });
});

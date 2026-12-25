import { expect, test } from '@playwright/test';
import { api, daftarAkun, siapkanMurid } from './bantu.js';

test.describe('Navigation and shortcuts', () => {
  test('Ctrl+K searches for a student and Enter opens the details', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto('/tugas');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Search and commands' });
    await expect(dialog).toBeVisible();
    await dialog.getByPlaceholder(/Search students/).fill(m.namaMurid);
    const item = dialog.getByRole('option', { name: new RegExp(m.namaMurid) });
    await expect(item).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/murid/${m.muridId}$`));
  });

  test('"?" opens the keyboard shortcuts dialog', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/tugas');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the "m" key does not navigate while a confirmation dialog is open', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto(`/uang/tagihan/${(await api<any[]>(page.request, 'GET', '/api/tagihan?status=terbuka'))[0].id}`);
    await page.getByRole('button', { name: /(Remind|Ingatkan).*WhatsApp/ }).first().click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    const url = page.url();
    await page.keyboard.press('m');
    await page.keyboard.press('u');
    await page.keyboard.press('n');
    await expect(dialog).toBeVisible();
    expect(page.url()).toBe(url);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(m.muridId).toBeTruthy();
  });

  test('the "m" shortcut outside a dialog opens the student list', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/tugas');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('m');
    await expect(page).toHaveURL(/\/murid$/);
  });

  test('the notification bell opens a popover', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/tugas');
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByText('Notifications', { exact: true })).toBeVisible();
    await expect(page.getByText(/Nothing needs attention|min ago|h ago|just now|days ago|yesterday/).first()).toBeVisible();
  });

  test('breadcrumb on /uang/baru: Money > Create invoice', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/uang/baru');
    const remah = page.getByRole('navigation', { name: 'breadcrumb' });
    await expect(remah.getByRole('link', { name: 'Money' })).toBeVisible();
    await expect(remah.getByText('Create invoice')).toBeVisible();
    await expect(remah.getByRole('listitem').filter({ hasText: /\S/ })).toHaveText(['Money', 'Create invoice']);
  });

  test('all main pages open from the sidebar without errors', async ({ page }) => {
    await daftarAkun(page, 'bimbel');
    await page.goto('/tugas');
    const halaman: [string, string, RegExp][] = [
      ['Home', '/tugas', /Good|Hello|Hi\b|Welcome|Home/i],
      ['Schedule', '/jadwal', /^Schedule/],
      ['Students', '/murid', /^Students/],
      ['Money', '/uang', /^Money/],
      ['Packages', '/program', /Package/],
      ['Finance', '/keuangan', /^Finance/],
      ['Reports', '/laporan', /^(Monthly )?Reports/i],
      ['Tutor fees', '/honor', /^Tutor fees/],
      ['WhatsApp', '/whatsapp', /WhatsApp/],
      ['Settings', '/pengaturan', /^Settings/],
    ];
    const sisi = page.locator('[data-sidebar="content"]').first();
    for (const [nama, url, judul] of halaman) {
      await sisi.getByRole('link', { name: nama, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${url}$`));
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(judul);
      await expect(page.getByText("This page couldn't be opened")).toHaveCount(0);
    }
  });

  test('the owner adds a branch, works in it, and switches back', async ({ page }) => {
    const akun = await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto('/tugas');
    const kepala = page.getByRole('button', { name: /Switch branch/ });
    await kepala.click();
    await page.getByRole('menuitem', { name: 'Add branch' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a branch' });
    await dialog.getByLabel('Branch name').fill('Cabang Uji Timur');
    await dialog.getByRole('button', { name: 'Create and open' }).click();
    await expect(page.getByRole('button', { name: /^Cabang Uji Timur\. Switch branch/ })).toBeVisible();
    // The new branch has its own, empty data.
    await page.goto('/murid');
    await expect(page.getByText(m.namaMurid)).toHaveCount(0);
    await page.getByRole('button', { name: /Switch branch/ }).click();
    await page.getByRole('menuitem', { name: new RegExp(akun.namaLembaga) }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^${akun.namaLembaga}\\. Switch branch`) })).toBeVisible();
    await page.goto('/murid');
    await expect(page.getByText(m.namaMurid).first()).toBeVisible();
  });
});

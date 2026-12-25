import { expect, test } from '@playwright/test';
import { api, daftarAkun, unik } from './bantu.js';

test.describe('Sign-in links via WhatsApp', () => {
  test('invitation: the owner adds a tutor, the link is used in another browser, then it is no longer valid', async ({ page, browser }) => {
    await daftarAkun(page);
    // Fake WhatsApp connected, so the invitation status is "diantrekan".
    await api(page.request, 'POST', '/api/wa-sambung', {});
    const u = unik();
    const email = `undangan-${u}@contoh.test`;
    const nama = `Tutor Undangan ${u}`;
    await page.goto('/pengaturan?bagian=tim');
    await page.getByRole('button', { name: 'Add member' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add member' });
    await dialog.getByLabel('Name', { exact: true }).fill(nama);
    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('WhatsApp number').fill(`0813${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`);
    // The default choice is an invitation via WhatsApp: there is no password field.
    await expect(dialog.getByRole('radio', { name: /Send an invitation via WhatsApp/ })).toBeChecked();
    await expect(dialog.getByLabel('Initial password')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Add and send invitation' }).click();

    const tautanDialog = page.getByRole('dialog', { name: `Sign-in link for ${nama}` });
    await expect(tautanDialog).toBeVisible();
    const tautan = await tautanDialog.getByLabel('Link').inputValue();
    expect(tautan).toContain('/atur-sandi/');
    await expect(tautanDialog.getByRole('button', { name: 'Copy link' })).toBeVisible();
    await expect(tautanDialog.getByRole('button', { name: 'Send manually via WhatsApp' })).toBeVisible();
    await tautanDialog.getByRole('button', { name: 'Done' }).click();

    // Another browser (without the owner's cookie) opens the link.
    const ctx = await browser.newContext();
    const tamu = await ctx.newPage();
    try {
      await tamu.goto(tautan);
      await expect(tamu.getByRole('heading', { name: `Hello ${nama}` })).toBeVisible();
      await expect(tamu.getByText(/invited you to use BimbelDesk/)).toBeVisible();
      await tamu.getByLabel('New password', { exact: true }).fill('sandi-pertama-aman');
      await tamu.getByLabel('Repeat password').fill('sandi-lain-sekali');
      await tamu.getByRole('button', { name: 'Save and sign in' }).click();
      await expect(tamu.getByText('Passwords do not match.')).toBeVisible();
      await tamu.getByLabel('Repeat password').fill('sandi-pertama-aman');
      await tamu.getByRole('button', { name: 'Save and sign in' }).click();
      await expect(tamu).toHaveURL(/\/tugas$/);
      await expect(tamu.locator('[data-sidebar="sidebar"]').first().getByRole('link', { name: 'My fees' })).toBeVisible();

      // The same link cannot be used twice.
      const lagi = await browser.newContext();
      const p2 = await lagi.newPage();
      await p2.goto(tautan);
      await expect(p2.getByText('This link is no longer valid')).toBeVisible();
      await expect(p2.getByRole('link', { name: 'Go to sign in' })).toBeVisible();
      await lagi.close();
    } finally { await ctx.close(); }
  });

  test('send a sign-in link to a member who already has a password via the Team menu', async ({ page }) => {
    await daftarAkun(page);
    await api(page.request, 'POST', '/api/wa-sambung', {});
    const u = unik();
    const nama = `Admin Lama ${u}`;
    await api(page.request, 'POST', '/api/tim', { nama, email: `lama-${u}@contoh.test`, sandi: 'sandi-awal-1234', peran: 'admin', nomorWa: '081355500000' });
    await page.goto('/pengaturan?bagian=tim');
    await page.getByRole('button', { name: `Send sign-in link to ${nama}` }).first().click();
    const konfirmasi = page.getByRole('alertdialog', { name: 'Send a sign-in link?' });
    await expect(konfirmasi).toContainText('link on WhatsApp');
    await konfirmasi.getByRole('button', { name: 'Send link' }).click();
    const dialog = page.getByRole('dialog', { name: `Sign-in link for ${nama}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Link')).toHaveValue(/\/atur-sandi\//);
    await expect(dialog.getByText(/queued on .* WhatsApp/)).toBeVisible();
  });

  test('forgot password shows a neutral message whether or not the account exists', async ({ page }) => {
    await page.goto('/masuk');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/lupa-sandi$/);
    // The URL changes before the lazy page renders; wait for it so the email is not typed into /masuk.
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
    await page.getByLabel('Email').fill(`tidak-ada-${unik()}@contoh.test`);
    await page.getByRole('button', { name: 'Send link' }).click();
    await expect(page.getByText(/If the email is registered and the centre's WhatsApp is connected/)).toBeVisible();
    await expect(page.getByText('Did not get it? Ask the owner to send a link from the Team menu.')).toBeVisible();
  });

  test('change the password from the account menu, then sign in with the new one', async ({ page }) => {
    const akun = await daftarAkun(page);
    await page.goto('/tugas');
    await page.getByRole('button', { name: new RegExp(akun.nama) }).click();
    await page.getByRole('menuitem', { name: 'Change password' }).click();
    const dialog = page.getByRole('dialog', { name: 'Change password' });
    await dialog.getByLabel('Current password', { exact: true }).fill('bukan-sandi-saya');
    await dialog.getByLabel('New password', { exact: true }).fill('sandi-baru-aman-1');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText('Current password is incorrect.')).toBeVisible();
    await dialog.getByLabel('Current password', { exact: true }).fill(akun.sandi);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(dialog).toHaveCount(0);

    await page.getByRole('button', { name: new RegExp(akun.nama) }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/masuk$/);
    await page.getByLabel('Email').fill(akun.email);
    await page.getByLabel('Password', { exact: true }).fill(akun.sandi);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('sandi-baru-aman-1');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/(tugas|mulai)$/);
  });
});

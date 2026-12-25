import { expect, test } from '@playwright/test';
import { daftarAkun, unik } from './bantu.js';

test.describe('Sign in, sign up, demo', () => {
  async function daftarLewat(page: import('@playwright/test').Page) {
    const u = unik();
    await page.goto('/daftar');
    await page.getByLabel('Your name').fill(`Pemilik ${u}`);
    await page.getByLabel('Email').fill(`e2e-${u}@contoh.test`);
    await page.getByLabel('Password', { exact: true }).fill(`sandi-uji-${u}`);
    await page.getByLabel(/Business name/i).fill(`Bimbel Uji ${u}`);
    await page.getByRole('button', { name: /^Sign up/ }).click();
    await expect(page).toHaveURL(/\/kenalan$/);
  }

  test('sign up a new account via the form, skip the onboarding questions, and land on the getting-started guide', async ({ page }) => {
    await daftarLewat(page);
    await expect(page.getByText('Step 1 of 3')).toBeVisible();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page).toHaveURL(/\/mulai$/);
    await expect(page.getByText(/steps?/i).first()).toBeVisible();
    // Skipped, so the guide offers no reminder card and /kenalan sends the owner straight back.
    await page.goto('/kenalan');
    await expect(page).toHaveURL(/\/mulai$/);
  });

  test('sign up and complete the three-step onboarding wizard', async ({ page }) => {
    await daftarLewat(page);
    // Step 1: validation first, then answers.
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Pick at least one level.')).toBeVisible();
    await page.getByRole('button', { name: 'Primary school' }).click();
    await page.getByRole('radio', { name: '10 to 30' }).click();
    await page.getByLabel('City').fill('Yogyakarta');
    await page.getByRole('button', { name: 'Next' }).click();
    // Step 2
    await expect(page.getByText('Step 2 of 3')).toBeVisible();
    await page.getByRole('button', { name: 'WhatsApp groups' }).click();
    await page.getByRole('button', { name: 'Attendance' }).click();
    await page.getByRole('radio', { name: 'Other' }).click();
    await page.getByLabel('Tell us where').fill('Flyer at the school');
    await page.getByRole('button', { name: 'Next' }).click();
    // Step 3: marketing consent is unchecked by default and optional.
    await expect(page.getByText('Step 3 of 3')).toBeVisible();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await page.getByRole('button', { name: 'Finish' }).click();
    await expect(page).toHaveURL(/\/mulai$/);
  });

  test('signing in with a wrong password shows an error, the right password reaches the home page, then sign out', async ({ page, request }) => {
    const u = unik();
    const email = `e2e-${u}@contoh.test`, sandi = `sandi-uji-${u}`;
    const r = await request.post('/api/auth/daftar', { data: { nama: `Pemilik ${u}`, email, sandi, namaLembaga: `Bimbel ${u}`, mode: 'bimbel' } });
    expect(r.ok()).toBeTruthy();

    await page.goto('/masuk');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('sandi-yang-salah-sekali');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    await page.getByLabel('Password', { exact: true }).fill(sandi);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/(tugas|mulai)$/);

    await page.goto('/tugas');
    await page.getByRole('button', { name: new RegExp(`Pemilik ${u}`) }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/masuk$/);
  });

  test('trying the demo without signing up shows the home page with sample data and the demo banner', async ({ page }) => {
    await page.goto('/masuk');
    await page.getByRole('button', { name: 'Try the demo without signing up' }).click();
    await expect(page).toHaveURL(/\/tugas$/);
    await expect(page.getByText('Demo mode.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
    await expect(page.getByText('Money in, 6 months')).toBeVisible();
  });

  test('/demo?bahasa=id from the website starts the demo straight away in Indonesian', async ({ page }) => {
    await page.goto('/demo?bahasa=id');
    await expect(page).toHaveURL(/\/tugas$/);
    await expect(page.getByText('Mode demo.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Beranda' }).first()).toBeVisible();
  });

  test('a session page without signing in redirects to /masuk', async ({ page }) => {
    await page.goto('/uang');
    await expect(page).toHaveURL(/\/masuk$/);
  });

  test('switching language on /masuk changes the display and persists after a reload', async ({ page }) => {
    await page.goto('/masuk');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.getByLabel('Language').selectOption('id');
    await expect(page.getByRole('heading', { name: 'Selamat datang kembali' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Selamat datang kembali' })).toBeVisible();
    await expect(page.getByLabel('Bahasa')).toHaveValue('id');
    await page.getByLabel('Bahasa').selectOption('en');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  });

  test('an unknown route shows the not-found page', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/tidak-ada-halaman-ini');
    await expect(page.getByText('Page not found')).toBeVisible();
  });
});

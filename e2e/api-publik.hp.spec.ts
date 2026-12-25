import { expect, test } from '@playwright/test';
import { daftarAkun } from './bantu.js';
import { buatKunciLewatUi, lebarPas, periksaAxe } from './api-publik.js';

test.describe('API & webhooks on a phone', () => {
  test('a key can be made, and nothing scrolls sideways', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/pengaturan?bagian=api');
    await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible();
    await lebarPas(page);
    const kunci = await buatKunciLewatUi(page, 'Dashboard');
    expect(kunci).toMatch(/^bd_live_[0-9a-f]{48}$/);
    await lebarPas(page);
    await periksaAxe(page);
  });

  test('the documentation fits and its contents list works', async ({ page }) => {
    await page.goto('/docs/api');
    await expect(page.getByText('/students', { exact: true }).first()).toBeVisible();
    await lebarPas(page);
    await page.getByText('On this page').click();
    await page.getByRole('link', { name: 'Webhooks', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Webhooks', exact: true })).toBeInViewport();
    await periksaAxe(page);
  });
});

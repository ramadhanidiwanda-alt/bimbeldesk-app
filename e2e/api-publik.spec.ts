import { expect, test } from '@playwright/test';
import { api, daftarAkun, konfirmasi, masukDemo, siapkanMurid, toast } from './bantu.js';
import { buatKunciLewatUi, lebarPas, periksaAxe } from './api-publik.js';

test.describe('API & webhooks in Settings', () => {
  test('make a key, use it from a server, see it once, revoke it', async ({ page, playwright, baseURL }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page);
    await page.goto('/pengaturan?bagian=api');
    await expect(page.getByText('Never put one in a web page')).toBeVisible();
    const kunci = await buatKunciLewatUi(page, 'Website dashboard');
    await expect(page.getByText(kunci)).toHaveCount(0);
    await expect(page.getByText('Never used')).toBeVisible();
    await periksaAxe(page);

    // A client of its own: no cookie and no Origin header, like a customer's server.
    const server = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${kunci}` } });
    const murid = await server.get('/api/v1/students');
    expect(murid.status()).toBe(200);
    expect((await murid.json()).data.map((s: { name: string }) => s.name)).toEqual([m.namaMurid]);
    expect((await server.post('/api/v1/students', { data: { name: 'X' } })).status()).toBe(403);
    // The same request from the page itself is refused.
    const dariHalaman = await page.evaluate(async k => { const r = await fetch('/api/v1/students', { headers: { Authorization: `Bearer ${k}` } }); return [r.status, (await r.json()).error.code]; }, kunci);
    expect(dariHalaman).toEqual([403, 'browser_not_allowed']);

    await page.reload();
    await expect(page.getByText(/^Last used/)).toBeVisible();
    await page.getByRole('button', { name: 'Revoke Website dashboard' }).click();
    await konfirmasi(page, 'Revoke key');
    await toast(page, 'Key revoked.');
    await expect(page.getByText('No keys yet')).toBeVisible();
    expect((await server.get('/api/v1/students')).status()).toBe(401);
    await server.dispose();
  });

  test('webhooks: add, test, read the log, send again, switch off, delete', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/pengaturan?bagian=api');
    await page.getByRole('button', { name: 'New webhook' }).click();
    const form = page.getByRole('dialog', { name: 'New webhook' });
    await form.getByLabel('Address').fill('https://127.0.0.1/hook');
    await form.getByRole('button', { name: 'Make webhook' }).click();
    await expect(form.getByText('Use a public address that starts with https://')).toBeVisible();
    await form.getByLabel('Address').fill('https://hooks.bimbel-contoh.com/rusak');
    await form.getByRole('checkbox', { name: 'Test' }).waitFor({ state: 'detached' });
    await form.getByRole('checkbox', { name: 'Student added' }).uncheck();
    await periksaAxe(page);
    await form.getByRole('button', { name: 'Make webhook' }).click();
    const rahasia = page.getByRole('dialog', { name: 'Signing secret' });
    await expect(rahasia.getByRole('textbox', { name: 'Signing secret' })).toHaveText(/^whsec_[0-9a-f]{64}$/);
    await rahasia.getByRole('button', { name: 'I have stored it' }).click();

    const baris = page.getByRole('listitem', { name: 'Webhook https://hooks.bimbel-contoh.com/rusak' });
    await expect(baris.getByText('Student added')).toHaveCount(0);
    await baris.getByRole('button', { name: 'Send a test' }).click();
    await toast(page, 'The test failed: Your server answered with an error (500).');
    await baris.getByRole('button', { name: 'Deliveries' }).click();
    const log = page.getByRole('dialog', { name: 'Deliveries' });
    await expect(log.getByText('Failed', { exact: true })).toBeVisible();
    await expect(log.getByText('Answer 500')).toBeVisible();
    await periksaAxe(page);
    await log.getByRole('button', { name: /^Send again: Test/ }).click();
    await expect(log.getByRole('list', { name: 'Deliveries' }).getByRole('listitem')).toHaveCount(2);
    await page.keyboard.press('Escape');

    await baris.getByRole('button', { name: 'Edit' }).click();
    const ubah = page.getByRole('dialog', { name: 'Edit webhook' });
    await ubah.getByLabel('Address').fill('https://hooks.bimbel-contoh.com/baik');
    await ubah.getByRole('button', { name: 'Save' }).click();
    const baik = page.getByRole('listitem', { name: 'Webhook https://hooks.bimbel-contoh.com/baik' });
    await baik.getByRole('button', { name: 'Send a test' }).click();
    await toast(page, 'Your server answered. The webhook works.');
    await baik.getByRole('button', { name: 'Switch off' }).click();
    await expect(baik.getByText('Off', { exact: true })).toBeVisible();
    await baik.getByRole('button', { name: 'Delete' }).click();
    await konfirmasi(page, 'Delete webhook');
    await expect(page.getByText('No webhooks yet')).toBeVisible();
  });

  test('the demo explains why there are no keys', async ({ page }) => {
    await masukDemo(page);
    await page.goto('/pengaturan?bagian=api');
    await expect(page.getByText('Not available in the demo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New key' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New webhook' })).toHaveCount(0);
    expect((await page.request.post('/api/kunci-api', { data: { nama: 'x', cakupan: ['students:read'], berlakuHari: null } })).ok()).toBe(false);
  });
});

test('the documentation is public, complete in both languages and loads nothing from elsewhere', async ({ page, baseURL }) => {
  const luar: string[] = [];
  page.on('request', r => { if (!r.url().startsWith(baseURL!) && !r.url().startsWith('data:')) luar.push(r.url()); });
  await page.goto('/docs/api');
  await expect(page.getByRole('heading', { level: 1, name: 'API documentation' })).toBeVisible();
  const spek = await api<{ paths: Record<string, Record<string, unknown>> }>(page.request, 'GET', '/api/v1/openapi.json');
  const jumlah = Object.values(spek.paths).reduce((n, p) => n + Object.keys(p).length, 0);
  await expect(page.locator('#rujukan li')).toHaveCount(jumlah);
  await expect(page.getByText('timingSafeEqual(expected')).toBeVisible();
  await periksaAxe(page);
  await lebarPas(page);
  await page.getByRole('combobox').selectOption('id');
  await expect(page.getByRole('heading', { level: 1, name: 'Dokumentasi API' })).toBeVisible();
  // Every request has an Indonesian title: a new route without one shows its English summary here.
  const inggris = Object.values(spek.paths).flatMap(p => Object.values(p) as { summary: string }[]).map(o => o.summary);
  const judul = await page.locator('#rujukan li > span:nth-child(2)').allTextContents();
  expect(judul.filter(j => inggris.includes(j))).toEqual([]);
  expect(luar).toEqual([]);
});

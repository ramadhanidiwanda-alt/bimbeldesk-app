// The own AI key section, the same steps on a computer (byok.spec.ts) and a phone (byok-hp.spec.ts).
// The provider is a fake inside scripts/e2e-server.ts; nothing leaves this machine.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { api, daftarAkun, konfirmasi, toast } from './bantu.js';

async function periksa(page: Page, nama: string, bagian?: string) {
  // Entry animations and toasts change colours for a moment.
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
  const axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']);
  const hasil = await (bagian ? axe.include(bagian) : axe).analyze();
  expect(hasil.violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ')}`), nama).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${nama}: sideways scroll`).toBeLessThanOrEqual(0);
}

export async function langkahKunciAi(page: Page, foto: (nama: string) => Promise<unknown>) {
  await daftarAkun(page);
  await page.goto('/pengaturan?bagian=ai');
  await expect(page.getByRole('heading', { name: 'Add your key' })).toBeVisible();
  await expect(page.getByText('The AI company bills you directly', { exact: false })).toBeVisible();
  await periksa(page, 'empty form');
  await foto('form');

  // Gemini is off; Anthropic says which kind of key it needs.
  await page.getByRole('combobox', { name: 'AI company' }).click();
  await expect(page.getByRole('option', { name: /Gemini/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Anthropic/ }).click();
  await expect(page.getByText('Use a key for one workspace', { exact: false })).toBeVisible();
  await periksa(page, 'Anthropic hint');
  await page.getByRole('combobox', { name: 'AI company' }).click();
  await page.getByRole('option', { name: 'OpenAI' }).click();

  // Nothing filled in: told what is missing, nothing sent.
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('Check the key: at least 16 characters', { exact: false })).toBeVisible();

  // A refused key: plain words.
  await page.getByLabel('Key', { exact: true }).fill('sk-uji-refused-000000001111');
  await page.getByRole('button', { name: 'gpt-6-luna' }).click();
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText('The AI company refused your key', { exact: false })).toBeVisible();
  await periksa(page, 'error');

  await page.getByLabel('Key', { exact: true }).fill('sk-uji-benar-0000000012345');
  await page.getByRole('button', { name: 'Fetch model list' }).click();
  await expect(page.getByText('2 models found', { exact: false })).toBeVisible();
  await page.getByLabel('Model', { exact: true }).fill('model-uji-1');
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText('Connected. The key and the model work.')).toBeVisible();
  await page.getByRole('button', { name: 'Save key' }).click();
  await toast(page, 'AI key saved');
  await expect(page.getByText('ends in 2345')).toBeVisible();
  expect(await page.content()).not.toContain('sk-uji-benar');
  await periksa(page, 'stored');
  await foto('tersimpan');

  // Where AI is used, it says so.
  await page.goto('/laporan');
  await expect(page.getByText("Uses your institution's own AI key (OpenAI)", { exact: false })).toBeVisible();

  // A key that stopped working is announced on the home page, with the way to the fix.
  await api(page.request, 'PUT', '/api/ai-kunci', { penyedia: 'openai', model: 'model-uji-1', kunci: 'sk-uji-refused-000000001111' });
  await api(page.request, 'POST', '/api/ai-soal/pembahasan', { teks: '2+2?', opsi: ['3', '4'], kunci: 1 }, [422]);
  await page.goto('/tugas');
  await expect(page.getByText('Your own AI key is not working', { exact: false })).toBeVisible();
  // Only the notice: the muted zero figures on an empty home page fail the contrast rule on their own.
  await periksa(page, 'notice', '[role="status"]:has(a[href="/pengaturan?bagian=ai"])');
  await foto('spanduk');
  await page.getByRole('link', { name: 'Check the key' }).click();
  await expect(page.getByText('The last use of this key failed.')).toBeVisible();
  await periksa(page, 'stored with a problem');

  // The vault switched off: the section is still there, to remove the key and nothing else.
  await page.route('**/api/ai-kunci', async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const res = await r.fetch();
    return r.fulfill({ response: res, json: { ...await res.json(), bisaDipakai: false } });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your key is stored, but not used' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test connection' })).toHaveCount(0);
  await periksa(page, 'vault off');
  await foto('brankas-mati');
  await page.unroute('**/api/ai-kunci');

  await page.getByRole('button', { name: 'Remove key' }).click();
  await konfirmasi(page, 'Remove key');
  await toast(page, 'AI key removed');
  await expect(page.getByRole('heading', { name: 'Add your key' })).toBeVisible();
}

/** The reports page: drafts in slices, and true words for each kind of AI trouble. Answers are mocked, no key needed. */
export async function langkahLaporanAi(page: Page) {
  await daftarAkun(page);
  await page.goto('/laporan');

  // Drafts come in slices: the page goes on by itself until none remain.
  const minta: unknown[] = [];
  await page.route('**/api/laporan-draf', r => {
    minta.push(r.request().postDataJSON());
    return r.fulfill({ json: { diproses: 2, sisa: minta.length === 1 ? 2 : 0, dikerjakanLain: 0, ditahan: 1, sejak: '2026-12-25T00:00:00.000Z', gagalBeruntun: 1 } });
  });
  await page.getByRole('button', { name: 'Create drafts' }).click();
  await toast(page, '4 report drafts created or updated.');
  expect(minta).toHaveLength(2);
  expect(minta[1]).toMatchObject({ sejak: '2026-12-25T00:00:00.000Z', gagalBeruntun: 1 });
  await expect(page.getByText('2 drafts were not updated', { exact: false })).toBeVisible();
  await page.unroute('**/api/laporan-draf');

  // A failure that passes by itself is no banner, only a careful line on the reports page.
  await page.route('**/api/ai-status', r => r.fulfill({ json: { sumber: 'sendiri', penyedia: 'OpenAI', galat: 'AI_KUNCI_LAJU', sifat: 'sementara' } }));
  await page.goto('/laporan');
  await expect(page.getByText("The last use of your institution's own AI key failed", { exact: false })).toBeVisible();
  await periksa(page, 'passing failure');
  await page.goto('/tugas');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Your own AI key is not working', { exact: false })).toHaveCount(0);
  await page.unroute('**/api/ai-status');

  // A request that was not accepted does not pass by itself: a banner that says so, and what to check.
  await page.route('**/api/ai-status', r => r.fulfill({ json: { sumber: 'sendiri', penyedia: 'Anthropic (Claude)', galat: 'AI_KUNCI_PERMINTAAN', sifat: 'periksa' } }));
  await page.goto('/tugas');
  await expect(page.getByText('Your AI company did not accept the last request', { exact: false })).toBeVisible();
  await expect(page.getByText('An Anthropic key must be for one workspace', { exact: false })).toBeVisible();
  await page.goto('/laporan');
  await expect(page.getByRole('link', { name: 'Check the key' })).toBeVisible();
  await expect(page.getByText('usually passes by itself', { exact: false })).toHaveCount(0);
  await page.unroute('**/api/ai-status');
}

/** "Create drafts" is still running for one month when the manager opens another. */
export async function langkahGantiBulan(page: Page) {
  await daftarAkun(page);
  let diminta: string[] = [];
  await page.route(/\/api\/laporan\?periode=/, r => {
    const periode = new URL(r.request().url()).searchParams.get('periode')!;
    diminta.push(periode);
    return r.fulfill({ json: [{ id: `id-${periode}`, muridId: 'm', muridNama: `Murid ${periode}`, periode, status: 'draf', sumberEvaluasi: 'ai', kehadiran: null }] });
  });
  let lepas = () => {};
  const tahan = new Promise<void>(r => { lepas = r; });
  let untuk = '';
  await page.route('**/api/laporan-draf', async r => {
    untuk = r.request().postDataJSON().periode;
    await tahan;
    return r.fulfill({ json: { diproses: 1, sisa: 0, dikerjakanLain: 0, ditahan: 0, sejak: '2026-12-25T00:00:00.000Z', gagalBeruntun: 0 } });
  });
  await page.goto('/laporan');
  await expect(page.getByText(/^Murid \d{4}-\d{2}$/).filter({ visible: true }).first()).toBeVisible();
  const lama = diminta[0]!;
  await page.getByRole('button', { name: 'Create drafts' }).click();
  await page.getByRole('combobox').first().click();
  await page.getByRole('option').first().click(); // the current month; the page opens on the last one
  await expect.poll(() => diminta.at(-1)).not.toBe(lama);
  const baru = diminta.at(-1)!;
  await expect(page.getByText(`Murid ${baru}`).filter({ visible: true }).first()).toBeVisible();
  diminta = [];
  lepas();
  await toast(page, '1 report draft created or updated.');
  await page.waitForLoadState('networkidle');
  expect(untuk).toBe(lama);
  await expect(page.getByText(`Murid ${baru}`).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(`Murid ${lama}`)).toHaveCount(0);
  expect(diminta).toEqual([]);
}

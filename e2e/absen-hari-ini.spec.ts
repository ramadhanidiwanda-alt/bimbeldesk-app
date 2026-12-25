import { expect, test } from '@playwright/test';
import { api, daftarAkun, hariIni, siapkanMurid } from './bantu.js';

test.describe("Take today's attendance", () => {
  test('no session today: says so and offers an extra session, which opens the form', async ({ page }) => {
    await daftarAkun(page);
    await page.goto('/absen');
    await expect(page.getByText('No sessions today')).toBeVisible();
    await page.getByRole('link', { name: 'Create extra session' }).click();
    await expect(page).toHaveURL(/\/jadwal$/);
    await expect(page.getByRole('dialog')).toBeVisible();
    // Already on the schedule page: the Record menu's "Extra session" still opens the form.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: 'Record' }).click();
    await page.getByRole('menuitem', { name: /Extra session/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('one session left: the Record menu goes straight to its attendance sheet', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    await page.goto('/murid');
    await page.getByRole('button', { name: 'Record' }).click();
    await page.getByRole('menuitem', { name: /Take today's attendance/ }).click();
    await expect(page).toHaveURL(new RegExp(`/sesi/${d.sesiId}$`));
    await expect(page.getByText(d.namaMurid)).toBeVisible();
    // The hop through /absen is replaced, so Back returns to where the button was pressed.
    await page.goBack();
    await expect(page).toHaveURL(/\/murid$/);
  });

  test('several sessions left: asks which one; once all are marked it says so', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    const kedua = await api(page.request, 'POST', '/api/sesi', { judul: 'Kelas kedua', tanggal: hariIni(), jamMulai: '00:30', durasiMenit: 60, pengganti: false, muridIds: [d.muridId] });
    await page.goto('/absen');
    await expect(page.getByText('Choose the session to mark.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Kelas kedua/ })).toBeVisible();
    await page.getByRole('link', { name: /Kelas kedua/ }).click();
    await expect(page).toHaveURL(new RegExp(`/sesi/${kedua.id}$`));

    for (const id of [d.sesiId!, kedua.id]) await api(page.request, 'POST', `/api/sesi/${id}/kehadiran`, { muridId: d.muridId, status: 'hadir' });
    await page.goto('/absen');
    await expect(page.getByText("All of today's sessions are marked")).toBeVisible();
    await expect(page.getByRole('link', { name: /Kelas kedua/ })).toBeVisible();
  });
});

import { expect, test, type Page } from '@playwright/test';
import { api, daftarAkun, hariIni, siapkanMurid, toast } from './bantu.js';

interface SesiApi { murid: { muridId: string; status: string | null }[] }
const statusSesi = async (page: Page, id: string) => (await api<SesiApi>(page.request, 'GET', `/api/sesi/${id}`)).murid.map(m => m.status);
const sisaPaket = async (page: Page, muridId: string) => (await api(page.request, 'GET', `/api/murid/${muridId}`)).paket[0].sisa as number;

test.describe('Attendance', () => {
  test('Home shows the attendance card; "Semua hadir" then "Urungkan" restores the card and saves nothing', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    await page.goto('/tugas');
    const kartu = page.getByRole('button', { name: /^Mark all present/ });
    await expect(kartu).toBeVisible();
    await expect(page.getByText(d.namaMurid)).toBeVisible();

    await kartu.click();
    await expect(page.getByRole('button', { name: /^Mark all present/ })).toBeHidden();
    await toast(page, 'everyone will be marked present');
    await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click();

    await expect(page.getByRole('button', { name: /^Mark all present/ })).toBeVisible();
    // Wait past the delay (6.5 s) to make sure nothing was actually saved.
    await page.waitForTimeout(7500);
    expect(await statusSesi(page, d.sesiId!)).toEqual([null]);
    expect(await sisaPaket(page, d.muridId)).toBe(8);
  });

  test('"Semua hadir" without undo saves present and deducts one session from the package', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    await page.goto('/tugas');
    await page.getByRole('button', { name: /^Mark all present/ }).click();
    await expect.poll(() => statusSesi(page, d.sesiId!), { timeout: 15_000 }).toEqual(['hadir']);
    await expect.poll(() => sisaPaket(page, d.muridId)).toBe(7);

    await page.goto(`/sesi/${d.sesiId}`);
    await expect(page.getByText(/7 of 8 left/)).toBeVisible();
  });

  test('one-by-one attendance: Present deducts from the package, switching to Sick does not deduct and restores the balance', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    await page.goto(`/sesi/${d.sesiId}`);
    await expect(page.getByText(/8 of 8 left/)).toBeVisible();

    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Present', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/7 of 8 left/)).toBeVisible();
    await expect(page.getByText('1 of 1 student')).toBeVisible();

    await page.getByRole('button', { name: 'Sick', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sick', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/does not deduct from the package/).first()).toBeVisible();
    await expect(page.getByText(/8 of 8 left/)).toBeVisible();
    expect(await statusSesi(page, d.sesiId!)).toEqual(['sakit']);
    expect(await sisaPaket(page, d.muridId)).toBe(8);
  });

  test('a sudden excuse is recorded as izin_mendadak', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page, { sesi: true });
    await page.goto(`/sesi/${d.sesiId}`);
    const kunci = page.getByRole('button', { name: /^Late notice/ });
    await kunci.click();
    await expect(kunci).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => statusSesi(page, d.sesiId!)).toEqual(['izin_mendadak']);
  });

  test('future session: the attendance key is disabled and a not-yet-happened message shows', async ({ page }) => {
    await daftarAkun(page);
    const d = await siapkanMurid(page);
    const s = await api(page.request, 'POST', '/api/sesi', { judul: 'Kelas Besok', tanggal: hariIni(1), jamMulai: '10:00', durasiMenit: 60, pengganti: false, muridIds: [d.muridId] });
    await page.goto(`/sesi/${s.id}`);
    await expect(page.getByText(/This session hasn't happened yet/)).toBeVisible();
    for (const nama of ['Present', 'Excused', 'Sick', 'Absent'])
      await expect(page.getByRole('button', { name: nama, exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: /^Late notice/ })).toBeDisabled();
    expect(await statusSesi(page, s.id)).toEqual([null]);
  });
});

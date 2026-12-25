import { expect, test } from '@playwright/test';
import { api, daftarAkun, siapkanMurid, toast } from './bantu.js';

test.describe('Phone layout', () => {
  test('bottom tabs show, sidebar is hidden, the + button opens quick actions', async ({ page }) => {
    await daftarAkun(page);
    await siapkanMurid(page);
    await page.goto('/tugas');
    const tab = page.getByRole('navigation', { name: 'Bottom menu' });
    await expect(tab).toBeVisible();
    for (const n of ['Home', 'Students', 'Money', 'More']) await expect(tab.getByRole('link', { name: n })).toBeVisible();
    await expect(page.locator('[data-sidebar="sidebar"][data-desktop], [data-slot="sidebar-container"]').first()).toBeHidden();

    await tab.getByRole('button', { name: 'Quick record' }).click();
    const lembar = page.getByRole('dialog');
    await expect(lembar).toBeVisible();
    await lembar.getByText('Add a student').click();
    await expect(page).toHaveURL(/\/murid\/baru$/);
  });

  test('mark attendance one by one by tapping Present', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page, { sesi: true });
    await page.goto(`/sesi/${m.sesiId}`);
    const grup = page.getByRole('group', { name: `Attendance for ${m.namaMurid}` });
    await grup.getByRole('button', { name: 'Present' }).tap();
    await expect(grup.getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'true');
    const sesi = await api(page.request, 'GET', `/api/sesi/${m.sesiId}`);
    expect(sesi.murid[0].status).toBe('hadir');
  });

  test('Record payment opens as a bottom drawer and can be confirmed', async ({ page }) => {
    await daftarAkun(page);
    await siapkanMurid(page);
    const [t] = await api<any[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    await page.goto(`/uang/tagihan/${t.id}`);
    await page.getByRole('button', { name: 'Record payment' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Record payment' });
    await expect(drawer).toBeVisible();
    const kotak = (await drawer.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(kotak.y + kotak.height).toBeGreaterThanOrEqual(vp.height - 2); // sticks to the bottom edge
    expect(kotak.y).toBeGreaterThan(vp.height * 0.05);
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    const alert = page.getByRole('alertdialog');
    await expect(alert).toBeVisible();
    await alert.getByRole('button', { name: 'Yes, received' }).click();
    await expect(alert).toBeHidden();
    await toast(page, /Payment .* recorded/);
    await expect(page.getByText('Paid').first()).toBeVisible();
  });

  test('no horizontal scrolling on the main pages', async ({ page }) => {
    await daftarAkun(page);
    const m = await siapkanMurid(page, { sesi: true });
    const [t] = await api<any[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
    const rute = ['/tugas', '/murid', '/uang', '/jadwal', '/lainnya', '/whatsapp', '/laporan', '/keuangan', '/honor', '/pengaturan', `/murid/${m.muridId}`, `/uang/tagihan/${t.id}`];
    const lebar: string[] = [];
    for (const r of rute) {
      await page.goto(r);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect(page.getByText("This page couldn't be opened")).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      if (sw > iw + 1) lebar.push(`${r}: scrollWidth ${sw} > ${iw}`);
    }
    expect(lebar).toEqual([]);
  });
});

import { expect, test, type Browser } from '@playwright/test';
import { api, daftarAkun, hariIni, siapkanMurid, unik } from './bantu.js';

test.describe('Tutor: limited access', () => {
  async function siapkan(browser: Browser) {
    const pemilik = await browser.newContext();
    const pp = await pemilik.newPage();
    // A new context does not inherit baseURL from the `page` fixture, but newContext() uses the project options.
    await pp.goto('/masuk');
    await daftarAkun(pp);
    const u = unik();
    const tutorEmail = `tutor-${u}@contoh.test`, tutorSandi = `sandi-tutor-${u}`;
    const tutor = await api(pp.request, 'POST', '/api/tim', { nama: `Tutor ${u}`, email: tutorEmail, sandi: tutorSandi, peran: 'tutor', tarifSesi: 50000, nomorWa: `0813${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}` });
    const isi = await siapkanMurid(pp);
    const judulTutor = `Sesi Tutor ${u}`, judulPemilik = `Sesi Pemilik ${u}`;
    const buat = (judul: string, tutorId?: string) => api(pp.request, 'POST', '/api/sesi', { judul, tanggal: hariIni(), jamMulai: '00:00', durasiMenit: 60, pengganti: false, muridIds: [isi.muridId], ...(tutorId ? { tutorId } : {}) });
    const sesiTutor = await buat(judulTutor, tutor.id);
    await buat(judulPemilik);
    return { pemilik, pp, tutorId: tutor.id as string, tutorEmail, tutorSandi, judulTutor, judulPemilik, sesiTutorId: sesiTutor.id as string, namaMurid: isi.namaMurid };
  }

  test('sidebar, home, attendance, and denial of money access', async ({ browser }) => {
    const s = await siapkan(browser);
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await page.goto('/masuk');
      await page.getByLabel('Email').fill(s.tutorEmail);
      await page.getByLabel('Password', { exact: true }).fill(s.tutorSandi);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page).toHaveURL(/\/tugas$/);

      // The sidebar has only the tutor's own menus.
      const sisi = page.locator('[data-sidebar="sidebar"]').first();
      const tautan = sisi.locator('[data-sidebar="content"] a');
      await expect(tautan).toHaveText(['Home', 'Schedule', 'Grades', 'Tryouts', 'My fees']);

      // Home is the tutor's own "today" view: only their own sessions.
      await expect(page.getByRole('heading', { name: s.judulTutor, level: 3 })).toBeVisible();
      await expect(page.getByRole('heading', { name: s.judulPemilik })).toHaveCount(0);
      await expect(page.getByText('Unpaid')).toHaveCount(0);

      // Mark present via the one-by-one attendance screen.
      await page.getByRole('link', { name: 'Take attendance' }).first().click();
      await expect(page).toHaveURL(new RegExp(`/sesi/${s.sesiTutorId}$`));
      await page.getByRole('group', { name: `Attendance for ${s.namaMurid}` }).getByRole('button', { name: 'Present' }).click();
      await expect(page.getByRole('group', { name: `Attendance for ${s.namaMurid}` }).getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'true');

      // Money data does not show on /uang and /pengaturan.
      for (const rute of ['/uang', '/pengaturan']) {
        await page.goto(rute);
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('main').or(page.getByRole('alert')).first()).toBeVisible();
        await expect(page.getByText(/Rp\s?\d/)).toHaveCount(0);
        await expect(page.getByRole('heading', { name: /Unpaid|Outstanding|Money in|Team/ })).toHaveCount(0);
      }

      // An assigned class: grades can be typed; students, subjects, assessments and publishing are the owner's.
      const kelas = await api(s.pp.request, 'POST', '/api/kelas-nilai', { nama: '7A', tahunAjaran: '2026/2027', semester: 1 });
      await api(s.pp.request, 'POST', `/api/kelas-nilai/${kelas.id}/siswa`, { siswa: [{ nama: 'Aditya Pranata' }, { nama: 'Bella Anindya' }] });
      await api(s.pp.request, 'POST', `/api/kelas-nilai/${kelas.id}/mapel`, { nama: ['Science'] });
      await api(s.pp.request, 'PUT', `/api/kelas-nilai/${kelas.id}/tutor`, { tutorIds: [s.tutorId] });
      await page.goto(`/nilai/${kelas.id}`);
      const pertama = page.getByRole('table').getByRole('textbox').first();
      await pertama.fill('80');
      await expect(page.locator('[data-status="tersimpan"]')).toBeVisible();
      await expect(page.getByRole('button', { name: /^Add/ })).toHaveCount(0);
      for (const tab of ['Students', 'Subjects']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tabpanel').getByText(tab === 'Students' ? 'Aditya Pranata' : 'Science').first()).toBeVisible();
        await expect(page.getByRole('tabpanel').getByRole('button', { name: /Add|Paste|Edit|Change|Remove|Weights/, disabled: false })).toHaveCount(0);
      }
      await page.getByRole('tab', { name: 'Report cards' }).click();
      await expect(page.getByRole('button', { name: 'Open the report card of Aditya Pranata' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Publish/ })).toHaveCount(0);

      const res = await page.request.get('/api/piutang');
      expect(res.status()).toBe(403);
    } finally {
      await ctx.close();
      await s.pemilik.close();
    }
  });
});

// Shared steps of the grades specs (nilai.spec.ts on a computer, nilai-hp.spec.ts on a phone).
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { api, daftarAkun } from './bantu.js';

export const SISWA = ['Aditya Pranata', 'Bella Anindya', 'Citra Lestari'];
/** Final grades by hand: 80,75,90,78,84 with 20/20/10/20/30 is 80.8, so 81. */
export const BLOK = [[80, 75, 90, 78, 84], [60, 70, 65, 70, 72], [95, 92, 90, 96, 94]];
export const AKHIR = ['81', '68', '94'];

export async function periksa(page: Page, nama: string) {
  // Dialogs and toasts fade in and out; axe would measure the contrast of a half transparent text.
  await page.waitForTimeout(200);
  await page.waitForFunction(() => document.getAnimations().every(x => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity));
  const hasil = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(hasil.violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => `${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`), `accessibility violations in ${nama}`).toEqual([]);
}

/** What Ctrl+V does with a block copied from Excel (cells by tab, rows by line). */
export const tempel = (sel: Locator, teks: string) => sel.evaluate((el, t) => {
  const data = new DataTransfer();
  data.setData('text/plain', t);
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, teks);

/** A class made through the screens: class, pasted names, one subject. Ends on the Grades tab. */
export async function buatKelasLewatLayar(page: Page) {
  await daftarAkun(page, 'privat');
  await page.goto('/nilai');
  await page.getByRole('button', { name: 'New class' }).first().click();
  const form = page.getByRole('dialog', { name: 'New class' });
  await form.getByLabel('Class name').fill('7A');
  await form.getByLabel('Homeroom teacher (optional)').fill('Rani Pratiwi');
  await form.getByRole('button', { name: 'Create class' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '7A' })).toBeVisible();

  await page.getByRole('tabpanel').getByRole('button', { name: 'Paste names' }).click();
  const daftar = page.getByRole('dialog', { name: 'Add students' });
  // As copied from a numbered Excel list with a heading and NIS.
  await daftar.getByLabel('Student names').fill(`No\tNama\tNIS\n${SISWA.map((n, i) => `${i + 1}\t${n}\t${7001 + i}`).join('\n')}`);
  await expect(daftar.getByText('3 names found')).toBeVisible();
  await daftar.getByRole('button', { name: 'Add 3 students' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Citra Lestari' })).toContainText('7003');

  await page.getByRole('tab', { name: 'Subjects' }).click();
  await page.getByRole('button', { name: 'Add subjects' }).click();
  const mapel = page.getByRole('dialog', { name: 'Add subjects' });
  await mapel.getByLabel('Subjects, one per line').fill('Mathematics');
  await mapel.getByRole('button', { name: 'Add subject' }).click();
  await expect(page.getByText('Weights total 100')).toBeVisible();
  await page.getByRole('button', { name: 'Fill in grades' }).click();
  await expect(page.getByLabel('Daily 1, Aditya Pranata', { exact: true })).toBeVisible();
}

export const semuaTersimpan = (page: Page) => expect(page.locator('[data-status="tersimpan"]')).toBeVisible();
export const idKelas = (page: Page) => new URL(page.url()).pathname.split('/')[2]!;
export async function selServer(page: Page) {
  const kelas = await api(page.request, 'GET', `/api/kelas-nilai/${idKelas(page)}`);
  const lembar = await api(page.request, 'GET', `/api/mapel-nilai/${kelas.mapel[0].id}/lembar`);
  const p = lembar.mapel.komponen.flatMap((k: any) => k.penilaian);
  return { kelas, lembar, baris: lembar.siswa.map((s: any) => p.map((x: any) => lembar.sel.find((c: any) => c.siswaId === s.id && c.penilaianId === x.id)?.nilai ?? null)) };
}

/** Publish everything and open the print view; the paper is checked for one page per student. */
export async function terbitkanDanCetak(page: Page, jumlah: number) {
  await page.getByRole('tab', { name: 'Report cards' }).click();
  await expect(page.getByText('All grades are filled in.')).toBeVisible();
  await page.getByRole('button', { name: `Publish ${jumlah} report cards` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: `Publish ${jumlah} report cards` }).click();
  await expect(page.getByRole('button', { name: 'Everything is published' })).toBeVisible();
  await periksa(page, 'report cards');
  await page.getByRole('link', { name: `Print ${jumlah} report cards` }).click();
  await expect(page.locator('[data-rapor]')).toHaveCount(jumlah);
  await expect(page.locator('[data-rapor]').first()).toContainText('Aditya Pranata');
  await expect(page.locator('[data-rapor]').first()).toContainText('81');
  await periksa(page, 'print view');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeHidden();
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length, 'one A4 page per student').toBe(jumlah);
  await page.emulateMedia({ media: 'screen' });
}

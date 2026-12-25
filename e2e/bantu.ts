// e2e test helpers. Each test creates its own institute (via the API) so tests are independent and
// can run in parallel. Fictional data only: @contoh.test emails, parent numbers in the 0812-0000-xxxx block.
import { expect, type Page, type APIRequestContext } from '@playwright/test';

let urut = 0;
export const unik = () => `${Date.now().toString(36)}${(urut++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Today's date in WIB, "YYYY-MM-DD" (the test institute's time zone). */
export function hariIni(geser = 0): string {
  const d = new Date(Date.now() + geser * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
}
/** Fictional parent number, unique per test (0812-0000-xxxx). */
export const nomorWali = () => `0812${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;

/** Calls the API with the page session; fails if the status is not 2xx (unless `boleh` is given). */
export async function api<T = any>(req: APIRequestContext, metode: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, data?: unknown, boleh?: number[]): Promise<T> {
  const res = await req.fetch(url, { method: metode, data: data === undefined ? undefined : data });
  if (!res.ok() && !(boleh ?? []).includes(res.status())) throw new Error(`${metode} ${url} -> ${res.status()} ${await res.text()}`);
  const teks = await res.text();
  return (teks ? JSON.parse(teks) : undefined) as T;
}

export interface Akun { email: string; sandi: string; nama: string; namaLembaga: string }

/** Registers a new account via the API and is immediately signed in on this page. */
export async function daftarAkun(page: Page, mode: 'privat' | 'bimbel' = 'bimbel'): Promise<Akun> {
  const u = unik();
  const akun = { nama: `Pemilik ${u}`, email: `e2e-${u}@contoh.test`, sandi: `sandi-uji-${u}`, namaLembaga: `Bimbel Uji ${u}` };
  await api(page.request, 'POST', '/api/auth/daftar', { ...akun, mode, kota: 'Yogyakarta' });
  return akun;
}

/** Enters the demo (complete sample data) via the API, then opens the home page. */
export async function masukDemo(page: Page) {
  await api(page.request, 'POST', '/api/auth/demo', {});
  await page.goto('/tugas');
  await expect(page.getByRole('heading', { name: /Needs attention|Perlu tindakan/ })).toBeVisible();
}

export interface Isi { programId: string; muridId: string; waliId: string; paketId: string; sesiId?: string; namaMurid: string; namaWali: string }

/**
 * Ready-to-test institute: one 8-session program, one student with an active package (invoice issued),
 * and optionally one session today at 00:00 (already markable).
 */
export async function siapkanMurid(page: Page, opsi: { sesi?: boolean; jumlah?: number; harga?: number } = {}): Promise<Isi> {
  const r = page.request;
  const u = unik();
  const program = await api(r, 'POST', '/api/program', { tipe: 'paket', nama: `Matematika ${u}`, jumlahPertemuan: opsi.jumlah ?? 8, masaBerlakuHari: 60, harga: opsi.harga ?? 480000 });
  const namaMurid = `Murid ${u}`, namaWali = `Wali ${u}`;
  const murid = await api(r, 'POST', '/api/murid', { nama: namaMurid, jenjang: 'SD 4', wali: { nama: namaWali, msisdn: nomorWali() } });
  const detail = await api(r, 'GET', `/api/murid/${murid.id}`);
  const paket = await api(r, 'POST', '/api/paket', { muridId: murid.id, programId: program.id, mulai: hariIni(-1), buatTagihan: true });
  let sesiId: string | undefined;
  if (opsi.sesi) {
    const s = await api(r, 'POST', '/api/sesi', { judul: `Kelas ${u}`, tanggal: hariIni(), jamMulai: '00:00', durasiMenit: 60, pengganti: false, muridIds: [murid.id] });
    sesiId = s.id;
  }
  return { programId: program.id, muridId: murid.id, waliId: detail.waliId ?? detail.wali?.id, paketId: paket.id, sesiId, namaMurid, namaWali };
}

/** Waits for a toast containing the given text. */
export async function toast(page: Page, teks: string | RegExp) {
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: teks }).first()).toBeVisible();
}

/** Clicks the primary button in the confirmation dialog (AlertDialog) that is currently open. */
export async function konfirmasi(page: Page, label: string | RegExp) {
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: label }).click();
  await expect(dialog).toBeHidden();
}

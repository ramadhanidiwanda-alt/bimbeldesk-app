/*
 * Finds the grades of a class in a sheet a teacher made: which column holds the names, which rows
 * are students of this class, and which columns could be grades. Pure, tested in tests/impor-nilai.test.ts.
 */
import { bacaAngka, kunciNama } from './hitung.js';

export interface KolomFile { j: number; judul: string; contoh: string; /** best guess: "<penilaianId>:n" or ":r", '' = do not use */ tebakan: string }
export interface HasilBaca { baris: { i: number; siswaId: string }[]; kolom: KolomFile[]; tidakDikenal: string[]; ganda: string[]; tidakAda: string[] }
interface SiswaCari { id: string; nama: string; nis: string | null }
interface PenilaianCari { id: string; nama: string; komponen: { nama: string } }

/** A cell as text. Numbers that come out of a formula are cut to the two decimals a grade can have. */
export const teksSel = (v: unknown): string => (typeof v === 'number' ? String(Number(v.toFixed(2))) : v === null || v === undefined || v instanceof Date ? '' : String(v).trim());
/** A grade in a file: as typed, or a percentage of the maximum ("85%" out of 20 is 17). */
export function bacaNilaiFile(teks: string, maks: number): number | null | undefined {
  const p = /^(\d{1,3}(?:[.,]\d{1,4})?)\s*%$/.exec(teks.trim());
  if (!p) return bacaAngka(teks, maks);
  const n = Math.round(Number(p[1]!.replace(',', '.')) * maks) / 100;
  return n <= maks ? n : undefined;
}
const berhuruf = (s: string) => /\p{L}/u.test(s);

export function bacaLembarFile(data: string[][], siswa: SiswaCari[], penilaian: PenilaianCari[]): HasilBaca | null {
  const menurutNama = new Map<string, SiswaCari[]>();
  for (const s of siswa) menurutNama.set(kunciNama(s.nama), [...menurutNama.get(kunciNama(s.nama)) ?? [], s]);
  const lebar = Math.max(0, ...data.map(b => b.length));
  let kolomNama = -1, terbanyak = 0;
  for (let j = 0; j < lebar; j++) {
    const n = data.filter(b => menurutNama.has(kunciNama(b[j] ?? '')) && berhuruf(b[j] ?? '')).length;
    if (n > terbanyak) { terbanyak = n; kolomNama = j; }
  }
  if (kolomNama < 0) return null;

  const cocok = new Map<string, number[]>(), tidakDikenal: string[] = [], ganda = new Set<string>();
  const pertama = data.findIndex(b => menurutNama.has(kunciNama(b[kolomNama] ?? '')));
  data.forEach((b, i) => {
    const nama = b[kolomNama] ?? '';
    if (i < pertama || !berhuruf(nama)) return;
    let calon = menurutNama.get(kunciNama(nama)) ?? [];
    if (calon.length > 1) calon = calon.filter(s => s.nis && b.includes(s.nis));
    if (calon.length === 1) cocok.set(calon[0]!.id, [...cocok.get(calon[0]!.id) ?? [], i]);
    else if (menurutNama.has(kunciNama(nama))) ganda.add(nama);
    else tidakDikenal.push(nama);
  });
  const baris: HasilBaca['baris'] = [];
  for (const s of siswa) { const i = cocok.get(s.id); if (i?.length === 1) baris.push({ i: i[0]!, siswaId: s.id }); else if (i) ganda.add(s.nama); }

  const kolom: KolomFile[] = [];
  for (let j = 0; j < lebar; j++) {
    if (j === kolomNama) continue;
    const kepala = data.slice(0, pertama).map(b => b[j] ?? '').filter(berhuruf);
    const judul = kepala[0] ?? '';
    const isi = baris.map(b => data[b.i]![j] ?? '').filter(s => /^\d{1,4}([.,]\d{1,2})?$|^\d{1,3}([.,]\d{1,4})?\s*%$/.test(s));
    if (!isi.length || kepala.some(s => /^(no|nomor|nis|nisn|number)\b/i.test(s))) continue;
    const k = kepala.map(kunciNama);
    // Several components may each have a "1": only a heading that points at one assessment is used.
    // The full name (component and assessment) decides; without the component the name must be unique.
    const satu = (akhiran: string) => {
      const cocok = (nama: (p: PenilaianCari) => string) => penilaian.filter(p => k.includes(kunciNama(`${nama(p)}${akhiran}`)));
      const lengkap = cocok(p => `${p.komponen.nama} ${p.nama}`), mungkin = lengkap.length ? lengkap : cocok(p => p.nama);
      return mungkin.length === 1 ? mungkin[0] : undefined;
    };
    const biasa = satu(''), ulang = satu(' remedial');
    const tebakan = biasa && ulang ? '' : biasa ? `${biasa.id}:n` : ulang ? `${ulang.id}:r` : '';
    kolom.push({ j, judul, contoh: isi.slice(0, 3).join(', '), tebakan });
  }
  // Two columns for the same assessment: neither is more likely, so the teacher chooses.
  const ragu = new Set(kolom.map(k => k.tebakan).filter((x, i, semua) => semua.indexOf(x) !== i));
  for (const k of kolom) if (ragu.has(k.tebakan)) k.tebakan = '';
  const ada = new Set(baris.map(b => b.siswaId));
  return { baris, kolom, tidakDikenal, ganda: [...ganda], tidakAda: siswa.filter(s => !ada.has(s.id) && ![...ganda].some(g => kunciNama(g) === kunciNama(s.nama))).map(s => s.nama) };
}

export interface BarisPratinjau { siswaId: string; penilaianId: string; kolom: 'n' | 'r'; teks: string; lama: number | null; keadaan: 'isi' | 'ganti' | 'sama' | 'salah' }
/** What an import would do, cell by cell. Empty cells in the file never clear a grade. */
export function pratinjauImpor(data: string[][], baris: HasilBaca['baris'], pilihan: ReadonlyMap<number, string>, maks: ReadonlyMap<string, number>,
  baca: (penilaianId: string, siswaId: string) => { nilai: number | null; remedial: number | null }): BarisPratinjau[] {
  const hasil: BarisPratinjau[] = [];
  const isiAwal = new Set<string>();
  // First grades before remedials: a remedial is only valid next to a first grade.
  for (const [j, tujuan] of [...pilihan].filter(([, t]) => t).sort(([, a], [, b]) => a.slice(-1).localeCompare(b.slice(-1)))) {
    const [penilaianId, kolom] = tujuan.split(':') as [string, 'n' | 'r'];
    for (const { i, siswaId } of baris) {
      const teks = data[i]![j] ?? '';
      const n = bacaNilaiFile(teks, maks.get(penilaianId) ?? 100);
      if (n === null) continue;
      const kini = baca(penilaianId, siswaId), lama = kolom === 'n' ? kini.nilai : kini.remedial, kunci = `${penilaianId}:${siswaId}`;
      const salah = n === undefined || (kolom === 'r' && kini.nilai === null && !isiAwal.has(kunci));
      if (!salah && kolom === 'n') isiAwal.add(kunci);
      hasil.push({ siswaId, penilaianId, kolom, teks: n !== undefined && teks.includes('%') ? String(n) : teks, lama, keadaan: salah ? 'salah' : lama === null ? 'isi' : lama === n ? 'sama' : 'ganti' });
    }
  }
  return hasil;
}

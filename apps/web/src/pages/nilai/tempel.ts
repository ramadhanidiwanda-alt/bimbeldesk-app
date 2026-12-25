/*
 * Where the cells of a pasted block go. Pure (no DOM), tested in tests/tempel.test.ts.
 *
 * The heading of a copied column has to be left out, and a mark ("-", "izin", "S") belongs to the
 * first student. Getting it wrong moves every grade below to the wrong student, so nothing is
 * guessed: a first row is dropped only when it names its own column, kept only when it holds
 * grades and known marks, and in every other case the teacher is asked before anything is written.
 * The number of rows is a second hint (as many as there are students, or one more); when it
 * contradicts the text, that is a question too.
 */
import { bacaAngka, bacaTempel, kunciNama } from './hitung.js';

export interface KolomTempel { penilaian: string; komponen: string; kolom: 'n' | 'r' }
export interface SelTempel { baris: number; kolom: number; teks: string }
interface Letak { sel: SelTempel[]; /** filled cells outside the table */ lewat: number; /** the heading that was left out */ judul: string | null }
export interface HasilTempel extends Letak {
  /** "Is this first row a heading?" with the outcome of both answers. While it is set there is nothing to write. */
  tanya: { teks: string; judul: Letak; bukan: Letak } | null;
}

/** Spaces, case, accents and punctuation do not count: "UH1" is "UH 1". */
const kunci = (s: string) => kunciNama(s).replaceAll(' ', '');
const JUDUL = new Set(['nilai', 'nilaisiswa', 'nilaiangka', 'skor', 'angka', 'grade', 'grades', 'score', 'scores', 'mark', 'marks']);
const JUDUL_REMEDIAL = new Set(['remedial', 'rem', 'nilairemedial', 'remedialgrade']);
/** What teachers write instead of a grade. */
const TANDA = new Set(['s', 'i', 'a', 'x', 'sakit', 'izin', 'ijin', 'alpa', 'alpha', 'alfa', 'susulan', 'tanpaketerangan', 'tidakhadir', 'sick', 'excused', 'absent', 'missing']);

function judulUntuk(teks: string, k: KolomTempel | undefined): boolean {
  const n = kunci(teks);
  // A single letter is a mark and a number is a grade, even when an assessment has that name.
  if (n.length < 2 || !/\p{L}/u.test(n)) return false;
  if (JUDUL.has(n)) return true;
  if (!k) return false;
  const nama = [k.penilaian, `${k.komponen} ${k.penilaian}`];
  return k.kolom === 'r' ? JUDUL_REMEDIAL.has(n) || nama.some(x => n === kunci(`${x} remedial`) || n === kunci(`remedial ${x}`)) : [...nama, k.komponen].some(x => n === kunci(x));
}
/** Empty, a number, or a known mark. A date ("12/7") is none of these. */
const isian = (teks: string) => bacaAngka(teks, 1000) !== undefined || /^\d+([.,]\d+)?\s*%?$/.test(teks) || !/[\p{L}\p{N}]/u.test(teks) || TANDA.has(kunci(teks));

const kosong = (baris: string[]) => !baris.some(Boolean);
type Sifat = 'judul' | 'isi' | 'tanya';
function sifatBaris(baris: string[], di: (j: number) => KolomTempel | undefined): Sifat {
  const ada = baris.flatMap((s, j) => (s ? [{ judul: judulUntuk(s, di(j)), isi: isian(s) }] : []));
  if (ada.every(a => a.isi && !a.judul)) return 'isi';
  return ada.every(a => a.judul && !a.isi) ? 'judul' : 'tanya';
}

/**
 * `r` and `c`: the cell that has the focus. `kolom`: the columns on screen, `jumlahBaris`: the students.
 * `jawaban`: the teacher's answers so far, true for "this is a heading" (a sheet can have two heading rows).
 */
export function susunTempel(teks: string, r: number, c: number, kolom: KolomTempel[], jumlahBaris: number, jawaban: boolean[] = []): HasilTempel {
  let blok = bacaTempel(teks);
  const semua = kolom.map((_, i) => i).slice(c), judul: string[] = [], antre = [...jawaban];
  // A teacher's own sheet has one column per assessment. Remedial columns are ours, so they are
  // stepped over, unless the pasted heading itself names them.
  const lebar = Math.max(...blok.map(b => b.length)) > 1 && kolom[c]?.kolom === 'n';
  let tujuan = lebar ? semua.filter(i => kolom[i]!.kolom === 'n') : semua;
  const menyebutRemedial = (baris: string[]) => {
    const di = baris.flatMap((s, j) => (s && kolom[semua[j] ?? -1]?.kolom === 'r' ? [judulUntuk(s, kolom[semua[j]!])] : []));
    return di.length > 0 && di.every(Boolean);
  };
  const letak = (isi: string[][], ke: number[], kepala: string[]): Letak => {
    const sel: SelTempel[] = [];
    let lewat = 0;
    isi.forEach((baris, i) => baris.forEach((s, j) => {
      const k = ke[j];
      if (r + i < jumlahBaris && k !== undefined) sel.push({ baris: r + i, kolom: k, teks: s }); else if (s) lewat++;
    }));
    return { sel, lewat, judul: kepala.length ? kepala.join(', ') : null };
  };

  while (blok.length > 1) {
    // Empty rows above a heading go with it.
    let n = Math.max(0, blok.findIndex(b => !kosong(b)));
    const keJudul = lebar && menyebutRemedial(blok[n]!) ? semua : tujuan;
    let sifat = sifatBaris(blok[n]!, j => kolom[keJudul[j] ?? -1]);
    if (sifat === 'isi') n = 0;
    // Text above more of the same text is not a heading over grades.
    else if (sifat === 'tanya' && !blok.slice(n + 1).some(b => b.some(isian))) break;
    const sisa = jumlahBaris - r, terisi = blok.findLastIndex(b => !kosong(b)) + 1, pas = (x: number) => blok.length === x || terisi === x;
    const kata: Sifat | null = pas(sisa) ? 'isi' : pas(sisa + 1) ? 'judul' : null;
    if (kata && kata !== sifat) sifat = 'tanya';
    if (sifat === 'isi') break;
    const kepala = blok[n]!.filter(Boolean), berikut = blok.slice(n + 1);
    if (sifat === 'tanya') {
      const jawab = antre.shift();
      if (jawab === undefined) return { sel: [], lewat: 0, judul: null, tanya: { teks: kepala.join(', '), judul: letak(berikut, keJudul, [...judul, ...kepala]), bukan: letak(blok, tujuan, judul) } };
      if (!jawab) break;
    }
    judul.push(...kepala); blok = berikut; tujuan = keJudul;
  }
  return { ...letak(blok, tujuan, judul), tanya: null };
}

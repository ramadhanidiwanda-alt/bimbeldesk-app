import { tanggalZona } from '../api';
import { en } from './en';
import { id } from './id';
import type { Bahasa, Kamus } from '.';

/** Dictionary for a parent-facing document, independent of the language the app is shown in. */
export const kamusDokumen = (b: Bahasa | null | undefined): Kamus => (b === 'en' ? en : id);

/** "9 Dec 2026" in the document language; ISO timestamps are converted to the institution's zone first. */
export function tglDokumen(td: Kamus, s?: string | null): string {
  if (!s) return '-';
  const t = s.length > 10 && !Number.isNaN(Date.parse(s)) ? tanggalZona(new Date(s)) : s.slice(0, 10);
  const [y, m, d] = t.split('-').map(Number);
  const u = td.umum;
  return u.tanggal(d!, u.bulanPendek[(m ?? 1) - 1]!, y!);
}

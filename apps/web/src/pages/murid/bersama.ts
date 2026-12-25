// Shared data shapes and helpers for the student pages.
import { ApiError } from '../../api';
import { kamusAktif } from '../../i18n';

export interface Paket {
  id: string; muridId: string; programId: string; tipe: 'paket' | 'spp'; nama: string;
  totalPertemuan: number | null; sisa: number | null; harga: number; mulai: string;
  kedaluwarsa: string | null; kedaluwarsaEfektif: string | null; dibekukanSejak: string | null;
  status: string; perpanjangDimintaPada: string | null; perpanjanganDari: string | null;
}
export interface BarisMurid {
  id: string; nama: string; jenjang: string | null; sekolah: string | null; aktif: boolean;
  waliId: string; waliNama: string; waliMsisdn: string; paket: Paket[];
  /** Titles of the active weekly classes the student is in. */
  kelas?: string[];
}
export interface Program { id: string; nama: string; tipe: 'paket' | 'spp'; jumlahPertemuan: number | null; masaBerlakuHari: number | null; harga: number; aktif: boolean; }

export const JENJANG = [
  ...Array.from({ length: 6 }, (_, i) => `SD ${i + 1}`),
  ...Array.from({ length: 3 }, (_, i) => `SMP ${i + 7}`),
  ...Array.from({ length: 3 }, (_, i) => `SMA ${i + 10}`),
  'Lainnya',
];

/** A stored grade value ("SD 4") becomes a label in the active language. */
export const namaJenjang = (j: string) => kamusAktif().murid.jenjang.nama(j);
/** A grade from an import file ("Grade 4", "Other" or an Indonesian value) becomes the stored value ("SD 4"). */
export function nilaiJenjang(teks: string): string {
  const t = teks.trim();
  const m = /^(?:grade|kelas)\s*(\d{1,2})$/i.exec(t);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 6) return `SD ${n}`;
    if (n >= 7 && n <= 9) return `SMP ${n}`;
    if (n >= 10 && n <= 12) return `SMA ${n}`;
  }
  return /^other$/i.test(t) ? 'Lainnya' : t;
}

/** Package statuses that are still "running" (not history). */
export const STATUS_BERJALAN = ['aktif', 'dibekukan', 'belum_mulai', 'habis'];
const BERJALAN = ['aktif', 'dibekukan', 'belum_mulai'];
export const paketBerjalan = (m: BarisMurid) => m.paket.filter(p => BERJALAN.includes(p.status));

/**
 * The single definition of a student's "main package", matching the server rule (jadwal.ts, paketAktif on the
 * attendance screen and home): session packages that are active, frozen, not yet started or exhausted; sorted by
 * nearest effective expiry first; an active one is preferred, otherwise the first is taken.
 */
export function paketUtama(paket: Paket[]): Paket | null {
  const p = paket.filter(x => x.tipe === 'paket' && STATUS_BERJALAN.includes(x.status))
    .sort((a, b) => (a.kedaluwarsaEfektif ?? '').localeCompare(b.kedaluwarsaEfektif ?? ''));
  return p.find(x => x.status === 'aktif') ?? p[0] ?? null;
}
export const paketUtamaMurid = (m: BarisMurid) => paketUtama(m.paket);
export const paketHampirHabis = (m: BarisMurid) => { const u = paketUtamaMurid(m); return !!u && u.status === 'aktif' && (u.sisa ?? 99) <= 2; };
export const muridHabis = (m: BarisMurid) => {
  const u = paketUtamaMurid(m);
  return u ? u.status === 'habis' : m.paket.some(p => p.status === 'habis' || p.status === 'kedaluwarsa');
};

/** One-line summary for the student list. */
export function ringkasPaket(m: BarisMurid): { teks: string; telat?: boolean } {
  const r = kamusAktif().murid.ringkas;
  if (m.paket.some(p => p.perpanjangDimintaPada)) return { teks: r.waliMintaPerpanjang };
  const pertemuan = paketUtamaMurid(m);
  if (pertemuan) return { teks: r.sisaDari(pertemuan.sisa, pertemuan.totalPertemuan), telat: (pertemuan.sisa ?? 9) <= 2 && pertemuan.status !== 'dibekukan' };
  if (paketBerjalan(m).some(p => p.tipe === 'spp')) return { teks: r.spp };
  if (muridHabis(m)) return { teks: r.habis, telat: true };
  if (m.paket.some(p => p.status === 'kedaluwarsa')) return { teks: r.lewat, telat: true };
  return { teks: r.belumAdaPaket };
}

/** Per-field errors from a 400 response (paths like "wali.msisdn"). */
export function galatIsian(e: unknown): Record<string, string> {
  const hasil: Record<string, string> = {};
  if (e instanceof ApiError && Array.isArray(e.detail?.fields)) {
    for (const f of e.detail.fields as { path: string; message: string }[]) if (!hasil[f.path]) hasil[f.path] = f.message;
  }
  return hasil;
}

/** Learning outcome: a server code becomes a label in the active language. Never show the code itself. */
export const labelCapaian = (c: string | null | undefined): string => {
  if (!c) return '';
  const k = c.trim().toLowerCase();
  const peta = kamusAktif().murid.capaian;
  if (peta[k]) return peta[k]!;
  const t = k.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Extra classes so small buttons stay 44px on phones. */
export const KECIL_HP = 'h-11 md:h-7';

/** Student state for the status badge in the table. */
export function keadaanMurid(m: BarisMurid): 'dilepas' | 'habis' | 'hampir' | 'aktif' {
  if (!m.aktif) return 'dilepas';
  if (muridHabis(m)) return 'habis';
  if (paketHampirHabis(m)) return 'hampir';
  return 'aktif';
}

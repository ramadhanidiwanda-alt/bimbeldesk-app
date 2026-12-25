// API calls and formatting helpers. The httpOnly session cookie is sent automatically (same-origin).
// Use `get<T>(url)`, `post<T>(url, body)`, `patch`, `put`, `hapus`. Errors are thrown as ApiError;
// show them with `pesanGalat(e)` (translated into the active language).
import { bahasaAktif, kamusAktif } from './i18n';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly detail?: any) { super(code); this.name = 'ApiError'; }
}

/** Translation of one error code in the active language; `undefined` when unknown. */
export const pesanKode = (kode?: string | null): string | undefined => (kode ? (kamusAktif().galat as Record<string, string>)[kode] : undefined);

/** Any error as a sentence the user may see, in the active language. */
export function pesanGalat(e: unknown): string {
  const g = kamusAktif().galat as Record<string, string>;
  if (e instanceof ApiError) {
    const field = e.detail?.fields?.[0]?.message;
    return (field && g[field]) || g[e.code] || (e.status >= 500 ? g.GAGAL_DIPROSES! : g.permintaanGagal!);
  }
  return g.tidakTerhubung!;
}

export async function api<T = any>(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty body */ }
  // Session expired mid-use: go back to the sign-in page.
  if (res.status === 401 && !url.startsWith('/api/auth/') && !location.pathname.startsWith('/masuk')) location.assign('/masuk');
  // Signed in with Google but the institution is not made yet: finish sign-up first.
  if (res.status === 409 && data?.error === 'PERLU_LEMBAGA' && !location.pathname.startsWith('/daftar/lengkapi')) location.assign('/daftar/lengkapi');
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'GAGAL_DIPROSES', data?.detail);
  return data as T;
}
export const get = <T = any>(url: string) => api<T>('GET', url);
export const post = <T = any>(url: string, body: unknown = {}, headers?: Record<string, string>) => api<T>('POST', url, body, headers);
export const patch = <T = any>(url: string, body: unknown) => api<T>('PATCH', url, body);
export const put = <T = any>(url: string, body: unknown) => api<T>('PUT', url, body);
export const hapus = <T = any>(url: string) => api<T>('DELETE', url);

/** Query parameters from an object; empty values are dropped. `qs({q:'a',bulan:undefined})` = `?q=a`. */
export function qs(p: Record<string, string | number | boolean | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
}

// ---------- Formatting ----------
/** 150000 becomes "Rp150.000". */
export const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
/** Weekday names (Monday first) in the active language. */
export const HARI = new Proxy([] as string[], { get: (_t, k) => (kamusAktif().umum.hari as unknown as Record<PropertyKey, unknown>)[k] }) as readonly string[];
/** "9 Dec 2026" in the active language; ISO timestamps are first converted to the institution's zone. */
export const tgl = (s?: string | null) => { if (!s) return '-'; const t = s.length > 10 && !Number.isNaN(Date.parse(s)) ? tanggalZona(new Date(s)) : s.slice(0, 10); const [y, m, d] = t.split('-').map(Number); const u = kamusAktif().umum; return u.tanggal(d!, u.bulanPendek[(m ?? 1) - 1]!, y!); };
export const tglJam = (s: string) => `${tgl(s)}, ${new Date(s).toLocaleTimeString(bahasaAktif() === 'id' ? 'id-ID' : 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zona })} ${kamusAktif().umum.zonaSingkat[zona] ?? ''}`.trim();
/** "2026-12" becomes "Desember 2026". */
export const namaBulan = (p: string) => { const [y, m] = p.split('-').map(Number); const u = kamusAktif().umum; return u.bulanTahun(u.bulanPanjang[(m ?? 1) - 1]!, y!); };
/** A "YYYY-MM-DD" date becomes the weekday name, e.g. "Rabu". */
export const namaHari = (s: string) => { const [y, m, d] = s.split('-').map(Number); return kamusAktif().umum.hari[(new Date(y!, m! - 1, d).getDay() + 6) % 7]!; };
/** The institution's time zone; set by Shell after /api/saya loads. The portal uses the WIB default. */
let zona = 'Asia/Jakarta';
export const aturZona = (z?: string | null) => { if (z) zona = z; };
const bagianWaktu = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value])) as Record<string, string>;
/** The "YYYY-MM-DD" date of an instant, in the institution's zone. */
export const tanggalZona = (d: Date) => { const b = bagianWaktu(d); return `${b.year}-${b.month}-${b.day}`; };
/** Today's date in the institution's time zone, "YYYY-MM-DD". */
export const hariIni = () => tanggalZona(new Date());
/** The current time in the institution's time zone, "HH:MM". */
export const jamKini = () => { const b = bagianWaktu(new Date()); return `${b.hour}:${b.minute}`; };
export const bulanIni = () => hariIni().slice(0, 7);
export const bulanLalu = () => { const [y, m] = bulanIni().split('-').map(Number) as [number, number]; return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
/** A stored number "62812..." becomes "0812-xxxx-xxx". */
export const tampilNomor = (m?: string | null) => m ? `0${m.slice(2)}`.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3') : '-';

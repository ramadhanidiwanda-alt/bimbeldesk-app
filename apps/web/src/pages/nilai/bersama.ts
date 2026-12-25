import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, get, pesanGalat, put } from '../../api';
import { bahasaAktif } from '../../i18n';
import { useSaya } from '../../ui';
import { bacaAngka, hitungNilai, type Ambang, type AturanRemedial, type HasilNilai, type Predikat, type SelNilai } from './hitung';
import { gabungBidang, Penyimpan } from './penyimpan';

// ---------- What the API answers (packages/modules/src/nilai.ts and rapor.ts) ----------
export interface KelasInti { id: string; nama: string; tahunAjaran: string; semester: 1 | 2; tingkat: string | null; sekolah: string | null; waliKelas: string | null; ambang: Ambang; aturanRemedial: AturanRemedial; aktif: boolean }
export interface KelasRingkas extends KelasInti { jumlahSiswa: number; jumlahMapel: number; jumlahTerbit: number }
export interface Siswa { id: string; nama: string; nis: string | null; nisn: string | null; muridId: string | null; muridNama: string | null }
export interface Penilaian { id: string; nama: string; tanggal: string | null; maks: number; tryoutId: string | null }
export interface Komponen { id: string; nama: string; bobot: number; dihitung: boolean; penilaian: Penilaian[] }
export interface Mapel { id: string; nama: string; kkm: number; komponen: Komponen[] }
export interface Kelas extends KelasInti { siswa: Siswa[]; mapel: Mapel[]; tutor: { id: string; nama: string }[] }
export interface Sel extends SelNilai { penilaianId: string; siswaId: string; versi: number }
export interface Lembar { kelas: KelasInti; mapel: Mapel; siswa: Siswa[]; sel: Sel[] }
export interface MapelRapor { mapelId: string; nama: string; kkm: number; akhir: number | null; predikat: Predikat | null; tuntas: boolean | null; deskripsi: string | null }
export interface IsiRapor {
  format: 1; bahasa: 'id' | 'en'; sekolah: string; kota: string | null;
  kelas: { nama: string; tahunAjaran: string; semester: 1 | 2; tingkat: string | null; waliKelas: string | null };
  siswa: { nama: string; nis: string | null; nisn: string | null }; ambang: Ambang; mapel: MapelRapor[]; lengkap: boolean;
  sikap: { predikat: Predikat | null; deskripsi: string | null }; hadir: { sakit: number | null; izin: number | null; alpa: number | null };
  ekskul: { nama: string; keterangan: string | null }[]; catatan: string | null;
}
export interface RaporTerbit { id: string; siswaId: string; revisi: number; isi: IsiRapor; diterbitkanPada: string; kelasId?: string; terbaru?: boolean; /** taken off the parent page */ ditarikPada?: string | null }

/** "80,5" in Indonesian, "80.5" in English. */
export const angka = (n: number, b: string = bahasaAktif()) => (b === 'id' ? String(n).replace('.', ',') : String(n));
/** A number field that must hold a number: undefined when it does not. */
export const angkaWajib = (teks: string, min: number, maks: number) => { const n = bacaAngka(teks, maks); return n === null || n === undefined || n < min ? undefined : n; };
export const semuaPenilaian = (m: Mapel) => m.komponen.flatMap(k => k.penilaian.map(p => ({ ...p, komponen: k })));
export const kunciSel = (penilaianId: string, siswaId: string) => `${penilaianId}:${siswaId}`;

// ---------- Savers that outlive the page ----------
interface Rak { p: Penyimpan<any>; kelasId: string; /** null: conduct */ mapelId: string | null }
const gudang = new Map<string, Rak>();
/** Names of what was loaded, to say which cell a value was typed in after that cell is gone. */
const kenal = new Map<string, string>();
const pendengarGudang = new Set<() => void>();
let revisiGudang = 0;
let pemilikGudang = '';
const percuma = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
const hilang = (e: unknown) => e instanceof ApiError && e.status === 404;
interface Tempat { kunci: string; kelasId: string; mapelId: string | null }
function ambil<T>({ kunci, kelasId, mapelId }: Tempat, pemilik: string, buat: () => Penyimpan<T>): Penyimpan<T> {
  // Another person signed in on this tab: what the previous one left behind is not theirs to send.
  if (pemilik !== pemilikGudang) { for (const l of gudang.values()) l.p.berhenti(); gudang.clear(); kenal.clear(); pemilikGudang = pemilik; }
  const ada = gudang.get(kunci)?.p as Penyimpan<T> | undefined;
  if (ada) return ada;
  const p = buat();
  gudang.set(kunci, { p, kelasId, mapelId });
  p.langganan(() => { revisiGudang++; for (const f of pendengarGudang) f(); });
  return p;
}
/** Sends everything of a class that waits; resolves when it is saved or could not be. */
export const siramKelas = (kelasId: string) => Promise.all([...gudang.values()].filter(l => l.kelasId === kelasId).map(l => l.p.siram())).then(() => {});
export interface Sisa { mapelId: string | null; n: number }
/** What was typed in a class and is not on the server: unsent, in conflict, or not a grade. */
export const sisaKelas = (k: Kelas): Sisa[] => [...gudang.values()].filter(l => l.kelasId === k.id && l.p.belum() > 0 && (l.mapelId === null || k.mapel.some(m => m.id === l.mapelId))).map(l => ({ mapelId: l.mapelId, n: l.p.belum() }));
export interface Terbuang { rak: string; kunci: string; mapelId: string | null; nama: string[]; nilai: unknown; alasan: string }
/** The same, live, plus the values whose place is gone. */
export function useAntrean(k: Kelas): { sisa: Sisa[]; terbuang: Terbuang[]; mengerti: () => void } {
  useSyncExternalStore(f => { pendengarGudang.add(f); return () => { pendengarGudang.delete(f); }; }, () => revisiGudang);
  const milik = [...gudang].filter(([, l]) => l.kelasId === k.id);
  return { sisa: sisaKelas(k), mengerti: () => milik.forEach(([, l]) => l.p.mengerti()),
    terbuang: milik.flatMap(([rak, l]) => l.p.ditolak().map(d => ({ rak, ...d, mapelId: l.mapelId, nama: [...d.kunci.split(':').reverse(), l.mapelId ?? ''].flatMap(id => kenal.get(id) ?? []) }))) };
}
if (typeof window !== 'undefined') {
  const siramSemua = () => { for (const { p } of gudang.values()) if (!p.bersih()) void p.siram(); };
  window.addEventListener('online', siramSemua);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') siramSemua(); });
  window.addEventListener('beforeunload', e => { if ([...gudang.values()].some(({ p }) => !p.tuntas())) { siramSemua(); e.preventDefault(); } });
}

/** A saver with its data loaded; re-renders on every change. */
export function usePenyimpan<T, D>(tempat: Tempat, url: string, buat: () => Penyimpan<T>, isi: (d: D) => Iterable<[string, { nilai: T; versi: number }]>, /** whether a cell key still has a place in the data */ ada: (d: D) => (kunci: string) => boolean) {
  const { saya } = useSaya();
  const p = useMemo(() => ambil(tempat, `${saya.id}:${saya.email}`, buat), [tempat.kunci, saya.id, saya.email]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState<D | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const hidup = useRef(0);
  const muat = useCallback(async () => {
    const ini = ++hidup.current;
    // First what was left unsaved, so the answer already contains it.
    await p.siram();
    try {
      const d = await get<D>(url);
      if (ini !== hidup.current) return;
      p.muat(isi(d));
      const masih = ada(d), salah = new Map([...p.salah].filter(([q]) => masih(q.slice(0, q.lastIndexOf(':')))));
      if (salah.size !== p.salah.size) p.aturSalah(salah);
      setData(d); setGalat(null);
    }
    catch (e) { if (ini === hidup.current) setGalat(pesanGalat(e)); }
  }, [p, url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); void muat(); return () => { hidup.current++; void p.siram(); }; }, [muat, p]);
  useSyncExternalStore(p.langganan, p.versiTampil);
  return { p, data, galat, muat };
}

// ---------- The grade sheet of one subject ----------
const KOSONG: SelNilai = { nilai: null, remedial: null };
export type KolomSel = 'n' | 'r';
export interface Isian { penilaianId: string; siswaId: string; kolom: KolomSel; teks: string }
const kunciSalah = (i: Pick<Isian, 'penilaianId' | 'siswaId' | 'kolom'>) => `${kunciSel(i.penilaianId, i.siswaId)}:${i.kolom}`;

export function useLembar(mapelId: string, kelasId: string) {
  const { p, data, galat, muat } = usePenyimpan<SelNilai, Lembar>({ kunci: `nilai:${mapelId}`, kelasId, mapelId }, `/api/mapel-nilai/${mapelId}/lembar`, () => new Penyimpan<SelNilai>({
    kosong: KOSONG, sama: (a, b) => a.nilai === b.nilai && a.remedial === b.remedial, percuma, hilang, maks: 1000,
    kirim: async (sel, sumber) => {
      const j = await put<{ tersimpan: Omit<Sel, 'nilai' | 'remedial'>[]; bentrok: Sel[]; ditolak: { penilaianId: string; siswaId: string; alasan: string }[] }>(`/api/mapel-nilai/${mapelId}/nilai`, { sumber, sel: sel.map(s => { const [penilaianId, siswaId] = s.kunci.split(':'); return { penilaianId, siswaId, ...s.nilai, versi: s.versi }; }) });
      return { tersimpan: j.tersimpan.map(s => ({ kunci: kunciSel(s.penilaianId, s.siswaId), versi: s.versi })), bentrok: j.bentrok.map(s => ({ kunci: kunciSel(s.penilaianId, s.siswaId), nilai: { nilai: s.nilai, remedial: s.remedial }, versi: s.versi })),
        ditolak: j.ditolak.map(s => ({ kunci: kunciSel(s.penilaianId, s.siswaId), alasan: s.alasan })) };
    },
  }), d => {
    kenal.set(d.mapel.id, d.mapel.nama);
    for (const s of [...d.siswa, ...semuaPenilaian(d.mapel)]) kenal.set(s.id, s.nama);
    return d.sel.map(s => [kunciSel(s.penilaianId, s.siswaId), { nilai: { nilai: s.nilai, remedial: s.remedial }, versi: s.versi }]);
  }, d => { const siswa = new Set(d.siswa.map(s => s.id)), penilaian = new Set(semuaPenilaian(d.mapel).map(q => q.id)); return k => { const [a, b] = k.split(':'); return penilaian.has(a!) && siswa.has(b!); }; });

  // Typed or pasted text that is not a grade is kept in the saver (`p.salah`): shown in red, never sent, still there after a visit to another tab.
  // In a ref, because rows of the sheet are memoised and may hold functions from an earlier render.
  const urung = useRef<{ sel: [string, SelNilai, number][]; salah: ReadonlyMap<string, string> }[]>([]);
  useEffect(() => { urung.current = []; }, [mapelId]);
  const maks = useMemo(() => new Map(data ? semuaPenilaian(data.mapel).map(x => [x.id, x.maks]) : []), [data]);

  /** Writes text into cells. `catat` makes it one step for undo; `versi` is where an edit of one cell began. Returns how many were accepted. */
  const tulis = (isian: Isian[], { catat = true, tunda, sumber, versi }: { catat?: boolean; tunda?: number; sumber?: string; versi?: number } = {}) => {
    const baru = new Map<string, SelNilai>(), salah = p.salah, buruk = new Map(salah);
    let diterima = 0;
    // First grades before remedials, so a pasted block with both columns works in any order.
    for (const i of [...isian].sort((a, b) => a.kolom.localeCompare(b.kolom))) {
      const k = kunciSel(i.penilaianId, i.siswaId), kini = baru.get(k) ?? p.baca(k);
      const n = bacaAngka(i.teks, maks.get(i.penilaianId) ?? 100);
      if (n === undefined || (i.kolom === 'r' && n !== null && kini.nilai === null)) { buruk.set(kunciSalah(i), i.teks); continue; }
      buruk.delete(kunciSalah(i));
      if (i.kolom === 'n' && n === null) buruk.delete(`${k}:r`);
      baru.set(k, i.kolom === 'r' ? { ...kini, remedial: n } : { nilai: n, remedial: n === null ? null : kini.remedial });
      if (n !== null) diterima++;
    }
    if (catat) catatUrung([...baru.keys()].map(k => [k, p.baca(k), p.dasar(k)]));
    if (buruk.size || salah.size) p.aturSalah(buruk);
    if (baru.size) p.ubah([...baru].map(([k, v]) => [k, v, versi] as const), { ...tunda !== undefined && { tunda }, ...sumber && { sumber } });
    return diterima;
  };
  const catatUrung = (sel: [string, SelNilai, number][]) => { urung.current = [...urung.current.slice(-49), { sel, salah: p.salah }]; };
  const urungkan = () => { const l = urung.current.pop(); if (!l) return false; p.aturSalah(l.salah); p.ubah(l.sel); return true; };
  const bacaSalah = (penilaianId: string, siswaId: string, kolom: KolomSel) => p.salah.get(kunciSalah({ penilaianId, siswaId, kolom }));
  /** One student's result. A cell with invalid text counts as empty, because it is not a grade. */
  const hitung = (siswaId: string): HasilNilai => hitungNilai({ kkm: data!.mapel.kkm, ambang: data!.kelas.ambang, aturanRemedial: data!.kelas.aturanRemedial, komponen: data!.mapel.komponen },
    id => (bacaSalah(id, siswaId, 'n') !== undefined ? KOSONG : p.baca(kunciSel(id, siswaId))));
  return { p, data, galat, muat, tulis, catatUrung, urungkan, hitung, bacaSalah, jumlahSalah: p.salah.size };
}
export type LembarHidup = ReturnType<typeof useLembar>;

// ---------- Conduct, absences and notes ----------
export interface IsiCatatan { sikapPredikat: Predikat | null; sikapDeskripsi: string | null; sakit: number | null; izin: number | null; alpa: number | null; ekskul: { nama: string; keterangan: string | null }[]; catatan: string | null }
type BarisCatatan = IsiCatatan & { siswaId: string; versi: number };
export const CATATAN_KOSONG: IsiCatatan = { sikapPredikat: null, sikapDeskripsi: null, sakit: null, izin: null, alpa: null, ekskul: [], catatan: null };
const isiCatatan = ({ siswaId: _s, versi: _v, ...isi }: BarisCatatan): IsiCatatan => isi;
const rapi = (s: string | null) => s?.trim() || null;
/** What is sent: trimmed, and activities without a name left out until they have one. */
const siapKirim = (c: IsiCatatan): IsiCatatan => ({ ...c, sikapDeskripsi: rapi(c.sikapDeskripsi), catatan: rapi(c.catatan), ekskul: c.ekskul.filter(e => e.nama.trim()).map(e => ({ nama: e.nama.trim(), keterangan: rapi(e.keterangan) })) });
const rapikan = (v: unknown) => (typeof v === 'string' ? rapi(v) : Array.isArray(v) ? siapKirim({ ...CATATAN_KOSONG, ekskul: v }).ekskul : v ?? null);
export const samaBidang = (a: unknown, b: unknown) => JSON.stringify(rapikan(a)) === JSON.stringify(rapikan(b));
const urai = (c: IsiCatatan) => JSON.stringify([c.sikapPredikat, c.sikapDeskripsi, c.sakit, c.izin, c.alpa, c.ekskul.map(e => [e.nama, e.keterangan]), c.catatan]);
export function useCatatan(kelasId: string) {
  return usePenyimpan<IsiCatatan, BarisCatatan[]>({ kunci: `catatan:${kelasId}`, kelasId, mapelId: null }, `/api/kelas-nilai/${kelasId}/catatan`, () => new Penyimpan<IsiCatatan>({
    kosong: CATATAN_KOSONG, sama: (a, b) => urai(a) === urai(b), percuma, hilang, maks: 100,
    // Two people may fill in different fields of the same student; only the same field is a conflict.
    gabung: (d, m, t) => gabungBidang(d, m, t, samaBidang), tahanMilikku: true,
    kirim: async sel => {
      const j = await put<{ tersimpan: { siswaId: string; versi: number }[]; bentrok: BarisCatatan[]; ditolak: { siswaId: string; alasan: string }[] }>(`/api/kelas-nilai/${kelasId}/catatan`, { catatan: sel.map(s => ({ siswaId: s.kunci, ...siapKirim(s.nilai), versi: s.versi })) });
      return { tersimpan: j.tersimpan.map(s => ({ kunci: s.siswaId, versi: s.versi })), bentrok: j.bentrok.map(b => ({ kunci: b.siswaId, nilai: isiCatatan(b), versi: b.versi })), ditolak: j.ditolak.map(d => ({ kunci: d.siswaId, alasan: d.alasan })) };
    },
  }), d => d.map(b => [b.siswaId, { nilai: isiCatatan(b), versi: b.versi }]), d => { const siswa = new Set(d.map(b => b.siswaId)); return k => siswa.has(k); });
}

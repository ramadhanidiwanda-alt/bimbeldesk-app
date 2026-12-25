// Month calendar of the Schedule page: real dated sessions (recurring schedules projected onto dates,
// extra and make-up sessions, cancellations), what still needs attendance, load and clashes, and a day
// agenda to act from (open attendance, cancel, add a session on that date).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertTriangle, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, ClipboardCheck, Clock, Users, XCircle } from 'lucide-react';
import { hariIni, jamKini, post, qs } from '../../api';
import { Galat, Konfirmasi, Kosong, Tombol, useAksi, useData, useToast } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { geserHari } from '@/components/pola/Tanggal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SpandukLibur, type Libur } from './Libur';

export type StatusKalender = 'batal' | 'selesai' | 'sebagian' | 'belum_dicatat' | 'akan_datang';
interface Item {
  sesiId: string | null; jadwalId: string | null; tanggal: string; jamMulai: string; durasiMenit: number; judul: string;
  tutorId: string; tutorNama: string; jumlahMurid: number; tambahan: boolean; pengganti: boolean; status: StatusKalender; bentrok: boolean;
}
interface Kalender { dari: string; sampai: string; hariIni: string; item: Item[]; libur?: Libur[]; aturanLibur?: 'tandai' | 'lewati' }
interface SesiHari {
  id: string; judul: string; jamMulai: string; durasiMenit: number; pengganti: boolean; batal: boolean; tutorId: string; tutorNama: string;
  murid: { muridId: string; nama: string; status: string | null }[];
}

const SEMUA = '__semua__', TAMBAHAN = '__tambahan__';
const PERLU_ABSEN = (s: StatusKalender) => s === 'belum_dicatat' || s === 'sebagian';

// ---------- Dates ----------
const pecah = (b: string) => b.split('-').map(Number) as [number, number];
export const bulanIni = () => hariIni().slice(0, 7);
export const geserBulan = (b: string, n: number) => { const [y, m] = pecah(b); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const bulanSah = (b: string | null): b is string => !!b && /^\d{4}-(0[1-9]|1[0-2])$/.test(b);
/** Monday on or before the 1st, and the 42 days of a 6-week grid. */
function gridBulan(b: string) {
  const [y, m] = pecah(b);
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const awal = geserHari(`${b}-01`, -offset);
  return Array.from({ length: 42 }, (_, i) => geserHari(awal, i));
}
const selisih = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);
const menit = (j: string) => { const [h, m] = j.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };
const jamAkhir = (j: string, d: number) => { const t = (menit(j) + d) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const satuDesimal = (n: number) => Math.round(n * 10) / 10;
const hariIso = (t: string) => { const [y, m, d] = t.split('-').map(Number); return (new Date(y!, m! - 1, d).getDay() + 6) % 7; };

// ---------- Colours: one stable colour per tutor (or per class in private mode) ----------
const warna = (i: number) => `var(--chart-${(i % 5) + 1})`;
function usePalet(item: Item[], bimbel: boolean) {
  return useMemo(() => {
    const kunci = (i: Item) => bimbel ? i.tutorId : (i.jadwalId ?? TAMBAHAN);
    const label = new Map<string, string>();
    for (const i of item) if (!label.has(kunci(i))) label.set(kunci(i), bimbel ? i.tutorNama : i.tambahan ? '' : i.judul);
    const urut = [...label.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const peta = new Map(urut.map(([k], n) => [k, warna(n)]));
    return { warnaDari: (i: Item) => peta.get(kunci(i)) ?? warna(0), legenda: urut.map(([k, l]) => ({ k, l, w: peta.get(k)! })) };
  }, [item, bimbel]);
}

function StatusIkon({ s, className }: { s: StatusKalender; className?: string }) {
  const I = s === 'selesai' ? CheckCircle2 : s === 'batal' ? XCircle : PERLU_ABSEN(s) ? AlertTriangle : CircleDashed;
  return <I aria-hidden className={cn('size-3.5 shrink-0', s === 'selesai' && 'text-success', s === 'batal' && 'text-muted-foreground', PERLU_ABSEN(s) && 'text-destructive', s === 'akan_datang' && 'text-muted-foreground', className)} />;
}
function BadgeStatus({ s }: { s: StatusKalender }) {
  const t = useT().jadwal.bulan;
  return <Badge variant="outline" className={cn('gap-1 font-normal',
    s === 'selesai' && 'border-success/30 bg-success-soft text-success', PERLU_ABSEN(s) && 'border-destructive/30 bg-danger-soft text-destructive',
    s === 'batal' && 'text-muted-foreground line-through')}>
    <StatusIkon s={s} />{t.status[s]}
  </Badge>;
}

// ---------- Month picker ----------
function PilihBulanTahun({ bulan, onUbah }: { bulan: string; onUbah: (b: string) => void }) {
  const { jadwal: { bulan: t }, umum } = useT();
  const [buka, setBuka] = useState(false);
  const [tahun, setTahun] = useState(pecah(bulan)[0]);
  useEffect(() => { if (buka) setTahun(pecah(bulan)[0]); }, [buka, bulan]);
  const [y, m] = pecah(bulan);
  return <Popover open={buka} onOpenChange={setBuka}>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" className="h-11 px-2 text-lg font-semibold md:h-9" aria-label={t.pilihBulan}>{umum.bulanPanjang[m - 1]} {y}</Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-72 p-3">
      <div className="mb-2 flex items-center justify-between">
        <Button type="button" variant="ghost" size="icon" onClick={() => setTahun(x => x - 1)} aria-label={t.tahunLalu}><ChevronLeft /></Button>
        <span className="font-semibold tabular">{tahun}</span>
        <Button type="button" variant="ghost" size="icon" onClick={() => setTahun(x => x + 1)} aria-label={t.tahunDepan}><ChevronRight /></Button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {umum.bulanPendek.map((nama, i) => {
          const b = `${tahun}-${String(i + 1).padStart(2, '0')}`;
          return <Button key={b} type="button" size="sm" variant={b === bulan ? 'default' : b === bulanIni() ? 'secondary' : 'ghost'}
            onClick={() => { onUbah(b); setBuka(false); }} aria-pressed={b === bulan}>{nama}</Button>;
        })}
      </div>
    </PopoverContent>
  </Popover>;
}

function Saring({ label, nilai, onUbah, opsi }: { label: string; nilai: string; onUbah: (v: string) => void; opsi: { v: string; l: string }[] }) {
  return <Select value={nilai} onValueChange={onUbah}>
    <SelectTrigger aria-label={label} className={cn('h-11 w-auto min-w-36 shrink-0 bg-card sm:w-44 md:h-9', nilai !== SEMUA && 'border-primary/40 bg-secondary')}><SelectValue /></SelectTrigger>
    <SelectContent>{opsi.map(o => <SelectItem key={o.v} value={o.v}>{o.l}</SelectItem>)}</SelectContent>
  </Select>;
}

// ---------- Page section ----------
export function KalenderBulan({ bulan, setBulan, bimbel, pengelola, segar, onTambah }: {
  bulan: string; setBulan: (b: string) => void; bimbel: boolean; pengelola: boolean;
  /** Changes when something outside changed the sessions (e.g. an extra session was added). */
  segar: number;
  onTambah: (tanggal: string) => void;
}) {
  const { jadwal: tj, umum } = useT();
  const t = tj.bulan;
  const hp = useIsMobile();
  const hari = useMemo(() => gridBulan(bulan), [bulan]);
  const data = useData<Kalender>(`/api/kalender${qs({ dari: hari[0], sampai: hari[41] })}`);
  useEffect(() => { if (segar) void data.muat(); }, [segar]); // eslint-disable-line react-hooks/exhaustive-deps

  const [tutor, setTutor] = useState(SEMUA);
  const [kelas, setKelas] = useState(SEMUA);
  const [status, setStatus] = useState(SEMUA);
  const kini = hariIni();
  const [pilih, setPilih] = useState(() => kini.startsWith(bulan) ? kini : `${bulan}-01`);
  const [lembar, setLembar] = useState(false);
  const fokus = useRef(false);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!pilih.startsWith(bulan)) setPilih(kini.startsWith(bulan) ? kini : `${bulan}-01`); }, [bulan]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keyboard moves keep focus on the chosen day, also across months (wait until the new month has rendered).
  const siap = data.data?.dari === hari[0];
  useEffect(() => {
    if (!fokus.current || !siap || !pilih.startsWith(bulan)) return;
    const el = grid.current?.querySelector<HTMLElement>(`[data-tanggal="${pilih}"]`);
    if (el) { fokus.current = false; el.focus(); }
  }, [pilih, bulan, siap]);

  const semua = data.data?.item ?? [];
  const { warnaDari, legenda } = usePalet(semua, bimbel);
  const lolos = useMemo(() => semua.filter(i =>
    (tutor === SEMUA || i.tutorId === tutor) && (kelas === SEMUA || (kelas === TAMBAHAN ? !i.jadwalId : i.jadwalId === kelas)) && (status === SEMUA || i.status === status)), [semua, tutor, kelas, status]);
  const perHari = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of lolos) m.set(i.tanggal, [...(m.get(i.tanggal) ?? []), i]);
    return m;
  }, [lolos]);
  const bulanItem = lolos.filter(i => i.tanggal.startsWith(bulan));
  const jalan = bulanItem.filter(i => i.status !== 'batal');
  const lewat = jalan.filter(i => i.status !== 'akan_datang');
  const persen = lewat.length ? Math.round(100 * lewat.filter(i => i.status === 'selesai').length / lewat.length) : null;
  const belum = jalan.filter(i => PERLU_ABSEN(i.status)).length;
  const jamHari = (d: string) => (perHari.get(d) ?? []).filter(i => i.status !== 'batal').reduce((s, i) => s + i.durasiMenit, 0) / 60;
  const maksJam = Math.max(1, ...hari.filter(d => d.startsWith(bulan)).map(jamHari));
  const perTutor = useMemo(() => {
    const m = new Map<string, { nama: string; jam: number; sesi: number; w: string }>();
    for (const i of jalan) { const x = m.get(i.tutorId) ?? { nama: i.tutorNama, jam: 0, sesi: 0, w: warnaDari(i) }; x.jam += i.durasiMenit / 60; x.sesi++; m.set(i.tutorId, x); }
    return [...m.values()].sort((a, b) => b.jam - a.jam);
  }, [jalan, warnaDari]);
  const maksTutor = Math.max(1, ...perTutor.map(p => p.jam));

  const opsiTutor = useMemo(() => [...new Map(semua.map(i => [i.tutorId, i.tutorNama])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [semua]);
  const opsiKelas = useMemo(() => [...new Map(semua.filter(i => i.jadwalId).map(i => [i.jadwalId!, i.judul])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [semua]);
  const adaSaring = tutor !== SEMUA || kelas !== SEMUA || status !== SEMUA;
  const [y, m] = pecah(bulan);
  const namaBulan = `${umum.bulanPanjang[m - 1]} ${y}`;

  const pindah = (tanggal: string, beri = true) => {
    if (!tanggal.startsWith(bulan)) setBulan(tanggal.slice(0, 7));
    fokus.current = beri; setPilih(tanggal);
  };
  const tombolHari = (e: KeyboardEvent<HTMLButtonElement>, tanggal: string) => {
    const langkah: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in langkah) { e.preventDefault(); pindah(geserHari(tanggal, langkah[e.key]!)); }
    else if (e.key === 'Home') { e.preventDefault(); pindah(geserHari(tanggal, -hariIso(tanggal))); }
    else if (e.key === 'End') { e.preventDefault(); pindah(geserHari(tanggal, 6 - hariIso(tanggal))); }
    else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); const b = geserBulan(tanggal.slice(0, 7), e.key === 'PageUp' ? -1 : 1); pindah(`${b}-${tanggal.slice(8)}`.replace(/-(3[01]|29)$/, '-28')); }
  };
  const bukaHari = (tanggal: string) => { setPilih(tanggal); if (!hp) setLembar(true); };
  const muatUlang = () => void data.muat();
  // National holidays in range (built-in list), and a counter that reloads the day agenda after cancelling them.
  const liburPer = useMemo(() => new Map((data.data?.libur ?? []).map(l => [l.tanggal, l])), [data.data]);
  const [segarAgenda, setSegarAgenda] = useState(0);
  const spanduk = (d: string) => { const l = liburPer.get(d); return l ? <SpandukLibur libur={l} pengelola={pengelola} aturan={data.data?.aturanLibur ?? 'tandai'}
    adaSesi={(perHari.get(d) ?? []).some(i => i.status !== 'batal')} onBerubah={() => { muatUlang(); setSegarAgenda(n => n + 1); }} /> : null; };

  const kepala = <div className="flex flex-wrap items-center gap-2">
    <div className="flex items-center gap-1">
      <Button type="button" variant="outline" size="icon" className="size-11 md:size-9" onClick={() => setBulan(geserBulan(bulan, -1))} aria-label={t.sebelumnya}><ChevronLeft /></Button>
      <Button type="button" variant="outline" size="icon" className="size-11 md:size-9" onClick={() => setBulan(geserBulan(bulan, 1))} aria-label={t.berikutnya}><ChevronRight /></Button>
      <Button type="button" variant="outline" className="h-11 md:h-9" disabled={bulan === bulanIni() && pilih === kini} onClick={() => { setBulan(bulanIni()); setPilih(kini); }}>{t.hariIni}</Button>
    </div>
    <PilihBulanTahun bulan={bulan} onUbah={setBulan} />
    {/* Phones: one scrollable row of filters, so the grid stays near the top. */}
    <div className="-mx-4 flex w-[calc(100%+2rem)] gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:ml-auto sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
      {bimbel && pengelola && opsiTutor.length > 1 && <Saring label={t.saring.tutor} nilai={tutor} onUbah={setTutor}
        opsi={[{ v: SEMUA, l: t.saring.semuaTutor }, ...opsiTutor.map(([v, l]) => ({ v, l }))]} />}
      {opsiKelas.length > 1 && <Saring label={t.saring.kelas} nilai={kelas} onUbah={setKelas}
        opsi={[{ v: SEMUA, l: t.saring.semuaKelas }, ...opsiKelas.map(([v, l]) => ({ v, l })), { v: TAMBAHAN, l: t.saring.tambahan }]} />}
      <Saring label={t.saring.status} nilai={status} onUbah={setStatus}
        opsi={[{ v: SEMUA, l: t.saring.semuaStatus }, ...(['belum_dicatat', 'sebagian', 'selesai', 'akan_datang', 'batal'] as const).map(s => ({ v: s, l: t.status[s]! }))]} />
      {adaSaring && <Button type="button" variant="ghost" className="h-11 shrink-0 md:h-9" onClick={() => { setTutor(SEMUA); setKelas(SEMUA); setStatus(SEMUA); }}>{t.saring.reset}</Button>}
    </div>
  </div>;

  if (data.data === null) return <div className="grid min-w-0 grid-cols-1 gap-4">
    {kepala}
    {data.galat ? <Galat teks={data.galat} onCobaLagi={muatUlang} /> : <div role="status" aria-label={umum.memuat} className="grid gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      <div className="grid grid-cols-7 gap-1">{Array.from({ length: 42 }, (_, i) => <Skeleton key={i} className="h-14 rounded-md md:h-28" />)}</div>
    </div>}
  </div>;

  const kosongBulan = semua.filter(i => i.tanggal.startsWith(bulan)).length === 0;

  return <div className="grid min-w-0 grid-cols-1 gap-4">
    {kepala}
    {data.galat && <Galat teks={data.galat} onCobaLagi={muatUlang} />}

    {/* At a glance: what this month holds and what still needs doing */}
    <section aria-label={t.ringkasan.judul(namaBulan)} className="grid grid-cols-4 gap-2 md:gap-3">
      <Ubin label={t.ringkasan.sesi} nilai={jalan.length} />
      <Ubin label={t.ringkasan.jam} nilai={satuDesimal(jalan.reduce((s, i) => s + i.durasiMenit, 0) / 60)} />
      <Ubin label={t.ringkasan.batal} nilai={bulanItem.length - jalan.length} redup={bulanItem.length === jalan.length} />
      <div className="grid content-start gap-1 rounded-xl border bg-card p-2.5 shadow-xs md:gap-1.5 md:p-4">
        <span className="text-xs leading-tight text-muted-foreground md:text-sm">{t.ringkasan.tercatat}</span>
        <span className="text-lg font-semibold tabular md:text-2xl">{persen === null ? '–' : `${persen}%`}</span>
        <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><span className={cn('block h-full rounded-full', persen === 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${persen ?? 0}%` }} /></span>
        <span className={cn('hidden text-xs md:block', belum ? 'text-destructive' : 'text-muted-foreground')}>{lewat.length === 0 ? t.ringkasan.belumAda : belum ? t.ringkasan.belum(belum) : t.ringkasan.semuaTercatat}</span>
      </div>
    </section>

    {kosongBulan && !data.memuat && <Kosong ikon={CalendarPlus} judul={t.kosongJudul} ket={t.kosongKet}
      aksi={<Tombol varian="utama" onClick={() => onTambah(kini.startsWith(bulan) ? kini : `${bulan}-01`)}><CalendarPlus />{tj.sesiTambahan}</Tombol>} />}
    {!kosongBulan && adaSaring && bulanItem.length === 0 && <p className="rounded-xl border border-dashed bg-card/60 px-4 py-3 text-center text-sm text-muted-foreground">{t.kosongSaring}</p>}

    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
      {/* The grid */}
      <div ref={grid} role="grid" aria-label={t.grid(namaBulan)} aria-busy={data.memuat || undefined} className="grid min-w-0 gap-1 rounded-xl border bg-card p-1.5 shadow-xs md:p-2">
        <div role="row" className="grid grid-cols-7 gap-1">
          {umum.hariPendek.map((h, i) => <div key={h} role="columnheader" className={cn('py-1 text-center text-xs font-medium text-muted-foreground', i >= 5 && 'text-muted-foreground/70')}>{h}</div>)}
        </div>
        {Array.from({ length: 6 }, (_, r) => <div key={r} role="row" className="grid grid-cols-7 gap-1">
          {hari.slice(r * 7, r * 7 + 7).map((d, c) => {
            const isi = (perHari.get(d) ?? []).slice().sort((a, b) => a.jamMulai.localeCompare(b.jamMulai));
            const diBulan = d.startsWith(bulan), ini = d === kini, dipilih = d === pilih;
            const nBelum = isi.filter(i => PERLU_ABSEN(i.status)).length, bentrok = isi.some(i => i.bentrok);
            const jalanHari = isi.filter(i => i.status !== 'batal');
            const beban = jamHari(d) / maksJam;
            const libur = liburPer.get(d);
            return <div key={d} role="gridcell" aria-selected={dipilih} className="min-w-0">
              <button type="button" data-tanggal={d} tabIndex={dipilih ? 0 : -1}
                aria-label={`${t.hariAria(umum.hari[c]!, `${Number(d.slice(8))} ${umum.bulanPanjang[Number(d.slice(5, 7)) - 1]}`, jalanHari.length, nBelum, bentrok)}${libur ? `. ${libur.nama}` : ''}`}
                title={libur?.nama}
                onClick={() => bukaHari(d)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bukaHari(d); } else tombolHari(e, d); }}
                className={cn('relative flex h-14 w-full flex-col items-stretch gap-0.5 overflow-hidden rounded-md border border-transparent p-1 text-left transition-colors md:h-28 md:p-1.5',
                  'hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                  c >= 5 && 'bg-muted/40', !diBulan && 'opacity-45', dipilih && 'border-primary bg-secondary/70', ini && 'ring-1 ring-primary/40')}>
                <span className="flex items-center gap-1">
                  <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular', libur && !ini && 'text-destructive', ini && 'bg-primary text-primary-foreground')}>{Number(d.slice(8))}</span>
                  {libur && <span aria-hidden className="hidden min-w-0 truncate text-[0.65rem] font-medium text-destructive md:block">{libur.nama}</span>}
                  {/* Narrow phone cells: the missing-attendance count wins over the clash icon (the agenda still shows both). */}
                  {bentrok && <AlertTriangle aria-hidden className={cn('size-3.5 shrink-0 text-warning', nBelum > 0 && 'hidden md:block')} />}
                  {nBelum > 0 && <span aria-hidden className="ml-auto grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.65rem] font-semibold text-white tabular">{nBelum}</span>}
                </span>
                {/* Phones: dots */}
                <span aria-hidden className="flex flex-wrap gap-0.5 px-0.5 md:hidden">
                  {isi.slice(0, 4).map((i, n) => <span key={n} className={cn('size-1.5 rounded-full', i.status === 'batal' && 'opacity-40')} style={{ background: warnaDari(i) }} />)}
                  {isi.length > 4 && <span className="text-[0.6rem] leading-none text-muted-foreground">+</span>}
                </span>
                {/* Wider screens: chips */}
                <span aria-hidden className="hidden min-w-0 flex-col gap-0.5 md:flex">
                  {isi.slice(0, 3).map((i, n) => <span key={n}
                    className={cn('flex min-w-0 items-center gap-1 rounded-sm border-l-2 px-1 py-px text-[0.7rem] leading-tight', i.status === 'batal' && 'text-muted-foreground line-through opacity-60')}
                    style={{ borderColor: warnaDari(i), background: `color-mix(in oklab, ${warnaDari(i)} 12%, transparent)` }}>
                    <span className="shrink-0 tabular text-muted-foreground">{i.jamMulai}</span>
                    <span className="truncate font-medium">{i.judul}</span>
                    {PERLU_ABSEN(i.status) && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-destructive" />}
                  </span>)}
                  {isi.length > 3 && <span className="px-1 text-[0.7rem] text-muted-foreground">{t.lebih(isi.length - 3)}</span>}
                </span>
                {beban > 0 && diBulan && <span aria-hidden className="absolute inset-x-1 bottom-0.5 h-0.5 rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary/60" style={{ width: `${Math.max(8, beban * 100)}%` }} /></span>}
              </button>
            </div>;
          })}
        </div>)}
      </div>

      {/* Phones: the chosen day's agenda right under the grid. Wider screens: a side sheet. */}
      {hp && <section aria-label={tanggalPanjang(pilih, umum)} className="grid min-w-0 gap-3">
        <h2 className="text-base font-semibold">{tanggalPanjang(pilih, umum)}</h2>
        {spanduk(pilih)}
        <Agenda key={`${pilih}-${segarAgenda}`} tanggal={pilih} item={perHari.get(pilih) ?? []} warnaDari={warnaDari} bimbel={bimbel} onTambah={onTambah} onBerubah={muatUlang} />
      </section>}

      {/* Side column: colour key and hours per tutor */}
      <aside className="grid content-start gap-3">
        {legenda.length > 0 && <section aria-label={t.legenda} className="grid gap-2 rounded-xl border bg-card p-3 shadow-xs">
          <h3 className="text-sm font-semibold">{t.legenda}</h3>
          <ul className="flex flex-wrap gap-x-3 gap-y-1.5 lg:grid">
            {legenda.map(l => <li key={l.k} className="flex min-w-0 items-center gap-2 text-sm"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: l.w }} /><span className="truncate">{l.l || t.tambahanLabel}</span></li>)}
          </ul>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />{t.bentrok}</p>
        </section>}
        {bimbel && perTutor.length > 1 && <section aria-label={t.ringkasan.perTutor} className="grid gap-2 rounded-xl border bg-card p-3 shadow-xs">
          <h3 className="text-sm font-semibold">{t.ringkasan.perTutor}</h3>
          <ul className="grid gap-2">{perTutor.map(p => <li key={p.nama} className="grid gap-1">
            <span className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate">{p.nama}</span><span className="shrink-0 text-xs text-muted-foreground tabular">{t.ringkasan.jamPendek(satuDesimal(p.jam))} · {t.ringkasan.sesiN(p.sesi)}</span></span>
            <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${(p.jam / maksTutor) * 100}%`, background: p.w }} /></span>
          </li>)}</ul>
        </section>}
      </aside>
    </div>

    {!hp && <Sheet open={lembar} onOpenChange={setLembar}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
          <SheetHeader className="border-b">
            <SheetTitle>{tanggalPanjang(pilih, umum)}</SheetTitle>
            <SheetDescription>{t.grid(namaBulan)}</SheetDescription>
          </SheetHeader>
          <div className="grid gap-3 p-4">
            {lembar && spanduk(pilih)}
            {lembar && <Agenda key={`${pilih}-${segarAgenda}`} tanggal={pilih} item={perHari.get(pilih) ?? []} warnaDari={warnaDari} bimbel={bimbel} onTambah={d => { setLembar(false); onTambah(d); }} onBerubah={muatUlang} />}
          </div>
        </SheetContent>
      </Sheet>}
  </div>;
}

const tanggalPanjang = (d: string, umum: { hari: readonly string[]; bulanPanjang: readonly string[] }) =>
  `${umum.hari[hariIso(d)]}, ${Number(d.slice(8))} ${umum.bulanPanjang[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

function Ubin({ label, nilai, redup }: { label: string; nilai: number; redup?: boolean }) {
  return <div className="grid content-start gap-1 rounded-xl border bg-card p-2.5 shadow-xs md:p-4">
    <span className="text-xs leading-tight text-muted-foreground md:text-sm">{label}</span>
    <span className={cn('text-lg font-semibold tabular md:text-2xl', redup && 'text-muted-foreground')}>{nilai}</span>
  </div>;
}

// ---------- Day agenda ----------
/** Sessions can only be created (materialized) from 60 days back to 30 days ahead, like the Today screen. */
const dalamJangkauan = (d: string) => { const n = selisih(hariIni(), d); return n >= -60 && n <= 30; };

function Agenda({ tanggal, item, warnaDari, bimbel, onTambah, onBerubah }: {
  tanggal: string; item: Item[]; warnaDari: (i: Item) => string; bimbel: boolean; onTambah: (d: string) => void; onBerubah: () => void;
}) {
  const t = useT().jadwal.bulan;
  const bisa = dalamJangkauan(tanggal);
  const hasil = useData<SesiHari[]>(bisa ? `/api/hari-ini${qs({ tanggal })}` : null);
  const { tampil } = useToast();
  const batal = useAksi();
  // Opening a day creates its sessions: let the month refresh once so ids and counts are current.
  const sudah = useRef(false);
  useEffect(() => { if (hasil.data && !sudah.current) { sudah.current = true; if (item.some(i => !i.sesiId)) onBerubah(); } }, [hasil.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const tambah = <Tombol onClick={() => onTambah(tanggal)} className="w-full"><CalendarPlus />{t.agenda.tambah}</Tombol>;
  const lewat = (jam: string, durasi: number) => tanggal < hariIni() || (tanggal === hariIni() && jamAkhir(jam, durasi) <= jamKini());
  const statusSesi = (s: SesiHari): StatusKalender => {
    if (s.batal) return 'batal';
    const n = s.murid.length, k = s.murid.filter(m => m.status).length;
    if (n > 0 && k >= n) return 'selesai';
    if (k > 0) return 'sebagian';
    return lewat(s.jamMulai, s.durasiMenit) ? (n === 0 ? 'selesai' : 'belum_dicatat') : 'akan_datang';
  };
  const warnaSesi = (s: SesiHari) => {
    const cocok = item.find(i => i.sesiId === s.id) ?? item.find(i => i.judul === s.judul && i.tutorId === s.tutorId);
    return cocok ? warnaDari(cocok) : 'var(--chart-5)';
  };

  if (!bisa) return <div className="grid gap-3">
    <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">{t.agenda.diLuarJangkauan}</p>
    {item.length === 0 ? <p className="text-sm text-muted-foreground">{t.agenda.kosong}</p>
      : <ul className="grid gap-2">{item.map((i, n) => <BarisAgenda key={n} warna={warnaDari(i)} jam={i.jamMulai} durasi={i.durasiMenit} judul={i.judul}
        tutor={bimbel ? i.tutorNama : null} murid={i.jumlahMurid} status={i.status} bentrok={i.bentrok} tambahan={i.tambahan} pengganti={i.pengganti} />)}</ul>}
  </div>;

  if (hasil.data === null) return hasil.galat ? <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} />
    : <div className="grid gap-2" role="status">{Array.from({ length: Math.max(1, Math.min(3, item.length)) }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>;

  const sesi = hasil.data;
  return <div className="grid gap-3">
    {sesi.length === 0 ? <p className="rounded-xl border border-dashed bg-card/60 px-4 py-6 text-center text-sm text-muted-foreground">{t.agenda.kosong}</p>
      : <ul className="grid gap-2">{sesi.map(s => {
        const st = statusSesi(s), ada = s.murid.filter(m => m.status).length;
        const bentrok = item.some(i => (i.sesiId === s.id || (i.judul === s.judul && i.jamMulai === s.jamMulai)) && i.bentrok);
        return <BarisAgenda key={s.id} warna={warnaSesi(s)} jam={s.jamMulai} durasi={s.durasiMenit} judul={s.judul} tutor={bimbel ? s.tutorNama : null}
          murid={s.murid.length} status={st} bentrok={bentrok} pengganti={s.pengganti} tercatat={s.batal ? null : [ada, s.murid.length]}
          aksi={<>
            {!s.batal && <Tombol kecil varian={PERLU_ABSEN(st) ? 'utama' : 'biasa'} ke={`/sesi/${s.id}`}><ClipboardCheck />{t.agenda.absen}</Tombol>}
            {/* A tutor may cancel their own session; managers any. The server enforces it. */}
            {!s.batal && ada === 0 && <Konfirmasi judul={t.agenda.batalTanya} pesan={t.agenda.batalPesan} yaLabel={t.agenda.yaBatal} bahaya
              onYa={async () => { const r = await batal.jalankan(() => post(`/api/sesi/${s.id}/batal`)); if (r !== undefined) { tampil(t.agenda.dibatalkan); await hasil.muat(); onBerubah(); } }}>
              {minta => <Tombol kecil varian="hantu" onClick={minta}><XCircle />{t.agenda.batalkan}</Tombol>}
            </Konfirmasi>}
          </>} />;
      })}</ul>}
    <Galat teks={batal.galat} />
    {tambah}
  </div>;
}

function BarisAgenda({ warna, jam, durasi, judul, tutor, murid, status, bentrok, tambahan, pengganti, tercatat, aksi }: {
  warna: string; jam: string; durasi: number; judul: string; tutor: string | null; murid: number; status: StatusKalender; bentrok: boolean;
  tambahan?: boolean; pengganti?: boolean; tercatat?: [number, number] | null; aksi?: ReactNode;
}) {
  const t = useT().jadwal;
  return <li className="grid gap-2 rounded-xl border bg-card p-3 shadow-xs" style={{ borderLeft: `4px solid ${warna}` }}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="grid min-w-0 gap-0.5">
        <span className={cn('truncate font-semibold', status === 'batal' && 'text-muted-foreground line-through')}>{judul}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <span className="flex items-center gap-1 tabular"><Clock aria-hidden className="size-3.5" />{jam} {t.sampai} {jamAkhir(jam, durasi)}</span>
          <span className="flex items-center gap-1"><Users aria-hidden className="size-3.5" />{t.bulan.agenda.murid(murid)}</span>
          {tutor && <span className="truncate">{tutor}</span>}
        </span>
      </div>
      <BadgeStatus s={status} />
    </div>
    {(bentrok || tambahan || pengganti || (tercatat && tercatat[1] > 0 && tercatat[0] > 0 && tercatat[0] < tercatat[1])) && <div className="flex flex-wrap gap-1.5">
      {bentrok && <Badge variant="outline" className="gap-1 border-warning/30 bg-warning-soft font-normal text-warning"><AlertTriangle aria-hidden className="size-3" />{t.bulan.bentrokPendek}</Badge>}
      {tambahan && <Badge variant="secondary" className="font-normal">{t.bulan.tambahanLabel}</Badge>}
      {pengganti && <Badge variant="secondary" className="font-normal">{t.bulan.pengganti}</Badge>}
      {tercatat && tercatat[0] > 0 && tercatat[0] < tercatat[1] && <Badge variant="outline" className="font-normal tabular">{t.bulan.agenda.tercatat(tercatat[0], tercatat[1])}</Badge>}
    </div>}
    {aksi && <div className="flex flex-wrap gap-2">{aksi}</div>}
  </li>;
}

/* Shared components and hooks. Full details: src/README-fe.md.
 *
 * Data
 *   useData<T>(url|null)  -> { data, galat, memuat, muat, setData }   memuat=true only before the first response
 *   useAksi()             -> { sibuk, galat, kode, detail, jalankan(fn), setGalat }  jalankan returns the result of fn, or undefined on failure
 *   <Data hasil={useData(..)} kosong={(d)=>bool} kosongTampil={<Kosong/>}>{(data)=>...}</Data>   all four states at once
 * States
 *   <Memuat/>  <Kosong judul ket? aksi?/>  <Galat teks onCobaLagi?/>
 * Controls
 *   <Tombol varian="utama|biasa|bahaya" ke? sibuk? penuh? kecil?/>   ke="/jalan" makes a button-styled link
 *   <Isian label petunjuk? galat? jenis="teks|pilih|teks-panjang" .../>
 *   <Alur pilihan={[{nilai,label}]} value onChange label/>   2 to 4 options (segmented)
 *   <Konfirmasi pesan yaLabel onYa bahaya?>{(minta)=><Tombol onClick={minta}/>}</Konfirmasi>
 *   <Status s/>   status badge; <Layar judul ket? kembali? aksi?>   page wrapper
 * Display (shadcn/ui + Tailwind, see src/components/ui)
 *   <InisialAvatar nama ukuran?/>  <Statistik ikon label nilai ket? nada? ke?/>  <BarSisa sisa total/>
 *   <Bagian judul? ket? aksi?>  page section card
 * Toast
 *   <ToastProvider> + useToast().tampil(pesan, {urungkan?: ()=>Promise<void>|void})
 * Session
 *   SayaContext + useSaya() -> { saya, pengelola, muat }  (provided by Shell)
 */
import { Children, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { AlertCircle, ChevronLeft, Inbox, type LucideProps } from 'lucide-react';
import { ApiError, get, pesanGalat, tgl } from './api';
import { kamusAktif, useT, type Kamus } from './i18n';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Toaster } from '@/components/ui/sonner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';

// ---------- Session ----------
export type JenisPaket = 'gratis' | 'seumur_hidup' | 'pro';
/** A plan's limits; null = unlimited. Mirrors BatasPaket in packages/modules/src/hak.ts. */
export interface BatasPaket { lembaga: number; muridAktif: number | null; tim: number | null; kelasNilai: number | null; waOtomatis: boolean; /** Bytes, over all the owner's institutions. */ penyimpanan: number; aiGratisBulanan: number; aiHarian: number; premium: boolean }
export interface PaketEfektif {
  jenis: JenisPaket;
  /** Pro only: end of the paid period (ISO). */ sampai: string | null;
  /** Pro only: end of the grace period (ISO); Pro stops counting then. */ tenggangSampai: string | null;
  dalamTenggang: boolean; batas: BatasPaket;
}
export interface Saya {
  id: string; nama: string; kota: string | null; mode: 'privat' | 'bimbel'; zonaWaktu: string; aturanKuota: Record<string, number>;
  kontakMsisdn: string | null; demo: boolean; laporanOtomatis: boolean; namaPengguna: string; email: string; peran: 'owner' | 'admin' | 'tutor';
  /** Signed up as a school teacher: grades come first (packages/modules/src/nilai.ts). */
  guruSekolah?: boolean;
  /** App language of this user ('en' | 'id'); parent-facing language of the institution. */
  bahasa?: 'en' | 'id'; bahasaWali?: 'en' | 'id';
  /** National holidays: flag sessions on them, or do not make them (packages/modules/src/libur.ts). */
  liburNasional?: 'tandai' | 'lewati';
  /** Billing on (BILLING_ENABLED): AI credit, plans, checkout and upgrade links are shown. */
  berbayar?: boolean;
  /** WhatsApp number of whoever runs this server (SUPPORT_WHATSAPP, 62...); null = help links are hidden. */
  bantuanWa?: string | null;
  /** The institution can offer online payment through its own Midtrans account (the server's vault is on, or a demo). */
  bayarOnline?: boolean;
  /** Billing on: this institution's plan (its owner's). Null when billing is off. Mirrors PaketEfektif in packages/modules/src/hak.ts. */
  paket?: PaketEfektif | null;
  /** Billing on: what counts against the per-institution caps. Null when billing is off. */
  pemakaian?: { muridAktif: number; tim: number } | null;
  /** The institution's own logo (a Pro extra): the stored version, whether it is shown now, whether the plan allows it. */
  logo?: { versi: string | null; tampil: boolean; boleh: boolean };
  /** Every institution (branch) this user is an active member of, including this one. */
  lembagaSaya: { id: string; nama: string; kota: string | null; peran: 'owner' | 'admin' | 'tutor' }[];
}
/** The owner owns two or more branches: the cross-branch summary is worth showing. */
export const punyaBanyakCabang = (saya: Saya) => saya.peran === 'owner' && saya.lembagaSaya.filter(l => l.peran === 'owner').length > 1;
export interface SayaNilai { saya: Saya; /** owner or admin */ pengelola: boolean; muat: () => Promise<void>; }
export const SayaContext = createContext<SayaNilai | null>(null);
export function useSaya(): SayaNilai {
  const v = useContext(SayaContext);
  if (!v) throw new Error('useSaya dipakai di luar Shell');
  return v;
}

// ---------- Data ----------
export interface HasilData<T> { data: T | null; galat: string | null; memuat: boolean; muat: () => Promise<void>; setData: (d: T | null) => void; }

/** Loads data from the API. `muat()` reloads (after an action); old data stays visible while reloading. */
export function useData<T = any>(url: string | null): HasilData<T> {
  const [data, setData] = useState<T | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(!!url);
  const nomor = useRef(0);
  // A long action started on an earlier address may still hold that `muat`: its answer must not land under the new one.
  const urlKini = useRef(url);
  urlKini.current = url;
  const muat = useCallback(async () => {
    if (url !== urlKini.current) return;
    if (!url) { setMemuat(false); return; }
    const ini = ++nomor.current;
    try { const d = await get<T>(url); if (ini === nomor.current) { setData(d); setGalat(null); } }
    catch (e) { if (ini === nomor.current) setGalat(pesanGalat(e)); }
    finally { if (ini === nomor.current) setMemuat(false); }
  }, [url]);
  useEffect(() => { setMemuat(!!url); setData(null); void muat(); }, [muat, url]);
  return { data, galat, memuat, muat, setData };
}

/** Runs an action with a busy state and an error message. */
export function useAksi() {
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  // The API's error code and detail of the last failure, for screens that answer some codes
  // differently (a plan limit shows an upgrade prompt instead of a bare error).
  const [gagal, setGagal] = useState<{ kode: string; detail?: Record<string, unknown> } | null>(null);
  const jalankan = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setSibuk(true); setGalat(null); setGagal(null);
    try { return await fn(); } catch (e) { setGalat(pesanGalat(e)); setGagal(e instanceof ApiError ? { kode: e.code, detail: e.detail } : null); return undefined; } finally { setSibuk(false); }
  }, []);
  return { sibuk, galat, jalankan, setGalat, kode: galat ? gagal?.kode ?? null : null, detail: galat ? gagal?.detail : undefined };
}

// ---------- States ----------
export function Memuat({ jumlah = 3 }: { jumlah?: number }) {
  const t = useT();
  return <div className="grid gap-3" role="status" aria-label={t.umum.memuat}>
    {Array.from({ length: jumlah }, (_, i) => <div key={i} className="rounded-xl border bg-card p-4 grid gap-3">
      <div className="flex items-center gap-3"><Skeleton className="size-10 rounded-full" /><div className="grid gap-2 flex-1"><Skeleton className="h-4 w-2/5" /><Skeleton className="h-3 w-3/5" /></div></div>
      <Skeleton className="h-9 w-full" />
    </div>)}
  </div>;
}
export function Kosong({ judul, ket, aksi, ikon: Ikon = Inbox }: { judul: string; ket?: string; aksi?: ReactNode; ikon?: ComponentType<LucideProps> }) {
  return <Empty className="border border-dashed bg-card/60 py-10">
    <EmptyHeader>
      <EmptyMedia variant="icon"><Ikon /></EmptyMedia>
      <EmptyTitle>{judul}</EmptyTitle>
      {ket && <EmptyDescription>{ket}</EmptyDescription>}
    </EmptyHeader>
    {aksi && <EmptyContent><div className="flex flex-wrap justify-center gap-2">{aksi}</div></EmptyContent>}
  </Empty>;
}
export function Galat({ teks, onCobaLagi }: { teks: string | null | undefined; onCobaLagi?: () => void }) {
  const t = useT();
  if (!teks) return null;
  return <Alert variant="destructive" className="bg-danger-soft border-destructive/30">
    <AlertCircle />
    <AlertTitle>{teks}</AlertTitle>
    {onCobaLagi && <AlertDescription><Button variant="outline" size="sm" className="mt-1" onClick={onCobaLagi}>{t.umum.cobaLagi}</Button></AlertDescription>}
  </Alert>;
}
/** All four states at once: loading, error (with Retry), empty, full. */
export function Data<T>({ hasil, kosong, kosongTampil, children }: {
  hasil: HasilData<T>; kosong?: (d: T) => boolean; kosongTampil?: ReactNode; children: (d: T) => ReactNode;
}) {
  const { data, galat, memuat, muat } = hasil;
  if (data === null) return galat ? <Galat teks={galat} onCobaLagi={() => void muat()} /> : memuat ? <Memuat /> : null;
  if (kosong?.(data)) return <>{kosongTampil ?? <Kosong judul={kamusAktif().umum.belumAdaData} />}</>;
  return <>{galat && <Galat teks={galat} onCobaLagi={() => void muat()} />}{children(data)}</>;
}

// ---------- Controls ----------
type VarianTombol = 'utama' | 'biasa' | 'bahaya' | 'hantu';
const VARIAN: Record<VarianTombol, 'default' | 'outline' | 'destructive' | 'ghost'> = { utama: 'default', biasa: 'outline', bahaya: 'destructive', hantu: 'ghost' };
interface TombolProps extends ButtonHTMLAttributes<HTMLButtonElement> { varian?: VarianTombol; ke?: string; sibuk?: boolean; penuh?: boolean; kecil?: boolean; besar?: boolean; }
export function Tombol({ varian = 'biasa', ke, sibuk, penuh, kecil, besar, className, children, disabled, type = 'button', ...rest }: TombolProps) {
  const kelas = cn(penuh && 'w-full', className);
  const ukuran = kecil ? 'sm' : besar ? 'lg' : 'default';
  if (ke) return <Button asChild variant={VARIAN[varian]} size={ukuran} className={kelas}><Link to={ke}>{children}</Link></Button>;
  return <Button type={type} variant={VARIAN[varian]} size={ukuran} className={kelas} disabled={disabled || sibuk} aria-busy={sibuk || undefined} {...rest}>
    {sibuk && <Spinner data-icon="inline-start" />}{children}
  </Button>;
}

interface IsianDasar { label: string; petunjuk?: ReactNode; galat?: string | null; }
type IsianProps =
  | (IsianDasar & { jenis?: 'teks' } & InputHTMLAttributes<HTMLInputElement>)
  | (IsianDasar & { jenis: 'pilih' } & SelectHTMLAttributes<HTMLSelectElement>)
  | (IsianDasar & { jenis: 'teks-panjang' } & TextareaHTMLAttributes<HTMLTextAreaElement>);
export function Isian(props: IsianProps) {
  const { label, petunjuk: petunjukAsli, galat, jenis = 'teks', className, ...rest } = props as IsianDasar & { jenis?: string; className?: string } & Record<string, any>;
  // The browser's native date input can show an unfamiliar month/day order; rewrite it as "9 Des 2026".
  const petunjuk = rest.type === 'date' && typeof rest.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rest.value)
    ? (petunjukAsli ? <>{tgl(rest.value)}. {petunjukAsli}</> : tgl(rest.value)) : petunjukAsli;
  const id = useId();
  const deskripsi = galat ? `${id}-g` : petunjuk ? `${id}-p` : undefined;
  const umum = { id, 'aria-describedby': deskripsi, 'aria-invalid': galat ? true : undefined };
  const kelasMono = typeof className === 'string' && className.includes('mono') ? 'tabular' : undefined;
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    {jenis === 'pilih' ? <PilihAnak id={id} umum={umum} rest={rest} />
      : jenis === 'teks-panjang' ? <Textarea {...umum} {...rest} className={cn('bg-card min-h-24', kelasMono)} />
      : <Input {...umum} {...rest} className={kelasMono} />}
    {petunjuk && !galat && <FieldDescription id={`${id}-p`}>{petunjuk}</FieldDescription>}
    {galat && <FieldError id={`${id}-g`}>{galat}</FieldError>}
  </Field>;
}

/** <Isian jenis="pilih"> with <option> children is rendered as a shadcn Select (uniform look). */
const KOSONG = '__kosong__';
function PilihAnak({ id, umum, rest }: { id: string; umum: Record<string, unknown>; rest: Record<string, any> }) {
  const opsi: { v: string; l: ReactNode; mati?: boolean }[] = [];
  Children.forEach(rest.children, (c) => { if (isValidElement(c) && c.type === 'option') { const p = c.props as { value?: unknown; children?: ReactNode; disabled?: boolean }; opsi.push({ v: String(p.value ?? ''), l: p.children, mati: p.disabled }); } });
  const nilai = String(rest.value ?? '');
  return <Select value={nilai === '' ? KOSONG : nilai} disabled={rest.disabled} name={rest.name}
    onValueChange={v => rest.onChange?.({ target: { value: v === KOSONG ? '' : v }, currentTarget: { value: v === KOSONG ? '' : v } })}>
    <SelectTrigger id={id} aria-describedby={umum['aria-describedby'] as string | undefined} aria-invalid={umum['aria-invalid'] as boolean | undefined} className="w-full bg-card"><SelectValue /></SelectTrigger>
    <SelectContent>{opsi.map(o => <SelectItem key={o.v || KOSONG} value={o.v === '' ? KOSONG : o.v} disabled={o.mati}>{o.l}</SelectItem>)}</SelectContent>
  </Select>;
}

export interface PilihanAlur<V extends string = string> { nilai: V; label: string; }
/** Segmented choice (2 to 7 options). */
export function Alur<V extends string>({ pilihan, value, onChange, label }: { pilihan: PilihanAlur<V>[]; value: V; onChange: (v: V) => void; label?: string }) {
  return <ToggleGroup type="single" variant="outline" aria-label={label} value={value} onValueChange={v => onChange((v || value) as V)}
    className="w-full bg-muted/60 rounded-lg p-1 gap-1 shadow-none *:data-[slot=toggle-group-item]:flex-1 *:data-[slot=toggle-group-item]:rounded-md! *:data-[slot=toggle-group-item]:border-0 *:data-[slot=toggle-group-item]:text-muted-foreground data-[spacing=0]:*:data-[slot=toggle-group-item]:border-l-0">
    {pilihan.map(p => <ToggleGroupItem key={p.nilai} value={p.nilai}
      className="data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm font-medium">{p.label}</ToggleGroupItem>)}
  </ToggleGroup>;
}

/** Confirmation via dialog. `minta` opens the dialog; the main button runs onYa. */
export function Konfirmasi({ pesan, yaLabel, tidakLabel, onYa, bahaya, sibuk, judul, children }: {
  pesan: string; yaLabel: string; tidakLabel?: string; onYa: () => void | Promise<void>; bahaya?: boolean; sibuk?: boolean; judul?: string; children: (minta: () => void) => ReactNode;
}) {
  const t = useT();
  const [buka, setBuka] = useState(false);
  const [jalan, setJalan] = useState(false);
  return <>
    {children(() => setBuka(true))}
    <AlertDialog open={buka} onOpenChange={b => { if (!jalan) setBuka(b); }}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{judul ?? (bahaya ? t.umum.yakin : t.umum.konfirmasi)}</AlertDialogTitle>
          <AlertDialogDescription className="text-base text-foreground/80">{pesan}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={jalan}>{tidakLabel ?? t.umum.batal}</AlertDialogCancel>
          <AlertDialogAction variant={bahaya ? 'destructive' : 'default'} disabled={jalan || sibuk}
            onClick={async e => { e.preventDefault(); setJalan(true); try { await onYa(); } catch { /* the error is shown by the caller */ } finally { setJalan(false); setBuka(false); } }}>
            {(jalan || sibuk) && <Spinner data-icon="inline-start" />}{yaLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

// ---------- Toast (sonner) ----------
interface OpsiToast { urungkan?: () => void | Promise<void>; /** milliseconds; default 5000, 7000 when there is an Undo */ durasi?: number; jenis?: 'sukses' | 'galat' | 'info'; }
const ToastCtx = createContext<{ tampil: (pesan: string, opsi?: OpsiToast) => string | number; tutup: (id: string | number) => void } | null>(null);
export const useToast = () => {
  const v = useContext(ToastCtx);
  if (!v) throw new Error('useToast dipakai di luar ToastProvider');
  return v;
};
export function ToastProvider({ children }: { children: ReactNode }) {
  const tampil = useCallback((pesan: string, opsi: OpsiToast = {}) => {
    const dasar = { duration: opsi.durasi ?? (opsi.urungkan ? 7000 : 5000), ...(opsi.urungkan ? { action: { label: kamusAktif().umum.urungkan, onClick: () => { void opsi.urungkan!(); } } } : {}) };
    const galat = opsi.jenis === 'galat';
    return galat ? toast.error(pesan, dasar) : opsi.jenis === 'info' || opsi.urungkan ? toast(pesan, dasar) : toast.success(pesan, dasar);
  }, []);
  const tutup = useCallback((id: string | number) => { toast.dismiss(id); }, []);
  return <ToastCtx.Provider value={{ tampil, tutup }}>
    {children}
    <Toaster containerAriaLabel={kamusAktif().shell.pemberitahuan} position="bottom-center" offset={{ bottom: 88 }} mobileOffset={{ bottom: 88 }} richColors={false} closeButton={false} />
  </ToastCtx.Provider>;
}

// ---------- Status ----------
type Nada = '' | 'ok' | 'warn' | 'bad' | 'info';
const STATUS: Record<string, [Nada, string]> = {
  aktif: ['ok', 'Aktif'], lunas: ['ok', 'Lunas'], terkirim: ['ok', 'Terkirim'], disetujui: ['ok', 'Disetujui'], terhubung: ['ok', 'Terhubung'], hadir: ['ok', 'Hadir'],
  belum_bayar: ['warn', 'Belum bayar'], sebagian: ['warn', 'Sebagian'], antre: ['info', 'Antre'], draf: ['warn', 'Draf'], dibekukan: ['info', 'Dibekukan'],
  izin: ['warn', 'Izin'], sakit: ['warn', 'Sakit'], tidak_pasti: ['warn', 'Belum pasti'], menunggu_qr: ['warn', 'Menunggu dipindai'], mengirim: ['info', 'Mengirim'],
  habis: ['bad', 'Habis'], kedaluwarsa: ['bad', 'Kedaluwarsa'], gagal: ['bad', 'Gagal'], terputus: ['bad', 'Terputus'], terlambat: ['bad', 'Terlambat'],
  alpa: ['bad', 'Tidak datang'], izin_mendadak: ['bad', 'Izin mendadak'],
  batal: ['', 'Batal'], belum_mulai: ['', 'Belum mulai'], dilepas: ['', 'Dilepas'], belum: ['', 'Belum'],
};
export const NADA: Record<Nada, string> = {
  '': 'bg-muted text-muted-foreground border-transparent',
  ok: 'bg-success-soft text-success border-success/20',
  warn: 'bg-warning-soft text-warning border-warning/20',
  bad: 'bg-danger-soft text-destructive border-destructive/20',
  info: 'bg-secondary text-secondary-foreground border-primary/15',
};
/** Status name for plain text (e.g. in a sentence). */
/** Statuses come from the server as free strings; the dictionary only covers the known ones. */
export const kamusStatus = (k: Kamus): Record<string, string | undefined> => k.umum.status;
export const namaStatus = (s: string) => kamusStatus(kamusAktif())[s] ?? STATUS[s]?.[1] ?? s;
export const nadaStatus = (s: string): Nada => STATUS[s]?.[0] ?? '';
export function Status({ s, className }: { s: string; className?: string }) {
  const t = useT();
  const [nada] = STATUS[s] ?? [''];
  const teks = kamusStatus(t)[s] ?? STATUS[s]?.[1] ?? s;
  return <Badge variant="outline" className={cn('font-medium', NADA[nada], className)}>{teks}</Badge>;
}

// ---------- Display ----------
const WARNA_AVATAR = ['bg-blue-100 text-blue-800', 'bg-emerald-100 text-emerald-800', 'bg-amber-100 text-amber-800', 'bg-rose-100 text-rose-800', 'bg-violet-100 text-violet-800', 'bg-cyan-100 text-cyan-800', 'bg-lime-100 text-lime-800', 'bg-orange-100 text-orange-800'];
export const inisial = (nama: string) => nama.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(k => k[0]!.toUpperCase()).join('') || '?';
/** Initials circle with a fixed colour per name. */
export function InisialAvatar({ nama, ukuran = 'md', className }: { nama: string; ukuran?: 'sm' | 'md' | 'lg'; className?: string }) {
  let h = 0; for (const c of nama) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const besar = ukuran === 'sm' ? 'size-8 text-xs' : ukuran === 'lg' ? 'size-14 text-lg' : 'size-10 text-sm';
  return <span aria-hidden className={cn('inline-grid shrink-0 place-items-center rounded-full font-semibold', besar, WARNA_AVATAR[h % WARNA_AVATAR.length], className)}>{inisial(nama)}</span>;
}

/** Compact number card for the home and summary pages. */
export function Statistik({ ikon: Ikon, label, nilai, ket, nada = '', ke, redup }: { ikon: ComponentType<LucideProps>; label: string; nilai: ReactNode; ket?: ReactNode; nada?: Nada; ke?: string; /** zero or unimportant value: shown dimmed */ redup?: boolean }) {
  const isi = <>
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs md:text-sm font-medium text-muted-foreground leading-tight">{label}</span>
      <span className={cn('grid size-7 md:size-8 shrink-0 place-items-center rounded-lg', redup ? 'bg-muted text-muted-foreground' : nada === 'ok' ? 'bg-success-soft text-success' : nada === 'bad' ? 'bg-danger-soft text-destructive' : nada === 'warn' ? 'bg-warning-soft text-warning' : 'bg-secondary text-primary')}><Ikon className="size-4" /></span>
    </div>
    <div className={cn('text-xl md:text-2xl font-semibold tracking-tight tabular truncate', redup && 'text-muted-foreground/70')}>{nilai}</div>
    {ket && <div className="text-xs text-muted-foreground">{ket}</div>}
  </>;
  const kelas = 'grid content-start gap-1 md:gap-1.5 rounded-xl border bg-card p-3 md:p-4 shadow-xs min-w-0';
  return ke ? <Link to={ke} className={cn(kelas, 'transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring')}>{isi}</Link> : <div className={kelas}>{isi}</div>;
}

/** Remaining sessions as a segmented bar (or a plain bar when more than 24). */
export function BarSisa({ sisa, total, className }: { sisa: number; total: number; className?: string }) {
  const terpakai = Math.max(0, total - sisa);
  const nada = sisa <= 0 ? 'bg-destructive' : sisa <= 2 ? 'bg-warning' : 'bg-primary';
  if (total > 0 && total <= 24) return <div className={cn('flex gap-1', className)} role="img" aria-label={kamusAktif().pola.barSisa(sisa, total)}>
    {Array.from({ length: total }, (_, i) => <span key={i} className={cn('h-2 flex-1 rounded-full', i < terpakai ? 'bg-muted-foreground/25' : nada)} />)}
  </div>;
  const persen = total > 0 ? Math.min(100, Math.round((sisa / total) * 100)) : 0;
  return <div className={cn('h-2 rounded-full bg-muted', className)} role="img" aria-label={kamusAktif().pola.barSisa(sisa, total)}><div className={cn('h-full rounded-full', nada)} style={{ width: `${persen}%` }} /></div>;
}

/** Page section card with a title and optional action. */
export function Bagian({ judul, ket, aksi, children, className, isiClassName }: { judul?: ReactNode; ket?: ReactNode; aksi?: ReactNode; children?: ReactNode; className?: string; isiClassName?: string }) {
  return <section className={cn('rounded-xl border bg-card shadow-xs', className)}>
    {(judul || aksi) && <header className="flex items-start justify-between gap-3 border-b px-4 py-3 md:px-5">
      <div className="grid gap-0.5 min-w-0">{judul && <h2 className="text-base font-semibold">{judul}</h2>}{ket && <p className="text-sm text-muted-foreground">{ket}</p>}</div>
      {aksi && <div className="flex shrink-0 items-center gap-2">{aksi}</div>}
    </header>}
    <div className={cn('p-4 md:p-5', isiClassName)}>{children}</div>
  </section>;
}

// ---------- Layar (page) ----------
/** Page wrapper: h1 title, caption, optional back link, action to the right of the title. */
export function Layar({ judul, ket, kembali, kembaliTeks, aksi, lebar = 'penuh', children }: { judul: string; ket?: ReactNode; kembali?: string; kembaliTeks?: string; aksi?: ReactNode; lebar?: 'penuh' | 'sedang' | 'sempit'; children?: ReactNode }) {
  const t = useT();
  useEffect(() => { document.title = t.umum.judulHalaman(judul); }, [judul, t]);
  return <main className={cn('grid grid-cols-[minmax(0,1fr)] gap-5 md:gap-6 content-start min-w-0 w-full', lebar === 'sedang' ? 'max-w-4xl' : lebar === 'sempit' ? 'max-w-2xl' : 'max-w-7xl')}>
    <header className="grid gap-2">
      {kembali && <Link to={kembali} className={cn(kembali === '/lainnya' && 'md:hidden', "inline-flex w-fit items-center gap-1 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring -ml-1 pr-2 py-1")}><ChevronLeft className="size-4" />{kembaliTeks ?? t.umum.kembali}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1 min-w-0">
          <h1 className="text-2xl md:text-[1.75rem] font-semibold tracking-tight text-balance">{judul}</h1>
          {ket && <p className="text-sm md:text-base text-muted-foreground">{ket}</p>}
        </div>
        {aksi && <div className="flex flex-wrap items-center gap-2">{aksi}</div>}
      </div>
    </header>
    {children}
  </main>;
}

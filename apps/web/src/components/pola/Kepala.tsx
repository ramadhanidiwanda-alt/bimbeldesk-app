// App header parts: notifications, breadcrumb, search button, keyboard shortcuts (palette lives in Palet.tsx).
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Bell, CheckCheck, Search } from 'lucide-react';
import { ApiError, get } from '@/api';
import { NADA, useSaya } from '@/ui';
import { kamusAktif, useT, type Kamus } from '@/i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';

// ---------- Breadcrumb ----------
const NAMA: Record<string, keyof Kamus['shell']['menu'] | 'mulai' | 'absen' | 'bankSoal'> = {
  tryout: 'tryout', nilai: 'nilai', 'bank-soal': 'bankSoal', tugas: 'tugas', murid: 'murid', uang: 'uang', jadwal: 'jadwal', program: 'program', laporan: 'laporan', keuangan: 'keuangan', cabang: 'cabang', honor: 'honor',
  whatsapp: 'whatsapp', pengaturan: 'pengaturan', lainnya: 'lainnya', mulai: 'mulai', sesi: 'absen', absen: 'absen',
};
const ANAK: Record<string, keyof Kamus['shell']['remah']> = { baru: 'baru', impor: 'impor', tagihan: 'tagihan', kuitansi: 'kuitansi', 'kotak-keluar': 'kotakKeluar', templat: 'templat' };
const namaAkar = (t: Kamus, k: string) => { const n = NAMA[k]!; return n === 'mulai' || n === 'absen' || n === 'bankSoal' ? t.shell.remah[n] : t.shell.menu[n]; };

export function RemahRoti() {
  const t = useT();
  const { pathname } = useLocation();
  const bagian = pathname.split('/').filter(Boolean);
  if (bagian.length === 0) return null;
  const akar = bagian[0]!;
  if (!NAMA[akar]) return null;
  const crumbs: { ke?: string; teks: string }[] = [];
  const r = t.shell.remah;
  if (akar === 'sesi' || akar === 'absen') crumbs.push({ ke: '/tugas', teks: t.shell.menu.tugas }, { teks: r.absen });
  else {
    crumbs.push({ ke: `/${akar}`, teks: namaAkar(t, akar) });
    if (bagian[1]) {
      const anak = ANAK[bagian[1]];
      if (anak) crumbs.push({ teks: akar === 'uang' && bagian[1] === 'baru' ? r.buatTagihan : akar === 'murid' && bagian[1] === 'baru' ? r.tambahMurid : r[anak] });
      else crumbs.push({ teks: akar === 'murid' ? r.detailMurid : akar === 'laporan' ? r.detailLaporan : r.detail });
    }
  }
  if (crumbs.length === 1) return <span className="truncate text-sm font-medium">{crumbs[0]!.teks}</span>;
  return <Breadcrumb className="min-w-0">
    <BreadcrumbList className="flex-nowrap">
      {crumbs.map((c, i) => <Fragment key={i}>
        {i > 0 && <BreadcrumbSeparator />}
        <BreadcrumbItem className="min-w-0">{i < crumbs.length - 1 && c.ke ? <BreadcrumbLink asChild><Link to={c.ke}>{c.teks}</Link></BreadcrumbLink> : <BreadcrumbPage className="truncate">{c.teks}</BreadcrumbPage>}</BreadcrumbItem>
      </Fragment>)}
    </BreadcrumbList>
  </Breadcrumb>;
}

export function TombolCari({ onBuka }: { onBuka: () => void }) {
  const t = useT();
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return <>
    {/* Fixed width, so the label must be able to shrink: in English it is longer than the box and the key hint used to spill over the bell. */}
    <Button type="button" variant="outline" onClick={onBuka} className="hidden h-9 w-64 justify-start gap-2 bg-card font-normal text-muted-foreground lg:inline-flex xl:w-80">
      <Search className="shrink-0" /><span className="min-w-0 flex-1 truncate text-left">{t.shell.cari.tombol}</span><span className="flex shrink-0 gap-0.5"><Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd><Kbd>K</Kbd></span>
    </Button>
    <Button type="button" variant="ghost" size="icon" onClick={onBuka} aria-label={t.shell.cari.ikon} className="lg:hidden"><Search /></Button>
  </>;
}

// ---------- Keyboard shortcuts ----------
export function usePintasan(bukaCari: () => void, bukaBantuan: () => void) {
  const nav = useNavigate();
  const { pengelola } = useSaya();
  useEffect(() => {
    const tekan = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); bukaCari(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || !t || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
        || t.closest('[role=alertdialog],[role=dialog],[role=menu],[role=listbox],[role=combobox],[role=grid]')
        || document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')) return;
      if (e.key === '/') { e.preventDefault(); bukaCari(); }
      else if (e.key === '?') { e.preventDefault(); bukaBantuan(); }
      else if (e.key === 'a') nav('/absen');
      else if (pengelola && e.key === 'n') nav('/uang/baru');
      else if (pengelola && e.key === 'm') nav('/murid');
      else if (pengelola && e.key === 'u') nav('/uang');
    };
    window.addEventListener('keydown', tekan);
    return () => window.removeEventListener('keydown', tekan);
  }, [nav, pengelola, bukaCari, bukaBantuan]);
}

export function DialogPintasan({ buka, setBuka }: { buka: boolean; setBuka: (b: boolean) => void }) {
  const t = useT();
  const p = t.shell.pintasan;
  return <Dialog open={buka} onOpenChange={setBuka}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{p.judul}</DialogTitle><DialogDescription>{p.ket}</DialogDescription></DialogHeader>
      <ul className="grid gap-1">
        {p.daftar.map(({ tombol, teks }) => <li key={teks} className="flex items-center justify-between gap-3 rounded-md px-1 py-1.5 text-sm">
          <span>{teks}</span><span className="flex gap-1">{tombol.map(x => <Kbd key={x}>{x}</Kbd>)}</span>
        </li>)}
      </ul>
    </DialogContent>
  </Dialog>;
}

// ---------- Notifications ----------
interface Notif { id: string; jenis: string; judul: string; detail: string | null; waktu: string; ke: string; nada: 'info' | 'warn' | 'bad' }
const lalu = (iso: string) => {
  const w = kamusAktif().umum.waktuLalu;
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return w.baruSaja; if (m < 60) return w.menit(m);
  const j = Math.round(m / 60); if (j < 24) return w.jam(j);
  const h = Math.round(j / 24); return h < 30 ? w.hari(h) : new Date(iso).toLocaleDateString(document.documentElement.lang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short' });
};

export function Notifikasi() {
  const t = useT();
  const { saya, pengelola } = useSaya();
  const nav = useNavigate();
  const kunci = `les-notif-dibaca:${saya.id}`;
  const [daftar, setDaftar] = useState<Notif[] | null>(null);
  const [tersedia, setTersedia] = useState(true);
  const [dibaca, setDibaca] = useState<string>(() => { try { return localStorage.getItem(kunci) ?? ''; } catch { return ''; } });
  const [buka, setBuka] = useState(false);
  const muat = useCallback(() => {
    get<Notif[]>('/api/notifikasi').then(setDaftar).catch(e => { if (e instanceof ApiError && (e.status === 404 || e.status === 403)) setTersedia(false); });
  }, []);
  useEffect(() => { if (!pengelola) return; muat(); const t = window.setInterval(() => { if (!document.hidden) muat(); }, 60_000); return () => window.clearInterval(t); }, [pengelola, muat]);
  const belum = useMemo(() => (daftar ?? []).filter(n => n.waktu > dibaca).length, [daftar, dibaca]);
  if (!pengelola || !tersedia) return null;
  // The read marker uses the latest event time from the server (not the device clock, which can drift).
  const tandai = () => { const w = (daftar ?? []).reduce((m, n) => n.waktu > m ? n.waktu : m, dibaca); try { localStorage.setItem(kunci, w); } catch { /* storage blocked */ } setDibaca(w); };
  return <Popover open={buka} onOpenChange={b => { setBuka(b); if (b) muat(); }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="ghost" size="icon" className="relative" aria-label={t.shell.notif.label(belum)}>
        <Bell />{belum > 0 && <span className="absolute top-1.5 right-1.5 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.6rem] font-semibold text-white tabular">{belum > 9 ? '9+' : belum}</span>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <span className="font-semibold">{t.shell.notif.judul}</span>
        {belum > 0 && <Button type="button" variant="ghost" size="sm" onClick={tandai}><CheckCheck />{t.shell.notif.tandai}</Button>}
      </div>
      {daftar === null ? <p className="p-6 text-center text-sm text-muted-foreground">{t.shell.notif.memuat}</p>
        : daftar.length === 0 ? <div className="grid place-items-center gap-2 p-8 text-center"><Bell className="size-6 text-muted-foreground" /><p className="text-sm text-muted-foreground">{t.shell.notif.kosong}</p></div>
        : <ScrollArea className="max-h-96"><ul className="grid p-1">
          {daftar.map(n => <li key={n.id}>
            <button type="button" onClick={() => { setBuka(false); nav(n.ke); }} className="flex w-full gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
              <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.waktu > dibaca ? (n.nada === 'bad' ? 'bg-destructive' : n.nada === 'warn' ? 'bg-warning' : 'bg-primary') : 'bg-transparent')} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-sm font-medium leading-snug">{n.judul}</span>
                {n.detail && <span className="line-clamp-2 text-xs text-muted-foreground">{n.detail}</span>}
                <span className="text-xs text-muted-foreground">{lalu(n.waktu)}</span>
              </span>
              <Badge variant="outline" className={cn('h-5 shrink-0 self-start text-[0.65rem]', NADA[n.nada])}>{t.shell.notif.nada[n.nada]}</Badge>
            </button>
          </li>)}
        </ul></ScrollArea>}
    </PopoverContent>
  </Popover>;
}

// Signed-in app frame (shadcn/ui): loads /api/saya, sidebar on wide screens, header + bottom tabs +
// quick-action button on phones, demo and WhatsApp-disconnected banners, language preference.
import { aturPemilikTabel, hapusTabelTersimpan } from '@/components/pola/TabelData';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Link, matchPath, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BookOpen, CalendarDays, ChartPie, Check, ClipboardCheck, ChevronsUpDown, FileText, Languages, GraduationCap, HandCoins, Home, KeyRound, Link2, LogOut, UserPen, MailCheck, Menu as IkonMenu,
  MessageCircle, Plus, Building2, Gem, NotebookPen, ReceiptText, Settings, ShieldCheck, UserPlus, Users, Wallet, WifiOff, type LucideProps,
} from 'lucide-react';
import { ApiError, aturZona, get, patch, pesanGalat, post } from './api';
import { BAHASA, BahasaProvider, adaPilihanBahasa, hapusPilihanBahasa, kamusAktif, useBahasa, useT, type Bahasa, type Kamus } from './i18n';
import { AKSI_CEPAT } from './aksi';
import { Galat, InisialAvatar, Memuat, SayaContext, punyaBanyakCabang, useSaya, useToast, type Saya } from './ui';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { BatasGalat } from '@/components/pola/BatasGalat';
import { usePasangAplikasi } from '@/components/PasangAplikasi';
import SpandukPaket from './pages/langganan/Spanduk';
import { SpandukKunciAi } from './pages/lainnya/KunciAi';
import { DialogPintasan, Notifikasi, RemahRoti, TombolCari, usePintasan } from '@/components/pola/Kepala';
const PaletPerintah = lazy(() => import('@/components/pola/Palet'));
const AksiCepatLazy = lazy(() => import('./AksiCepat'));
const TambahCabang = lazy(() => import('./pages/lainnya/Cabang'));

type Ikon = ComponentType<LucideProps>;
type KunciMenu = keyof Kamus['shell']['menu'];
interface Menu { ke: string; kunci: KunciMenu; ikon: Ikon; cocok: string[]; }
const M = {
  tugas: { ke: '/tugas', kunci: 'tugas', ikon: Home, cocok: ['/', '/tugas', '/sesi', '/absen', '/mulai'] },
  murid: { ke: '/murid', kunci: 'murid', ikon: Users, cocok: ['/murid'] },
  uang: { ke: '/uang', kunci: 'uang', ikon: Wallet, cocok: ['/uang'] },
  jadwal: { ke: '/jadwal', kunci: 'jadwal', ikon: CalendarDays, cocok: ['/jadwal'] },
  program: { ke: '/program', kunci: 'program', ikon: BookOpen, cocok: ['/program'] },
  laporan: { ke: '/laporan', kunci: 'laporan', ikon: FileText, cocok: ['/laporan'] },
  keuangan: { ke: '/keuangan', kunci: 'keuangan', ikon: ChartPie, cocok: ['/keuangan'] },
  cabang: { ke: '/cabang', kunci: 'cabang', ikon: Building2, cocok: ['/cabang'] },
  honor: { ke: '/honor', kunci: 'honor', ikon: HandCoins, cocok: ['/honor'] },
  tryout: { ke: '/tryout', kunci: 'tryout', ikon: ClipboardCheck, cocok: ['/tryout', '/bank-soal', '/papan'] },
  nilai: { ke: '/nilai', kunci: 'nilai', ikon: NotebookPen, cocok: ['/nilai'] },
  whatsapp: { ke: '/whatsapp', kunci: 'whatsapp', ikon: MessageCircle, cocok: ['/whatsapp'] },
  pengaturan: { ke: '/pengaturan', kunci: 'pengaturan', ikon: Settings, cocok: ['/pengaturan'] },
  lainnya: { ke: '/lainnya', kunci: 'lainnya', ikon: IkonMenu, cocok: ['/lainnya'] },
  calonMurid: { ke: '/calon-murid', kunci: 'calonMurid', ikon: UserPlus, cocok: ['/calon-murid', '/halaman-lembaga'] },
} satisfies Record<string, Menu>;

const aktif = (m: Menu, path: string) => m.cocok.some(c => c === '/' ? path === '/' : path === c || path.startsWith(`${c}/`));

function menuUntuk(saya: Saya, t: Kamus) {
  const g = t.shell.grup;
  if (saya.peran === 'tutor') {
    const honor: Menu = { ...M.honor, kunci: 'honorSaya' };
    return { tab: [M.tugas, M.jadwal, honor, M.lainnya], grup: [{ judul: g.harian, isi: [M.tugas, M.jadwal, M.nilai, M.tryout, honor] }] };
  }
  // A school teacher starts at the grades; the tutoring part stays reachable but does not lead.
  if (saya.guruSekolah) return {
    tab: [M.nilai, M.murid, M.tryout, M.lainnya],
    grup: [
      { judul: g.harian, isi: [M.nilai, M.tryout] },
      { judul: g.muridUang, isi: [M.murid, M.jadwal, M.uang, M.program] },
      { judul: g.pengaturan, isi: [M.whatsapp, M.pengaturan] },
    ],
  };
  return {
    tab: [M.tugas, M.murid, M.uang, M.lainnya],
    grup: [
      { judul: g.harian, isi: [M.tugas, M.jadwal, M.nilai, M.tryout] },
      { judul: g.muridUang, isi: [M.murid, M.calonMurid, M.uang, M.program] },
      { judul: g.laporan, isi: [...(punyaBanyakCabang(saya) ? [M.cabang] : []), M.keuangan, M.laporan, ...(saya.mode === 'bimbel' ? [M.honor] : [])] },
      { judul: g.pengaturan, isi: [M.whatsapp, M.pengaturan] },
    ],
  };
}

/** The "More" tab is also highlighted for pages that only live in the More menu. */
function tabAktif(m: Menu, path: string, tab: Menu[]) {
  if (aktif(m, path)) return true;
  if (m.ke !== M.lainnya.ke) return false;
  return !tab.some(t => t.ke !== M.lainnya.ke && aktif(t, path));
}



function BannerWa() {
  const t = useT();
  const { pengelola } = useSaya();
  const [putus, setPutus] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    if (!pengelola) return;
    let batal = false;
    get<{ status: string }>('/api/wa').then(r => { if (!batal) setPutus(r.status === 'terputus'); }).catch(() => {});
    return () => { batal = true; };
  }, [pengelola, pathname === '/whatsapp']);
  if (!putus) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-destructive/25 bg-danger-soft px-4 py-3 text-sm text-destructive">
    <WifiOff className="size-4 shrink-0" />
    <span className="flex-1 min-w-48">{t.shell.waTerputus}</span>
    <Button asChild size="sm" variant="outline" className="border-destructive/30 text-destructive"><Link to="/whatsapp">{t.shell.sambungkanLagi}</Link></Button>
  </div>;
}

const GantiSandi = lazy(() => import('./pages/auth/GantiSandi'));
const UbahNama = lazy(() => import('./pages/auth/UbahNama'));
type CaraMasuk = { sandi: boolean; google: boolean; googleAktif: boolean; emailTerverifikasi: boolean; email: string; emailAktif: boolean };

/** The branch menu is shown to anyone in 2+ branches, and to the owner of a real institution (to add one). */
function bisaCabang(saya: Saya) { return saya.lembagaSaya.length > 1 || (saya.peran === 'owner' && !saya.demo); }

/** Branch entries for a dropdown: every branch (current one checked), then "Add branch" for the owner. */
function IsiCabang({ tambah }: { tambah: () => void }) {
  const { saya } = useSaya();
  const t = useT();
  const { tampil } = useToast();
  const [pindah, setPindah] = useState<string | null>(null);
  const ke = async (id: string) => {
    if (id === saya.id || pindah) return;
    setPindah(id);
    try { const { pindahCabang } = await import('./pages/lainnya/Cabang'); await pindahCabang(id); }
    catch (e) { setPindah(null); tampil(e instanceof ApiError ? pesanGalat(e) : t.shell.cabang.pindahGagal, { jenis: 'galat' }); }
  };
  return <>
    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t.shell.cabang.label}</DropdownMenuLabel>
    {saya.lembagaSaya.map(l => <DropdownMenuItem key={l.id} onSelect={e => { if (l.id !== saya.id) { e.preventDefault(); void ke(l.id); } }} disabled={pindah !== null && pindah !== l.id}>
      <Check className={cn(l.id === saya.id ? 'opacity-100' : 'opacity-0')} />
      <span className="grid min-w-0 flex-1 leading-tight"><span className="truncate">{l.nama}</span>{l.kota && <span className="truncate text-xs text-muted-foreground">{l.kota}</span>}</span>
    </DropdownMenuItem>)}
    {saya.peran === 'owner' && !saya.demo && <>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={tambah}><Plus />{t.shell.cabang.tambah}</DropdownMenuItem>
    </>}
  </>;
}

function MenuAkun({ keluar, ringkas }: { keluar: () => void; ringkas?: boolean }) {
  const { saya } = useSaya();
  const t = useT();
  const { bahasa, ubah } = useBahasa();
  const [gantiSandi, setGantiSandi] = useState(false);
  const [ubahNama, setUbahNama] = useState(false);
  const [tambahCabang, setTambahCabang] = useState(false);
  const { tampil } = useToast();
  const [cara, setCara] = useState<CaraMasuk | null>(null);
  useEffect(() => { if (!saya.demo) get<CaraMasuk>('/api/saya/cara-masuk').then(setCara, () => {}); }, [saya.demo]);
  // Back from linking Google or from the email verification link: say so once, then clean the URL.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const galat = q.get('error');
    const dariEmail = q.get('email') === 'terverifikasi';
    if (q.get('google') !== 'tertaut' && !dariEmail && !galat) return;
    history.replaceState(null, '', location.pathname);
    const v = t.auth.verifikasi;
    if (dariEmail) tampil(galat ? ((v.galat as Record<string, string>)[galat] ?? v.galat.lainnya) : v.berhasil, galat ? { jenis: 'galat' } : undefined);
    else if (galat) tampil((t.auth.google.galat as Record<string, string>)[galat] ?? t.auth.google.galat.lainnya, { jenis: 'galat' });
    else tampil(t.auth.google.tertaut);
    if (dariEmail && !galat) setCara(c => c && { ...c, emailTerverifikasi: true });
  }, [tampil, t]);
  const verifikasi = async () => {
    try {
      const r = await post<{ status: 'diantrekan' | 'sudah_terverifikasi' | 'dibatasi' }>('/api/saya/verifikasi-email');
      const v = t.auth.verifikasi;
      if (r.status === 'diantrekan') tampil(v.terkirim(cara?.email ?? ''));
      else if (r.status === 'sudah_terverifikasi') { tampil(v.sudah); setCara(c => c && { ...c, emailTerverifikasi: true }); }
      else tampil(v.dibatasi, { jenis: 'galat' });
    } catch (e) { tampil(pesanGalat(e), { jenis: 'galat' }); }
  };
  const tautkan = async () => {
    try { const { hubungkanGoogle } = await import('./pages/auth/Google'); await hubungkanGoogle(); }
    catch (e) { tampil(pesanGalat(e), { jenis: 'galat' }); }
  };
  const peran = t.shell.peran[saya.peran] ?? saya.peran;
  const pasang = usePasangAplikasi();
  return <>
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      {ringkas
        ? <Button variant="ghost" size="icon" className="rounded-full" aria-label={t.shell.akun}><InisialAvatar nama={saya.namaPengguna} ukuran="sm" /></Button>
        : <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
            <InisialAvatar nama={saya.namaPengguna} ukuran="sm" />
            <span className="grid flex-1 text-left leading-tight min-w-0"><span className="truncate text-sm font-medium">{saya.namaPengguna}</span><span className="truncate text-xs text-muted-foreground">{peran}</span></span>
            <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
          </SidebarMenuButton>}
    </DropdownMenuTrigger>
    <DropdownMenuContent align={ringkas ? 'end' : 'start'} side={ringkas ? 'bottom' : 'top'} className="min-w-60">
      <DropdownMenuLabel className="grid gap-0.5 font-normal"><span className="font-medium text-foreground">{saya.namaPengguna}</span><span className="text-xs text-muted-foreground truncate">{saya.email}</span></DropdownMenuLabel>
      <DropdownMenuSeparator />
      {ringkas && bisaCabang(saya) && <>
        <DropdownMenuGroup><IsiCabang tambah={() => setTambahCabang(true)} /></DropdownMenuGroup>
        <DropdownMenuSeparator />
      </>}
      <DropdownMenuGroup>
        {saya.peran !== 'tutor' && <DropdownMenuItem asChild><Link to="/pengaturan"><Settings />{t.shell.menu.pengaturan}</Link></DropdownMenuItem>}
        {saya.berbayar && saya.peran === 'owner' && !saya.demo && <DropdownMenuItem asChild><Link to="/harga"><Gem />{t.langganan.menu}</Link></DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => setUbahNama(true)}><UserPen />{t.shell.ubahNama.menu}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setGantiSandi(true)}><KeyRound />{cara && !cara.sandi ? t.auth.ganti.buatJudul : t.shell.gantiSandi}</DropdownMenuItem>
        {cara?.emailAktif && !cara.emailTerverifikasi && <DropdownMenuItem onSelect={() => void verifikasi()}><MailCheck />{t.auth.verifikasi.menu}</DropdownMenuItem>}
        {cara?.googleAktif && (cara.google
          ? <DropdownMenuItem disabled><Check />{t.auth.google.sudahTertaut}</DropdownMenuItem>
          : <DropdownMenuItem onSelect={() => void tautkan()}><Link2 />{t.auth.google.tautkan}</DropdownMenuItem>)}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Languages />{t.umum.bahasa}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {BAHASA.map(b => <DropdownMenuItem key={b.kode} onSelect={() => ubah(b.kode)} lang={b.kode}>
              <Check className={cn(bahasa === b.kode ? 'opacity-100' : 'opacity-0')} />{b.nama}
            </DropdownMenuItem>)}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {pasang.item}
        <DropdownMenuItem asChild><Link to="/privasi"><ShieldCheck />{t.shell.privasi}</Link></DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={keluar}><LogOut />{t.shell.keluar}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  {pasang.dialog}
  {ubahNama && <Suspense fallback={null}><UbahNama tutup={() => setUbahNama(false)} /></Suspense>}
  {gantiSandi && <Suspense fallback={null}><GantiSandi adaSandi={cara?.sandi} tutup={() => setGantiSandi(false)} berhasil={() => setCara(c => c && { ...c, sandi: true })} /></Suspense>}
  {tambahCabang && <Suspense fallback={null}><TambahCabang tutup={() => setTambahCabang(false)} /></Suspense>}
  </>;
}

function SisiAplikasi({ keluar }: { keluar: () => void }) {
  const { saya } = useSaya();
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const t = useT();
  const { grup } = menuUntuk(saya, t);
  const [tambahCabang, setTambahCabang] = useState(false);
  const isiKepala = <>
    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><GraduationCap className="size-4" /></span>
    <span className="grid flex-1 text-left leading-tight min-w-0"><span className="truncate font-semibold">{saya.nama}</span><span className="truncate text-xs text-muted-foreground">{t.shell.mode[saya.guruSekolah ? 'guru' : saya.mode]}{saya.kota ? `, ${saya.kota}` : ''}</span></span>
  </>;
  return <Sidebar collapsible="icon" variant="sidebar" className="print:hidden">
    <SidebarHeader>
      <SidebarMenu><SidebarMenuItem>
        {bisaCabang(saya)
          ? <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" tooltip={saya.nama} aria-label={`${saya.nama}. ${t.shell.cabang.ganti}`} className="data-[state=open]:bg-sidebar-accent">
                  {isiKepala}<ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="bottom" className="min-w-60"><IsiCabang tambah={() => setTambahCabang(true)} /></DropdownMenuContent>
            </DropdownMenu>
          : <SidebarMenuButton size="lg" asChild tooltip={saya.nama}>
              <Link to="/tugas" onClick={() => setOpenMobile(false)}>{isiKepala}</Link>
            </SidebarMenuButton>}
        {tambahCabang && <Suspense fallback={null}><TambahCabang tutup={() => setTambahCabang(false)} /></Suspense>}
      </SidebarMenuItem></SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      {grup.map(g => <SidebarGroup key={g.judul}>
        <SidebarGroupLabel>{g.judul}</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>
          {g.isi.map(m => <SidebarMenuItem key={m.ke}>
            <SidebarMenuButton asChild isActive={aktif(m, pathname)} tooltip={t.shell.menu[m.kunci]}>
              <Link to={m.ke} onClick={() => setOpenMobile(false)} aria-current={aktif(m, pathname) ? 'page' : undefined}><m.ikon /><span>{t.shell.menu[m.kunci]}</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>)}
        </SidebarMenu></SidebarGroupContent>
      </SidebarGroup>)}
    </SidebarContent>
    <SidebarFooter><SidebarMenu><SidebarMenuItem><MenuAkun keluar={keluar} /></SidebarMenuItem></SidebarMenu></SidebarFooter>
    <SidebarRail />
  </Sidebar>;
}

function Dalam() {
  const { saya } = useSaya();
  const t = useT();
  const { bahasa, selaraskan } = useBahasa();
  const { muat } = useSaya();
  const { tampil } = useToast();
  // The server-side preference (set on another device) wins, unless the user explicitly picked a language on this
  // device before signing in: that choice is sent to the server once instead.
  const bahasaSekarang = useRef(bahasa);
  bahasaSekarang.current = bahasa;
  useEffect(() => {
    const dipilih = bahasaSekarang.current;
    if (adaPilihanBahasa()) {
      hapusPilihanBahasa();
      if (dipilih !== saya.bahasa) { void simpanBahasa(dipilih, tampil).then(ok => { if (ok) void muat(); }); return; }
    }
    selaraskan(saya.bahasa);
  }, [saya.bahasa, selaraskan, muat, tampil]);
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { tab } = menuUntuk(saya, t);
  const { pengelola } = useSaya();
  const [cepat, setCepat] = useState(false);
  const [cari, setCari] = useState(false);
  const [bantuan, setBantuan] = useState(false);
  const bukaCari = useCallback(() => setCari(true), []);
  const bukaBantuan = useCallback(() => setBantuan(true), []);
  usePintasan(bukaCari, bukaBantuan);
  const keluar = useCallback(async () => { try { await post('/api/auth/keluar'); } catch { /* sign out anyway */ } hapusTabelTersimpan(); nav('/masuk', { replace: true }); }, [nav]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  const kiri = tab.slice(0, 2), kanan = tab.slice(2);
  const TabLink = ({ m }: { m: Menu }) => {
    const on = tabAktif(m, pathname, tab);
    return <Link to={m.ke} aria-current={on ? 'page' : undefined}
      className={cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[0.7rem] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', on ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
      <m.ikon className={cn('size-5', on && 'stroke-[2.25]')} />{t.shell.menu[m.kunci]}
    </Link>;
  };
  // Full screen, no sidebar, header or bottom tabs: the onboarding wizard, and the plans and checkout
  // pages (they bring their own frame with a close button, pages/langganan/bersama.tsx).
  if (matchPath('/kenalan', pathname) || matchPath('/harga', pathname) || pathname.startsWith('/checkout/')) return <BatasGalat kunci={pathname}><Suspense fallback={<Memuat />}><Outlet /></Suspense></BatasGalat>;
  return <SidebarProvider>
    <SisiAplikasi keluar={() => void keluar()} />
    <SidebarInset className="bg-background min-w-0">
      {saya.demo && <div className="print:hidden flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-primary px-4 py-2 text-center text-xs md:text-sm text-primary-foreground">
        <span><span className="font-semibold">{t.shell.demo.judul}</span><span className="hidden sm:inline">{t.shell.demo.ket}</span></span>
        <Link to="/daftar" className="font-semibold underline underline-offset-2">{t.shell.demo.daftar}</Link>
      </div>}
      <header className="print:hidden sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur-md md:px-6">
        <SidebarTrigger className="hidden md:inline-flex -ml-1" aria-label={t.shell.bukaTutupMenu} />
        <Separator orientation="vertical" className="mx-1 hidden h-5 md:block" />
        <Link to="/tugas" className="flex items-center gap-2 md:hidden min-w-0">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><GraduationCap className="size-4" /></span>
          <span className="truncate font-semibold">{saya.nama}</span>
        </Link>
        <div className="hidden min-w-0 md:block"><RemahRoti /></div>
        <div className="ml-auto flex items-center gap-1 md:gap-2">
          <TombolCari onBuka={bukaCari} />
          <Notifikasi />
          {pengelola && !saya.guruSekolah && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button className="hidden md:inline-flex"><Plus />{t.shell.catat}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>{t.shell.catatCepat}</DropdownMenuLabel>
              {AKSI_CEPAT.map(a => <DropdownMenuItem key={a.kunci} onSelect={() => nav(a.ke)} className="py-2">
                <a.ikon /><span className="grid"><span>{t.shell.aksiCepat[a.kunci].teks}</span><span className="text-xs text-muted-foreground">{t.shell.aksiCepat[a.kunci].ket}</span></span>
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>}
          <div className="md:hidden"><MenuAkun keluar={() => void keluar()} ringkas /></div>
        </div>
      </header>
      <div className="flex-1 px-4 pt-5 pb-28 md:px-8 md:pt-8 md:pb-12 print:p-0">
        <div className="mx-auto grid w-full max-w-7xl gap-4">
          <BannerWa />
          <SpandukPaket />
          <SpandukKunciAi />
          <BatasGalat kunci={pathname}><Suspense fallback={<Memuat />}><Outlet /></Suspense></BatasGalat>
        </div>
      </div>
    </SidebarInset>
    <nav aria-label={t.shell.menuBawah} className="print:hidden fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {kiri.map(m => <TabLink key={m.ke} m={m} />)}
      <div className="grid place-items-center">
        <button type="button" onClick={() => saya.guruSekolah ? nav('/nilai?baru=1') : setCepat(true)} aria-label={saya.guruSekolah ? t.nilai.daftar.baru : t.shell.catatCepat}
          className="-mt-6 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-background transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <Plus className="size-6" />
        </button>
      </div>
      {kanan.map(m => <TabLink key={m.ke} m={m} />)}
    </nav>
    {cepat && <BatasGalat diam><Suspense fallback={null}><AksiCepatLazy buka={cepat} setBuka={setCepat} /></Suspense></BatasGalat>}
    {cari && <BatasGalat diam><Suspense fallback={null}><PaletPerintah buka={cari} setBuka={setCari} onPintasan={bukaBantuan} /></Suspense></BatasGalat>}
    <DialogPintasan buka={bantuan} setBuka={setBantuan} />
  </SidebarProvider>;
}

/** Persist the user's language choice on the server so it follows them to other devices. */
async function simpanBahasa(b: Bahasa, tampil: (pesan: string) => void): Promise<boolean> {
  try { await patch('/api/saya', { bahasa: b }); return true; }
  catch { tampil(kamusAktif().shell.bahasaGagal); return false; }
}

export default function Shell() {
  const [saya, setSaya] = useState<Saya | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const nav = useNavigate();
  const { tampil } = useToast();
  const ubahBahasa = useCallback((b: Bahasa) => { void simpanBahasa(b, tampil); }, [tampil]);
  const muat = useCallback(async () => {
    try { const s = await get<Saya>('/api/saya'); aturZona(s.zonaWaktu); aturPemilikTabel(s.id); setSaya(s); setGalat(null); }
    catch (e) { if (e instanceof ApiError && e.status === 401) nav('/masuk', { replace: true }); else setGalat(pesanGalat(e)); }
  }, [nav]);
  useEffect(() => { void muat(); }, [muat]);
  const nilai = useMemo(() => saya ? { saya, pengelola: saya.peran !== 'tutor', muat } : null, [saya, muat]);
  if (!nilai) return <div className="flex min-h-dvh">
    <div aria-hidden className="hidden w-64 shrink-0 border-r bg-sidebar p-3 md:grid md:content-start md:gap-3">
      <div className="flex items-center gap-2 p-2"><Skeleton className="size-8 rounded-lg" /><Skeleton className="h-4 flex-1" /></div>
      {Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
    </div>
    <div className="flex-1">
      <div className="h-14 border-b" />
      <div className="mx-auto grid max-w-5xl gap-4 p-4 md:p-8">{galat ? <Galat teks={galat} onCobaLagi={() => void muat()} /> : <Memuat />}</div>
    </div>
  </div>;
  return <SayaContext.Provider value={nilai}><BahasaProvider onUbah={ubahBahasa}><Dalam /></BahasaProvider></SayaContext.Provider>;
}


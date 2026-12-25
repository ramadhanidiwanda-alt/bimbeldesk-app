// Command palette (Ctrl/Cmd+K): lazy-loaded from the Shell so cmdk stays out of the initial bundle.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { BookOpen, Building2, CalendarDays, ChartPie, ClipboardCheck, FileText, HandCoins, Home, Keyboard, MessageCircle, ReceiptText, Settings, UserPlus, Users, Wallet, NotebookPen } from 'lucide-react';
import { get, rupiah } from '@/api';
import { InisialAvatar, punyaBanyakCabang, useSaya } from '@/ui';
import { useT } from '@/i18n';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/components/ui/command';

// ---------- Command palette ----------
interface MuridCari { id: string; nama: string; waliNama: string; jenjang?: string | null; aktif: boolean }
interface TagihanCari { id: string; nomor: string; waliNama: string; muridNama: string; sisa: number; deskripsi: string }

export default function PaletPerintah({ buka, setBuka, onPintasan }: { buka: boolean; setBuka: (b: boolean) => void; onPintasan: () => void }) {
  const { pengelola, saya } = useSaya();
  const t = useT();
  const c = t.shell.cari, mn = t.shell.menu;
  const nav = useNavigate();
  const [murid, setMurid] = useState<MuridCari[]>([]);
  const [tagihan, setTagihan] = useState<TagihanCari[]>([]);
  useEffect(() => {
    if (!buka || !pengelola) return;
    let batal = false;
    get<MuridCari[]>('/api/murid').then(d => { if (!batal) setMurid(d.filter(m => m.aktif)); }).catch(() => {});
    get<TagihanCari[]>('/api/tagihan?status=terbuka').then(d => { if (!batal) setTagihan(d); }).catch(() => {});
    return () => { batal = true; };
  }, [buka, pengelola]);
  const ke = (url: string) => { setBuka(false); nav(url); };
  type Hal = { url: string; teks: string; Ikon: typeof Home };
  const halaman: Hal[] = pengelola
    ? [{ url: '/tugas', teks: mn.tugas, Ikon: Home }, { url: '/murid', teks: mn.murid, Ikon: Users }, { url: '/uang', teks: mn.uang, Ikon: Wallet }, { url: '/jadwal', teks: mn.jadwal, Ikon: CalendarDays },
       { url: '/nilai', teks: mn.nilai, Ikon: NotebookPen }, { url: '/program', teks: mn.program, Ikon: BookOpen }, ...(punyaBanyakCabang(saya) ? [{ url: '/cabang', teks: mn.cabang, Ikon: Building2 }] : []), { url: '/keuangan', teks: mn.keuangan, Ikon: ChartPie }, { url: '/laporan', teks: mn.laporan, Ikon: FileText }, ...(saya.mode === 'bimbel' ? [{ url: '/honor', teks: mn.honor, Ikon: HandCoins }] : []),
       { url: '/whatsapp', teks: mn.whatsapp, Ikon: MessageCircle }, { url: '/pengaturan', teks: mn.pengaturan, Ikon: Settings }]
    : [{ url: '/tugas', teks: mn.tugas, Ikon: Home }, { url: '/jadwal', teks: mn.jadwal, Ikon: CalendarDays }, { url: '/nilai', teks: mn.nilai, Ikon: NotebookPen }, { url: '/honor', teks: mn.honorSaya, Ikon: HandCoins }];
  return <CommandDialog open={buka} onOpenChange={setBuka} title={c.judul} description={c.ket}>
    <CommandInput placeholder={pengelola ? c.placeholderPengelola : c.placeholderTutor} />
    <CommandList className="max-h-[60vh]">
      <CommandEmpty>{c.tidakDitemukan}</CommandEmpty>
      {pengelola && <CommandGroup heading={c.aksiCepat}>
        <CommandItem onSelect={() => ke('/absen')}><ClipboardCheck />{c.absen}<CommandShortcut>A</CommandShortcut></CommandItem>
        <CommandItem onSelect={() => ke('/uang/baru')}><ReceiptText />{c.buatTagihan}<CommandShortcut>N</CommandShortcut></CommandItem>
        <CommandItem onSelect={() => ke('/murid/baru')}><UserPlus />{c.tambahMurid}</CommandItem>
      </CommandGroup>}
      {murid.length > 0 && <CommandGroup heading={c.murid}>
        {murid.map(m => <CommandItem key={m.id} value={`murid ${m.nama} ${m.waliNama}`} onSelect={() => ke(`/murid/${m.id}`)}>
          <InisialAvatar nama={m.nama} ukuran="sm" className="size-6 text-[0.6rem]" /><span className="truncate">{m.nama}</span><span className="truncate text-xs text-muted-foreground">{m.waliNama}</span>
        </CommandItem>)}
      </CommandGroup>}
      {tagihan.length > 0 && <CommandGroup heading={c.tagihan}>
        {tagihan.map(t => <CommandItem key={t.id} value={`tagihan ${t.nomor} ${t.waliNama} ${t.muridNama}`} onSelect={() => ke(`/uang/tagihan/${t.id}`)}>
          <Wallet /><span className="truncate">{t.waliNama}</span><span className="truncate text-xs text-muted-foreground">{t.nomor}</span><span className="ml-auto text-xs tabular">{rupiah(t.sisa)}</span>
        </CommandItem>)}
      </CommandGroup>}
      <CommandSeparator />
      <CommandGroup heading={c.halaman}>
        {halaman.map(({ url, teks, Ikon }) => <CommandItem key={url} value={`halaman ${teks}`} onSelect={() => ke(url)}><Ikon />{teks}</CommandItem>)}
        <CommandItem value="pintasan papan ketik" onSelect={() => { setBuka(false); onPintasan(); }}><Keyboard />{c.pintasan}<CommandShortcut>?</CommandShortcut></CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>;
}


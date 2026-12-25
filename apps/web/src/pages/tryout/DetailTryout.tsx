/* Tryout detail: header actions (open/close, link, duplicate, delete) and the Questions / Participants / Results / Settings tabs. */
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Copy, CopyPlus, Info, Lock, LockOpen, MoreHorizontal, RefreshCw, Share2, Trash2, Presentation } from 'lucide-react';
import { hapus, post } from '../../api';
import { Bagian, Galat, Konfirmasi, Layar, Tombol, useAksi, useData, useToast } from '../../ui';
import { KerangkaDetail } from '@/components/pola/Ringan';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { KonfirmasiTerkendali, StatusTryoutBadge, type TryoutDetail } from './bersama';
import { TabSoal } from './TabSoal';
import { TabPeserta } from './TabPeserta';
import { TabHasil } from './TabHasil';
import { TabPengaturan } from './TabPengaturan';

type Tab = 'soal' | 'peserta' | 'hasil' | 'pengaturan';
const TAB: Tab[] = ['soal', 'peserta', 'hasil', 'pengaturan'];

function KartuTautan({ d }: { d: TryoutDetail }) {
  const t = useT();
  const x = t.tryout.detail;
  const { tampil } = useToast();
  const salin = async () => {
    try { await navigator.clipboard.writeText(d.tautan); tampil(x.disalin); } catch { tampil(x.salinGagal, { jenis: 'galat' }); }
  };
  const wa = `https://wa.me/?text=${encodeURIComponent(x.pesanWa(d.judul, d.tautan))}`;
  return <Bagian judul={x.tautan} ket={d.status === 'draf' ? x.tautanDraf : x.tautanKet}>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
      <Input readOnly value={d.tautan} aria-label={x.tautan} onFocus={e => e.currentTarget.select()} className="bg-muted/40 font-mono text-sm" />
      <Tombol onClick={() => void salin()}><Copy className="size-4" />{x.salin}</Tombol>
      <Tombol varian={d.status === 'dibuka' ? 'utama' : 'biasa'} onClick={() => window.open(wa, '_blank', 'noopener,noreferrer')}><Share2 className="size-4" />{x.bagikanWa}</Tombol>
    </div>
  </Bagian>;
}

export default function DetailTryout() {
  const t = useT();
  const x = t.tryout.detail;
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { tampil } = useToast();
  const hasil = useData<TryoutDetail>(`/api/tryout/${id}`);
  const aksi = useAksi();
  const [sp, setSp] = useSearchParams();
  const tab: Tab = TAB.includes(sp.get('tab') as Tab) ? sp.get('tab') as Tab : 'soal';
  const [tanya, setTanya] = useState<'putar' | 'hapus' | null>(null);
  const d = hasil.data;

  // Participants tab: refresh every 10 s while the tryout is open.
  useEffect(() => {
    if (d?.status !== 'dibuka' || tab !== 'peserta') return;
    const h = window.setInterval(() => { if (document.visibilityState === 'visible') void hasil.muat(); }, 10_000);
    return () => window.clearInterval(h);
  }, [d?.status, tab, hasil.muat]); // eslint-disable-line react-hooks/exhaustive-deps

  const jalankan = async <T,>(fn: () => Promise<T>, toast?: string) => {
    const r = await aksi.jalankan(fn);
    if (r !== undefined) { if (toast) tampil(toast); await hasil.muat(); }
    return r;
  };

  if (!d) return <Layar judul={t.tryout.daftar.judul} kembali="/tryout" kembaliTeks={x.kembali} lebar="sedang">
    {hasil.galat ? <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} /> : <KerangkaDetail />}
  </Layar>;

  const jumlahSoal = d.bagian.reduce((n, b) => n + b.soal.length, 0);
  const menit = d.bagian.reduce((n, b) => n + b.durasiMenit, 0);
  const tombolStatus = d.status === 'dibuka'
    ? <Konfirmasi pesan={x.tutupTanya} yaLabel={x.tutup} bahaya onYa={async () => { await jalankan(() => post(`/api/tryout/${id}/tutup`), x.ditutupToast); }}>
      {minta => <Tombol varian="bahaya" onClick={minta}><Lock className="size-4" />{x.tutup}</Tombol>}
    </Konfirmasi>
    : <Konfirmasi pesan={d.status === 'draf' ? x.bukaTanya : x.bukaLagiTanya} yaLabel={d.status === 'draf' ? x.buka : x.bukaLagi}
      onYa={async () => { await jalankan(() => post(`/api/tryout/${id}/buka`), x.dibukaToast); }}>
      {minta => <Tombol varian={d.status === 'draf' ? 'utama' : 'biasa'} onClick={minta}><LockOpen className="size-4" />{d.status === 'draf' ? x.buka : x.bukaLagi}</Tombol>}
    </Konfirmasi>;

  const menu = <DropdownMenu>
    <DropdownMenuTrigger asChild><Tombol aria-label={x.aksiLain} className="px-2.5"><MoreHorizontal className="size-4" /></Tombol></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => setTanya('putar')}><RefreshCw />{x.putar}</DropdownMenuItem>
      <DropdownMenuItem onSelect={async () => {
        const r = await aksi.jalankan(() => post<{ id: string }>(`/api/tryout/${id}/duplikat`));
        if (r) { tampil(x.duplikatToast); nav(`/tryout/${r.id}`); }
      }}><CopyPlus />{x.duplikat}</DropdownMenuItem>
      {!d.sudahDikerjakan && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setTanya('hapus')}><Trash2 />{x.hapus}</DropdownMenuItem></>}
    </DropdownMenuContent>
  </DropdownMenu>;

  return <Layar judul={d.judul} kembali="/tryout" kembaliTeks={x.kembali} lebar="sedang"
    ket={<span className="inline-flex flex-wrap items-center gap-2"><StatusTryoutBadge s={d.status} /><span>{[d.mapel, x.ringkas(jumlahSoal, menit, d.peserta.length)].filter(Boolean).join(', ')}</span></span>}
    aksi={<>{jumlahSoal > 0 && <Tombol sibuk={aksi.sibuk} onClick={async () => {
      const r = await aksi.jalankan(() => post<{ id: string }>('/api/papan', { tryoutId: id }));
      if (r) nav(`/papan/${r.id}`);
    }}><Presentation className="size-4" />{t.papan.bahasTryout}</Tombol>}{tombolStatus}{menu}</>}>
    <Galat teks={aksi.galat} />
    {d.status !== 'ditutup' && <KartuTautan d={d} />}
    {d.sudahDikerjakan && <p className="flex items-start gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />{x.terkunciInfo}</p>}

    <Tabs value={tab} onValueChange={v => setSp(v === 'soal' ? {} : { tab: v }, { replace: true })} className="gap-4">
      <div className="-mx-1 overflow-x-auto px-1">
        <TabsList className="w-max">
          <TabsTrigger value="soal" className="px-3">{x.tabSoal}</TabsTrigger>
          <TabsTrigger value="peserta" className="px-3">{x.tabPeserta}</TabsTrigger>
          <TabsTrigger value="hasil" className="px-3">{x.tabHasil}</TabsTrigger>
          <TabsTrigger value="pengaturan" className="px-3">{x.tabPengaturan}</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="soal"><TabSoal d={d} muat={hasil.muat} /></TabsContent>
      <TabsContent value="peserta"><TabPeserta d={d} muat={hasil.muat} /></TabsContent>
      <TabsContent value="hasil">{tab === 'hasil' && <TabHasil d={d} muatDetail={hasil.muat} />}</TabsContent>
      <TabsContent value="pengaturan"><TabPengaturan d={d} muat={hasil.muat} /></TabsContent>
    </Tabs>

    <KonfirmasiTerkendali buka={tanya === 'putar'} setBuka={v => { if (!v) setTanya(null); }} pesan={x.putarTanya} yaLabel={x.putar}
      onYa={async () => { await jalankan(() => post(`/api/tryout/${id}/putar-tautan`), x.putarToast); }} />
    <KonfirmasiTerkendali buka={tanya === 'hapus'} setBuka={v => { if (!v) setTanya(null); }} pesan={x.hapusTanya} yaLabel={x.hapus} bahaya
      onYa={async () => { const r = await aksi.jalankan(() => hapus(`/api/tryout/${id}`)); if (r !== undefined) { tampil(x.hapusToast); nav('/tryout', { replace: true }); } }} />
  </Layar>;
}

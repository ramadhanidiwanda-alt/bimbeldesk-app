/* One class: students, subjects, grades, conduct and report cards as tabs, and the class settings in a menu. */
import { lazy, Suspense, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, Check, Download, Ellipsis, Info, Pencil, Scale, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { hapus, patch } from '../../api';
import { Konfirmasi, Layar, Memuat, useAksi, useData, useSaya, useToast, Galat } from '../../ui';
import { GalatPaket } from '../langganan/NaikPaket';
import type { Kelas } from './bersama';
import { FormKelas } from './FormKelas';
import { DialogAturan, DialogTutor } from './PengaturanKelas';
import { TabNilai } from './TabNilai';
import { TidakTersimpan } from './TidakTersimpan';
const TabSiswa = lazy(() => import('./TabSiswa'));
const TabMapel = lazy(() => import('./TabMapel'));
const TabSikap = lazy(() => import('./TabSikap'));
const TabRapor = lazy(() => import('./TabRapor'));

const TAB = ['siswa', 'mapel', 'nilai', 'sikap', 'rapor'] as const;
type Tab = (typeof TAB)[number];

export default function DetailKelas() {
  const { id = '' } = useParams();
  const t = useT();
  const x = t.nilai.kelas;
  const nav = useNavigate();
  const { saya, pengelola } = useSaya();
  const { tampil } = useToast();
  const [sp, setSp] = useSearchParams();
  const hasil = useData<Kelas>(`/api/kelas-nilai/${id}`);
  const aksi = useAksi();
  const [dialog, setDialog] = useState<'ubah' | 'aturan' | 'tutor' | null>(null);
  const [segar, setSegar] = useState(0);
  const awal = useRef<Tab | null>(null);
  const k = hasil.data;
  if (!k) return <Layar judul={t.nilai.daftar.judul} kembali="/nilai" kembaliTeks={x.kembali}>{hasil.galat ? <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} /> : <Memuat />}</Layar>;

  // Without a choice in the address: where the work is. A new class starts at the students.
  // Decided once: adding the first student must not jump to another tab.
  const bawaan: Tab = !k.siswa.length ? 'siswa' : !k.mapel.length ? 'mapel' : 'nilai';
  const tab: Tab = TAB.includes(sp.get('tab') as Tab) ? sp.get('tab') as Tab : (awal.current ??= bawaan);
  const keTab = (v: string, lain: Record<string, string> = {}) => setSp({ tab: v, ...sp.get('mapel') ? { mapel: sp.get('mapel')! } : {}, ...lain }, { replace: true });
  const selesai = () => { setDialog(null); void hasil.muat(); setSegar(n => n + 1); };
  const aturAktif = async (aktif: boolean) => { if (await aksi.jalankan(async () => { await patch(`/api/kelas-nilai/${id}`, { aktif }); return true; })) { tampil(aktif ? x.diaktifkan : x.diarsipkan); void hasil.muat(); } };
  const buang = async () => { if (await aksi.jalankan(async () => { await hapus(`/api/kelas-nilai/${id}`); return true; })) { tampil(x.dihapus); nav('/nilai', { replace: true }); } };
  const adaPenilaian = k.mapel.length > 0 && k.siswa.length > 0;

  const menu = <Konfirmasi pesan={x.arsipPesan} yaLabel={x.arsipkan} onYa={() => aturAktif(false)}>{mintaArsip => <Konfirmasi bahaya pesan={x.hapusPesan(k.nama)} yaLabel={x.hapus} onYa={buang}>{mintaHapus => <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={x.menu}><Ellipsis /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-60">
      <DropdownMenuItem asChild><a href={`/api/kelas-nilai/${id}/ekspor`} download><Download />{x.ekspor}</a></DropdownMenuItem>
      {pengelola && <>
        <DropdownMenuSeparator />
        {k.aktif && <>
          <DropdownMenuItem onSelect={() => setDialog('ubah')}><Pencil />{x.ubah}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('aturan')}><Scale />{x.aturan}</DropdownMenuItem>
          {saya.mode === 'bimbel' && <DropdownMenuItem onSelect={() => setDialog('tutor')}><Users />{x.tutor}</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={mintaArsip}><Archive />{x.arsipkan}</DropdownMenuItem>
        </>}
        {!k.aktif && <DropdownMenuItem onSelect={() => void aturAktif(true)}><ArchiveRestore />{x.aktifkan}</DropdownMenuItem>}
        <DropdownMenuItem variant="destructive" onSelect={mintaHapus}><Trash2 />{x.hapus}</DropdownMenuItem>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>}</Konfirmasi>}</Konfirmasi>;

  return <Layar judul={k.nama} ket={[t.nilai.tahun(k.tahunAjaran, t.nilai.semester[k.semester]!), k.sekolah ?? null, t.nilai.daftar.siswa(k.siswa.length)].filter(Boolean).join(', ')} kembali="/nilai" kembaliTeks={x.kembali} aksi={menu}>
    <GalatPaket teks={aksi.galat} kode={aksi.kode} detail={aksi.detail} />
    {!k.aktif && <p className="flex items-start gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />{x.arsipInfo}</p>}
    {!adaPenilaian && k.aktif && pengelola && <ol aria-label={x.langkah.judul} className="grid gap-2 sm:grid-cols-3">
      {([['siswa', x.langkah.siswa, k.siswa.length > 0], ['mapel', x.langkah.mapel, k.mapel.length > 0], ['nilai', x.langkah.nilai, false]] as const).map(([ke, teks, beres], i) => <li key={ke}>
        <button type="button" onClick={() => keTab(ke)} aria-current={bawaan === ke ? 'step' : undefined} className={cn('flex min-h-12 w-full items-center gap-3 rounded-lg border bg-card px-3 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring', bawaan === ke ? 'border-primary' : 'text-muted-foreground')}>
          <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs', beres ? 'bg-success-soft text-success' : bawaan === ke ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{beres ? <Check className="size-3.5" /> : i + 1}</span>{teks}
        </button></li>)}
    </ol>}
    <TidakTersimpan k={k} />
    <Tabs value={tab} onValueChange={v => keTab(v)} className="grid-cols-[minmax(0,1fr)] gap-4">
      <div className="-mx-1 overflow-x-auto overflow-y-hidden px-1">
        <TabsList className="w-max max-md:h-11!">{TAB.map(v => <TabsTrigger key={v} value={v} className="px-3 max-md:px-2.5">{x.tab[v]}</TabsTrigger>)}</TabsList>
      </div>
      <Suspense fallback={<Memuat />}>
        <TabsContent value="siswa">{tab === 'siswa' && <TabSiswa k={k} muat={hasil.muat} />}</TabsContent>
        <TabsContent value="mapel">{tab === 'mapel' && <TabMapel k={k} muat={hasil.muat} isiNilai={mapel => keTab('nilai', { mapel })} />}</TabsContent>
        <TabsContent value="nilai">{tab === 'nilai' && <TabNilai k={k} segar={segar} mapelId={sp.get('mapel') ?? ''} setMapelId={mapel => keTab('nilai', { mapel })} keTab={v => keTab(v)} muatKelas={hasil.muat} />}</TabsContent>
        <TabsContent value="sikap">{tab === 'sikap' && <TabSikap k={k} />}</TabsContent>
        <TabsContent value="rapor">{tab === 'rapor' && <TabRapor k={k} segar={segar} siswaId={sp.get('siswa')} setSiswa={s => setSp(s ? { tab: 'rapor', siswa: s } : { tab: 'rapor' })} keTab={keTab} />}</TabsContent>
      </Suspense>
    </Tabs>
    {dialog === 'ubah' && <FormKelas kelas={k} tutup={() => setDialog(null)} selesai={selesai} />}
    {dialog === 'aturan' && <DialogAturan k={k} tutup={() => setDialog(null)} selesai={selesai} />}
    {dialog === 'tutor' && <DialogTutor k={k} tutup={() => setDialog(null)} selesai={selesai} />}
  </Layar>;
}

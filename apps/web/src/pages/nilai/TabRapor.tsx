/* Report cards: what still misses, publish, print, and one student's preview with its descriptions and versions. */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CircleCheck, FileText, Pencil, Printer, Send, Sparkles, TriangleAlert, Undo2 } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { KertasRapor } from '@/components/laporan/KertasRapor';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { urlLogoStaf } from '@/components/pola/LogoLembaga';
import { useT } from '@/i18n';
import { post, put, tgl } from '../../api';
import { Bagian, Data, Galat, Isian, Konfirmasi, Kosong, Memuat, NADA, Tombol, useAksi, useData, useSaya, useToast, type HasilData } from '../../ui';
import { useAi } from '../tryout/bersama';
import { siramKelas, sisaKelas, useAntrean, type IsiRapor, type Kelas, type MapelRapor } from './bersama';

interface MapelDraf extends MapelRapor { sendiri: boolean; periksa: boolean; kosong: number }
interface Draf { siswaId: string; muridId: string | null; isi: IsiRapor; mapel: MapelDraf[]; terbit: { id: string; revisi: number; diterbitkanPada: string; berubah: boolean; ditarikPada: string | null; /** published for another murid than the one linked now */ tautanLain: boolean } | null }
interface DrafKelas { bobotSalah: string[]; siswa: Draf[] }
const perlu = (d: Draf) => !d.terbit || d.terbit.berubah;
type KeTab = (tab: string, lain?: Record<string, string>) => void;

export default function TabRapor({ k, segar, siswaId, setSiswa, keTab }: { k: Kelas; /** changes when the class rules changed */ segar: number; siswaId: string | null; setSiswa: (id: string | null) => void; keTab: KeTab }) {
  const x = useT().nilai.rapor;
  // What was typed a moment ago in another tab goes first, or the report cards would show the grades from before it.
  const [siap, setSiap] = useState(false);
  useEffect(() => { void siramKelas(k.id).then(() => setSiap(true)); }, [k.id]);
  const hasil = useData<DrafKelas>(siap ? `/api/kelas-nilai/${k.id}/rapor` : null);
  const lama = useRef(segar), { muat } = hasil;
  useEffect(() => { if (lama.current !== segar) { lama.current = segar; void muat(); } }, [segar, muat]);
  return !siap ? <Memuat /> : <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><BelumTersimpan k={k} keTab={keTab} /><Data hasil={hasil} kosong={d => !d.siswa.length || !k.mapel.length} kosongTampil={<Kosong ikon={FileText} judul={x.kosong} ket={x.kosongKet} />}>
    {d => { const satu = d.siswa.find(s => s.siswaId === siswaId); return satu ? <Pratinjau key={satu.siswaId} k={k} d={d} satu={satu} setSiswa={setSiswa} muat={hasil.muat} /> : <DaftarRapor k={k} d={d} setSiswa={setSiswa} keTab={keTab} hasil={hasil} />; }}
  </Data></div>;
}

/** Typed in this class and not on the server: it would be missing from the report cards. */
function BelumTersimpan({ k, keTab }: { k: Kelas; keTab: KeTab }) {
  const t = useT().nilai;
  const { sisa } = useAntrean(k);
  if (!sisa.length) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-danger-soft px-3 py-2 text-sm text-destructive">
    <span className="min-w-56 flex-1">{t.rapor.belumTersimpan(sisa.reduce((n, s) => n + s.n, 0))}</span>
    {sisa.map(s => <Tombol key={s.mapelId ?? ''} kecil onClick={() => (s.mapelId ? keTab('nilai', { mapel: s.mapelId }) : keTab('sikap'))}>{s.mapelId ? k.mapel.find(m => m.id === s.mapelId)!.nama : t.kelas.tab.sikap}</Tombol>)}
  </div>;
}

function StatusRapor({ d }: { d: Draf }) {
  const x = useT().nilai.rapor;
  const s = !d.terbit ? 'belum' : d.terbit.ditarikPada ? 'ditarik' : d.terbit.berubah ? 'berubah' : 'terbit';
  return <Badge variant="outline" className={NADA[s === 'terbit' ? 'ok' : s === 'berubah' ? 'warn' : '']}>{x.status[s]}</Badge>;
}

function DaftarRapor({ k, d, setSiswa, keTab, hasil }: { k: Kelas; d: DrafKelas; setSiswa: (id: string) => void; keTab: KeTab; hasil: HasilData<DrafKelas> }) {
  const x = useT().nilai.rapor;
  const { pengelola } = useSaya();
  const kurang = d.siswa.filter(s => !s.isi.lengkap).length, terbit = d.siswa.filter(s => s.terbit && !s.terbit.ditarikPada).length, ditarik = d.siswa.filter(s => s.terbit?.ditarikPada).length;
  return <div className="grid gap-4">
    {d.bobotSalah.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-danger-soft px-3 py-2 text-sm text-destructive"><span className="flex-1">{x.bobotSalah(d.bobotSalah.join(', '))}</span><Tombol kecil onClick={() => keTab('mapel')}>{x.perbaiki}</Tombol></div>}
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <div className="grid min-w-56 flex-1 gap-0.5"><p className="flex items-center gap-2 font-medium">{kurang ? <TriangleAlert aria-hidden className="size-4 text-warning" /> : <CircleCheck aria-hidden className="size-4 text-success" />}{kurang ? x.kurang(kurang) : x.semuaLengkap}</p><p className="text-sm text-muted-foreground">{pengelola ? x.ket : x.hanyaPengelola}{pengelola && ditarik > 0 && ` ${x.ditarikSatuSatu(ditarik)}`}</p></div>
      {terbit > 0 && <Tombol ke={`/nilai/${k.id}/cetak`}><Printer className="size-4" />{x.cetakSemua(terbit)}</Tombol>}
      {pengelola && k.aktif && <Terbitkan k={k} daftar={/* a withdrawn card never goes out again unnoticed with the rest of the class */ d.siswa.filter(s => perlu(s) && !s.terbit?.ditarikPada)} terkunci={d.bobotSalah.length > 0} muat={hasil.muat} />}
    </div>
    <ul className="divide-y rounded-xl border bg-card shadow-xs">{d.siswa.map((s, i) => <li key={s.siswaId}><button type="button" onClick={() => setSiswa(s.siswaId)} aria-label={x.buka(s.isi.siswa.nama)}
      className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-4">
      <span aria-hidden className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular">{i + 1}</span>
      <span className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-2 sm:items-center"><span className="truncate font-medium">{s.isi.siswa.nama}</span><span className="text-sm text-muted-foreground">{x.lengkap(s.mapel.filter(m => m.akhir !== null).length, s.mapel.length)}</span></span>
      <StatusRapor d={s} /><ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button></li>)}</ul>
  </div>;
}

/** Publishing asks first, and says how many report cards would go out with empty grades. */
function Terbitkan({ k, daftar, terkunci, muat, satu }: { k: Kelas; daftar: Draf[]; terkunci: boolean; muat: () => Promise<void>; satu?: boolean }) {
  const t = useT();
  const x = t.nilai.rapor;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [buka, setBuka] = useState(false);
  const lengkap = daftar.filter(d => d.isi.lengkap), kurang = daftar.length - lengkap.length;
  const periksa = daftar.filter(d => d.mapel.some(m => m.periksa)).map(d => d.isi.siswa.nama);
  const terbit = async (d: Draf[]) => {
    await siramKelas(k.id);
    const belum = sisaKelas(k).reduce((n, s) => n + s.n, 0);
    if (belum) { aksi.setGalat(x.belumTersimpan(belum)); return; }
    const r = await aksi.jalankan(() => post<{ terbit: number; tetap: number; ditarik: number }>(`/api/kelas-nilai/${k.id}/terbit`, { siswaIds: d.map(s => s.siswaId), /* only what this screen shows as withdrawn; one withdrawn since then stays so */ terbitUlang: d.filter(s => s.terbit?.ditarikPada).map(s => s.siswaId), izinkanBelumLengkap: d.some(s => !s.isi.lengkap) }));
    if (r) { tampil(x.terbit(r.terbit, r.tetap, r.ditarik)); setBuka(false); }
    await muat();
  };
  if (!daftar.length) return <Tombol varian="utama" disabled>{x.sudahSemua}</Tombol>;
  return <>
    <Tombol varian="utama" disabled={terkunci} onClick={() => setBuka(true)}><Send className="size-4" />{satu ? x.terbitkanSatu : x.terbitkan(daftar.length)}</Tombol>
    <AlertDialog open={buka} onOpenChange={b => { if (!aksi.sibuk) setBuka(b); }}><AlertDialogContent className="sm:max-w-md">
      <AlertDialogHeader><AlertDialogTitle>{x.terbitkan(daftar.length)}</AlertDialogTitle><AlertDialogDescription className="text-base text-foreground/80">{x.terbitkanPesan}{kurang > 0 && <span className="mt-2 block font-medium text-warning">{x.terbitkanKurang(kurang)}</span>}{periksa.length > 0 && <span className="mt-2 block font-medium text-warning">{x.terbitkanPeriksa(periksa.length, `${periksa.slice(0, 5).join(', ')}${periksa.length > 5 ? ` (+${periksa.length - 5})` : ''}`)}</span>}</AlertDialogDescription></AlertDialogHeader>
      <Galat teks={aksi.galat} />
      <AlertDialogFooter><AlertDialogCancel disabled={aksi.sibuk}>{t.umum.batal}</AlertDialogCancel>
        {kurang > 0 && lengkap.length > 0 && <Tombol sibuk={aksi.sibuk} onClick={() => void terbit(lengkap)}>{x.hanyaLengkap}</Tombol>}
        <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void terbit(daftar)}>{kurang ? x.tetapTerbit : x.terbitkan(daftar.length)}</Tombol>
      </AlertDialogFooter>
    </AlertDialogContent></AlertDialog>
  </>;
}

function Pratinjau({ k, d, satu, setSiswa, muat }: { k: Kelas; d: DrafKelas; satu: Draf; setSiswa: (id: string | null) => void; muat: () => Promise<void> }) {
  const x = useT().nilai.rapor;
  const { saya, pengelola } = useSaya();
  const [sunting, setSunting] = useState<MapelDraf | null>(null);
  const versi = useData<{ id: string; revisi: number; diterbitkanPada: string; oleh: string | null; ditarikPada: string | null }[]>(satu.terbit ? `/api/siswa-nilai/${satu.siswaId}/rapor?r=${satu.terbit.revisi}` : null);
  const { tampil } = useToast();
  const tarik = useAksi();
  const kirimTarik = async () => { if (await tarik.jalankan(async () => { await post(`/api/siswa-nilai/${satu.siswaId}/tarik`); return true; })) { tampil(x.ditarik); await Promise.all([muat(), versi.muat()]); } };
  const i = d.siswa.findIndex(s => s.siswaId === satu.siswaId);
  const ke = (j: number) => setSiswa(d.siswa[j]!.siswaId);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <Tombol varian="hantu" onClick={() => setSiswa(null)}><ChevronLeft className="size-4" />{x.kembali}</Tombol>
      <Button variant="outline" size="icon" className="max-md:size-11" disabled={i === 0} aria-label={x.sebelumnya} onClick={() => ke(i - 1)}><ChevronLeft /></Button>
      <Button variant="outline" size="icon" className="max-md:size-11" disabled={i === d.siswa.length - 1} aria-label={x.berikutnya} onClick={() => ke(i + 1)}><ChevronRight /></Button>
      <StatusRapor d={satu} />
      <span className="flex flex-wrap gap-2 sm:ml-auto">
        {satu.terbit && <Tombol ke={`/nilai/rapor/${satu.terbit.id}`}><Printer className="size-4" />{x.cetak}</Tombol>}
        {pengelola && satu.terbit && !satu.terbit.ditarikPada && <Konfirmasi bahaya judul={x.tarikJudul(satu.isi.siswa.nama)} pesan={x.tarikPesan} yaLabel={x.tarik} onYa={kirimTarik}>{minta => <Tombol onClick={minta}><Undo2 className="size-4" />{x.tarik}</Tombol>}</Konfirmasi>}
        {pengelola && k.aktif && <Terbitkan k={k} daftar={perlu(satu) ? [satu] : []} terkunci={d.bobotSalah.length > 0} muat={muat} satu />}
      </span>
    </div>
    <Galat teks={tarik.galat} />
    {satu.terbit?.ditarikPada ? <p role="status" className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm text-warning">{x.ditarikKet(tgl(satu.terbit.ditarikPada))}</p>
      : satu.terbit?.tautanLain && <p role="status" className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm text-warning">{x.tautanLain}</p>}
    <p className="text-sm text-muted-foreground">{x.pratinjau}{!satu.muridId && ` ${x.belumTertaut}.`}</p>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <KertasRapor isi={satu.isi} terbit={satu.terbit && !satu.terbit.berubah ? satu.terbit : null} logo={urlLogoStaf(saya.logo?.tampil ? saya.logo.versi : null)} />
      <div className="grid gap-4">
        <Bagian judul={x.deskripsiJudul} ket={x.deskripsiKet} isiClassName="p-0! md:p-0!"><ul className="divide-y">{satu.mapel.map(m => <li key={m.mapelId} className="flex items-center gap-2 py-2 pr-2 pl-4">
          <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-medium">{m.nama}</span><span className={m.periksa ? 'text-xs text-warning' : 'text-xs text-muted-foreground'}>{m.periksa ? x.periksa : m.sendiri ? x.sendiri : m.akhir === null ? x.belumLengkap : x.otomatis}</span></span>
          {k.aktif && <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={x.ubahDeskripsi(m.nama)} onClick={() => setSunting(m)}><Pencil /></Button>}
        </li>)}</ul></Bagian>
        {!!versi.data?.length && <Bagian judul={x.versi} isiClassName="p-0! md:p-0!"><ul className="divide-y">{versi.data.map(v => <li key={v.id}><Link to={`/nilai/rapor/${v.id}`} className="flex min-h-11 items-center px-4 py-2 text-sm hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">{x.versiBaris(v.revisi, tgl(v.diterbitkanPada), v.oleh ?? '')}{v.ditarikPada && `, ${x.status.ditarik.toLowerCase()}`}</Link></li>)}</ul></Bagian>}
      </div>
    </div>
    {sunting && <DialogDeskripsi siswaId={satu.siswaId} nama={satu.isi.siswa.nama} m={sunting} tutup={() => setSunting(null)} selesai={() => { setSunting(null); void muat(); }} />}
  </div>;
}

function DialogDeskripsi({ siswaId, nama, m, tutup, selesai }: { siswaId: string; nama: string; m: MapelDraf; tutup: () => void; selesai: () => void }) {
  const t = useT();
  const x = t.nilai.rapor;
  const { tampil } = useToast();
  const [teks, setTeks] = useState(m.deskripsi ?? '');
  const simpan = useAksi(), usul = useAksi();
  const ai = useAi();
  const kirim = async (isi: string | null) => { if (await simpan.jalankan(async () => { await put(`/api/siswa-nilai/${siswaId}/deskripsi`, { mapelId: m.mapelId, teks: isi }); return true; })) { tampil(isi === null ? x.dikembalikan : x.tersimpan); selesai(); } };
  const minta = async () => { const r = await usul.jalankan(() => post<{ teks: string }>(`/api/siswa-nilai/${siswaId}/deskripsi-ai`, { mapelId: m.mapelId })); if (r) setTeks(r.teks); };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.dialogJudul(m.nama, nama)} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={simpan.sibuk} disabled={!teks.trim() || usul.sibuk} onClick={() => void kirim(teks.trim())}>{x.simpan}</Tombol></>}>
    <Isian jenis="teks-panjang" label={x.teks} rows={6} maxLength={1000} value={teks} onChange={e => setTeks(e.target.value)} />
    {m.periksa && <p className="text-sm text-warning">{x.periksa}</p>}
    <div className="flex flex-wrap gap-2">
      {ai.data?.tersedia && m.akhir !== null && <Tombol sibuk={usul.sibuk} onClick={() => void minta()}><Sparkles className="size-4" />{x.usulAi}</Tombol>}
      {m.sendiri && <Tombol varian="hantu" sibuk={simpan.sibuk} onClick={() => void kirim(null)}>{x.kembalikan}</Tombol>}
    </div>
    {ai.data?.tersedia && m.akhir !== null && <p className="text-sm text-muted-foreground">{x.usulKet}</p>}
    <Galat teks={usul.galat ?? simpan.galat} />
  </DialogResponsif>;
}

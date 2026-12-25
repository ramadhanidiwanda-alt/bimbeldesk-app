import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CalendarDays, CalendarX2, Camera, ChevronRight, ClipboardCheck, FileText, Info, MailCheck, Receipt, Wallet } from 'lucide-react';
import { post, rupiah, tgl, namaBulan, namaHari, hariIni } from '../../api';
import { Konfirmasi, Galat, Isian, Tombol, useAksi, useToast, Status, InisialAvatar, BarSisa } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '../../i18n';
import { BahasaPortal, Kerangka, Kop, KeadaanGalat, Rangka, useDataPortal, useHalamanPortal } from './portal-umum';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Cincin } from '@/components/pola/Ringan';
import { TombolKartuHasil } from '@/components/hasil/KartuHasil';
import { BagianTestimoni, type TestimoniSaya } from './Testimoni';
import { urlLogoWali } from '@/components/pola/LogoLembaga';
import { BayarOnline, type InfoBayarOnline } from './bayar';

interface Paket { id: string; muridId: string; nama: string; tipe: 'paket' | 'spp' | string; total: number | null; sisa: number | null; mulai: string; kedaluwarsa: string | null; status: string; perpanjangDiminta: boolean }
interface Jadwal {
  sesiId?: string; tanggal: string; jamMulai: string; judul: string; batal: boolean;
  /** An absence request already sent for this session, and whether one can still be sent. */
  izin?: { alasan: string; dibuatPada: string } | null; bisaIzin?: boolean;
}
interface Riwayat { tanggal: string; judul: string; status: string; materi: string | null }
interface HasilTryout { id: string; judul: string; selesaiPada: string | null; nilai: number; skor: number; skorMaks: number; peringkat: number; jumlahPeserta: number }
interface Kegiatan { sesiId: string; tanggal: string; judul: string; catatan: string | null; foto: string[] }
interface Murid { id: string; nama: string; jenjang: string | null; paket: Paket[]; jadwal: Jadwal[]; riwayat: Riwayat[]; laporan: { id: string; periode: string }[]; rapor?: { id: string; kelas: string; tahunAjaran: string; semester: 1 | 2; diterbitkanPada: string }[]; tryout?: HasilTryout[]; kegiatan?: Kegiatan[] }
interface Tagihan extends InfoBayarOnline {
  id: string; nomor: string; muridId: string; deskripsi: string; netto: number; dibayar: number; sisa: number; status: string; jatuhTempo: string;
  jumlah?: number; diskon?: number; jenisDiskon?: string | null; catatanDiskon?: string | null;
  cicilan?: { ke: number; jatuhTempo: string; jumlah: number; sisa: number; status: string; terlambatHari: number }[];
}
interface Bayar { id: string; tagihanId: string; nomor: string; jumlah: number; dibayarPada: string }
interface Data { lembaga: { nama: string; kota: string | null; logo?: string | null }; wali: { nama: string }; hariIni: string; murid: Murid[]; tagihan: Tagihan[]; pembayaran: Bayar[]; testimoni?: TestimoniSaya | null; bisaTestimoni?: boolean }

const kartu = 'rounded-xl border bg-card shadow-xs';
const Judul = ({ children, id }: { children: React.ReactNode; id?: string }) => <h3 id={id} className="text-lg font-semibold tracking-tight">{children}</h3>;
const Kosongan = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-muted px-4 py-3 text-base text-muted-foreground">{children}</p>;

function KartuPaket({ p, token, onSelesai }: { p: Paket; token: string; onSelesai: () => void }) {
  const { sibuk, galat, jalankan } = useAksi();
  const t = useT().portal.paket;
  if (p.tipe !== 'paket') return <div className="rounded-xl bg-secondary p-4"><p className="flex flex-wrap items-center gap-2 text-base font-semibold">{p.nama} <Status s={p.status} /></p><p className="mt-1 text-base text-secondary-foreground">{t.spp}</p></div>;
  const total = p.total ?? 0, sisa = p.sisa ?? 0;
  const bisa = (p.status === 'aktif' || p.status === 'habis') && !p.perpanjangDiminta;
  const minta = async () => { if (await jalankan(() => post(`/api/publik/wali/${token}/perpanjang`, { paketId: p.id }))) onSelesai(); };
  return <div className="grid gap-4 rounded-xl bg-secondary p-4">
    <p className="flex flex-wrap items-center gap-2 text-base font-semibold">{p.nama} <Status s={p.status} /></p>
    <div className="flex items-center justify-between gap-3">
      <p className="flex flex-wrap items-baseline gap-x-2 text-lg">{t.sisaAwal && <span>{t.sisaAwal}</span>}<span className={cn('text-5xl font-semibold leading-none tracking-tight tabular', sisa <= 0 ? 'text-destructive' : sisa <= 2 ? 'text-warning' : 'text-primary')}>{sisa}</span><span>{t.dari} <span className="tabular">{total}</span> {t.pertemuan}</span></p>
      {total > 0 && <Cincin persen={(sisa / total) * 100} ukuran={64} label={t.labelSisa} nada={sisa <= 0 ? 'destructive' : sisa <= 2 ? 'warning' : 'primary'} />}
    </div>
    {total > 0 && <BarSisa sisa={sisa} total={total} />}
    {p.kedaluwarsa && <p className="text-base">{t.berlakuSampai}<span className="font-semibold tabular">{tgl(p.kedaluwarsa)}</span></p>}
    {p.perpanjangDiminta && <Alert className="border-success/25 bg-success-soft"><Info /><AlertTitle className="text-base">{t.perpanjangDikirim}</AlertTitle><AlertDescription>{t.pengajarHubungi}</AlertDescription></Alert>}
    {bisa && <Konfirmasi judul={t.mintaJudul} pesan={t.mintaPesan} yaLabel={t.mintaYa} tidakLabel={t.mintaTidak} sibuk={sibuk} onYa={minta}>
      {m => <Tombol varian="utama" besar penuh className="h-12 text-base" onClick={m}>{t.minta}</Tombol>}
    </Konfirmasi>}
    <Galat teks={galat} />
  </div>;
}

/** The guardian asks for their child to be excused from one upcoming session, with a short reason. */
function MintaIzin({ m, j, token, onSelesai }: { m: Murid; j: Jadwal; token: string; onSelesai: () => void }) {
  const t = useT().orangtua.izin;
  const [buka, setBuka] = useState(false);
  const [alasan, setAlasan] = useState('');
  const [salah, setSalah] = useState<string | null>(null);
  const { sibuk, galat, jalankan } = useAksi();
  const { tampil } = useToast();
  async function kirim() {
    if (!alasan.trim()) { setSalah(t.alasanKosong); return; }
    const h = await jalankan(() => post(`/api/publik/wali/${encodeURIComponent(token)}/izin`, { sesiId: j.sesiId, muridId: m.id, alasan: alasan.trim() }));
    if (h !== undefined) { setBuka(false); setAlasan(''); tampil(t.terkirim); onSelesai(); }
  }
  return <>
  <Tombol className="ml-auto shrink-0" aria-label={t.tombolLabel(j.judul, tgl(j.tanggal))} onClick={() => setBuka(true)}><CalendarX2 />{t.tombol}</Tombol>
  <DialogResponsif buka={buka} setBuka={setBuka} judul={t.dialogJudul} lebar="sm"
    ket={t.dialogKet(m.nama, j.judul, tgl(j.tanggal), j.jamMulai)}
    kaki={<><Tombol onClick={() => setBuka(false)}>{t.batal}</Tombol><Tombol varian="utama" sibuk={sibuk} onClick={() => void kirim()}>{t.kirim}</Tombol></>}>
    <Isian jenis="teks-panjang" label={t.alasan} petunjuk={t.alasanContoh} value={alasan} maxLength={300} galat={salah}
      onChange={e => { setAlasan(e.target.value); setSalah(null); }} />
    <Galat teks={galat} />
  </DialogResponsif>
  </>;
}

function KartuMurid({ m, token, onSelesai, lembaga }: { m: Murid; token: string; onSelesai: () => void; lembaga: string }) {
  const t = useT().portal;
  const ti = useT().orangtua.izin;
  const n = useT().nilai;
  return <article className={cn(kartu, 'grid gap-5 p-4')} aria-label={m.nama}>
    <div className="flex items-center gap-3">
      <InisialAvatar nama={m.nama} ukuran="lg" />
      <div className="grid min-w-0"><h2 className="truncate text-xl font-semibold">{m.nama}</h2>{m.jenjang && <p className="text-base text-muted-foreground">{m.jenjang}</p>}</div>
    </div>
    {m.paket.length === 0 ? <Kosongan>{t.paket.kosong}</Kosongan> : m.paket.map(p => <KartuPaket key={p.id} p={p} token={token} onSelesai={onSelesai} />)}

    <section className="grid gap-3" aria-label={t.jadwal.judul}>
      <Judul>{t.jadwal.judul}</Judul>
      {m.jadwal.length === 0 ? <Kosongan>{t.jadwal.kosong}</Kosongan> :
        <ul className="grid gap-2">{m.jadwal.map((j, i) => <li key={i} className={cn('flex items-center gap-3 rounded-lg border p-2.5', j.batal && 'bg-muted/60')}>
          <span className={cn('grid size-14 shrink-0 place-items-center content-center rounded-lg bg-secondary text-secondary-foreground', j.batal && 'bg-muted text-muted-foreground')}>
            <span className="text-xs font-medium uppercase leading-none">{namaHari(j.tanggal).slice(0, 3)}</span>
            <span className="text-xl font-semibold leading-tight tabular">{Number(j.tanggal.slice(8, 10))}</span>
          </span>
          <div className={cn('grid min-w-0', j.batal && 'text-muted-foreground line-through')}>
            <span className="text-base font-medium leading-snug">{j.judul}</span>
            <span className="text-sm tabular">{t.jadwal.pukul(tgl(j.tanggal), j.jamMulai)}</span>
            {!j.batal && j.izin && <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-sm font-medium text-warning"><MailCheck className="size-4" />{ti.sudahDikirim}</span>}
          </div>
          {j.batal && <Badge variant="outline" className="ml-auto shrink-0 bg-muted text-muted-foreground">{t.jadwal.libur}</Badge>}
          {!j.batal && !j.izin && j.bisaIzin && j.sesiId && <MintaIzin m={m} j={j} token={token} onSelesai={onSelesai} />}
        </li>)}</ul>}
    </section>

    <section className="grid gap-3" aria-label={t.riwayat.judul}>
      <Judul>{t.riwayat.judul}</Judul>
      {m.riwayat.length === 0 ? <Kosongan>{t.riwayat.kosong}</Kosongan> :
        <ul className="divide-y rounded-lg border">{m.riwayat.slice(0, 5).map((r, i) => <li key={i} className="flex items-center justify-between gap-3 px-3 py-3">
          <div className="grid min-w-0"><span className="text-base font-medium tabular">{tgl(r.tanggal)}</span>{r.materi && <span className="text-sm text-muted-foreground">{r.materi}</span>}</div>
          <Status s={r.status} className="shrink-0 text-sm" />
        </li>)}</ul>}
    </section>

    {(m.kegiatan?.length ?? 0) > 0 && <KegiatanMurid kegiatan={m.kegiatan!} token={token} />}

    {(m.tryout?.length ?? 0) > 0 && <section className="grid gap-3" aria-label={t.tryout.judul}>
      <Judul>{t.tryout.judul}</Judul>
      <ul className="divide-y rounded-lg border">{m.tryout!.map(x => <li key={x.id} className="flex items-center gap-3 px-3 py-3">
        <ClipboardCheck aria-hidden className="size-5 shrink-0 text-primary" />
        <div className="grid min-w-0 flex-1">
          <span className="text-base font-medium leading-snug">{x.judul}</span>
          <span className="text-sm text-muted-foreground">{t.tryout.peringkat(x.peringkat, x.jumlahPeserta)}{x.selesaiPada ? <>, <span className="tabular">{t.tryout.selesai(tgl(x.selesaiPada))}</span></> : null}</span>
          <span className="mt-1.5"><TombolKartuHasil kecil isi={{ nama: m.nama, judul: x.judul, lembaga, nilai: x.nilai, peringkat: x.peringkat, jumlahPeserta: x.jumlahPeserta, tanggal: x.selesaiPada ?? hariIni() }} /></span>
        </div>
        <span className="grid shrink-0 justify-items-end"><span className="text-2xl font-semibold leading-none tabular" aria-label={`${t.tryout.nilai} ${x.nilai} ${t.tryout.dari100}`}>{x.nilai}</span><span className="text-xs text-muted-foreground">{t.tryout.nilai}</span></span>
      </li>)}</ul>
    </section>}

    {!!m.rapor?.length && <section className="grid gap-3" aria-label={n.portal.judul}>
      <Judul>{n.portal.judul}</Judul>
      <ul className="grid gap-2">{m.rapor.map(l => <li key={l.id}>
        <Link to={`/w/${token}/rapor/${l.id}`} className="flex min-h-14 items-center gap-3 rounded-lg border px-3 text-base font-medium hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
          <FileText className="size-5 text-primary" /><span className="flex-1">{n.portal.item(l.kelas, n.tahun(l.tahunAjaran, n.semester[l.semester]!))}</span><span className="text-sm text-primary">{n.portal.lihat}</span><ChevronRight className="size-5 text-muted-foreground" />
        </Link>
      </li>)}</ul>
    </section>}

    {m.laporan.length > 0 && <section className="grid gap-3" aria-label={t.laporanDaftar.judul}>
      <Judul>{t.laporanDaftar.judul}</Judul>
      <ul className="grid gap-2">{m.laporan.map(l => <li key={l.id}>
        <Link to={`/w/${token}/laporan/${l.id}`} className="flex min-h-14 items-center gap-3 rounded-lg border px-3 text-base font-medium hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
          <FileText className="size-5 text-primary" /><span className="flex-1">{t.laporanDaftar.item(namaBulan(l.periode))}</span><span className="text-sm text-primary">{t.laporanDaftar.lihat}</span><ChevronRight className="size-5 text-muted-foreground" />
        </Link>
      </li>)}</ul>
    </section>}
  </article>;
}

/** Activity notes and photos of sessions the child attended. Photos load through this portal token only. */
function KegiatanMurid({ kegiatan, token }: { kegiatan: Kegiatan[]; token: string }) {
  const t = useT().kegiatan.portal;
  const foto = (id: string) => `/api/publik/wali/${encodeURIComponent(token)}/foto/${id}`;
  return <section className="grid gap-3" aria-label={t.judul}>
    <Judul>{t.judul}</Judul>
    <ul className="grid gap-3">{kegiatan.map(k => <li key={k.sesiId} className="grid gap-2 rounded-lg border p-3">
      <div className="flex items-start gap-2">
        <Camera aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="grid min-w-0">
          <span className="text-base font-medium leading-snug">{k.judul}</span>
          <span className="text-sm text-muted-foreground tabular">{namaHari(k.tanggal)}, {tgl(k.tanggal)}</span>
        </div>
      </div>
      {k.catatan && <p className="whitespace-pre-line text-base">{k.catatan}</p>}
      {k.foto.length > 0 && <ul className="grid grid-cols-3 gap-2">{k.foto.map((id, i) => <li key={id}>
        <a href={foto(id)} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          <img src={foto(id)} alt={t.fotoKe(i + 1)} loading="lazy" className="aspect-square w-full object-cover" />
        </a>
      </li>)}</ul>}
    </li>)}</ul>
  </section>;
}

export default function Portal() {
  const { token = '' } = useParams();
  const sumber = useDataPortal<Data>(`/api/publik/wali/${encodeURIComponent(token)}`);
  return <BahasaPortal data={sumber.data}><IsiPortal token={token} sumber={sumber} /></BahasaPortal>;
}

function IsiPortal({ token, sumber: { data, galat, memuat, muat } }: { token: string; sumber: ReturnType<typeof useDataPortal<Data>> }) {
  const kamus = useT();
  const t = kamus.portal, online = kamus.bayarOnline.wali;
  useHalamanPortal(t.judulHalaman);

  if (!data) return <Kerangka>
    <Kop />
    {memuat ? <Rangka /> : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} /> : null}
  </Kerangka>;

  const terbuka = data.tagihan.filter(x => x.status === 'belum_bayar' || x.status === 'sebagian');
  const lunas = data.tagihan.filter(x => x.status === 'lunas');
  const namaMurid = (id: string) => data.murid.find(m => m.id === id)?.nama ?? '';
  const deskTagihan = (id: string) => data.tagihan.find(x => x.id === id)?.deskripsi ?? '';
  return <Kerangka>
    <Kop lembaga={data.lembaga.nama} logo={urlLogoWali(token, data.lembaga.logo)} sapaan={<>{t.sapaan.halo}<strong>{data.wali.nama}</strong>{t.sapaan.akhir}</>} />
    {galat && <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} />}

    {data.murid.length === 0 && <div className={cn(kartu, 'grid gap-1 p-6 text-center')}><h2 className="text-lg font-semibold">{t.belumAdaMurid.judul}</h2><p className="text-base text-muted-foreground">{t.belumAdaMurid.ket}</p></div>}
    {data.murid.map(m => <KartuMurid key={m.id} m={m} token={token} lembaga={data.lembaga.nama} onSelesai={() => { void muat(); }} />)}

    <section aria-labelledby="p-tagihan" className="grid gap-3">
      <div className="flex items-center gap-2"><Wallet className="size-5 text-primary" /><Judul id="p-tagihan">{t.tagihan.judul}</Judul></div>
      {terbuka.length === 0 ? <Kosongan>{t.tagihan.kosong}</Kosongan> :
        <ul className="grid gap-3">{terbuka.map(b => <li key={b.id} className={cn(kartu, 'grid gap-2 p-4')}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-base font-medium leading-snug">{b.deskripsi}</p>
            <Status s={b.status} className="shrink-0" />
          </div>
          <p className="text-3xl font-semibold tracking-tight tabular">{rupiah(b.sisa)}</p>
          <p className="text-base text-muted-foreground">{namaMurid(b.muridId)}{t.tagihan.jatuhTempo}<span className="tabular">{tgl(b.jatuhTempo)}</span></p>
          {(b.diskon ?? 0) > 0 && <p className="text-sm text-muted-foreground tabular">
            {t.tagihan.hargaAwal} {rupiah(b.jumlah ?? 0)}, {[b.jenisDiskon ? t.tagihan.jenisDiskon[b.jenisDiskon] : t.tagihan.jenisDiskon.lain, b.catatanDiskon].filter(Boolean).join(', ')} <span className="text-success">-{rupiah(b.diskon ?? 0)}</span>
          </p>}
          {b.cicilan && b.cicilan.length > 0 && <div className="grid gap-1 border-t pt-2">
            <p className="text-sm font-medium">{t.tagihan.cicilan}</p>
            <ul className="grid gap-1.5">{b.cicilan.map(c => <li key={c.ke} className="flex items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">{t.tagihan.cicilanKe(c.ke)}, {t.tagihan.jatuhTempoPendek}<span className="tabular">{tgl(c.jatuhTempo)}</span></span>
              <span className="flex items-center gap-2"><span className="font-medium tabular">{rupiah(c.jumlah)}</span><Status s={c.terlambatHari > 0 ? 'terlambat' : c.status} /></span>
            </li>)}</ul>
          </div>}
          <BayarOnline token={token} tagihanId={b.id} info={b} muat={muat} />
        </li>)}</ul>}
      {/* Not next to "please do not pay again" when that is all there is. */}
      {!(terbuka.length > 0 && terbuka.every(b => b.onlineBerjalan?.diperiksa)) && <Alert className="bg-card">
        <Info />
        <AlertTitle className="text-base">{t.tagihan.caraBayar}</AlertTitle>
        <AlertDescription className="text-base">{terbuka.some(b => b.bayarOnline) ? online.caraBayarKet : t.tagihan.caraBayarKet}</AlertDescription>
      </Alert>}
      {lunas.length > 0 && <div className="grid gap-2">
        <h4 className="text-base font-semibold text-muted-foreground">{t.tagihan.lunas}</h4>
        <ul className={cn(kartu, 'divide-y')}>{lunas.map(b => <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 text-base"><span>{b.deskripsi}</span><span className="font-medium tabular">{rupiah(b.netto)}</span></li>)}</ul>
      </div>}
    </section>

    <section aria-labelledby="p-kuitansi" className="grid gap-3">
      <div className="flex items-center gap-2"><Receipt className="size-5 text-primary" /><Judul id="p-kuitansi">{t.kuitansi.judul}</Judul></div>
      {data.pembayaran.length === 0 ? <Kosongan>{t.kuitansi.kosong}</Kosongan> :
        <ul className="grid gap-2">{data.pembayaran.map(b => <li key={b.id}>
          <Link to={`/w/${token}/kuitansi/${b.id}`} className={cn(kartu, 'flex min-h-16 items-center gap-3 p-3 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring')}>
            <div className="grid min-w-0 flex-1">
              <span className="truncate text-base font-medium">{deskTagihan(b.tagihanId) || t.kuitansi.pembayaran}</span>
              <span className="text-sm text-muted-foreground">{t.kuitansi.dibayar}<span className="tabular">{tgl(b.dibayarPada)}</span>, <span className="tabular">{b.nomor}</span></span>
            </div>
            <span className="text-base font-semibold tabular">{rupiah(b.jumlah)}</span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        </li>)}</ul>}
    </section>
    {data.bisaTestimoni && <BagianTestimoni token={token} awal={data.testimoni ?? null} namaWali={data.wali.nama} />}
    <p className="flex items-center justify-center gap-1.5 pb-2 text-sm text-muted-foreground"><CalendarDays className="size-4" />{t.diperbarui}<span className="tabular">{tgl(data.hariIni)}</span></p>
  </Kerangka>;
}

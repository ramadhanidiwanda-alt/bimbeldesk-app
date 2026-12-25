import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  Cake,
  Ban, CalendarDays, ChevronRight, ClipboardCheck, ClipboardList, Copy, CreditCard, FileX, GraduationCap, History, KeyRound, MessageCircle, MoreHorizontal,
  Package, Pencil, Play, Plus, Receipt, RefreshCw, School, Snowflake, Sparkles, Undo2, Users, Wallet, Wrench, type LucideIcon,
} from 'lucide-react';
import { ApiError, hariIni, patch, post, rupiah, tampilNomor, tanggalZona, tgl } from '../../api';
import { BarSisa, Bagian, Data, Galat, Isian, Konfirmasi, Kosong, Layar, NADA, Status, Tombol, InisialAvatar, useAksi, useData, useSaya, useToast } from '../../ui';
import { kamusDokumen } from '@/i18n/dokumen';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianNomorWa } from '@/components/pola/IsianAngka';
import { PilihBanyak, PilihSatu } from '@/components/pola/Pilih';
import { Cincin, GrafikBatang, KartuGrafik, KerangkaDetail, KerangkaTabel } from '@/components/pola/Ringan';
import { IsianTanggal, daftarBulan, geserHari } from '@/components/pola/Tanggal';
import { IsianTanggalLahir } from './TanggalLahir';
import { bahasaAktif, kamusAktif, useT } from '@/i18n';
import { GalatPaket } from '../langganan/NaikPaket';
import { TawaranTunggu } from '../jadwal/Tunggu';
import { JENJANG, KECIL_HP, galatIsian, labelCapaian, namaJenjang, paketUtama, type Paket, type Program } from './bersama';

interface Wali { id: string; nama: string; msisdn: string; hubungan: string | null; }
interface Hadir { tanggal: string; judul: string | null; status: string; materi: string | null; capaian: string | null; nilai: string | number | null; }
interface Detail {
  id: string; nama: string; jenjang: string | null; sekolah: string | null; catatan: string | null; aktif: boolean; tanggalLahir?: string | null;
  wali: Wali; paket: Paket[]; kehadiran: Hadir[]; jadwal: KelasMurid[];
}
interface KelasMurid { id: string; judul: string; hari: number; jamMulai: string; durasiMenit: number; berlakuMulai: string; berlakuSampai: string | null; tutorNama: string }
interface Kelas { id: string; judul: string; hari: number; jamMulai: string; tutorNama: string; aktif: boolean; berlakuSampai: string | null; murid: { id: string }[] }
const jamSelesai = (jam: string, menit: number) => {
  const [h, m] = jam.split(':').map(Number);
  const t = ((h ?? 0) * 60 + (m ?? 0) + menit) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
interface Tagihan { id: string; nomor: string; deskripsi: string; status: string; sisa: number; netto: number; jatuhTempo: string; }
type JenisAktivitas = 'paket_dibeli' | 'paket_diperpanjang' | 'paket_dibekukan' | 'paket_dilanjutkan' | 'paket_dibatalkan' | 'koreksi_kuota' | 'kehadiran'
  | 'tagihan_terbit' | 'tagihan_batal' | 'pembayaran' | 'pembayaran_batal' | 'pesan_wa';
interface Aktivitas {
  id: string; waktu: string; jenis: JenisAktivitas; judul: string; detail: string | null;
  ref: { tipe: 'paket' | 'sesi' | 'tagihan' | 'pembayaran' | 'kiriman'; id: string };
}

const catatanHadir = (k: Hadir) => [k.materi, labelCapaian(k.capaian), k.nilai != null ? kamusAktif().murid.hadir.nilai(k.nilai) : null].filter(Boolean).join(', ') || '-';
const HADIR = ['hadir', 'terlambat'];
const TIDAK_HADIR = ['izin', 'sakit', 'alpa', 'izin_mendadak'];
const bulanDari = (t: string) => (t.length > 10 && !Number.isNaN(Date.parse(t)) ? tanggalZona(new Date(t)) : t).slice(0, 7);

/** Attendance summary from history: percent present over the last 3 months and present vs absent over 6 months. */
function ringkasKehadiran(daftar: Hadir[]) {
  const bulan = daftarBulan(6).reverse();
  const per = new Map(bulan.map(b => [b, { hadir: 0, tidak: 0 }]));
  for (const k of daftar) {
    const m = per.get(bulanDari(k.tanggal));
    if (!m) continue;
    if (HADIR.includes(k.status)) m.hadir++; else if (TIDAK_HADIR.includes(k.status)) m.tidak++;
  }
  const grafik = bulan.map(b => ({ x: kamusAktif().umum.bulanPendek[Number(b.slice(5)) - 1]!, hadir: per.get(b)!.hadir, tidak: per.get(b)!.tidak }));
  const tiga = bulan.slice(-3).map(b => per.get(b)!);
  const hadir = tiga.reduce((a, m) => a + m.hadir, 0);
  const total = hadir + tiga.reduce((a, m) => a + m.tidak, 0);
  const jumlah6 = grafik.reduce((a, g) => a + g.hadir + g.tidak, 0);
  return { grafik, hadir, total, persen: total > 0 ? Math.round((hadir / total) * 100) : 0, jumlah6 };
}

/* ---------- Package card ---------- */
function KartuPaket({ p, onUbah }: { p: Paket; onUbah: () => void }) {
  const t = useT();
  const k = t.murid.kartu;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [koreksi, setKoreksi] = useState(false);
  const [delta, setDelta] = useState('');
  const [alasan, setAlasan] = useState('');
  const [salah, setSalah] = useState<string | null>(null);
  const pertemuan = p.tipe === 'paket';
  const total = p.totalPertemuan ?? 0;
  const sisa = p.sisa ?? 0;
  const mati = p.status === 'batal';
  const idForm = `form-koreksi-${p.id}`;
  const jalan = async (url: string, pesan: string, body?: unknown) => {
    const h = await aksi.jalankan(() => post(url, body));
    if (h !== undefined) { tampil(pesan); onUbah(); }
  };
  const simpanKoreksi = async (e: FormEvent) => {
    e.preventDefault();
    const d = Number(delta);
    if (!Number.isInteger(d) || d === 0) { setSalah(k.deltaSalah); return; }
    if (alasan.trim().length < 3) { setSalah(k.alasanSalah); return; }
    setSalah(null);
    const h = await aksi.jalankan(() => post(`/api/paket/${p.id}/koreksi`, { delta: d, alasan: alasan.trim() }));
    if (h !== undefined) { tampil(k.koreksiToast); setKoreksi(false); setDelta(''); setAlasan(''); onUbah(); }
  };
  const bukaKoreksi = (b: boolean) => { setKoreksi(b); if (!b) { setSalah(null); aksi.setGalat(null); } };
  const nadaSisa = sisa <= 0 ? 'text-destructive' : sisa <= 2 ? 'text-warning' : 'text-foreground';

  return <article aria-label={p.nama} className={cn('grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5', mati && 'opacity-70')}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Package className="size-4" /></span>
        <h3 className="truncate text-sm font-semibold">{p.nama}</h3>
      </div>
      <Status s={p.status} />
    </div>

    {pertemuan ? <div className="grid gap-3">
      <div className="flex items-baseline gap-2">
        <span className={cn('text-4xl font-semibold leading-none tracking-tight tabular', nadaSisa)}>{sisa}</span>
        <span className="text-sm text-muted-foreground tabular">{k.sisaDari(total)}</span>
      </div>
      {total > 0 && <BarSisa sisa={sisa} total={total} />}
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex items-center gap-2 text-muted-foreground"><CalendarDays className="size-4 shrink-0" /><span>{k.berlakuSampai} <span className="tabular font-medium text-foreground">{tgl(p.kedaluwarsaEfektif)}</span></span></div>
        <div className="flex items-center gap-2 text-muted-foreground"><Play className="size-4 shrink-0" /><span>{k.mulai} <span className="tabular font-medium text-foreground">{tgl(p.mulai)}</span></span></div>
      </dl>
      {p.dibekukanSejak && <p className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"><Snowflake className="size-4 shrink-0" /><span className="tabular">{k.dibekukan(tgl(p.dibekukanSejak))}</span></p>}
      {p.perpanjangDimintaPada && <p className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"><Sparkles className="size-4 shrink-0" />{k.perpanjangDiminta}</p>}
    </div> : <div className="grid gap-2">
      <div className="text-2xl font-semibold tracking-tight">{k.spp}</div>
      <p className="text-sm text-muted-foreground tabular">{k.sppKet(tgl(p.mulai))}</p>
    </div>}

    <Galat teks={aksi.galat} />

    {!mati && <div className="flex flex-wrap items-center gap-2">
      {pertemuan && <Konfirmasi pesan={k.perpanjangTanya} yaLabel={k.perpanjangYa} sibuk={aksi.sibuk}
        onYa={() => jalan(`/api/paket/${p.id}/perpanjang`, k.perpanjangToast, { buatTagihan: true })}>
        {minta => <Tombol varian={sisa <= 2 ? 'utama' : 'biasa'} onClick={minta} className="flex-1 sm:flex-none"><RefreshCw className="size-4" />{k.perpanjang}</Tombol>}
      </Konfirmasi>}
      {pertemuan && (p.dibekukanSejak || p.status === 'aktif' || p.status === 'belum_mulai') && (p.dibekukanSejak
        ? <Konfirmasi pesan={k.lanjutTanya} yaLabel={k.lanjutYa} sibuk={aksi.sibuk}
            onYa={() => jalan(`/api/paket/${p.id}/lanjut`, k.lanjutToast)}>
            {minta => <Tombol onClick={minta} className="flex-1 sm:flex-none"><Play className="size-4" />{k.lanjutkan}</Tombol>}
          </Konfirmasi>
        : <Konfirmasi pesan={k.bekuTanya} yaLabel={k.bekuYa} sibuk={aksi.sibuk}
            onYa={() => jalan(`/api/paket/${p.id}/beku`, k.bekuToast)}>
            {minta => <Tombol onClick={minta} className="flex-1 sm:flex-none"><Snowflake className="size-4" />{k.bekukan}</Tombol>}
          </Konfirmasi>)}
      <Konfirmasi bahaya pesan={k.batalkanTanya} yaLabel={k.batalkanYa} sibuk={aksi.sibuk}
        onYa={() => jalan(`/api/paket/${p.id}/batal`, k.batalkanToast)}>
        {minta => <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={k.aksiLain} className="ml-auto size-11 md:size-9"><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            {pertemuan && <DropdownMenuItem className="min-h-11 md:min-h-0" onSelect={() => bukaKoreksi(true)}><Wrench />{k.koreksi}</DropdownMenuItem>}
            <DropdownMenuItem className="min-h-11 md:min-h-0" variant="destructive" onSelect={minta}><Ban />{k.batalkan}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </Konfirmasi>
    </div>}

    <DialogResponsif buka={koreksi} setBuka={bukaKoreksi} judul={k.koreksi} lebar="sm"
      ket={k.koreksiKet(sisa)}
      kaki={<>
        <Tombol onClick={() => bukaKoreksi(false)}>{k.batal}</Tombol>
        <Tombol type="submit" form={idForm} varian="utama" sibuk={aksi.sibuk}>{k.simpanKoreksi}</Tombol>
      </>}>
      <form id={idForm} onSubmit={e => void simpanKoreksi(e)} noValidate className="grid gap-4">
        <Isian label={k.delta} petunjuk={k.deltaPetunjuk} inputMode="numeric" value={delta} onChange={e => setDelta(e.target.value)} className="mono" />
        <Isian label={k.alasan} value={alasan} onChange={e => setAlasan(e.target.value)} galat={salah} />
        <Galat teks={aksi.galat} />
      </form>
    </DialogResponsif>
  </article>;
}

/* ---------- Package history row (expired and cancelled) ---------- */
function BarisRiwayatPaket({ p, onUbah }: { p: Paket; onUbah: () => void }) {
  const t = useT();
  const k = t.murid.kartu;
  const { tampil } = useToast();
  const aksi = useAksi();
  const boleh = p.tipe === 'paket' && p.status === 'kedaluwarsa';
  const perpanjang = async () => {
    const h = await aksi.jalankan(() => post(`/api/paket/${p.id}/perpanjang`, { buatTagihan: true }));
    if (h !== undefined) { tampil(k.perpanjangToast); onUbah(); }
  };
  return <li className="grid gap-1 px-3 py-2.5">
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-sm font-medium">{p.nama}</span>
      <Status s={p.status} />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="tabular text-xs text-muted-foreground">
        {k.riwayat(tgl(p.mulai), p.kedaluwarsaEfektif ? tgl(p.kedaluwarsaEfektif) : null, p.tipe === 'paket' ? (p.sisa ?? 0) : null, p.totalPertemuan ?? 0)}
      </span>
      {boleh && <Konfirmasi pesan={k.perpanjangTanya} yaLabel={k.perpanjangYa} sibuk={aksi.sibuk} onYa={perpanjang}>
        {minta => <Tombol kecil className={KECIL_HP} onClick={minta}><RefreshCw className="size-4" />{k.perpanjang}</Tombol>}
      </Konfirmasi>}
    </div>
    <Galat teks={aksi.galat} />
  </li>;
}

/* ---------- Buy package ---------- */
function BeliPaket({ muridId, onSelesai, bukaAwal = false }: { muridId: string; onSelesai: () => void; bukaAwal?: boolean }) {
  const t = useT();
  const b = t.murid.beli;
  const program = useData<Program[]>('/api/program');
  const { tampil } = useToast();
  const aksi = useAksi();
  const [buka, setBuka] = useState(bukaAwal);
  const [programId, setProgramId] = useState('');
  const [mulai, setMulai] = useState(hariIni());
  const [tagihan, setTagihan] = useState(true);
  const aktif = (program.data ?? []).filter(p => p.aktif);
  const pilih = aktif.find(p => p.id === programId);
  const ubahBuka = (b: boolean) => { setBuka(b); if (!b) aksi.setGalat(null); };
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!programId) { aksi.setGalat(b.pilihDulu); return; }
    const h = await aksi.jalankan(() => post('/api/paket', { muridId, programId, mulai, buatTagihan: tagihan }));
    if (h !== undefined) { tampil(b.toast); setBuka(false); setProgramId(''); onSelesai(); }
  };
  const opsi = aktif.map(p => ({ nilai: p.id, label: p.nama, ket: t.murid.ketProgram(p.tipe === 'spp', p.jumlahPertemuan, rupiah(p.harga)) }));
  return <>
    <Tombol kecil className={KECIL_HP} onClick={() => setBuka(true)}><Plus className="size-4" />{b.tombol}</Tombol>
    <DialogResponsif buka={buka} setBuka={ubahBuka} judul={b.judul} ket={b.ket} lebar="sm"
      kaki={aktif.length > 0 ? <>
        <Tombol onClick={() => ubahBuka(false)}>{b.batal}</Tombol>
        <Tombol type="submit" form="form-beli-paket" varian="utama" sibuk={aksi.sibuk}>{b.simpan}</Tombol>
      </> : undefined}>
      <Data hasil={program} kosong={() => aktif.length === 0} kosongTampil={<Kosong ikon={Package} judul={b.kosongJudul} ket={b.kosongKet} aksi={<Tombol ke="/program">{b.kosongAksi}</Tombol>} />}>
        {() => <form id="form-beli-paket" onSubmit={e => void kirim(e)} noValidate className="grid gap-4">
          <PilihSatu label={b.program} opsi={opsi} value={programId} onChange={setProgramId} placeholder={b.pilihProgram} cari={b.cariProgram} />
          <IsianTanggal label={b.mulai} value={mulai} onChange={setMulai} />
          {pilih?.tipe !== 'spp' && <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><Checkbox checked={tagihan} onCheckedChange={c => setTagihan(c === true)} />{b.terbitkan}</label>}
          <Galat teks={aksi.galat} />
        </form>}
      </Data>
    </DialogResponsif>
  </>;
}

/* ---------- Weekly classes ---------- */
function MasukkanJadwal({ muridId, sudah, onSelesai, bukaAwal = false }: { muridId: string; sudah: string[]; onSelesai: () => void; bukaAwal?: boolean }) {
  const t = useT();
  const dt = t.murid.detail;
  const jadwal = useData<Kelas[]>('/api/jadwal');
  const { tampil } = useToast();
  const aksi = useAksi();
  const [buka, setBuka] = useState(bukaAwal);
  const [pilih, setPilih] = useState<string[]>([]);
  // Classes that refused the student because they are full: offered as a waiting list instead.
  const [penuh, setPenuh] = useState<{ id: string; judul: string }[]>([]);
  // Classes still running that the student is not in yet.
  const bisa = (jadwal.data ?? []).filter(j => j.aktif && (!j.berlakuSampai || j.berlakuSampai >= hariIni()) && !sudah.includes(j.id) && !j.murid.some(m => m.id === muridId));
  const ubahBuka = (b: boolean) => { setBuka(b); if (!b) { aksi.setGalat(null); setPilih([]); setPenuh([]); } else void jadwal.muat(); };
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (pilih.length === 0) { aksi.setGalat(dt.pilihDulu); return; }
    const tolak: { id: string; judul: string }[] = [];
    const h = await aksi.jalankan(async () => {
      for (const id of pilih) {
        try { await post(`/api/jadwal/${id}/murid`, { muridId }); }
        catch (err) {
          if (err instanceof ApiError && err.code === 'KELAS_PENUH') tolak.push({ id, judul: bisa.find(j => j.id === id)?.judul ?? '' });
          else throw err;
        }
      }
      return true;
    });
    // Some classes may have been added before one failed: reload either way so the list is true.
    onSelesai();
    if (h !== undefined && tolak.length > 0) { setPenuh(tolak); setPilih(p => p.filter(id => tolak.some(k => k.id === id))); }
    else if (h !== undefined) { tampil(dt.toastJadwal); ubahBuka(false); }
  };
  return <>
    <Tombol kecil className={KECIL_HP} onClick={() => ubahBuka(true)}><Plus className="size-4" />{dt.masukkan}</Tombol>
    <DialogResponsif buka={buka} setBuka={ubahBuka} judul={dt.masukkanJudul} ket={dt.masukkanKet} lebar="sm"
      kaki={bisa.length > 0 ? <>
        <Tombol onClick={() => ubahBuka(false)}>{dt.batalJadwal}</Tombol>
        <Tombol type="submit" form="form-masukkan-jadwal" varian="utama" sibuk={aksi.sibuk}>{dt.simpanJadwal}</Tombol>
      </> : undefined}>
      <Data hasil={jadwal} kosong={() => bisa.length === 0} kosongTampil={<Kosong ikon={CalendarDays} judul={dt.tanpaJadwalTersedia} aksi={<Tombol ke="/jadwal">{dt.keJadwal}</Tombol>} />}>
        {() => <form id="form-masukkan-jadwal" onSubmit={e => void kirim(e)} noValidate className="grid gap-4">
          <PilihBanyak label={dt.pilihJadwal} value={pilih} onChange={setPilih} placeholder={dt.pilihJadwalPlaceholder} cari={dt.cariJadwal}
            opsi={bisa.map(j => ({ nilai: j.id, label: dt.labelJadwal(j.judul, t.umum.hari[j.hari - 1] ?? '', j.jamMulai), ket: j.tutorNama }))} />
          {penuh.length > 0 && <TawaranTunggu muridId={muridId} kelas={penuh} onSelesai={id => {
            const sisa = penuh.filter(k => k.id !== id);
            setPenuh(sisa); setPilih(p => p.filter(x => x !== id));
            if (sisa.length === 0) ubahBuka(false);
          }} />}
          <Galat teks={aksi.galat} />
        </form>}
      </Data>
    </DialogResponsif>
  </>;
}

function JadwalMurid({ d, onUbah, bukaAwal }: { d: Detail; onUbah: () => void; bukaAwal: boolean }) {
  const t = useT();
  const dt = t.murid.detail;
  return <section aria-labelledby="h-jadwal" className="grid gap-3">
    <div className="flex items-center justify-between gap-3">
      <h2 id="h-jadwal" className="text-base font-semibold">{dt.jadwalJudul}</h2>
      {d.aktif && <MasukkanJadwal muridId={d.id} sudah={d.jadwal.map(j => j.id)} onSelesai={onUbah} bukaAwal={bukaAwal} />}
    </div>
    {d.jadwal.length === 0
      ? <Kosong ikon={CalendarDays} judul={dt.belumAdaJadwal} ket={dt.belumAdaJadwalKet} />
      : <ul className="divide-y rounded-xl border bg-card shadow-xs">
        {d.jadwal.map(j => <li key={j.id} className="flex items-center gap-3 px-4 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><CalendarDays className="size-4" /></span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="text-sm font-medium tabular">{dt.waktuJadwal(t.umum.hari[j.hari - 1] ?? '', j.jamMulai, jamSelesai(j.jamMulai, j.durasiMenit))}</p>
            <p className="truncate text-sm text-muted-foreground">{dt.tutorJadwal(j.judul, j.tutorNama)}{j.berlakuSampai ? `, ${dt.sampaiTanggal(tgl(j.berlakuSampai))}` : ''}</p>
          </div>
        </li>)}
      </ul>}
  </section>;
}

/* ---------- Parents ---------- */
function OrangTua({ wali, namaMurid, onUbah }: { wali: Wali; namaMurid: string; onUbah: () => void }) {
  const t = useT();
  const o = t.murid.ortu;
  const hasil = useData<{ tautanPortal: string }>(`/api/wali/${wali.id}`);
  const { tampil } = useToast();
  const aksi = useAksi();
  const tautan = hasil.data?.tautanPortal ?? '';
  const { saya } = useSaya();
  // The message goes to the parent, so it is written in the institution's parent language, not the viewer's.
  const pesan = kamusDokumen(saya.bahasaWali).murid.ortu.pesan(wali.nama, namaMurid, tautan);
  const salin = async () => {
    try { await navigator.clipboard.writeText(tautan); tampil(o.tersalin); }
    catch { tampil(o.gagalSalin); }
  };
  const ganti = async () => {
    const h = await aksi.jalankan(() => post<{ tautanPortal: string }>(`/api/wali/${wali.id}/putar-token`));
    if (h) { hasil.setData(h); tampil(o.tautanBaru); onUbah(); }
  };
  return <div className="grid gap-4">
    <div className="flex items-center gap-3">
      <InisialAvatar nama={wali.nama} />
      <div className="grid min-w-0">
        <span className="truncate text-sm font-semibold">{wali.nama}{wali.hubungan ? <span className="font-normal text-muted-foreground">{` (${wali.hubungan})`}</span> : null}</span>
        <span className="tabular text-sm text-muted-foreground">{tampilNomor(wali.msisdn)}</span>
      </div>
    </div>
    <Data hasil={hasil}>{() => <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">{o.tautan}</span>
        <p className="break-all rounded-lg border bg-muted/50 px-3 py-2 text-sm tabular">{tautan}</p>
        <p className="text-xs text-muted-foreground">{o.tanpaSandi}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Tombol onClick={() => void salin()} className="flex-1 sm:flex-none"><Copy className="size-4" />{o.salin}</Tombol>
        <Button asChild className="flex-1 sm:flex-none"><a href={`https://wa.me/${wali.msisdn}?text=${encodeURIComponent(pesan)}`} target="_blank" rel="noopener noreferrer"><MessageCircle />{o.kirimWa}</a></Button>
        <Konfirmasi bahaya pesan={o.gantiTanya} yaLabel={o.gantiYa} sibuk={aksi.sibuk} onYa={ganti}>
          {minta => <Tombol onClick={minta} className="flex-1 sm:flex-none"><KeyRound className="size-4" />{o.ganti}</Tombol>}
        </Konfirmasi>
      </div>
      <Galat teks={aksi.galat} />
    </div>}</Data>
  </div>;
}

/* ---------- Edit details ---------- */
function UbahData({ d, buka, onBuka, onSelesai }: { d: Detail; buka: boolean; onBuka: (b: boolean) => void; onSelesai: () => void }) {
  const t = useT();
  const u = t.murid.ubah;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [f, setF] = useState({ nama: d.nama, jenjang: d.jenjang ?? '', sekolah: d.sekolah ?? '', tanggalLahir: d.tanggalLahir ?? '', catatan: d.catatan ?? '', aktif: d.aktif, waliNama: d.wali.nama, msisdn: tampilNomor(d.wali.msisdn).replace(/\D/g, ''), hubungan: d.wali.hubungan ?? '' });
  const [salah, setSalah] = useState<Record<string, string>>({});
  // Switching an active student off asks, optionally, why they stop (counted on the owner's trends).
  const [berhenti, setBerhenti] = useState({ alasan: '', catatan: '' });
  const kb = t.kendali.berhenti;
  const set = (k: keyof typeof f, v: string | boolean) => setF(x => ({ ...x, [k]: v }));
  const opsiJenjang = d.jenjang && !JENJANG.includes(d.jenjang) ? [d.jenjang, ...JENJANG] : JENJANG;
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.nama.trim() || !f.waliNama.trim()) { aksi.setGalat(u.wajib); return; }
    setSalah({});
    const h = await aksi.jalankan(async () => {
      try {
        await patch(`/api/wali/${d.wali.id}`, { nama: f.waliNama, msisdn: f.msisdn, hubungan: f.hubungan.trim() || null });
      } catch (err) { setSalah(galatIsian(err)); throw err; }
      await patch(`/api/murid/${d.id}`, { nama: f.nama, jenjang: f.jenjang || null, sekolah: f.sekolah.trim() || null, tanggalLahir: f.tanggalLahir || null, catatan: f.catatan.trim() || null, aktif: f.aktif,
        ...(d.aktif && !f.aktif ? { alasanBerhenti: berhenti.alasan || null, catatanBerhenti: berhenti.catatan.trim() || null } : {}) });
      return true;
    });
    if (h) { tampil(u.toast); onSelesai(); }
  };
  return <Sheet open={buka} onOpenChange={onBuka}>
    <SheetContent className="w-full gap-0 sm:max-w-md">
      <form onSubmit={e => void kirim(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <SheetHeader className="border-b">
          <SheetTitle>{u.judul}</SheetTitle>
          <SheetDescription>{u.ket}</SheetDescription>
        </SheetHeader>
        <div className="grid flex-1 content-start gap-4 overflow-y-auto p-4">
          <Isian label={u.namaMurid} value={f.nama} onChange={e => set('nama', e.target.value)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Isian jenis="pilih" label={u.jenjang} value={f.jenjang} onChange={e => set('jenjang', e.target.value)}>
              <option value="">{u.jenjangKosong}</option>
              {opsiJenjang.map(j => <option key={j} value={j}>{namaJenjang(j)}</option>)}
            </Isian>
            <Isian label={u.sekolah} value={f.sekolah} onChange={e => set('sekolah', e.target.value)} />
          </div>
          <IsianTanggalLahir value={f.tanggalLahir} onChange={v => set('tanggalLahir', v)} />
          <Isian jenis="teks-panjang" label={u.catatan} value={f.catatan} onChange={e => set('catatan', e.target.value)} />
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><Checkbox checked={f.aktif} onCheckedChange={c => set('aktif', c === true)} />{u.masihAktif}</label>
          {d.aktif && !f.aktif && <div className="grid gap-3 rounded-lg border bg-muted/40 p-3">
            <div className="grid gap-0.5"><p className="text-sm font-semibold">{kb.judul}</p><p className="text-xs text-muted-foreground">{kb.ket}</p></div>
            <Isian jenis="pilih" label={kb.alasanLabel} value={berhenti.alasan} onChange={e => setBerhenti(b => ({ ...b, alasan: e.target.value }))}>
              <option value="">{kb.alasanKosong}</option>
              {(['lulus', 'pindah', 'biaya', 'jadwal', 'hasil', 'lainnya'] as const).map(a => <option key={a} value={a}>{kb.alasan[a]}</option>)}
            </Isian>
            <Isian label={kb.catatanLabel} petunjuk={kb.catatanPetunjuk} maxLength={300} value={berhenti.catatan} onChange={e => setBerhenti(b => ({ ...b, catatan: e.target.value }))} />
          </div>}
          <div className="grid gap-4 border-t pt-4">
            <div className="grid gap-1">
              <h3 className="text-sm font-semibold">{u.wali}</h3>
              <p className="text-xs text-muted-foreground">{u.waliKet}</p>
            </div>
            <Isian label={u.namaWali} value={f.waliNama} onChange={e => set('waliNama', e.target.value)} />
            <IsianNomorWa label={u.nomor} nilai={f.msisdn} onUbah={v => set('msisdn', v)}
              galat={salah.msisdn ? (salah.msisdn === 'NOMOR_TIDAK_VALID' ? t.murid.galat.nomorTidakValid : t.murid.galat.nomorTidakBisa) : null} />
            <Isian label={u.hubungan} petunjuk={u.hubunganPetunjuk} value={f.hubungan} onChange={e => set('hubungan', e.target.value)} />
          </div>
          {/* Making a student active again counts against the plan's cap (BATAS_MURID). */}
          <GalatPaket teks={aksi.galat} kode={aksi.kode} detail={aksi.detail} />
        </div>
        <SheetFooter className="border-t sm:flex-row sm:justify-end">
          <Tombol onClick={() => onBuka(false)}>{u.batal}</Tombol>
          <Tombol type="submit" varian="utama" sibuk={aksi.sibuk}>{u.simpan}</Tombol>
        </SheetFooter>
      </form>
    </SheetContent>
  </Sheet>;
}

/* ---------- Student invoices ---------- */
function TagihanMurid({ muridId }: { muridId: string }) {
  const t = useT();
  const hasil = useData<Tagihan[]>(`/api/tagihan?muridId=${muridId}`);
  if (hasil.data === null && hasil.memuat) return <KerangkaTabel baris={3} />;
  return <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong ikon={Receipt} judul={t.murid.tagihan.kosongJudul} ket={t.murid.tagihan.kosongKet} />}>
    {d => <ul className="-mx-4 divide-y md:-mx-5">{d.map(x => <li key={x.id}>
      <Link to={`/uang/tagihan/${x.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><CreditCard className="size-4" /></span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate text-sm font-semibold">{x.deskripsi}</span>
          <span className="truncate text-xs text-muted-foreground"><span className="tabular">{t.murid.tagihan.jatuhTempo(x.nomor, tgl(x.jatuhTempo))}</span></span>
        </div>
        <div className="grid shrink-0 justify-items-end gap-1">
          <span className="text-sm font-semibold tabular">{rupiah(x.sisa)}</span>
          <Status s={x.status} />
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>)}</ul>}
  </Data>;
}

/* ---------- Attendance history ---------- */
function RiwayatHadir({ daftar }: { daftar: Hadir[] }) {
  const t = useT();
  const h = t.murid.hadir;
  if (daftar.length === 0) return <Kosong ikon={ClipboardList} judul={h.kosongJudul} ket={h.kosongKet} />;
  return <>
    <ul className="-mx-4 divide-y md:hidden">{daftar.map((k, i) => <li key={i} className="grid gap-1 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold">{k.judul ?? h.sesi}</span>
        <Status s={k.status} />
      </div>
      <span className="text-xs text-muted-foreground tabular">{tgl(k.tanggal)}</span>
      {catatanHadir(k) !== '-' && <span className="text-xs text-muted-foreground">{catatanHadir(k)}</span>}
    </li>)}</ul>
    <div className="-mx-5 hidden md:block">
      <Table>
        <TableHeader><TableRow><TableHead className="pl-5">{h.tanggal}</TableHead><TableHead>{h.sesi}</TableHead><TableHead>{h.status}</TableHead><TableHead className="pr-5">{h.catatan}</TableHead></TableRow></TableHeader>
        <TableBody>{daftar.map((k, i) => <TableRow key={i}>
          <TableCell className="pl-5 tabular">{tgl(k.tanggal)}</TableCell>
          <TableCell>{k.judul ?? '-'}</TableCell>
          <TableCell><Status s={k.status} /></TableCell>
          <TableCell className="whitespace-normal pr-5 text-muted-foreground">{catatanHadir(k)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </div>
  </>;
}

/* ---------- Attendance summary (ring and chart) ---------- */
function RingkasanKehadiran({ daftar }: { daftar: Hadir[] }) {
  const t = useT();
  const g = t.murid.grafik;
  const r = useMemo(() => ringkasKehadiran(daftar), [daftar]);
  if (r.jumlah6 === 0) return <Kosong ikon={ClipboardCheck} judul={g.kosongJudul} ket={g.kosongKet} />;
  const nada = r.persen >= 80 ? 'success' : r.persen >= 60 ? 'warning' : 'destructive';
  return <KartuGrafik judul={g.judul} aksi={r.total > 0 ? <Cincin persen={r.persen} ukuran={72} tebal={8} label={g.cincin} nada={nada} /> : undefined}
    nilai={r.total > 0 ? <span className="tabular">{g.dariSesi(r.hadir, r.total)}</span> : g.belumAdaSesi}
    ket={g.ket}>
    <GrafikBatang label={g.label} data={r.grafik} tumpuk legenda tinggi={200}
      seri={[{ kunci: 'hadir', label: g.hadir, warna: 'var(--success)' }, { kunci: 'tidak', label: g.tidak, warna: 'var(--destructive)' }]} />
  </KartuGrafik>;
}

/* ---------- Activity ---------- */
const JENIS: Record<JenisAktivitas, { ikon: LucideIcon; nada: keyof typeof NADA }> = {
  paket_dibeli: { ikon: Package, nada: 'ok' },
  paket_diperpanjang: { ikon: RefreshCw, nada: 'ok' },
  paket_dibekukan: { ikon: Snowflake, nada: 'info' },
  paket_dilanjutkan: { ikon: Play, nada: 'info' },
  paket_dibatalkan: { ikon: Ban, nada: 'bad' },
  koreksi_kuota: { ikon: Wrench, nada: 'warn' },
  kehadiran: { ikon: ClipboardCheck, nada: 'info' },
  tagihan_terbit: { ikon: Receipt, nada: 'warn' },
  tagihan_batal: { ikon: FileX, nada: '' },
  pembayaran: { ikon: Wallet, nada: 'ok' },
  pembayaran_batal: { ikon: Undo2, nada: 'bad' },
  pesan_wa: { ikon: MessageCircle, nada: 'info' },
};
const tautanAktivitas = (r: Aktivitas['ref']): string | null =>
  r.tipe === 'tagihan' ? `/uang/tagihan/${r.id}` : r.tipe === 'pembayaran' ? `/uang/kuitansi/${r.id}` : r.tipe === 'sesi' ? `/sesi/${r.id}` : r.tipe === 'kiriman' ? '/whatsapp' : null;

function waktuRelatif(iso: string, zona: string): string {
  const t = kamusAktif();
  const w = new Date(iso);
  if (Number.isNaN(w.getTime())) return tgl(iso);
  const hari = tanggalZona(w);
  const label = hari === hariIni() ? t.umum.hariIni : hari === geserHari(hariIni(), -1) ? t.murid.aktivitas.kemarin : tgl(iso);
  const jam = new Intl.DateTimeFormat(bahasaAktif() === 'id' ? 'id-ID' : 'en-GB', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(w).replace('.', ':');
  return `${label}, ${jam}`;
}

function AktivitasMurid({ muridId }: { muridId: string }) {
  const t = useT();
  const hasil = useData<Aktivitas[]>(`/api/murid/${muridId}/aktivitas`);
  const { saya } = useSaya();
  if (hasil.data === null && hasil.memuat) return <KerangkaTabel baris={4} />;
  return <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong ikon={History} judul={t.murid.aktivitas.kosongJudul} ket={t.murid.aktivitas.kosongKet} />}>
    {d => <ol className="grid" aria-label={t.murid.aktivitas.aria}>{d.map((a, i) => {
      const { ikon: Ikon, nada } = JENIS[a.jenis] ?? { ikon: History, nada: '' as const };
      const ke = tautanAktivitas(a.ref);
      const isi = <>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-semibold">{a.judul}</span>
          {a.detail && <span className="text-sm text-muted-foreground">{a.detail}</span>}
          <span className="tabular text-xs text-muted-foreground">{waktuRelatif(a.waktu, saya.zonaWaktu || 'Asia/Jakarta')}</span>
        </div>
        {ke && <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" />}
      </>;
      return <li key={a.id} className="relative flex gap-3 pb-4 last:pb-0">
        {i < d.length - 1 && <span aria-hidden className="absolute top-9 bottom-0 left-4 w-px -translate-x-1/2 bg-border" />}
        <span className={cn('relative z-10 grid size-8 shrink-0 place-items-center rounded-full border', NADA[nada])}><Ikon className="size-4" /></span>
        {ke
          ? <Link to={ke} className="-my-1 flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1 transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">{isi}</Link>
          : <div className="-my-1 flex min-w-0 flex-1 items-start gap-2 px-2 py-1">{isi}</div>}
      </li>;
    })}</ol>}
  </Data>;
}

/* ---------- Detail content (used by the page and the list's right panel) ---------- */
const KARTU = 'rounded-xl border bg-card p-4 shadow-xs md:p-5';

export function IsiDetailMurid({ id, halaman = false, beli = false, masukJadwal = false }: { id: string; halaman?: boolean; beli?: boolean; masukJadwal?: boolean }) {
  const t = useT();
  const dt = t.murid.detail;
  const hasil = useData<Detail>(`/api/murid/${id}`);
  const [ubah, setUbah] = useState(false);
  useEffect(() => { setUbah(false); }, [id]);
  const bungkus = (judul: string, ket: string | undefined, isi: ReactNode) => halaman
    ? <Layar judul={judul} ket={ket} kembali="/murid" kembaliTeks={t.murid.kembaliTeks} lebar="sedang">{isi}</Layar>
    : isi;
  if (hasil.data === null) return bungkus(dt.judulHalaman, undefined, hasil.memuat ? <KerangkaDetail /> : <Data hasil={hasil}>{() => null}</Data>);
  return <Data hasil={hasil}>{d => {
    // The large card is only for the running package; an exhausted package that has been replaced goes to history.
    const BERJALAN = ['aktif', 'dibekukan', 'belum_mulai'];
    const digantikan = (p: Paket) => p.status === 'habis' && d.paket.some(x => x.id !== p.id && x.status !== 'batal'
      && (x.perpanjanganDari === p.id || (x.programId === p.programId && BERJALAN.includes(x.status))));
    const utama = paketUtama(d.paket);
    const berjalan = d.paket.filter(p => ['aktif', 'dibekukan', 'belum_mulai', 'habis'].includes(p.status) && !digantikan(p))
      .sort((a, b) => Number(b.id === utama?.id) - Number(a.id === utama?.id));
    const idBerjalan = new Set(berjalan.map(p => p.id));
    const riwayat = d.paket.filter(p => !idBerjalan.has(p.id));
    const muat = () => void hasil.muat();
    return bungkus(d.nama, d.jenjang ? namaJenjang(d.jenjang) : t.murid.jenjang.belumDiisi, <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:gap-6">
      <section aria-label={dt.profil} className={cn('grid gap-4', KARTU)}>
        <div className="flex items-start gap-4">
          <InisialAvatar nama={d.nama} ukuran="lg" />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {!halaman && <h2 className="text-xl font-semibold tracking-tight">{d.nama}</h2>}
              {!d.aktif && <Status s="dilepas" />}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><GraduationCap className="size-4" />{d.jenjang ? namaJenjang(d.jenjang) : t.murid.jenjang.belumDiisi}</span>
              {d.sekolah && <span className="inline-flex items-center gap-1.5"><School className="size-4" />{d.sekolah}</span>}
              {d.tanggalLahir && <span className="inline-flex items-center gap-1.5"><Cake className="size-4" /><span className="tabular">{tgl(d.tanggalLahir)}</span></span>}
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setUbah(true)} className={cn('shrink-0', KECIL_HP)}><Pencil />{dt.ubah}</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <Users className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate"><span className="font-medium">{d.wali.nama}</span>{d.wali.hubungan ? <span className="text-muted-foreground">{` (${d.wali.hubungan})`}</span> : null}</span>
            <span className="tabular text-muted-foreground">{tampilNomor(d.wali.msisdn)}</span>
          </div>
          <Button asChild variant="outline" size="sm" className={KECIL_HP}><a href={`https://wa.me/${d.wali.msisdn}`} target="_blank" rel="noopener noreferrer"><MessageCircle />{dt.whatsapp}</a></Button>
        </div>
        {d.catatan && <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">{d.catatan}</p>}
      </section>
      <UbahData key={String(ubah)} d={d} buka={ubah} onBuka={setUbah} onSelesai={() => { setUbah(false); muat(); }} />

      <Tabs defaultValue="ringkasan" className="gap-4">
        <div className="relative">
        <div className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList className="w-max min-w-full justify-start group-data-horizontal/tabs:h-11 md:group-data-horizontal/tabs:h-9">
            <TabsTrigger value="ringkasan" className="flex-none px-3">{dt.tab.ringkasan}</TabsTrigger>
            <TabsTrigger value="hadir" className="flex-none gap-2 px-3">{dt.tab.hadir}<Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-xs tabular">{d.kehadiran.length}</Badge></TabsTrigger>
            <TabsTrigger value="tagihan" className="flex-none px-3">{dt.tab.tagihan}</TabsTrigger>
            <TabsTrigger value="ortu" className="flex-none px-3">{dt.tab.ortu}</TabsTrigger>
            <TabsTrigger value="aktivitas" className="flex-none px-3">{dt.tab.aktivitas}</TabsTrigger>
          </TabsList>
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 -right-4 w-10 bg-linear-to-r from-transparent to-background md:hidden" />
        </div>

        <TabsContent value="ringkasan" className="grid gap-5 md:gap-6">
          <section aria-labelledby="h-paket" className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 id="h-paket" className="text-base font-semibold">{dt.paketJudul}</h2>
              <BeliPaket muridId={d.id} onSelesai={muat} bukaAwal={beli} />
            </div>
            {berjalan.length === 0 && <Kosong ikon={Package} judul={dt.belumAdaPaket} ket={dt.belumAdaPaketKet} />}
            {berjalan.map(p => <KartuPaket key={p.id} p={p} onUbah={muat} />)}
            {riwayat.length > 0 && <details className="group rounded-xl border bg-card">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                {dt.riwayatPaket(riwayat.length)}<ChevronRight className="size-4 transition-transform group-open:rotate-90" />
              </summary>
              <ul className="divide-y border-t">{riwayat.map(p => <BarisRiwayatPaket key={p.id} p={p} onUbah={muat} />)}</ul>
            </details>}
          </section>
          <JadwalMurid d={d} onUbah={muat} bukaAwal={masukJadwal} />
          <RingkasanKehadiran daftar={d.kehadiran} />
        </TabsContent>
        <TabsContent value="hadir"><Bagian isiClassName="pt-3 md:pt-3"><RiwayatHadir daftar={d.kehadiran} /></Bagian></TabsContent>
        <TabsContent value="tagihan"><Bagian isiClassName="pt-3 md:pt-3"><TagihanMurid muridId={d.id} /></Bagian></TabsContent>
        <TabsContent value="ortu"><Bagian><OrangTua wali={d.wali} namaMurid={d.nama} onUbah={muat} /></Bagian></TabsContent>
        <TabsContent value="aktivitas"><Bagian><AktivitasMurid muridId={d.id} /></Bagian></TabsContent>
      </Tabs>
    </div>);
  }}</Data>;
}

export default function DetailMurid() {
  const { id = '' } = useParams();
  // ?beli=1 and ?jadwal=1 (from the home screen) open the buy-package or add-to-class dialog once;
  // the parameter is dropped so a reload doesn't reopen it.
  const [sp, setSp] = useSearchParams();
  const [awal] = useState(() => ({ beli: sp.get('beli') === '1', jadwal: sp.get('jadwal') === '1' }));
  useEffect(() => {
    if (sp.has('beli') || sp.has('jadwal')) setSp(p => { const n = new URLSearchParams(p); n.delete('beli'); n.delete('jadwal'); return n; }, { replace: true });
  }, [sp, setSp]);
  return <IsiDetailMurid id={id} halaman beli={awal.beli} masukJadwal={awal.jadwal} />;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AlarmClock, CalendarCheck2, CalendarClock, CalendarX2, Check, CheckCircle2, ChevronRight, ClipboardCheck, MailQuestion, PackageOpen, PartyPopper, UserPlus, Wallet } from 'lucide-react';
import { BarSisa, Bagian, Data, Galat, InisialAvatar, Kosong, Konfirmasi, Memuat, Statistik, Status, Tombol, namaStatus, useAksi, useData, useSaya, useToast, type HasilData } from '../../ui';
import { KartuCalonBaru } from '../calon/KartuBeranda';
import { get, hariIni, jamKini, namaHari, pesanGalat, post, rupiah, tgl } from '../../api';
import { GrafikBatang, GrafikGaris, KartuGrafik, KerangkaGrafik } from '@/components/pola/Ringan';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import HariIniTutor from './HariIniTutor';
import { UlangTahunHariIni } from './UlangTahun';
import { DialogWaPerpanjangan, type HasilWa } from '../uang/Lancar';

interface PaketRingkas { sisa: number | null; totalPertemuan?: number | null; status: string; nama: string }
interface MuridSesi { muridId: string; nama: string; status: string | null; paketAktif: PaketRingkas | null; izinWali?: { alasan: string } | null }
/** A guardian's absence request sent from the parent page (izin-wali.ts). */
interface IzinWali { id: string; muridId: string; muridNama: string; waliNama: string; sesiId: string; tanggal: string; jamMulai: string; judul: string; alasan: string; status: string | null; batal: boolean }
/** "All present" records excused for a student whose guardian asked for it: staff pressed the button, the card says so. */
const statusSemuaHadir = (m: MuridSesi) => (m.izinWali ? 'izin' : 'hadir');
interface Sesi { id: string; judul: string; tanggal: string; jamMulai: string; durasiMenit: number; batal: boolean; tutorNama: string; murid: MuridSesi[] }
interface Tagihan { id: string; nomor: string; waliNama: string; muridNama: string; sisa: number; terlambatHari: number; deskripsi: string }
interface Piutang { total: number; jumlahTagihan: number; totalTerlambat: number; tagihan: Tagihan[] }
interface PaketMurid { id: string; tipe: 'paket' | 'spp'; nama: string; sisa: number | null; totalPertemuan?: number | null; status: string; perpanjangDimintaPada: string | null; perpanjanganDari: string | null }
interface MuridDaftar { id: string; nama: string; waliNama: string; aktif: boolean; terjadwal: boolean; paket: PaketMurid[] }
type AlasanJadwal = 'belumTerjadwal' | 'tanpaPaket';
/** A weekly class with a free seat and someone on its waiting list (GET /api/daftar-tunggu). */
interface KursiKosong { jadwalId: string; judul: string; hari: number; jamMulai: string; kapasitas: number; terisi: number; menunggu: number; berikut: { muridId: string; nama: string } }
interface Ringkasan { periode: string[]; uangMasuk: { periode: string; jumlah: number }[]; tertagih: { periode: string; jumlah: number }[]; kehadiranMingguan: { mingguMulai: string; hadir: number; total: number; persen: number | null }[] }
const bulanPendek = (bln: readonly string[], p: string) => bln[Number(p.slice(5, 7)) - 1] ?? p;
const tglPendek = (bln: readonly string[], s: string) => `${Number(s.slice(8, 10))} ${bln[Number(s.slice(5, 7)) - 1]}`;

/** Two trend charts for the owner: income over 6 months and attendance rate over 8 weeks. */
function GrafikBeranda() {
  const t = useT();
  const g = t.tugas.beranda.grafik;
  const bln = t.umum.bulanPendek;
  const r = useData<Ringkasan>('/api/ringkasan?bulan=6');
  if (r.galat && !r.data) return null; // supplementary chart: if the endpoint fails, the home page stays intact
  const d = r.data;
  const bulanIniMasuk = d?.uangMasuk.at(-1)?.jumlah ?? 0;
  const bulanLaluMasuk = d?.uangMasuk.at(-2)?.jumlah ?? 0;
  const minggu = (d?.kehadiranMingguan ?? []).map(k => ({ x: tglPendek(bln, k.mingguMulai), persen: k.persen }));
  const terakhir = [...(d?.kehadiranMingguan ?? [])].reverse().find(k => k.persen != null);
  return <section aria-label={g.tren} className="grid gap-3 lg:grid-cols-2">
    <KartuGrafik judul={g.uangMasuk6} nilai={d ? rupiah(bulanIniMasuk) : undefined}
      ket={d ? g.ketBulan(rupiah(bulanLaluMasuk)) : undefined}>
      {d ? <GrafikBatang label={g.labelUang} tinggi={200} format="rupiah" data={d.uangMasuk.map(u => ({ x: bulanPendek(bln, u.periode), masuk: u.jumlah, tagih: d.tertagih.find(t => t.periode === u.periode)?.jumlah ?? 0 }))}
        seri={[{ kunci: 'tagih', label: g.tertagih, warna: 'var(--chart-5)' }, { kunci: 'masuk', label: g.uangMasuk, warna: 'var(--chart-1)' }]} legenda /> : <KerangkaGrafik tinggi={200} />}
    </KartuGrafik>
    <KartuGrafik judul={g.kehadiran8} nilai={d ? (terakhir?.persen != null ? `${terakhir.persen}%` : g.belumAda) : undefined} ket={d ? g.ketHadir : undefined}>
      {d ? <GrafikGaris label={g.labelPersen} tinggi={200} format="persen" domain={[0, 100]} data={minggu} seri={[{ kunci: 'persen', label: g.hadir, warna: 'var(--chart-2)' }]} /> : <KerangkaGrafik tinggi={200} />}
    </KartuGrafik>
  </section>;
}

interface BelumDicatat { id: string; tanggal: string; judul: string; tutorNama: string; peserta: number; tercatat: number }

const TUNDA_MS = 6500;
const jamSekarang = jamKini;
const tambahHari = (s: string, n: number) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y!, m! - 1, d! + n)); return t.toISOString().slice(0, 10); };
const belumMulai = (s: Sesi, tanggal: string, jam: string) => s.tanggal > tanggal || (s.tanggal === tanggal && s.jamMulai > jam);

type Nada = 'biru' | 'merah' | 'kuning' | 'hijau';
const WARNA: Record<Nada, string> = {
  biru: 'bg-secondary text-primary', merah: 'bg-danger-soft text-destructive', kuning: 'bg-warning-soft text-warning', hijau: 'bg-success-soft text-success',
};
/** Task card: coloured icon, task kind, title, body, then one primary action. */
function KartuTugas({ ikon: Ikon, nada, jenis, judul, children, aksi }: { ikon: typeof Wallet; nada: Nada; jenis: React.ReactNode; judul: React.ReactNode; children?: React.ReactNode; aksi: React.ReactNode }) {
  return <li className="rounded-xl border bg-card shadow-xs">
    <div className="flex gap-3 p-4 pb-3">
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', WARNA[nada])}><Ikon className="size-5" /></span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className={cn('text-xs font-medium', nada === 'merah' ? 'text-destructive' : nada === 'kuning' ? 'text-warning' : 'text-muted-foreground')}>{jenis}</p>
        <h3 className="text-base font-semibold leading-snug">{judul}</h3>
        {children}
      </div>
    </div>
    <div className="flex flex-wrap gap-2 border-t *:flex-1 bg-muted/30 px-4 py-3 rounded-b-xl">{aksi}</div>
  </li>;
}

function KartuAbsen({ sesi, belum, onSemuaHadir }: { sesi: Sesi; belum: boolean; onSemuaHadir: () => void }) {
  const t = useT().tugas.beranda;
  const ti = useT().orangtua.izin;
  const tanpa = sesi.murid.filter(m => !m.status);
  return <KartuTugas ikon={ClipboardCheck} nada="biru" jenis={<>{t.absenAwal}<span className="tabular">{sesi.jamMulai}</span>{sesi.tutorNama ? `, ${sesi.tutorNama}` : ''}</>} judul={sesi.judul}
    aksi={<>
      <Tombol varian="utama" disabled={belum} onClick={onSemuaHadir}><CheckCircle2 />{t.semuaHadir}{tanpa.length < sesi.murid.length ? ` (${tanpa.length})` : ''}</Tombol>
      <Tombol ke={`/sesi/${sesi.id}`}>{t.satuSatu}</Tombol>
    </>}>
    <ul className="mt-2 grid gap-2">
      {sesi.murid.map(m => <li key={m.muridId} className="flex items-center gap-2.5">
        <InisialAvatar nama={m.nama} ukuran="sm" />
        <span className="min-w-0 flex-1 truncate text-sm">{m.nama}</span>
        {m.status ? <Status s={m.status} />
          : m.izinWali ? <span className="inline-flex items-center gap-1 text-xs font-medium text-warning"><MailQuestion className="size-3.5" />{ti.ringkas}</span>
          : m.paketAktif?.sisa != null ? <span className={cn('text-xs tabular', m.paketAktif.sisa <= 2 ? 'font-medium text-warning' : 'text-muted-foreground')}>{t.sisaRingkas(m.paketAktif.sisa, m.paketAktif.totalPertemuan)}</span>
          : m.paketAktif ? <span className="text-xs text-muted-foreground">{t.spp}</span>
          : <span className="text-xs text-muted-foreground">{t.tanpaPaket}</span>}
      </li>)}
    </ul>
    {sesi.murid.some(m => !m.status && m.izinWali) && <p className="mt-2 text-xs text-muted-foreground">{ti.semuaHadirKet}</p>}
    {belum && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><AlarmClock className="size-3.5" />{t.bisaAwal}<span className="tabular">{sesi.jamMulai}</span>{t.bisaAkhir}</p>}
  </KartuTugas>;
}

function KartuTagihan({ t }: { t: Tagihan }) {
  const k = useT().tugas.beranda;
  return <KartuTugas ikon={Wallet} nada="merah" jenis={<>{k.tagihanAwal}<span className="tabular">{t.terlambatHari}</span>{k.tagihanAkhir(t.terlambatHari)}</>} judul={t.waliNama}
    aksi={<>
      <Tombol varian="utama" ke={`/uang/tagihan/${t.id}`}>{k.ingatkan}</Tombol>
      <Tombol ke={`/uang/tagihan/${t.id}`}>{k.sudahDibayar}</Tombol>
    </>}>
    <p className="text-sm text-muted-foreground">{t.muridNama}, {t.deskripsi}</p>
    <p className="mt-1 text-lg font-semibold tabular">{rupiah(t.sisa)}</p>
  </KartuTugas>;
}

function KartuPaket({ murid, paket, alasan, onSelesai }: { murid: MuridDaftar; paket: PaketMurid; alasan: 'minta' | 'habis' | 'kedaluwarsa' | 'sisa'; onSelesai: () => void }) {
  const { sibuk, galat, jalankan } = useAksi();
  const { tampil } = useToast();
  const t = useT().tugas.beranda;
  const tl = useT().uang.lancar;
  const judul = t.alasanPaket[alasan];
  const [wa, setWa] = useState<HasilWa>(null);
  // One tap: renew, issue the invoice for the same package, and send it to the parent on WhatsApp
  // (queued when the renewal template is on, otherwise a wa.me message to send from this phone).
  async function perpanjang() {
    const h = await jalankan(() => post<{ wa: HasilWa }>(`/api/paket/${paket.id}/perpanjang`, { buatTagihan: true, kirimWa: true }));
    if (h === undefined) return;
    tampil(h.wa?.cara === 'antre' ? tl.waAntre(murid.nama) : t.diperpanjang(murid.nama));
    if (h.wa?.cara === 'manual') setWa(h.wa); else onSelesai();
  }
  return <KartuTugas ikon={PackageOpen} nada={alasan === 'sisa' ? 'kuning' : 'merah'} jenis={judul} judul={murid.nama}
    aksi={<>
      <Konfirmasi judul={t.perpanjangJudul} pesan={t.perpanjangPesan(paket.nama, murid.nama)} yaLabel={t.yaPerpanjang} sibuk={sibuk} onYa={perpanjang}>
        {minta => <Tombol varian="utama" onClick={minta}>{t.perpanjang}</Tombol>}
      </Konfirmasi>
      <Tombol ke={`/murid/${murid.id}`}>{t.lihatMurid}</Tombol>
    </>}>
    <div className="mt-1 grid gap-1.5">
      <p className="text-sm text-muted-foreground">{paket.nama}, {t.sisaAwal}<span className="font-medium text-foreground tabular">{paket.sisa ?? 0}</span>{t.sisaPertemuan(paket.totalPertemuan)}</p>
      {paket.totalPertemuan ? <BarSisa sisa={paket.sisa ?? 0} total={paket.totalPertemuan} /> : null}
    </div>
    <Galat teks={galat} />
    <DialogWaPerpanjangan hasil={wa} wali={murid.waliNama} onTutup={() => { setWa(null); onSelesai(); }} />
  </KartuTugas>;
}

/** A package with no class to use it in, or a class without a package to deduct from. */
function KartuJadwalMurid({ murid, alasan }: { murid: MuridDaftar; alasan: AlasanJadwal }) {
  const t = useT().tugas.beranda;
  const paket = murid.paket.find(p => p.status === 'aktif' || p.status === 'belum_mulai');
  return <KartuTugas ikon={alasan === 'belumTerjadwal' ? CalendarX2 : PackageOpen} nada="kuning" jenis={t.alasanJadwal[alasan]} judul={murid.nama}
    aksi={alasan === 'belumTerjadwal' ? <>
      <Tombol varian="utama" ke={`/murid/${murid.id}?jadwal=1`}>{t.aturJadwal}</Tombol>
      <Tombol ke={`/murid/${murid.id}`}>{t.lihatMurid}</Tombol>
    </> : <>
      <Tombol varian="utama" ke={`/murid/${murid.id}?beli=1`}>{t.beliPaket}</Tombol>
      <Tombol ke={`/murid/${murid.id}`}>{t.lihatMurid}</Tombol>
    </>}>
    <p className="text-sm text-muted-foreground">{alasan === 'tanpaPaket' ? t.ketTanpaPaket : paket?.tipe === 'spp' ? t.ketBelumTerjadwalSpp(paket.nama) : t.ketBelumTerjadwal(paket?.nama ?? '')}</p>
  </KartuTugas>;
}

/** A guardian asked to excuse a session: offer a make-up session, then mark the request done. */
function KartuIzin({ x, onSelesai }: { x: IzinWali; onSelesai: () => void }) {
  const t = useT().orangtua.izin;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const pengganti = `/jadwal?sesi=1&murid=${encodeURIComponent(x.muridId)}&judul=${encodeURIComponent(x.judul)}`;
  async function selesai() {
    if (await jalankan(() => post(`/api/izin-wali/${x.id}/tangani`)) !== undefined) { tampil(t.ditandaiSelesai(x.muridNama)); onSelesai(); }
  }
  return <KartuTugas ikon={MailQuestion} nada="kuning" jenis={t.tugasJenis} judul={t.tugasJudul(x.muridNama)}
    aksi={<>
      <Tombol varian="utama" ke={pengganti}><CalendarClock />{t.buatPengganti}</Tombol>
      <Tombol sibuk={sibuk} onClick={() => void selesai()}><Check />{t.selesai}</Tombol>
    </>}>
    <p className="text-sm text-muted-foreground"><Link to={`/sesi/${x.sesiId}`} className="font-medium text-foreground underline-offset-4 hover:underline">{t.tugasKet(x.judul, tgl(x.tanggal), x.jamMulai)}</Link></p>
    <p className="mt-1 text-sm">{t.tugasAlasan(x.waliNama, x.alasan)}</p>
    {x.status && <p className="mt-1 text-xs text-muted-foreground">{t.tercatat(namaStatus(x.status))}</p>}
    <Galat teks={galat} />
  </KartuTugas>;
}

function KartuBelumDicatat({ s }: { s: BelumDicatat }) {
  const t = useT().tugas.beranda;
  return <KartuTugas ikon={CalendarClock} nada="kuning" jenis={t.absenBelumLengkap(tgl(s.tanggal))} judul={s.judul}
    aksi={<><Tombol varian="utama" ke={`/sesi/${s.id}`} className="col-span-2">{t.lengkapi}</Tombol></>}>
    <p className="text-sm text-muted-foreground">{t.tercatat(s.tutorNama, s.tercatat, s.peserta)}</p>
  </KartuTugas>;
}

function KartuKursi({ k, onSelesai }: { k: KursiKosong; onSelesai: () => void }) {
  const t = useT();
  const x = t.kendali.kapasitas;
  const { tampil } = useToast();
  const aksi = useAksi();
  const masuk = async () => {
    const h = await aksi.jalankan(() => post(`/api/jadwal/${k.jadwalId}/tunggu-masuk`, { muridId: k.berikut.muridId }));
    if (h !== undefined) { tampil(x.sudahMasuk(k.berikut.nama)); onSelesai(); }
  };
  return <KartuTugas ikon={UserPlus} nada="biru" jenis={`${t.umum.hari[k.hari - 1] ?? ''} ${k.jamMulai}`} judul={x.kartuJudul(k.judul)}
    aksi={<><Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void masuk()}>{x.masukkan}</Tombol><Tombol ke={`/murid/${k.berikut.muridId}`}>{t.tugas.beranda.lihatMurid}</Tombol></>}>
    <p className="text-sm text-muted-foreground">{x.kartuKet(k.berikut.nama, k.menunggu)} {x.terisi(k.terisi, k.kapasitas)}.</p>
    <Galat teks={aksi.galat} />
  </KartuTugas>;
}

/** Session timeline for the side column. */
function Linimasa({ sesi, kosong }: { sesi: Sesi[]; kosong: string }) {
  const t = useT().tugas.beranda;
  if (sesi.length === 0) return <p className="text-sm text-muted-foreground">{kosong}</p>;
  return <ol className="relative grid gap-1 before:absolute before:left-[1.65rem] before:top-3 before:bottom-3 before:w-px before:bg-border">
    {sesi.map(s => {
      const lengkap = s.murid.length > 0 && s.murid.every(m => m.status);
      return <li key={s.id}>
        <Link to={`/sesi/${s.id}`} className="relative flex items-start gap-3 rounded-lg p-2 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
          <span className="w-9 shrink-0 pt-0.5 text-right text-xs font-medium tabular text-muted-foreground">{s.jamMulai}</span>
          <span className={cn('relative z-10 mt-1 size-2.5 shrink-0 rounded-full ring-4 ring-card', s.batal ? 'bg-muted-foreground/40' : lengkap ? 'bg-success' : 'bg-primary')} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className={cn('truncate text-sm font-medium', s.batal && 'line-through text-muted-foreground')}>{s.judul}</span>
            <span className="text-xs text-muted-foreground">{t.muridStatus(s.murid.length, s.batal ? 'libur' : lengkap ? 'lengkap' : 'belum')}</span>
          </span>
          <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
        </Link>
      </li>;
    })}
  </ol>;
}

function Besok({ tanggal }: { tanggal: string }) {
  const t = useT().tugas.beranda;
  const hasil = useData<Sesi[]>(`/api/hari-ini?tanggal=${tanggal}`);
  return <Bagian judul={t.besok(namaHari(tanggal), tgl(tanggal))}>
    <Data hasil={hasil}>{d => <Linimasa sesi={d.filter(s => !s.batal)} kosong={t.tidakAdaSesiBesok} />}</Data>
  </Bagian>;
}

function Sekunder({ hasil, jumlah = 1 }: { hasil: Pick<HasilData<unknown>, "data" | "galat" | "memuat" | "muat">; jumlah?: number }) {
  if (hasil.data === null && hasil.memuat) return <Memuat jumlah={jumlah} />;
  if (hasil.data === null && hasil.galat) return <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} />;
  return null;
}

/** Tutors land on their own focused day; owners and admins keep the full task home. */
export default function Tugas() {
  const { pengelola } = useSaya();
  return pengelola ? <BerandaPengelola /> : <HariIniTutor />;
}

function BerandaPengelola() {
  const kamus = useT();
  const t = kamus.tugas.beranda;
  const { pengelola } = useSaya();
  const { tampil, tutup } = useToast();
  const tanggal = hariIni();
  const hi = useData<Sesi[]>(`/api/hari-ini?tanggal=${tanggal}`);
  const piutang = useData<Piutang>(pengelola ? '/api/piutang' : null);
  const murid = useData<MuridDaftar[]>(pengelola ? '/api/murid' : null);
  const lalu = useData<BelumDicatat[]>(pengelola ? '/api/sesi-belum-dicatat' : null);
  const izin = useData<IzinWali[]>(pengelola ? '/api/izin-wali' : null);
  const kursi = useData<KursiKosong[]>(pengelola ? '/api/daftar-tunggu' : null);
  const [sembunyi, setSembunyi] = useState<Set<string>>(new Set());
  const [jam, setJam] = useState(jamSekarang());
  // "All present" is delayed by TUNDA_MS so it can be undone. Anything still pending is sent immediately if
  // the page is left, hidden or closed, so attendance is not silently lost.
  // When the page is closed: send from the data at hand (keepalive, no time to refetch).
  // When navigating within the app: refetch first, and send only the students still unmarked.
  // The "Undo" toast is dismissed because it can no longer be undone.
  const penunda = useRef(new Map<string, { t: number; s: Sesi; toast: string | number }>());
  useEffect(() => {
    const kirim = (id: string, murid: MuridSesi[]) => {
      for (const m of murid.filter(x => !x.status))
        void fetch(`/api/sesi/${id}/kehadiran`, { method: 'POST', keepalive: true, credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ muridId: m.muridId, status: statusSemuaHadir(m) }) }).catch(() => undefined);
    };
    const kirimSisa = (ambilUlang: boolean) => {
      for (const [id, { t, s, toast: tid }] of penunda.current) {
        window.clearTimeout(t); penunda.current.delete(id); tutup(tid);
        if (ambilUlang) void get<Sesi>(`/api/sesi/${id}`).then(d => kirim(id, d.murid)).catch(() => kirim(id, s.murid));
        else kirim(id, s.murid);
      }
    };
    const saatDitutup = () => kirimSisa(false);
    const saatTersembunyi = () => { if (document.visibilityState === 'hidden') kirimSisa(false); };
    window.addEventListener('pagehide', saatDitutup);
    document.addEventListener('visibilitychange', saatTersembunyi);
    return () => { window.removeEventListener('pagehide', saatDitutup); document.removeEventListener('visibilitychange', saatTersembunyi); kirimSisa(true); };
  }, [tutup]);

  useEffect(() => { const t = window.setInterval(() => setJam(jamSekarang()), 30000); return () => window.clearInterval(t); }, []);

  const lepas = (id: string) => setSembunyi(p => { const n = new Set(p); n.delete(id); return n; });

  function semuaHadir(s: Sesi) {
    setSembunyi(p => new Set(p).add(s.id));
    const timer = window.setTimeout(async () => {
      penunda.current.delete(s.id);
      const galat: string[] = [];
      // Refetch: students marked otherwise (excused, sick) on the Attendance screen are not overwritten.
      let terkini = s;
      try { terkini = await get<Sesi>(`/api/sesi/${s.id}`); } catch { /* use the data at hand */ }
      for (const m of terkini.murid.filter(x => !x.status)) {
        try { await post(`/api/sesi/${s.id}/kehadiran`, { muridId: m.muridId, status: statusSemuaHadir(m) }); }
        catch (e) { galat.push(`${m.nama}: ${pesanGalat(e)}`); }
      }
      await hi.muat();
      lepas(s.id);
      if (galat.length) tampil(t.belumTercatat(galat.join('; ')), { durasi: 12000, jenis: 'galat' });
    }, TUNDA_MS);
    const tid = tampil(t.semuaAkanHadir(s.judul), {
      durasi: 6000,
      urungkan: () => { const p = penunda.current.get(s.id); if (p !== undefined) { window.clearTimeout(p.t); penunda.current.delete(s.id); } lepas(s.id); },
    });
    penunda.current.set(s.id, { t: timer, s, toast: tid });
  }

  const sesiHari = hi.data ?? [];
  const tugasAbsen = sesiHari.filter(s => !s.batal && s.murid.some(m => !m.status) && !sembunyi.has(s.id));
  const selesai = sesiHari.filter(s => !s.batal && s.murid.length > 0 && s.murid.every(m => m.status));
  const telat = pengelola ? (piutang.data?.tagihan ?? []).filter(t => t.terlambatHari > 0) : [];
  const paket = useMemo(() => {
    if (!pengelola) return [];
    const hasil: { m: MuridDaftar; p: PaketMurid; alasan: 'minta' | 'habis' | 'kedaluwarsa' | 'sisa' }[] = [];
    for (const m of murid.data ?? []) {
      if (!m.aktif) continue;
      const semua = m.paket;
      for (const p of semua) {
        if (p.tipe !== 'paket') continue;
        if (semua.some(x => x.perpanjanganDari === p.id && (x.status === 'aktif' || x.status === 'belum_mulai'))) continue;
        if (p.perpanjangDimintaPada && (p.status === 'aktif' || p.status === 'habis')) hasil.push({ m, p, alasan: 'minta' });
        else if (p.status === 'habis') hasil.push({ m, p, alasan: 'habis' });
        else if (p.status === 'kedaluwarsa') hasil.push({ m, p, alasan: 'kedaluwarsa' });
        else if (p.status === 'aktif' && p.sisa != null && p.sisa <= 2) hasil.push({ m, p, alasan: 'sisa' });
      }
    }
    const urut = { minta: 0, habis: 1, kedaluwarsa: 2, sisa: 3 };
    return hasil.sort((a, b) => urut[a.alasan] - urut[b.alasan]);
  }, [pengelola, murid.data]);
  // A paid package nobody will use, or a weekly class whose attendance deducts from nothing.
  // A student whose package ran out is left out here: the renewal card above already covers them.
  const jadwalMurid = useMemo(() => {
    if (!pengelola) return [];
    const hasil: { m: MuridDaftar; alasan: AlasanJadwal }[] = [];
    for (const m of murid.data ?? []) {
      if (!m.aktif) continue;
      if (!m.terjadwal && m.paket.some(p => p.status === 'aktif' || p.status === 'belum_mulai')) hasil.push({ m, alasan: 'belumTerjadwal' });
      else if (m.terjadwal && m.paket.length === 0) hasil.push({ m, alasan: 'tanpaPaket' });
    }
    return hasil;
  }, [pengelola, murid.data]);
  const lewat = pengelola ? (lalu.data ?? []) : [];

  const mintaIzin = pengelola ? (izin.data ?? []) : [];
  const total = tugasAbsen.length + mintaIzin.length + telat.length + paket.length + jadwalMurid.length + lewat.length + (kursi.data?.length ?? 0);
  const siap = hi.data !== null && (!pengelola || (piutang.data !== null && murid.data !== null && lalu.data !== null && izin.data !== null));
  const besok = tambahHari(tanggal, 1);

  function muatSemua() { void hi.muat(); void piutang.muat(); void murid.muat(); void lalu.muat(); void izin.muat(); void kursi.muat(); }

  const jamNow = Number(jam.slice(0, 2));
  const salam = t.salam(jamNow);
  const aktifHari = sesiHari.filter(s => !s.batal);
  const diabsen = aktifHari.filter(s => s.murid.length > 0 && s.murid.every(m => m.status)).length;
  const { saya } = useSaya();
  const namaDepan = saya.namaPengguna.split(' ')[0];
  useEffect(() => { document.title = kamus.umum.judulHalaman(kamus.shell.menu.tugas); }, [kamus]);

  return <main className="grid gap-6">
    <header className="grid gap-1">
      <p className="text-sm text-muted-foreground">{namaHari(tanggal)}, {tgl(tanggal)}</p>
      <h1 className="text-2xl md:text-[1.75rem] font-semibold tracking-tight">{salam}, {namaDepan}</h1>
    </header>

    <section aria-label={t.ringkasan} className={cn('grid gap-3', pengelola ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2')}>
      <Statistik ikon={CalendarCheck2} label={t.sesiHariIni} nilai={hi.data ? <>{diabsen}<span className="text-base font-normal text-muted-foreground">/{aktifHari.length}</span></> : '...'} ket={t.ketSudahDiabsen} nada={hi.data && aktifHari.length > 0 && diabsen === aktifHari.length ? 'ok' : ''} />
      {pengelola ? <>
        <Statistik ikon={Wallet} label={t.belumDibayar} nilai={piutang.data ? rupiah(piutang.data.total) : '...'} ket={piutang.data ? t.tagihanN(piutang.data.jumlahTagihan) : undefined} redup={piutang.data?.total === 0} ke="/uang" />
        <Statistik ikon={AlarmClock} label={t.terlambat} nilai={piutang.data ? rupiah(piutang.data.totalTerlambat) : '...'} ket={piutang.data ? (piutang.data.totalTerlambat > 0 ? t.ketLewatTempo(telat.length) : t.ketTidakTelat) : undefined} nada={piutang.data && piutang.data.totalTerlambat > 0 ? 'bad' : ''} redup={piutang.data?.totalTerlambat === 0} ke="/uang" />
        <Statistik ikon={PackageOpen} label={t.paketDiperpanjang} nilai={murid.data ? paket.length : '...'} ket={t.ketPaket} nada={paket.length > 0 ? 'warn' : ''} redup={murid.data !== null && paket.length === 0} ke="/murid?f=hampir" />
      </> : <Statistik ikon={ClipboardCheck} label={t.perluDiabsen} nilai={hi.data ? tugasAbsen.length : '...'} ket={t.ketSesiHariIni} nada={tugasAbsen.length > 0 ? 'warn' : 'ok'} />}
    </section>

    <KartuCalonBaru />

    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section aria-labelledby="judul-antrean" className="grid gap-3 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="judul-antrean" className="text-lg font-semibold">{siap && total === 0 ? t.semuaBeres : t.perluTindakan}</h2>
          {siap && total > 0 && <Badge variant="secondary" className="tabular">{total}</Badge>}
        </div>
        <Data hasil={hi}>{() => <>
          {siap && total === 0 && <Kosong ikon={PartyPopper} judul={t.kosongJudul} ket={t.kosongKet} />}
          {total > 0 && <ul className="grid gap-3 xl:grid-cols-2 xl:items-start">
            {tugasAbsen.map(s => <KartuAbsen key={s.id} sesi={s} belum={belumMulai(s, tanggal, jam)} onSemuaHadir={() => semuaHadir(s)} />)}
            {mintaIzin.map(x => <KartuIzin key={x.id} x={x} onSelesai={() => { void izin.muat(); }} />)}
            {telat.map(t => <KartuTagihan key={t.id} t={t} />)}
            {paket.map(x => <KartuPaket key={x.p.id} murid={x.m} paket={x.p} alasan={x.alasan} onSelesai={muatSemua} />)}
            {jadwalMurid.map(x => <KartuJadwalMurid key={`${x.alasan}-${x.m.id}`} murid={x.m} alasan={x.alasan} />)}
            {lewat.map(s => <KartuBelumDicatat key={s.id} s={s} />)}
            {(kursi.data ?? []).map(k => <KartuKursi key={k.jadwalId} k={k} onSelesai={muatSemua} />)}
          </ul>}
          {pengelola && <><Sekunder hasil={piutang} /><Sekunder hasil={murid} /><Sekunder hasil={lalu} /><Sekunder hasil={izin} /></>}
          {selesai.length > 0 && <details className="group rounded-xl border bg-card">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring rounded-xl">
              <CheckCircle2 className="size-4 text-success" />{t.selesaiHariIni}<span className="text-muted-foreground tabular">({selesai.length})</span>
              <ChevronRight className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-90" />
            </summary>
            <div className="border-t p-2"><Linimasa sesi={selesai} kosong="" /></div>
          </details>}
        </>}</Data>
      </section>

      <aside className="grid gap-4 lg:sticky lg:top-20 lg:mt-10">
        <Bagian judul={t.jadwalHariIni} aksi={<Tombol varian="hantu" kecil ke="/jadwal">{t.semuaJadwal}</Tombol>} isiClassName="p-2 md:p-2">
          <Data hasil={hi}>{d => <div className="p-2"><Linimasa sesi={d} kosong={t.tidakAdaSesiHariIni} /></div>}</Data>
        </Bagian>
        {siap && total === 0 && <Besok tanggal={besok} />}
        <UlangTahunHariIni />
      </aside>
    </div>

    {pengelola && <GrafikBeranda />}
  </main>;
}

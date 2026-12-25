import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Inbox, MessageCircle, MessageSquareText, PlugZap, QrCode, RefreshCw, Send, ShieldAlert, TriangleAlert, Unplug, type LucideProps } from 'lucide-react';
import { ApiError, post, tgl } from '../../api';
import { GrafikBatang, KartuGrafik, KerangkaGrafik } from '@/components/pola/Ringan';
import { Data, Galat, Konfirmasi, Kosong, Layar, Status, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { KotakIkon, waktu } from './umum';

interface WaStatus {
  tersedia: boolean; status: 'belum' | 'menunggu_qr' | 'terhubung' | 'terputus' | 'dilepas';
  terhubungSejak: string | null; terputusSejak: string | null; ringkas: Record<string, number>;
}
interface Qr { qrLink: string; berlakuDetik: number; mulai: number; }

export default function Halaman() {
  const x = useT().lainnya.wa;
  const { pengelola } = useSaya();
  const hasil = useData<WaStatus>(pengelola ? '/api/wa' : null);
  return <Layar judul={x.judul} ket={x.ket} kembali="/lainnya" kembaliTeks={x.kembali} lebar="sedang">
    {pengelola && <HintPaket />}
    {!pengelola
      ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} />
      : <Data hasil={hasil}>{d => <Isi d={d} muat={hasil.muat} />}</Data>}
  </Layar>;
}

/**
 * Billing on and a plan without automatic WhatsApp (the free plan, or Pro past its grace): say so
 * here, where the device is connected, so nobody waits for reminders that will not be sent. The
 * manual wa.me buttons keep working on every plan.
 */
function HintPaket() {
  const xl = useT().langganan;
  const { saya } = useSaya();
  if (!saya.berbayar || !saya.paket || saya.paket.batas.waOtomatis || saya.demo) return null;
  return <Alert className="bg-secondary/60">
    <MessageCircle />
    <AlertTitle>{xl.waOtomatis.judul}</AlertTitle>
    <AlertDescription className="grid gap-3">
      <p>{xl.waOtomatis.ket}</p>
      {saya.peran === 'owner' ? <Tombol kecil className="w-fit" ke="/harga">{xl.lihatPaket}</Tombol> : <p className="font-medium text-foreground">{xl.naik.mintaPemilik}</p>}
    </AlertDescription>
  </Alert>;
}

function Isi({ d, muat }: { d: WaStatus; muat: () => Promise<void> }) {
  const x = useT().lainnya.wa;
  if (!d.tersedia) {
    return <Kosong ikon={PlugZap} judul={x.tidakNyala} ket={x.tidakNyalaKet} />;
  }
  return d.status === 'terhubung' ? <Terhubung d={d} muat={muat} /> : <Sambungkan d={d} muat={muat} />;
}

const FORMAT_SISA = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Peringatan() {
  const x = useT().lainnya.wa;
  return <Alert className="border-warning/30 bg-warning-soft text-warning">
    <ShieldAlert />
    <AlertTitle>{x.pakaiKhusus}</AlertTitle>
    <AlertDescription className="text-foreground/80">{x.pakaiKhususKet}</AlertDescription>
  </Alert>;
}

function Hero({ status, ket, nada }: { status: string; ket: ReactNode; nada: 'hijau' | 'kuning' | 'merah' | 'abu' }) {
  const x = useT().lainnya.wa;
  return <section className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <KotakIkon ikon={MessageCircle} nada={nada} className="size-14 rounded-2xl [&_svg]:size-7" />
    <div className="grid min-w-0 flex-1 gap-1">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold md:text-lg">{x.nomorLembaga}</h2><Status s={status} /></div>
      <p className="text-sm text-muted-foreground">{ket}</p>
    </div>
  </section>;
}

function Langkah({ n, children }: { n: number; children: ReactNode }) {
  return <li className="flex gap-3">
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold tabular text-primary">{n}</span>
    <span className="pt-0.5 text-sm leading-relaxed">{children}</span>
  </li>;
}

function Sambungkan({ d, muat }: { d: WaStatus; muat: () => Promise<void> }) {
  const x = useT().lainnya.wa;
  const bold = (p: string[]) => p.map((s, i) => (i % 2 ? <strong key={i} className="font-semibold">{s}</strong> : s));
  const sambung = useAksi();
  const [qr, setQr] = useState<Qr | null>(null);
  const [sisa, setSisa] = useState(0);
  const menunggu = d.status === 'menunggu_qr';
  const sebelumnya = useRef(d.status);

  // Check status every 3 seconds while waiting for the scan; stops when the page is closed.
  useEffect(() => {
    if (!menunggu) return;
    const t = window.setInterval(() => { void muat(); }, 3000);
    return () => window.clearInterval(t);
  }, [menunggu, muat]);

  useEffect(() => {
    if (!qr) return;
    const hitung = () => setSisa(Math.max(0, Math.ceil(qr.berlakuDetik - (Date.now() - qr.mulai) / 1000)));
    hitung();
    const t = window.setInterval(hitung, 1000);
    return () => window.clearInterval(t);
  }, [qr]);

  useEffect(() => {
    if (sebelumnya.current === 'menunggu_qr' && d.status !== 'menunggu_qr') setQr(null);
    sebelumnya.current = d.status;
  }, [d.status]);

  const mintaKode = async () => {
    const r = await sambung.jalankan(() => post<{ qrLink: string; berlakuDetik: number }>('/api/wa-sambung'));
    if (r) { setQr({ ...r, mulai: Date.now() }); await muat(); }
  };
  const kedaluwarsa = !!qr && sisa === 0;
  const judulTombol = qr ? x.muatUlangKode : menunggu ? x.tampilkanKode : x.sambungkan;
  const persen = qr ? Math.round((sisa / qr.berlakuDetik) * 100) : 0;
  const tampilKode = qr && menunggu;

  return <div className="grid gap-5 md:gap-6">
    {d.status === 'terputus' && <Alert variant="destructive" className="bg-danger-soft border-destructive/30" role="alert">
      <Unplug />
      <AlertTitle>{x.terputus(d.terputusSejak ? waktu(d.terputusSejak) : '')}</AlertTitle>
      <AlertDescription>{x.terputusKet}{' '}
        <Link to="/whatsapp/kotak-keluar" className="font-medium underline underline-offset-4">{x.terputusLink}</Link></AlertDescription>
    </Alert>}
    {d.status === 'dilepas' && <Alert><TriangleAlert /><AlertTitle>{x.dilepas}</AlertTitle><AlertDescription>{x.dilepasKet}</AlertDescription></Alert>}

    <Hero status={d.status} nada={d.status === 'terputus' ? 'merah' : d.status === 'menunggu_qr' ? 'kuning' : 'abu'}
      ket={d.status === 'menunggu_qr' ? x.menungguQr : x.sambungkanKet} />

    <div className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="rounded-xl border bg-card p-4 shadow-xs md:p-5">
        <h2 className="text-base font-semibold">{x.caraJudul}</h2>
        <ol className="mt-4 grid gap-4">
          <Langkah n={1}>{x.langkah1}</Langkah>
          <Langkah n={2}>{bold(x.langkah2)}</Langkah>
          <Langkah n={3}>{bold(x.langkah3)}</Langkah>
        </ol>
        {menunggu && qr && <p className="mt-4 text-sm text-muted-foreground">{x.sudahDipindai}</p>}
      </section>

      <section className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5 lg:sticky lg:top-20" aria-live="polite">
        <div className="mx-auto grid aspect-square w-full max-w-64 place-items-center overflow-hidden rounded-xl border bg-background p-3">
          {tampilKode && !kedaluwarsa
            ? <img src={qr.qrLink} alt={x.qrAlt} className="size-full object-contain" />
            : <div className="grid justify-items-center gap-2 text-center text-muted-foreground">
              <QrCode className="size-12" aria-hidden />
              <p className="text-sm">{kedaluwarsa ? x.qrKedaluwarsa : menunggu ? x.qrTampilkan : x.qrDisini}</p>
            </div>}
        </div>
        {tampilKode && <div className="grid gap-1.5">
          <Progress value={persen} className={cn('h-1.5', kedaluwarsa && '[&>div]:bg-destructive')} aria-label={x.qrSisaWaktu} />
          <p className="text-center text-xs text-muted-foreground">{kedaluwarsa ? x.qrTidakBerlaku : x.qrBerlaku(FORMAT_SISA(sisa))}</p>
        </div>}
        <Galat teks={sambung.galat} />
        <Tombol varian={kedaluwarsa || !qr ? 'utama' : 'biasa'} penuh besar sibuk={sambung.sibuk} onClick={() => void mintaKode()}>
          {qr ? <RefreshCw /> : <QrCode />}{judulTombol}
        </Tombol>
      </section>
    </div>
    <Peringatan />
  </div>;
}

function Tile({ label, nilai, nada }: { label: string; nilai: number; nada: 'hijau' | 'biru' | 'merah' | 'kuning' }) {
  const kelas = { hijau: 'text-success', biru: 'text-primary', merah: 'text-destructive', kuning: 'text-warning' }[nada];
  return <div className="grid gap-1 rounded-xl border bg-card p-3 shadow-xs md:p-4">
    <span className="text-xs font-medium text-muted-foreground md:text-sm">{label}</span>
    <span className={cn('text-2xl font-semibold tracking-tight tabular', nilai > 0 ? kelas : 'text-foreground')}>{nilai}</span>
  </div>;
}

function BarisTaut({ ikon, judul, ket, ke }: { ikon: ComponentType<LucideProps>; judul: string; ket: string; ke: string }) {
  return <Link to={ke} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
    <KotakIkon ikon={ikon} />
    <span className="grid min-w-0 flex-1 gap-0.5"><span className="text-sm font-medium">{judul}</span><span className="text-xs text-muted-foreground">{ket}</span></span>
    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
  </Link>;
}

function Terhubung({ d, muat }: { d: WaStatus; muat: () => Promise<void> }) {
  const x = useT().lainnya.wa;
  const { tampil } = useToast();
  const uji = useAksi();
  const lepas = useAksi();
  const [perluNomor, setPerluNomor] = useState(false);
  const r = d.ringkas ?? {};

  const kirimUji = async () => {
    setPerluNomor(false);
    const ok = await uji.jalankan(async () => {
      try { return await post('/api/wa-uji', {}); } catch (e) {
        if (e instanceof ApiError && (e.code === 'NOMOR_TIDAK_VALID' || e.code === 'NOMOR_BUKAN_KONTAK_ATAU_WALI')) setPerluNomor(true);
        throw e;
      }
    });
    if (ok) tampil(x.ujiMasuk);
  };
  const lepaskan = async () => {
    const ok = await lepas.jalankan(() => post('/api/wa-lepas'));
    if (ok) { tampil(x.lepasToast); await muat(); }
  };

  return <div className="grid gap-5 md:gap-6">
    <Hero status="terhubung" nada="hijau" ket={d.terhubungSejak ? x.tersambungSejak(tgl(d.terhubungSejak)) : x.berjalan} />

    <div className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid gap-5 md:gap-6">
        <section className="grid gap-3">
          <h2 className="text-base font-semibold">{x.statistik}</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label={x.terkirim} nilai={r.terkirim ?? 0} nada="hijau" />
            <Tile label={x.menunggu} nilai={(r.antre ?? 0) + (r.mengirim ?? 0)} nada="biru" />
            <Tile label={x.gagal} nilai={r.gagal ?? 0} nada="merah" />
            <Tile label={x.belumPasti} nilai={r.tidak_pasti ?? 0} nada="kuning" />
          </div>
        </section>
        <GrafikPesan />
        <div className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
          <BarisTaut ikon={Inbox} judul={x.kotakKeluar} ket={x.kotakKeluarKet} ke="/whatsapp/kotak-keluar" />
          <BarisTaut ikon={MessageSquareText} judul={x.ubahPesan} ket={x.ubahPesanKet} ke="/whatsapp/templat" />
        </div>
        <Peringatan />
      </div>

      <div className="grid gap-5 md:gap-6 lg:sticky lg:top-20">
        <section className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs">
          <div className="grid gap-1"><h2 className="text-base font-semibold">{x.pesanUji}</h2>
            <p className="text-sm text-muted-foreground">{x.pesanUjiKet}</p></div>
          <Galat teks={uji.galat} />
          {perluNomor && <Alert><TriangleAlert /><AlertTitle>{x.nomorBelum}</AlertTitle><AlertDescription>{x.nomorBelumPre}<Link to="/pengaturan" className="font-medium underline underline-offset-4">{x.nomorBelumLink}</Link>{x.nomorBelumPost}</AlertDescription></Alert>}
          <Tombol penuh sibuk={uji.sibuk} onClick={() => void kirimUji()}><Send />{x.kirimUji}</Tombol>
        </section>

      </div>
    </div>

    <section className="grid gap-3 border-t pt-5" aria-labelledby="pengaturan-lanjutan">
      <h2 id="pengaturan-lanjutan" className="text-base font-semibold">{x.lanjutan}</h2>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/25 bg-card p-4">
        <div className="grid min-w-0 gap-0.5">
          <p className="text-sm font-medium">{x.lepaskan}</p>
          <p className="text-sm text-muted-foreground">{x.lepaskanKet}</p>
        </div>
        <Konfirmasi bahaya sibuk={lepas.sibuk} pesan={x.lepaskanTanya} yaLabel={x.lepaskan} onYa={lepaskan}>
          {minta => <Tombol varian="hantu" onClick={minta} className="border border-destructive/30 text-destructive hover:bg-danger-soft hover:text-destructive max-sm:w-full"><Unplug />{x.lepaskan}</Tombol>}
        </Konfirmasi>
      </div>
      <Galat teks={lepas.galat} />
    </section>
  </div>;
}

interface HariWa { tanggal: string; terkirim: number; gagal: number; antre: number; tidakPasti: number; batal: number; }
/** "2026-12-09" becomes "9 Des" (month in the active language). */
const hariPendek = (s: string) => tgl(s).split(' ').slice(0, 2).join(' ');

function GrafikPesan() {
  const x = useT().lainnya.wa;
  const SERI_WA = [
    { kunci: 'terkirim', label: x.terkirim, warna: 'var(--chart-2)' },
    { kunci: 'gagal', label: x.gagal, warna: 'var(--destructive)' },
    { kunci: 'tidakPasti', label: x.belumPasti, warna: 'var(--warning)' },
  ];
  const hasil = useData<HariWa[]>('/api/wa-statistik?hari=14');
  const d = hasil.data;
  const total = d ? d.reduce((a, h) => a + h.terkirim, 0) : 0;
  const ada = d ? d.some(h => h.terkirim + h.gagal + h.tidakPasti > 0) : false;
  return <KartuGrafik judul={x.grafikJudul} nilai={d ? <><span className="tabular">{total}</span> <span className="text-sm font-normal text-muted-foreground">{x.grafikTerkirim}</span></> : undefined}>
    {d === null
      ? (hasil.galat ? <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} /> : <KerangkaGrafik tinggi={220} />)
      : !ada ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{x.grafikKosong}</p>
      : <GrafikBatang label={x.grafikLabel} tumpuk legenda tinggi={220} seri={SERI_WA}
        data={d.map(h => ({ x: hariPendek(h.tanggal), terkirim: h.terkirim, gagal: h.gagal, tidakPasti: h.tidakPasti }))} />}
  </KartuGrafik>;
}

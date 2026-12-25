// /bayar/:id: where a parent lands after the Midtrans page. It repeats only what the server knows: Midtrans'
// own redirect parameters in the address are ignored, since anyone can type them.
// /bayar/:id/simulasi: the payment page of a demo institution, where no money moves.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CircleAlert, CircleCheck, Clock, FlaskConical, Info } from 'lucide-react';
import { pesanGalat, post, rupiah } from '../../api';
import { Galat, Tombol } from '../../ui';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { namaKanal } from '@/kanal';
import { asalBayar } from './bayar';
import { Balik, BahasaPortal, KeadaanGalat, Kerangka, Kop, Rangka, useDataPortal, useHalamanPortal } from './portal-umum';

type StatusOnline = 'dikonfirmasi' | 'menunggu' | 'diperiksa' | 'ditinjau' | 'ditangani' | 'gagal' | 'kedaluwarsa' | 'dikembalikan';
interface Bayar { status: StatusOnline; jumlah: number; nomorTagihan: string; lembagaNama: string; metode: string | null; simulasi: boolean;
  /** Where the parent can still pay: set while the attempt is open, also after a refused try (Midtrans lets the same order be tried again). */
  url: string | null }
type Sumber = ReturnType<typeof useDataPortal<Bayar>>;
const JEDA_MS = 3000, MAKS_PUTARAN = 40;
const alamat = (id: string) => `/api/publik/bayar/${encodeURIComponent(id)}`;

export default function StatusBayar() {
  const { id = '' } = useParams();
  const sumber = useDataPortal<Bayar>(alamat(id));
  return <BahasaPortal data={sumber.data}><IsiStatus id={id} sumber={sumber} /></BahasaPortal>;
}

function Bingkai({ id, sumber: { data, galat, memuat, muat }, children }: { id: string; sumber: Sumber; children: ReactNode }) {
  const t = useT();
  const token = asalBayar(id);
  return <Kerangka>
    {token && <Balik ke={`/w/${token}`} teks={t.bayarOnline.halaman.kembali} />}
    <Kop lembaga={data?.lembagaNama} />
    {galat && <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} />}
    {data ? children : memuat ? <Rangka /> : null}
  </Kerangka>;
}

function Rincian({ d }: { d: Bayar }) {
  const x = useT().bayarOnline.halaman;
  return <dl className="grid gap-2 border-t pt-4 text-base">
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{x.jumlah}</dt><dd className="font-semibold tabular">{rupiah(d.jumlah)}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{x.tagihan}</dt><dd className="tabular">{d.nomorTagihan}</dd></div>
    {d.metode && <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{x.metode}</dt><dd>{namaKanal(d.metode)}</dd></div>}
  </dl>;
}

function IsiStatus({ id, sumber }: { id: string; sumber: Sumber }) {
  const x = useT().bayarOnline.halaman;
  const { data: d, muat } = sumber;
  const [putaran, setPutaran] = useState(0);
  useHalamanPortal(x.judul);
  // The server asks Midtrans while the payment waits. After about two minutes the parent checks by hand.
  const menunggu = d?.status === 'menunggu';
  const hidup = useRef(true);
  useEffect(() => { hidup.current = true; return () => { hidup.current = false; }; }, []);
  useEffect(() => {
    if (!menunggu || putaran >= MAKS_PUTARAN) return;
    const w = window.setTimeout(() => { void muat().then(() => { if (hidup.current) setPutaran(n => n + 1); }); }, JEDA_MS);
    return () => window.clearTimeout(w);
  }, [menunggu, putaran, muat]);

  const token = asalBayar(id);
  const habis = menunggu && putaran >= MAKS_PUTARAN;
  const isi = d && x.status[d.status];
  const nada = d?.status === 'dikonfirmasi' ? 'ok' : d?.status === 'gagal' || d?.status === 'kedaluwarsa' ? 'gagal' : 'tunggu';
  const Ikon = nada === 'ok' ? CircleCheck : nada === 'gagal' ? CircleAlert : d?.status === 'ditangani' ? Info : Clock;
  return <Bingkai id={id} sumber={sumber}>
    {d && isi && <section className="grid gap-4 rounded-xl border bg-card p-5 shadow-xs">
      <div role="status" className="flex items-start gap-3">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-full', nada === 'ok' ? 'bg-success-soft text-success' : nada === 'gagal' ? 'bg-danger-soft text-destructive' : 'bg-secondary text-primary')}>
          {menunggu && !habis ? <Spinner className="size-6" aria-hidden /> : <Ikon aria-hidden className="size-6" />}
        </span>
        <div className="grid min-w-0 gap-1"><h1 className="text-xl font-semibold tracking-tight">{isi.judul}</h1><p className="text-base text-muted-foreground">{isi.ket}</p></div>
      </div>
      <Rincian d={d} />
      {habis && <p className="text-base text-muted-foreground">{x.masihMenunggu}</p>}
      {d.url && <Tombol varian={habis ? 'biasa' : 'utama'} besar penuh className="h-12 text-base" onClick={() => window.location.assign(d.url!)}>{x.lanjut}</Tombol>}
      {(habis || d.status === 'diperiksa') && <Tombol besar penuh className="h-12 text-base" onClick={() => { setPutaran(0); void muat(); }}>{x.cekLagi}</Tombol>}
      {token ? !menunggu && <Tombol varian={d.url ? 'biasa' : 'utama'} besar penuh className="h-12 text-base" ke={`/w/${token}`}>{x.kembali}</Tombol>
        : <p className="text-sm text-muted-foreground">{x.kembaliManual}</p>}
    </section>}
  </Bingkai>;
}

export function SimulasiBayar() {
  const { id = '' } = useParams();
  const sumber = useDataPortal<Bayar>(alamat(id));
  return <BahasaPortal data={sumber.data}><IsiSimulasi id={id} sumber={sumber} /></BahasaPortal>;
}

function IsiSimulasi({ id, sumber }: { id: string; sumber: Sumber }) {
  const x = useT().bayarOnline.simulasi;
  const nav = useNavigate();
  const d = sumber.data;
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  useHalamanPortal(x.judul);
  async function jawab(hasil: 'berhasil' | 'gagal') {
    setSibuk(hasil); setGalat(null);
    try { await post(`${alamat(id)}/simulasi`, { hasil }); nav(`/bayar/${id}`, { replace: true }); }
    catch (e) { setGalat(pesanGalat(e)); setSibuk(null); }
  }
  // A real payment has no simulation: only the status page can speak about it.
  useEffect(() => { if (d && !d.simulasi) nav(`/bayar/${id}`, { replace: true }); }, [d, id, nav]);
  return <Bingkai id={id} sumber={sumber}>
    {d?.simulasi && <section className="grid gap-4 rounded-xl border bg-card p-5 shadow-xs">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-warning-soft text-warning"><FlaskConical aria-hidden className="size-6" /></span>
        <div className="grid min-w-0 gap-1"><h1 className="text-xl font-semibold tracking-tight">{x.judul}</h1><p className="text-base text-muted-foreground">{x.ket}</p></div>
      </div>
      <div className="grid gap-0.5 border-t pt-4"><p className="text-3xl font-semibold tracking-tight tabular">{rupiah(d.jumlah)}</p><p className="text-base text-muted-foreground tabular">{x.untuk(d.nomorTagihan)}</p></div>
      {d.url ? <div className="grid gap-2">
        <Tombol varian="utama" besar penuh className="h-12 text-base" sibuk={sibuk === 'berhasil'} disabled={!!sibuk} onClick={() => void jawab('berhasil')}>{x.bayar}</Tombol>
        <Tombol besar penuh className="h-12 text-base" sibuk={sibuk === 'gagal'} disabled={!!sibuk} onClick={() => void jawab('gagal')}>{x.gagal}</Tombol>
      </div> : <div className="grid gap-3"><p className="text-base">{x.selesai}</p><Tombol besar penuh className="h-12 text-base" ke={`/bayar/${id}`}>{x.lihat}</Tombol></div>}
      <Galat teks={galat} />
      <p className="text-sm text-muted-foreground">{x.asli}</p>
    </section>}
  </Bingkai>;
}

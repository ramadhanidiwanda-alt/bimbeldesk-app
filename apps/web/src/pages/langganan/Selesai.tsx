// /checkout/selesai: where Midtrans sends the buyer back. Polls the order (the server asks Midtrans'
// status API while it waits) until it is paid or ends. Accepts ?pesanan=<id> (our callback) or
// Midtrans' own ?order_id=bd-<id> (the dashboard's finish URL). A manual order (no Midtrans) waits for
// the operator to confirm a bank transfer, which takes hours: it shows the reference and the way to
// message us again, and is checked by hand instead of polled.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { CircleAlert, CircleCheck, Clock, Mail, MessageCircle, SearchX } from 'lucide-react';
import { get, pesanGalat, rupiah, tgl } from '../../api';
import { Galat, Kosong, Layar, Memuat, Tombol, useData, useSaya } from '../../ui';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { tautanBantuan } from '../lainnya/umum';
import { BingkaiPenuh, Gerbang, tautanBeli, type InfoLangganan, type Pesanan } from './bersama';

const JEDA_MS = 3000, MAKS_PUTARAN = 40;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Halaman() {
  const x = useT().langganan.selesai;
  return <BingkaiPenuh><Gerbang judul={x.judul}><Isi /></Gerbang></BingkaiPenuh>;
}

function Isi() {
  const x = useT().langganan.selesai;
  const [sp] = useSearchParams();
  const dariMidtrans = sp.get('order_id')?.replace(/^bd-/, '') ?? '';
  const id = [sp.get('pesanan') ?? '', dariMidtrans].find(v => uuid.test(v)) ?? null;
  return <Layar judul={x.judul} lebar="sempit">
    {id ? <Pantau id={id} /> : <Kosong ikon={SearchX} judul={x.tanpaPesanan} aksi={<Tombol ke="/pengaturan?bagian=paket">{x.kePengaturan}</Tombol>} />}
  </Layar>;
}

function Pantau({ id }: { id: string }) {
  const t = useT();
  const x = t.langganan.selesai;
  const [p, setP] = useState<Pesanan | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [putaran, setPutaran] = useState(0);
  const { saya } = useSaya();
  const hidup = useRef(true);
  useEffect(() => () => { hidup.current = false; }, []);
  useEffect(() => {
    let batal = false;
    const muat = async () => {
      try { const r = await get<Pesanan>(`/api/langganan/pesanan/${id}`); if (!batal) { setP(r); setGalat(null); } }
      catch (e) { if (!batal) setGalat(pesanGalat(e)); }
    };
    void muat();
    return () => { batal = true; };
  }, [id, putaran]);
  // Keep asking while the order waits, up to about two minutes; then the person checks again by hand.
  const menunggu = !p || (p.status === 'menunggu' && p.metode !== 'manual');
  useEffect(() => {
    if (!menunggu || putaran >= MAKS_PUTARAN || (galat && !p)) return;
    const w = window.setTimeout(() => { if (hidup.current) setPutaran(n => n + 1); }, JEDA_MS);
    return () => window.clearTimeout(w);
  }, [menunggu, putaran, galat, p]);

  if (!p) return galat ? <Galat teks={galat} onCobaLagi={() => setPutaran(n => n + 1)} /> : <Memuat jumlah={1} />;
  const nama = t.langganan.checkout.namaProduk[p.produk] ?? p.produk;
  const kredit = p.produk.startsWith('kredit_');

  if (p.status === 'menunggu' && p.metode === 'manual') return <Manual p={p} nama={nama} cekLagi={() => setPutaran(n => n + 1)} />;
  if (p.status === 'menunggu') return <Keadaan nada="tunggu" judul={x.menunggu.judul} ket={x.menunggu.ket} nama={nama} p={p}
    aksi={putaran >= MAKS_PUTARAN ? <><p className="text-sm text-muted-foreground">{x.masihMenunggu}</p><Tombol onClick={() => setPutaran(0)}>{x.cekLagi}</Tombol></> : null} />;
  if (p.status === 'dibayar') {
    const ket = p.paket?.jenis === 'seumur_hidup' && p.produk === 'seumur_hidup' ? x.dibayarSeumurHidup
      : kredit ? x.dibayarKredit(p.kredit ?? 0) : p.paket?.jenis === 'pro' ? x.dibayarPro(tgl(p.paket.sampai)) : '';
    return <Keadaan nada="ok" judul={x.dibayar.judul} ket={ket} nama={nama} p={p}
      aksi={<><Tombol varian="utama" ke={kredit ? '/pengaturan?bagian=kredit' : '/pengaturan?bagian=paket'}>{kredit ? x.keKredit : x.kePengaturan}</Tombol><Tombol ke="/tugas">{x.keBeranda}</Tombol></>} />;
  }
  const bantuan = tautanBantuan(saya.bantuanWa, x.pesanBantuan(p.referensi ?? p.id));
  if (p.status === 'perlu_tinjau') return <Keadaan nada="tunggu" judul={x.perluTinjau.judul} ket={x.perluTinjau.ket} nama={nama} p={p}
    aksi={bantuan && <Tombol varian="utama" onClick={() => window.open(bantuan, '_blank', 'noopener,noreferrer')}>{x.hubungi}</Tombol>} />;
  const akhir = x[p.status === 'kedaluwarsa' ? 'kedaluwarsa' : p.status === 'dibatalkan' ? 'dibatalkan' : 'gagal'];
  return <Keadaan nada="gagal" judul={akhir.judul} ket={akhir.ket} nama={nama} p={p}
    aksi={<><Tombol varian="utama" ke={`/checkout/${p.produk}`}>{x.cobaLagi}</Tombol><Tombol ke="/harga">{t.langganan.checkout.kembali}</Tombol></>} />;
}

/** A manual order waiting for its transfer: the reference, the promise, and the way to write to us again. */
function Manual({ p, nama, cekLagi }: { p: Pesanan; nama: string; cekLagi: () => void }) {
  const t = useT();
  const x = t.langganan.selesai;
  const { saya } = useSaya();
  const info = useData<InfoLangganan>('/api/langganan');
  const b = info.data?.pembayaran;
  const url = b ? tautanBeli(b, t.langganan, p, saya.nama, saya.email) : null;
  return <Keadaan nada="tunggu" judul={x.manual.judul} ket={x.manual.ket} nama={nama} p={p} aksi={<>
    {url && <Tombol varian="utama" onClick={() => b?.mode === 'email' ? window.location.assign(url) : window.open(url, '_blank', 'noopener,noreferrer')}>
      {b?.mode === 'email' ? <><Mail />{x.manual.bukaEmail}</> : <><MessageCircle />{x.manual.bukaWa}</>}</Tombol>}
    <Tombol onClick={cekLagi}>{x.cekLagi}</Tombol>
    <Tombol ke="/pengaturan?bagian=paket">{x.kePengaturan}</Tombol>
    {b?.mode === 'whatsapp' && <p className="basis-full text-xs text-muted-foreground">{x.manual.emailKe(b.email)}</p>}
  </>} />;
}

function Keadaan({ nada, judul, ket, nama, p, aksi }: { nada: 'ok' | 'tunggu' | 'gagal'; judul: string; ket: string; nama: string; p: Pesanan; aksi: ReactNode }) {
  const x = useT().langganan.selesai;
  const Ikon = nada === 'ok' ? CircleCheck : nada === 'gagal' ? CircleAlert : Clock;
  return <section aria-live="polite" className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-6">
    <div className="flex items-start gap-3">
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', nada === 'ok' ? 'bg-success-soft text-success' : nada === 'gagal' ? 'bg-danger-soft text-destructive' : 'bg-secondary text-primary')}>
        {p.status === 'menunggu' && p.metode !== 'manual' ? <Spinner className="size-5" /> : <Ikon aria-hidden className="size-5" />}
      </span>
      <div className="grid min-w-0 gap-1">
        <h2 className="text-lg font-semibold">{judul}</h2>
        {ket && <p className="text-sm text-muted-foreground">{ket}</p>}
      </div>
    </div>
    <dl className="grid gap-1 text-sm">
      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{nama}</dt><dd className="font-medium tabular">{rupiah(p.jumlah)}</dd></div>
      {p.referensi
        ? <div className="flex items-baseline justify-between gap-3"><dt className="text-muted-foreground">{x.referensi}</dt><dd className="font-mono text-lg font-semibold">{p.referensi}</dd></div>
        : <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.nomorPesanan}</dt><dd className="truncate font-mono text-xs">{p.id.slice(0, 8)}</dd></div>}
      {p.metodeBayar && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.metode}</dt><dd>{p.metodeBayar.replace(/_/g, ' ').toUpperCase()}</dd></div>}
    </dl>
    {aksi && <div className="flex flex-wrap gap-2">{aksi}</div>}
  </section>;
}

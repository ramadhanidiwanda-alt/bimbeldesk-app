// /checkout/:produk: what is being bought, for whom, then the payment. The order is created on the
// server (owner only). With Midtrans, Snap.js opens the payment window and Midtrans' own page is the
// fallback. Without it (no keys yet) the order is manual: the button opens WhatsApp (or email) with the
// order and its reference written out, and the return page says we activate it once the transfer lands.
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Mail, MessageCircle, PackageX, ShieldCheck } from 'lucide-react';
import { post, rupiah } from '../../api';
import { Data, Galat, Kosong, Layar, Tombol, useAksi, useData, useSaya } from '../../ui';
import { useT } from '@/i18n';
import { BingkaiPenuh, Gerbang, muatSnap, tautanBeli, type InfoLangganan, type Pesanan, type Produk } from './bersama';

export default function Halaman() {
  const x = useT().langganan.checkout;
  return <BingkaiPenuh><Gerbang judul={x.judul} kembali="/harga"><Isi /></Gerbang></BingkaiPenuh>;
}

function Isi() {
  const x = useT().langganan.checkout;
  const { produk: id } = useParams();
  const info = useData<InfoLangganan>('/api/langganan');
  return <Layar judul={x.judul} kembali="/harga" kembaliTeks={x.kembali} lebar="sempit">
    <Data hasil={info}>{d => {
      const p = d.katalog.find(k => k.id === id);
      return p ? <Ringkasan d={d} p={p} /> : <Kosong ikon={PackageX} judul={x.produkTidakAda} aksi={<Tombol ke="/harga">{x.kembali}</Tombol>} />;
    }}</Data>
  </Layar>;
}

function Baris({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-0.5 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
    <dt className="text-sm text-muted-foreground">{label}</dt><dd className="min-w-0 text-sm">{children}</dd>
  </div>;
}

function Ringkasan({ d, p }: { d: InfoLangganan; p: Produk }) {
  const t = useT();
  const x = t.langganan.checkout;
  const { saya } = useSaya();
  const nav = useNavigate();
  const aksi = useAksi();
  const [pesan, setPesan] = useState<string | null>(null);
  const isi = p.jenis === 'pro' ? x.isiPro(p.bulan ?? 1) : p.jenis === 'seumur_hidup' ? x.isiSeumurHidup : x.isiKredit(p.kredit ?? 0);
  const cakupan = p.jenis === 'kredit' ? x.cakupanKredit(saya.nama) : x.cakupanPro;

  const manual = d.pembayaran.mode !== 'midtrans';

  /**
   * Manual order: the order (and its reference) is made first, then WhatsApp opens. A window opened
   * after an await is blocked as a popup, so for WhatsApp an empty tab is opened during the tap and
   * pointed at wa.me once the order exists; email uses this tab (mailto: does not leave the page).
   */
  const pesanManual = async () => {
    setPesan(null);
    const jendela = d.pembayaran.mode === 'whatsapp' ? window.open('', '_blank') : null;
    const o = await aksi.jalankan(() => post<Pesanan>('/api/langganan/pesanan', { produk: p.id }));
    if (!o) { jendela?.close(); return; }
    const url = tautanBeli(d.pembayaran, t.langganan, o, saya.nama, saya.email);
    if (url) {
      if (jendela) { jendela.opener = null; jendela.location.href = url; }
      else if (d.pembayaran.mode === 'email') window.location.href = url;
    }
    // The return page shows the reference and a button that opens WhatsApp again (also when the tab was blocked).
    nav(`/checkout/selesai?pesanan=${o.id}`);
  };

  const bayar = async () => {
    setPesan(null);
    const o = await aksi.jalankan(() => post<Pesanan & { token: string; redirectUrl: string }>('/api/langganan/pesanan', { produk: p.id }));
    if (!o) return;
    const selesai = () => nav(`/checkout/selesai?pesanan=${o.id}`);
    try {
      if (!d.midtrans) throw new Error('no snap');
      const snap = await muatSnap(d.midtrans.snapJs, d.midtrans.clientKey);
      snap.pay(o.token, { onSuccess: selesai, onPending: selesai, onError: selesai, onClose: () => setPesan(x.jendelaDitutup) });
    } catch {
      // Snap.js blocked or offline: Midtrans' hosted page does the same job.
      setPesan(x.dialihkan);
      window.location.assign(o.redirectUrl);
    }
  };

  return <div className="grid gap-4">
    <section aria-labelledby="judul-ringkasan" className="rounded-xl border bg-card px-4 shadow-xs md:px-5">
      <h2 id="judul-ringkasan" className="border-b py-3 text-base font-semibold">{x.ringkasan}</h2>
      <dl className="divide-y">
        <Baris label={x.produk}><span className="font-medium">{x.namaProduk[p.id] ?? p.id}</span></Baris>
        <Baris label={x.isi}>{isi}<span className="block text-xs text-muted-foreground">{cakupan}</span></Baris>
        <Baris label={x.akun}>{saya.namaPengguna}<span className="block truncate text-xs text-muted-foreground">{saya.email}</span></Baris>
        <Baris label={x.lembaga}>{saya.nama}</Baris>
        <Baris label={x.harga}><span className="text-xl font-semibold tracking-tight tabular">{rupiah(p.harga)}</span></Baris>
      </dl>
    </section>
    <Galat teks={aksi.galat} />
    {pesan && <p role="status" className="text-sm text-muted-foreground">{pesan}</p>}
    {manual ? <>
      <Tombol varian="utama" besar penuh sibuk={aksi.sibuk} disabled={!d.bisaBeli} onClick={() => void pesanManual()}>
        {d.pembayaran.mode === 'whatsapp' ? <><MessageCircle />{x.beliWa}</> : <><Mail />{x.beliEmail}</>}
      </Tombol>
      <p className="text-xs text-muted-foreground">{d.pembayaran.mode === 'whatsapp' ? x.beliWaKet : x.beliEmailKet(d.pembayaran.email)}</p>
      <p className="text-xs text-muted-foreground">{t.langganan.catatanHargaManual}</p>
    </> : <>
      <Tombol varian="utama" besar penuh sibuk={aksi.sibuk} disabled={!d.bisaBeli} onClick={() => void bayar()}>{x.bayar(rupiah(p.harga))}</Tombol>
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck aria-hidden className="mt-px size-4 shrink-0" />{x.bayarKet}</p>
      <p className="text-xs text-muted-foreground">{t.langganan.catatanHarga}</p>
    </>}
  </div>;
}

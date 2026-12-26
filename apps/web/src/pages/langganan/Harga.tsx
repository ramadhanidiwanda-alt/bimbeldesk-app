// /harga: Free, the founders' lifetime seat and Pro side by side, row by row from the limits the API
// enforces (BATAS_PAKET), then AI credit packs (decision 0006, prices of 10 December 2026).
// App screen in the app's own system: one accent for the primary action and the current plan.
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Check, X } from 'lucide-react';
import { rupiah } from '../../api';
import { Alur, Data, Layar, Tombol, useData, type BatasPaket } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { BingkaiPenuh, Gerbang, teksPaket, type InfoLangganan, type Produk } from './bersama';

export default function Halaman() {
  const x = useT().langganan;
  return <BingkaiPenuh><Gerbang judul={x.judul}><Isi /></Gerbang></BingkaiPenuh>;
}

function Isi() {
  const x = useT().langganan;
  const info = useData<InfoLangganan>('/api/langganan');
  const { hash } = useLocation();
  // Links from the credit section land on the packs.
  useEffect(() => { if (hash === '#kredit' && info.data) document.getElementById('kredit')?.scrollIntoView(); }, [hash, info.data]);
  return <Layar judul={x.judul} ket={x.ket}>
    <Data hasil={info}>{d => <>
      <PaketSekarang d={d} />
      <Tingkat d={d} />
      <Kredit d={d} />
      <p className="text-xs text-muted-foreground">{d.pembayaran.mode === 'midtrans' ? x.catatanHarga : x.catatanHargaManual}</p>
    </>}</Data>
  </Layar>;
}

function PaketSekarang({ d }: { d: InfoLangganan }) {
  const x = useT().langganan;
  const ket = d.paket.jenis === 'gratis' ? x.gratisKet : d.paket.jenis === 'seumur_hidup' ? x.seumurHidupKet : x.bagian.ket;
  return <section aria-label={x.paketAnda} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-xl border bg-card px-4 py-3 shadow-xs md:px-5">
    <p className="text-sm"><span className="text-muted-foreground">{x.paketAnda}: </span><span className="font-semibold">{teksPaket(d.paket, x)}</span></p>
    <p className="text-sm text-muted-foreground">{ket} {x.lembagaAnda(d.lembaga.dimiliki)}</p>
  </section>;
}

/** One comparison row: a label and a value, or a tick or cross for what a plan has or lacks. */
type Nilai = string | boolean;
function Baris({ label, nilai, ket }: { label: string; nilai: Nilai; ket?: string }) {
  const x = useT().langganan;
  const ada = nilai !== false;
  return <div className="flex items-start gap-2.5 py-2">
    {typeof nilai === 'boolean'
      ? nilai ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /> : <X aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
      : <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />}
    <dt className={cn('min-w-0 flex-1 text-sm', !ada && 'text-muted-foreground')}>
      {label}{typeof nilai === 'boolean' && <span className="sr-only">: {nilai ? x.nilai.termasuk : x.nilai.tidakTermasuk}</span>}
      {ket && <span className="block text-xs text-muted-foreground">{ket}</span>}
    </dt>
    {typeof nilai === 'string' && <dd className="shrink-0 text-right text-sm font-medium tabular">{nilai}</dd>}
  </div>;
}

/** The rows every plan shows, in the same order, from the limits the API enforces (BATAS_PAKET). */
function Batas({ b, tambahan }: { b: BatasPaket; tambahan?: ReactNode }) {
  const x = useT().langganan;
  const n = (v: number | null) => v === null ? x.nilai.tanpaBatas : x.nilai.jumlah(v);
  return <dl className="divide-y border-t">
    <Baris label={x.baris.inti} nilai />
    <Baris label={x.baris.lembaga} nilai={n(b.lembaga)} />
    <Baris label={x.baris.murid} nilai={n(b.muridAktif)} />
    <Baris label={x.baris.tim} ket={x.timKet} nilai={n(b.tim)} />
    <Baris label={x.baris.kelasNilai} nilai={n(b.kelasNilai)} />
    <Baris label={x.baris.waOtomatis} nilai={b.waOtomatis} />
    <Baris label={x.baris.waManual} nilai />
    <Baris label={x.baris.aiGratis} nilai={b.aiGratisBulanan > 0 && n(b.aiGratisBulanan)} />
    <Baris label={x.baris.aiHarian} nilai={n(b.aiHarian)} />
    <Baris label={x.baris.aiLaporan} nilai={x.nilai.pakaiKredit} />
    <Baris label={x.baris.penyimpanan} ket={b.lembaga > 1 ? x.penyimpananKet : undefined} nilai={x.nilai.ukuran(b.penyimpanan)} />
    <Baris label={x.baris.logo} nilai={b.premium} />
    {tambahan}
    {!b.premium && <Baris label={x.premiumJudul} nilai={false} />}
  </dl>;
}

function Premium({ fitur, siap = [] }: { fitur: readonly string[]; siap?: readonly string[] }) {
  const x = useT().langganan;
  return <div className="grid gap-2">
    <h3 className="text-sm font-semibold">{x.premiumJudul}</h3>
    <ul className="grid gap-2 text-sm">
      {siap.map(f => <li key={f} className="flex items-start gap-2.5">
        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">{x.fiturSegera[f] ?? f}</span>
      </li>)}
      {fitur.map(f => <li key={f} className="flex items-start gap-2.5">
        <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">{x.fiturSegera[f] ?? f}</span>
        <Badge variant="outline" className="shrink-0 font-normal">{x.segera}</Badge>
      </li>)}
    </ul>
  </div>;
}

function Kolom({ nama, ket, harga, satuan, catatan, sekarang, aksi, children }: {
  nama: string; ket: string; harga: string; satuan?: string; catatan?: string; sekarang?: boolean; aksi?: ReactNode; children: ReactNode;
}) {
  const x = useT().langganan;
  return <section aria-label={nama} className={cn('grid content-start gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5', sekarang && 'border-primary ring-1 ring-primary')}>
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{nama}</h2>
        {sekarang && <Badge variant="secondary">{x.paketIni}</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{ket}</p>
    </div>
    <p className="flex flex-wrap items-baseline gap-x-1.5"><span className="text-3xl font-semibold tracking-tight tabular">{harga}</span>{satuan && <span className="text-sm text-muted-foreground">{satuan}</span>}</p>
    {catatan && <p className="-mt-2 text-xs text-muted-foreground">{catatan}</p>}
    {aksi}
    {children}
  </section>;
}

function Tingkat({ d }: { d: InfoLangganan }) {
  const x = useT().langganan;
  const [periode, setPeriode] = useState<'bulanan' | 'tahunan'>('bulanan');
  const pro = d.katalog.find(p => p.id === (periode === 'bulanan' ? 'pro_bulanan' : 'pro_tahunan'))!;
  const seumur = d.katalog.find(p => p.id === 'seumur_hidup')!;
  const jenis = d.paket.jenis;
  const habis = d.kursi.sisa <= 0;
  const beli = (id: string) => d.bisaBeli ? `/checkout/${id}` : undefined;
  return <div className="grid gap-4">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
      <Kolom nama={x.gratis.nama} ket={x.gratis.ket} harga={x.gratis.harga} sekarang={jenis === 'gratis'}>
        <Batas b={d.batasPaket.gratis} />
      </Kolom>
      <Kolom nama={x.seumurHidup.nama} ket={x.seumurHidup.ket} harga={rupiah(seumur.harga)} satuan={x.sekaliBayar}
        catatan={habis ? x.seumurHidup.habis : x.seumurHidup.kursi(d.kursi.sisa, d.kursi.total)} sekarang={jenis === 'seumur_hidup'}
        aksi={jenis === 'seumur_hidup' ? null : <Tombol varian="utama" penuh ke={!habis ? beli(seumur.id) : undefined} disabled={!d.bisaBeli || habis}>
          {habis ? x.seumurHidup.habis : x.pilih(x.seumurHidup.nama)}</Tombol>}>
        <Batas b={d.batasPaket.seumur_hidup} tambahan={seumur.kredit ? <Baris label={x.bonusKredit(seumur.kredit)} nilai /> : null} />
        <p className="text-xs text-muted-foreground">{x.seumurHidup.tidakTermasuk}</p>
      </Kolom>
      <Kolom nama={x.pro.nama} ket={x.pro.ket} harga={rupiah(pro.harga)} satuan={periode === 'bulanan' ? x.perBulan : x.perTahun}
        catatan={periode === 'tahunan' ? x.hematTahunan : undefined} sekarang={d.proSampai !== null}
        aksi={<div className="grid gap-3">
          <Alur label={x.pro.nama} value={periode} onChange={setPeriode} pilihan={[{ nilai: 'bulanan', label: x.periode.bulanan }, { nilai: 'tahunan', label: x.periode.tahunan }]} />
          {/* Lifetime holders can add Pro on top: it brings the premium services the seat does not include. */}
          <Tombol varian="utama" penuh ke={beli(pro.id)} disabled={!d.bisaBeli}>
            {d.proSampai !== null ? x.perpanjang : x.pilih(x.pro.nama)}</Tombol>
        </div>}>
        <Batas b={d.batasPaket.pro} />
        <Premium fitur={d.fiturSegera} siap={d.fiturPro} />
      </Kolom>
    </div>
    <p className="max-w-3xl text-sm text-muted-foreground">{x.tenggangKet(d.masaTenggangHari)}</p>
  </div>;
}

function Kredit({ d }: { d: InfoLangganan }) {
  const x = useT().langganan;
  const paket = d.katalog.filter((p): p is Produk & { kredit: number } => p.jenis === 'kredit' && !!p.kredit);
  return <section id="kredit" aria-labelledby="judul-kredit" className="grid max-w-3xl scroll-mt-20 gap-3">
    <div className="grid gap-1">
      <h2 id="judul-kredit" className="text-base font-semibold">{x.kredit.judul}</h2>
      <p className="max-w-2xl text-sm text-muted-foreground">{x.kredit.ket}</p>
    </div>
    <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
      {paket.map(p => <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-5">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-semibold tabular">{x.kredit.jumlah(p.kredit)}</span>
          <span className="text-xs text-muted-foreground tabular">{x.kredit.perKredit(rupiah(p.harga / p.kredit))}</span>
        </div>
        <span className="text-base font-semibold tabular">{rupiah(p.harga)}</span>
        <Tombol kecil ke={d.bisaBeli ? `/checkout/${p.id}` : undefined} disabled={!d.bisaBeli} aria-label={x.kredit.beliLabel(p.kredit)}>{x.kredit.beli}</Tombol>
      </li>)}
    </ul>
  </section>;
}

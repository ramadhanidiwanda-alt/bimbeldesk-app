// Finance: one month of the centre's money, all derived from what is already recorded
// (invoices, payments, packages, SPP, tutor fees). Not a bookkeeping page: no expenses.
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, BadgePercent, CalendarClock, ChartPie, Clock, ReceiptText, RefreshCw, TrendingUp } from 'lucide-react';
import { bulanIni, namaBulan, qs, rupiah, tgl } from '../../api';
import { Bagian, Data, InisialAvatar, Kosong, Layar, Statistik, Status, useData, useSaya } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Cincin, GrafikDonat, GrafikGaris, KartuGrafik } from '@/components/pola/Ringan';
import { PilihBulan } from '@/components/pola/Tanggal';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { periodeSah } from '../lainnya/umum';
import { TrenPemilik } from './TrenPemilik';

type StatusSpp = 'belum_bayar' | 'sebagian' | 'lunas' | 'belum_terbit';
interface Keuangan {
  periode: string; hariIni: string;
  tagihan: { jumlah: number; netto: number; terbayar: number; sisa: number; persenTerbayar: number | null; diskon: number; jumlahDiskon: number };
  diskonPerJenis?: { jenis: string; jumlah: number; nilai: number }[];
  uangMasuk: { total: number; perMetode: { tunai: number; transfer: number; lain: number; online: number }; perJenis: { jenis: string; jumlah: number }[] };
  perProgram: { programId: string | null; nama: string | null; jenis: string; jumlah: number; jumlahMurid: number; persen: number }[];
  spp: {
    jumlahMurid: number; lunas: number; sebagian: number; belumBayar: number; belumTerbit: number; nilai: number; terkumpul: number; sisa: number;
    belumLunas: { paketId: string; muridId: string; muridNama: string; program: string; tagihanId: string | null; status: StatusSpp; netto: number; sisa: number }[];
  };
  honor: { total: number; dibayar: number; belum: number; jumlahTutor: number };
  tren: { periode: string; uangMasuk: number; ditagih: number; honor: number; sisaSetelahHonor: number }[];
  sisaSetelahHonor: number;
  perkiraan: {
    sampai: string;
    perpanjangan: { jumlah: number; nilai: number; paket: { paketId: string; muridId: string; muridNama: string; nama: string; sisa: number | null; kedaluwarsa: string | null; harga: number }[] };
    sppBulanDepan: { periode: string; jumlahMurid: number; nilai: number };
  };
}

const MAKS_BARIS = 6;

export default function Halaman() {
  const t = useT();
  const x = t.keuangan;
  const { saya, pengelola } = useSaya();
  const [sp, setSp] = useSearchParams();
  const p = sp.get('periode');
  const periode = periodeSah(p) ? p : bulanIni();
  const hasil = useData<Keuangan>(pengelola ? `/api/keuangan${qs({ periode })}` : null);

  if (!pengelola) return <Layar judul={x.judul}><Kosong ikon={ChartPie} judul={x.judul} ket={x.hanyaPengelola} /></Layar>;

  return <Layar judul={x.judul} ket={x.ket}>
    <PilihBulan value={periode} onChange={v => setSp({ periode: v }, { replace: true })} />
    {hasil.data === null && !hasil.galat ? <Kerangka /> : <Data hasil={hasil}>
      {d => <Isi d={d} bimbel={saya.mode === 'bimbel'} />}
    </Data>}
    {/* Twelve-month trends: the business as a whole, for the owner only. */}
    {saya.peran === 'owner' && <TrenPemilik />}
  </Layar>;
}

function Kerangka() {
  const t = useT();
  return <div className="grid gap-5 md:gap-6" role="status" aria-label={t.umum.memuat}>
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
    <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 rounded-xl lg:col-span-2" /><Skeleton className="h-80 rounded-xl" /></div>
    <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map(i => <Skeleton key={i} className="h-72 rounded-xl" />)}</div>
  </div>;
}

function Isi({ d, bimbel }: { d: Keuangan; bimbel: boolean }) {
  const x = useT().keuangan;
  const tl = useT().uang.lancar;
  const redup = (n: number) => (n === 0 ? 'text-muted-foreground' : '');
  return <div className="grid gap-5 md:gap-6">
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      <Statistik ikon={TrendingUp} nada={d.uangMasuk.total > 0 ? 'ok' : ''} label={x.stat.masuk}
        nilai={<span className={redup(d.uangMasuk.total)}>{rupiah(d.uangMasuk.total)}</span>}
        ket={x.stat.masukKet(rupiah(d.uangMasuk.perMetode.tunai), rupiah(d.uangMasuk.perMetode.transfer + d.uangMasuk.perMetode.online + d.uangMasuk.perMetode.lain))} />
      <Statistik ikon={ReceiptText} label={x.stat.ditagih} nilai={<span className={redup(d.tagihan.netto)}>{rupiah(d.tagihan.netto)}</span>} ket={x.stat.ditagihKet(d.tagihan.jumlah)} />
      <Statistik ikon={Clock} nada={d.tagihan.sisa > 0 ? 'warn' : ''} label={x.stat.belum} ke="/uang"
        nilai={<span className={redup(d.tagihan.sisa)}>{rupiah(d.tagihan.sisa)}</span>} ket={x.stat.belumKet(d.tagihan.persenTerbayar)} />
      <Statistik ikon={BadgePercent} redup={d.tagihan.diskon === 0} label={x.stat.diskon} nilai={rupiah(d.tagihan.diskon)} ket={d.diskonPerJenis?.length
        ? d.diskonPerJenis.map(j => `${tl.jenisDiskon[j.jenis] ?? j.jenis} ${rupiah(j.nilai)}`).join(', ')
        : x.stat.diskonKet(d.tagihan.jumlahDiskon)} />
    </div>

    <div className="grid gap-4 lg:grid-cols-3">
      <Tren d={d} bimbel={bimbel} />
      <Metode d={d} />
    </div>

    <div className="grid gap-4 lg:grid-cols-2">
      <PerProgram d={d} />
      <Spp d={d} />
    </div>

    <div className={cn('grid gap-4', bimbel && 'lg:grid-cols-2')}>
      {bimbel && <Honor d={d} />}
      <Perkiraan d={d} />
    </div>
  </div>;
}

/** Slice colours: blue, green, amber, then slate for "the rest". Red is kept for bad news. */
const WARNA = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-5)'];
const bulanSingkat = (nama: readonly string[], p: string) => nama[Number(p.slice(5, 7)) - 1] ?? p;

function Legenda({ isi }: { isi: { kunci: string; label: string; nilai: number; warna: string; ket?: string }[] }) {
  return <ul className="grid min-w-0 gap-2.5">
    {isi.map(r => <li key={r.kunci} className="flex items-center gap-2.5 text-sm">
      <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: r.warna }} />
      <span className="grid min-w-0 flex-1"><span className="truncate font-medium" title={r.label}>{r.label}</span>{r.ket && <span className="text-xs text-muted-foreground tabular">{r.ket}</span>}</span>
      <span className="shrink-0 font-semibold tabular">{rupiah(r.nilai)}</span>
    </li>)}
  </ul>;
}

function Tren({ d, bimbel }: { d: Keuangan; bimbel: boolean }) {
  const t = useT();
  const x = t.keuangan.tren;
  const kini = d.tren.at(-1)!, lalu = d.tren.at(-2);
  const data = d.tren.map(r => ({ x: bulanSingkat(t.umum.bulanPendek, r.periode), masuk: r.uangMasuk, ditagih: r.ditagih, ...(bimbel ? { honor: r.honor } : {}) }));
  const seri = [
    { kunci: 'masuk', label: x.masuk, warna: 'var(--chart-1)' },
    { kunci: 'ditagih', label: x.ditagih, warna: 'var(--chart-5)' },
    ...(bimbel ? [{ kunci: 'honor', label: x.honor, warna: 'var(--chart-3)' }] : []),
  ];
  let banding: string | undefined;
  if (lalu && lalu.uangMasuk > 0) {
    const persen = Math.round(((kini.uangMasuk - lalu.uangMasuk) / lalu.uangMasuk) * 100);
    banding = persen === 0 ? x.sama(namaBulan(lalu.periode)) : x.banding(persen, namaBulan(lalu.periode));
  }
  return <KartuGrafik judul={x.judul} nilai={rupiah(kini.uangMasuk)} ket={banding ?? x.ket} className="lg:col-span-2">
    <GrafikGaris data={data} seri={seri} format="rupiah" tinggi={240} area={false} legenda
      label={x.aria(d.tren.map(r => `${namaBulan(r.periode)} ${x.masuk} ${rupiah(r.uangMasuk)}`).join(', '))} />
  </KartuGrafik>;
}

function Metode({ d }: { d: Keuangan }) {
  const t = useT();
  const x = t.keuangan.metode;
  const m = d.uangMasuk.perMetode;
  const isi = ([['tunai', 'var(--chart-2)'], ['transfer', 'var(--chart-1)'], ['online', 'var(--chart-3)'], ['lain', 'var(--chart-5)']] as const)
    .map(([k, warna]) => ({ kunci: k, label: t.uang.metode[k] ?? k, nilai: m[k], warna }))
    .filter(r => r.nilai > 0);
  const persen = (n: number) => `${Math.round((n / Math.max(1, d.uangMasuk.total)) * 100)}%`;
  const terbesar = isi.reduce<typeof isi[number] | undefined>((a, r) => (!a || r.nilai > a.nilai ? r : a), undefined);
  return <KartuGrafik judul={x.judul} ket={x.ket}>
    {isi.length === 0
      ? <p className="rounded-lg bg-muted/50 px-3 py-4 text-sm text-muted-foreground">{x.kosong}</p>
      : <div className="grid gap-4">
        <GrafikDonat data={isi} tinggi={160} tengah={persen(terbesar!.nilai)} tengahKet={terbesar!.label}
          label={x.aria(isi.map(r => `${r.label} ${rupiah(r.nilai)}`).join(', '))} />
        <Legenda isi={isi.map(r => ({ ...r, ket: persen(r.nilai) }))} />
      </div>}
  </KartuGrafik>;
}

function PerProgram({ d }: { d: Keuangan }) {
  const x = useT().keuangan.program;
  const nama = (r: Keuangan['perProgram'][number]) => r.nama ?? x.tanpaProgram(x.jenis[r.jenis] ?? r.jenis);
  // Top three in their own colour, everything else folded into one slate slice.
  const utama = d.perProgram.length > WARNA.length ? d.perProgram.slice(0, WARNA.length - 1) : d.perProgram;
  const sisa = d.perProgram.slice(utama.length);
  const isi = [
    ...utama.map((r, i) => ({ kunci: `p${i}`, label: nama(r), nilai: r.jumlah, warna: WARNA[i]!, ket: `${x.murid(r.jumlahMurid)} · ${r.persen}%` })),
    ...(sisa.length ? [{ kunci: 'sisa', label: x.lainnya(sisa.length), nilai: sisa.reduce((a, r) => a + r.jumlah, 0), warna: 'var(--chart-5)',
      ket: `${Math.round(sisa.reduce((a, r) => a + r.persen, 0) * 10) / 10}%` }] : []),
  ];
  return <Bagian judul={x.judul} ket={x.ket}>
    {d.perProgram.length === 0
      ? <p className="rounded-lg bg-muted/50 px-3 py-4 text-sm text-muted-foreground">{x.kosong}</p>
      : <div className="grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <GrafikDonat data={isi} tinggi={176} tengah={rupiah(d.uangMasuk.total)} tengahKet={x.total}
          label={x.aria(d.perProgram.map(r => `${nama(r)} ${rupiah(r.jumlah)}`).join(', '))} />
        <Legenda isi={isi} />
      </div>}
  </Bagian>;
}

function Spp({ d }: { d: Keuangan }) {
  const x = useT().keuangan.spp;
  const s = d.spp;
  const berjalan = d.periode === bulanIni();
  if (s.jumlahMurid === 0) return <Bagian judul={x.judul(namaBulan(d.periode))} ket={x.ket}>
    <p className="rounded-lg bg-muted/50 px-3 py-4 text-sm text-muted-foreground">{x.kosong}</p>
  </Bagian>;
  // Floor, so 199 of 200 never shows as 100%.
  const persen = Math.floor((s.lunas / s.jumlahMurid) * 100);
  const daftar = s.belumLunas.slice(0, MAKS_BARIS);
  return <Bagian judul={x.judul(namaBulan(d.periode))} ket={x.ket} isiClassName="grid gap-4">
    <div className="flex items-center gap-4">
      <Cincin persen={persen} ukuran={64} label={x.judul(namaBulan(d.periode))} nada={s.lunas === s.jumlahMurid ? 'success' : 'primary'} />
      <div className="grid min-w-0 gap-0.5">
        <p className="text-base font-semibold">{x.lunasDari(s.lunas, s.jumlahMurid)}</p>
        <p className="text-sm text-muted-foreground">{x.rincian(s.sebagian, s.belumBayar, s.belumTerbit)}</p>
      </div>
    </div>
    <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 px-3 py-2.5 text-sm">
      <div className="grid gap-0.5"><dt className="text-muted-foreground">{x.terkumpul}</dt><dd className="font-semibold tabular">{rupiah(s.terkumpul)}</dd></div>
      <div className="grid gap-0.5"><dt className="text-muted-foreground">{x.sisa}</dt><dd className={cn('font-semibold tabular', s.sisa > 0 && 'text-warning')}>{rupiah(s.sisa)}</dd></div>
    </dl>
    {daftar.length > 0 && <ul className="grid divide-y rounded-lg border">
      {daftar.map(r => {
        const isi = <>
          <InisialAvatar nama={r.muridNama} ukuran="sm" />
          <span className="grid min-w-0 flex-1 gap-0.5"><span className="truncate text-sm font-medium">{r.muridNama}</span><span className="truncate text-xs text-muted-foreground">{r.program}</span></span>
          <span className="grid shrink-0 justify-items-end gap-1">
            {r.status === 'belum_terbit' ? <Badge variant="outline" className="text-muted-foreground">{x.belumTerbit}</Badge> : <Status s={r.status} />}
            <span className="text-xs font-medium tabular">{rupiah(r.sisa)}</span>
          </span>
        </>;
        const kelas = 'flex items-center gap-3 px-3 py-2.5';
        return <li key={r.paketId}>{r.tagihanId
          ? <Link to={`/uang/tagihan/${r.tagihanId}`} className={cn(kelas, 'hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring')}>{isi}</Link>
          : <Link to={`/murid/${r.muridId}`} className={cn(kelas, 'hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring')}>{isi}</Link>}</li>;
      })}
    </ul>}
    {s.belumLunas.length > MAKS_BARIS && <p className="text-xs text-muted-foreground">{x.lainnya(s.belumLunas.length - MAKS_BARIS)}</p>}
    {s.belumTerbit > 0 && berjalan && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {x.belumTerbitKet}<Link to="/uang" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">{x.keUang}<ArrowRight className="size-3.5" /></Link>
    </p>}
  </Bagian>;
}

function Honor({ d }: { d: Keuangan }) {
  const x = useT().keuangan.honor;
  const baris = (label: string, nilai: string, kelas?: string) => <div className="flex items-baseline justify-between gap-3">
    <dt className="text-sm text-muted-foreground">{label}</dt><dd className={cn('text-sm font-medium tabular', kelas)}>{nilai}</dd>
  </div>;
  return <Bagian judul={x.judul} ket={x.ket} isiClassName="grid gap-4">
    <dl className="grid gap-2">
      {baris(x.masuk, rupiah(d.uangMasuk.total))}
      {baris(x.honor, `− ${rupiah(d.honor.total)}`)}
      <div className="flex items-baseline justify-between gap-3 border-t pt-3">
        <dt className="text-sm font-semibold">{x.sisa}</dt>
        <dd className={cn('text-xl font-semibold tabular', d.sisaSetelahHonor < 0 && 'text-destructive')}>{d.sisaSetelahHonor < 0 ? `− ${rupiah(-d.sisaSetelahHonor)}` : rupiah(d.sisaSetelahHonor)}</dd>
      </div>
    </dl>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2.5 text-sm">
      <span className="text-muted-foreground">{d.honor.jumlahTutor === 0 ? x.tanpaHonor : x.status(rupiah(d.honor.dibayar), rupiah(d.honor.belum))}</span>
      <Link to={`/honor${qs({ periode: d.periode })}`} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">{x.lihat}<ArrowRight className="size-3.5" /></Link>
    </div>
  </Bagian>;
}

function Perkiraan({ d }: { d: Keuangan }) {
  const x = useT().keuangan.perkiraan;
  const k = d.perkiraan;
  const daftar = k.perpanjangan.paket.slice(0, MAKS_BARIS);
  return <Bagian judul={x.judul} ket={x.ket(tgl(k.sampai))} isiClassName="grid gap-4">
    <ul className="grid gap-3">
      {[
        { ikon: RefreshCw, label: x.perpanjangan, ket: x.perpanjanganKet(k.perpanjangan.jumlah), nilai: k.perpanjangan.nilai },
        { ikon: CalendarClock, label: x.sppDepan(namaBulan(k.sppBulanDepan.periode)), ket: x.sppDepanKet(k.sppBulanDepan.jumlahMurid), nilai: k.sppBulanDepan.nilai },
      ].map(({ ikon: Ikon, label, ket, nilai }) => <li key={label} className="flex items-center gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Ikon className="size-4" /></span>
        <span className="grid min-w-0 flex-1 gap-0.5"><span className="text-sm font-medium">{label}</span><span className="text-xs text-muted-foreground">{ket}</span></span>
        <span className={cn('shrink-0 text-base font-semibold tabular', nilai === 0 && 'text-muted-foreground')}>{rupiah(nilai)}</span>
      </li>)}
    </ul>
    {daftar.length === 0
      ? <p className="rounded-lg bg-muted/50 px-3 py-4 text-sm text-muted-foreground">{x.kosong}</p>
      : <ul className="grid divide-y rounded-lg border">
        {daftar.map(p => <li key={p.paketId}>
          <Link to={`/murid/${p.muridId}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring">
            <InisialAvatar nama={p.muridNama} ukuran="sm" />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate text-sm font-medium">{p.muridNama}</span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{p.nama} · {x.sisaSesi(p.sisa ?? 0)}{p.kedaluwarsa ? `, ${x.berakhir(tgl(p.kedaluwarsa))}` : ''}</span>
            </span>
            <span className="shrink-0 text-sm font-medium tabular">{rupiah(p.harga)}</span>
          </Link>
        </li>)}
      </ul>}
    {k.perpanjangan.paket.length > MAKS_BARIS && <p className="text-xs text-muted-foreground">{x.lainnya(k.perpanjangan.paket.length - MAKS_BARIS)}</p>}
  </Bagian>;
}

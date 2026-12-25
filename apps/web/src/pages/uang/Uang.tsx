import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CalendarPlus, CheckCircle2, ChevronRight, HandCoins, MessageCircle, Paperclip, Plus, Receipt, TrendingUp, Wallet, AlarmClock } from 'lucide-react';
import { bulanIni, hariIni, namaBulan, post, qs, rupiah, tgl } from '../../api';
import { Bagian, Data, Galat, InisialAvatar, Konfirmasi, Kosong, Layar, Statistik, Status, Tombol, namaStatus, useAksi, useData, useSaya, useToast } from '../../ui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GrafikBatang, KartuGrafik, KerangkaGrafik, KerangkaTabel } from '@/components/pola/Ringan';
import { KepalaUrut, TabelData, pilihKolom, type ColumnDef, type Saring as SaringTabel } from '@/components/pola/TabelData';
import { PilihRentang } from '@/components/pola/Tanggal';
import { useT } from '../../i18n';
import { ingatkan, ringkasIngatkan } from './ingatkan';
import { Tinjau, type ItemTinjau } from './Tinjau';
import { namaMetode } from '@/kanal';

interface Tagihan {
  id: string; nomor: string; muridNama: string; waliNama: string; deskripsi: string; jumlah: number; diskon: number; netto: number; dibayar: number;
  sisa: number; jatuhTempo: string; status: 'belum_bayar' | 'sebagian' | 'lunas' | 'batal'; terlambatHari: number;
}
interface Piutang { total: number; jumlahTagihan: number; totalTerlambat: number; tagihan: Tagihan[]; }
interface Titik { periode: string; jumlah: number; }
interface Ringkasan {
  periode: string[]; uangMasuk: Titik[]; tertagih: Titik[];
  umurPiutang: { belumJatuhTempo: number; h1_7: number; h8_30: number; lebih30: number };
}
interface Masuk {
  id: string; nomor: string; tanggal: string; jumlah: number; metode: string; kanal?: string | null; tagihanId: string; tagihanNomor: string; deskripsi: string;
  muridId: string; muridNama: string; waliNama: string; dibatalkanPada: string | null; adaBukti: boolean;
}

type Saring = 'terbuka' | 'lunas' | 'batal' | 'semua';
const URUT_SARING: Saring[] = ['terbuka', 'lunas', 'batal', 'semua'];
const bulanSingkat = (nama: readonly string[], p: string) => nama[Number(p.slice(5, 7)) - 1] ?? p;
const terbuka = (t: Tagihan) => t.status === 'belum_bayar' || t.status === 'sebagian';
/** Overdue bucket of an open invoice (same buckets as the aging chart); null when closed. */
const umur = (t: Tagihan) => !terbuka(t) ? null : t.terlambatHari <= 0 ? 'belum' : t.terlambatHari <= 7 ? 'h1_7' : t.terlambatHari <= 30 ? 'h8_30' : 'lebih30';

/** Due-date text: red when overdue. */
function Tempo({ t }: { t: Tagihan }) {
  const tu = useT().uang.tempo;
  if (!terbuka(t)) return <span className="text-muted-foreground tabular">{tgl(t.jatuhTempo)}</span>;
  return <span className="grid gap-0.5">
    <span className="tabular">{tgl(t.jatuhTempo)}</span>
    {t.terlambatHari > 0 && <span className="text-xs font-medium text-destructive tabular">{tu.terlambat(t.terlambatHari)}</span>}
  </span>;
}

export default function Halaman() {
  const t = useT().uang;
  const [sp, setSp] = useSearchParams();
  const { saya } = useSaya();
  const tinjau = useData<ItemTinjau[]>(saya.bayarOnline ? '/api/pembayaran-tinjau' : null);
  const perluTinjau = tinjau.data?.filter(i => !i.ditanganiPada).length ?? 0;
  const p = sp.get('tab');
  const tab = p === 'masuk' || (p === 'tinjau' && saya.bayarOnline) ? p : 'tagihan';
  // The tab is there once something ever needed review, or when a notification points at it.
  const adaTinjau = !!saya.bayarOnline && ((tinjau.data?.length ?? 0) > 0 || tab === 'tinjau');
  const kamus = useT();
  const ubah = (p: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(p)) { if (v) n.set(k, v); else n.delete(k); }
    setSp(n, { replace: true });
  };
  const piutang = useData<Piutang>('/api/piutang');
  const ringkasan = useData<Ringkasan>('/api/ringkasan?bulan=6');
  const alur = sp.get('alur');
  const daftar = useData<Tagihan[]>(`/api/tagihan${qs({ status: alur === 'semua' ? undefined : alur === 'lunas' || alur === 'batal' ? alur : 'terbuka' })}`);
  const { tampil } = useToast();
  const aksi = useAksi();
  const bulan = bulanIni();

  const terbitkan = async () => {
    const h = await aksi.jalankan(() => post<{ dibuat: number }>('/api/tagihan-spp', { periode: bulan }));
    if (!h) return;
    tampil(h.dibuat === 0 ? t.spp.sudahTerbit : t.spp.terbit(h.dibuat));
    void piutang.muat(); void daftar.muat(); void ringkasan.muat();
  };

  return <Layar judul={t.judul} ket={t.ket} aksi={<Tombol varian="utama" ke="/uang/baru" kecil><Plus />{t.buatTagihan}</Tombol>}>
    <Ikhtisar piutang={piutang} ringkasan={ringkasan} bulan={bulan} />
    <Grafik ringkasan={ringkasan} />

    <div className="flex flex-col gap-3 rounded-xl border bg-secondary/40 p-3 shadow-xs sm:flex-row sm:items-center sm:gap-4 sm:px-4">
      <span className="hidden size-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary sm:grid"><CalendarPlus className="size-4" /></span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 className="text-sm font-semibold">{t.spp.judul(namaBulan(bulan))}</h2>
        <p className="text-sm text-muted-foreground">{t.spp.ket}</p>
      </div>
      <Konfirmasi pesan={t.spp.konfirmasi(namaBulan(bulan))}
        yaLabel={t.spp.ya} sibuk={aksi.sibuk} onYa={terbitkan}>
        {minta => <Tombol onClick={minta} sibuk={aksi.sibuk}>{t.spp.tombol}</Tombol>}
      </Konfirmasi>
    </div>
    <Galat teks={aksi.galat} />

    <Tabs value={tab} onValueChange={v => ubah({ tab: v === 'tagihan' ? null : v })} className="gap-4">
      <TabsList className="w-full sm:w-fit">
        <TabsTrigger value="tagihan" className="min-h-9 flex-1 sm:flex-none sm:px-5">{t.tab.tagihan}</TabsTrigger>
        <TabsTrigger value="masuk" className="min-h-9 flex-1 sm:flex-none sm:px-5">{t.tab.masuk}</TabsTrigger>
        {adaTinjau && <TabsTrigger value="tinjau" className="min-h-9 flex-1 sm:flex-none sm:px-5">{kamus.bayarOnline.tinjau.tab}{perluTinjau > 0 && <Badge variant="secondary" className="tabular">{perluTinjau}</Badge>}</TabsTrigger>}
      </TabsList>
      <TabsContent value="tagihan"><DaftarTagihan sp={sp} ubah={ubah} daftar={daftar} jumlahTerbuka={piutang.data?.jumlahTagihan} /></TabsContent>
      <TabsContent value="masuk"><UangMasuk sp={sp} ubah={ubah} /></TabsContent>
      {adaTinjau && <TabsContent value="tinjau"><Tinjau hasil={tinjau} /></TabsContent>}
    </Tabs>
  </Layar>;
}

function Ikhtisar({ piutang, ringkasan, bulan }: { piutang: ReturnType<typeof useData<Piutang>>; ringkasan: ReturnType<typeof useData<Ringkasan>>; bulan: string }) {
  const t = useT();
  const ti = t.uang.ikhtisar;
  const p = piutang.data;
  if (!p) {
    if (piutang.galat) return <Galat teks={piutang.galat} onCobaLagi={() => void piutang.muat()} />;
    return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4" role="status" aria-label={t.umum.memuat}>
      {[0, 1, 2].map(i => <Skeleton key={i} className={cn('h-24 rounded-xl', i === 2 && 'col-span-2 md:col-span-1')} />)}
    </div>;
  }
  const masukBulanIni = ringkasan.data?.uangMasuk?.at(-1)?.jumlah;
  const redup = (n: number, isi: string) => <span className={cn(n === 0 && 'text-muted-foreground')}>{isi}</span>;
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
    <Statistik ikon={Wallet} label={ti.belumDibayar} nilai={redup(p.total, rupiah(p.total))} ket={ti.jumlahTagihan(p.jumlahTagihan)} />
    <Statistik ikon={p.totalTerlambat > 0 ? AlarmClock : CheckCircle2} label={ti.terlambat} nilai={redup(p.totalTerlambat, rupiah(p.totalTerlambat))}
      nada={p.totalTerlambat > 0 ? 'bad' : ''} ket={p.totalTerlambat > 0 ? ti.perluDitagih : ti.tidakAdaTerlambat} />
    <div className="col-span-2 md:col-span-1">
      {masukBulanIni != null
        ? <Statistik ikon={TrendingUp} label={ti.masukBulanIni} nilai={redup(masukBulanIni, rupiah(masukBulanIni))} ket={namaBulan(bulan)} nada={masukBulanIni > 0 ? 'ok' : ''} />
        : ringkasan.memuat ? <Skeleton className="h-full min-h-24 rounded-xl" />
        : <Statistik ikon={TrendingUp} label={ti.masukBulanIni} nilai={<span className="text-muted-foreground">-</span>} ket={ti.belumBisaDimuat} />}
    </div>
  </div>;
}

function Grafik({ ringkasan }: { ringkasan: ReturnType<typeof useData<Ringkasan>> }) {
  const t = useT();
  const tg = t.uang.grafik;
  const r = ringkasan.data;
  const data = useMemo(() => (r?.periode ?? []).map(p => ({
    x: bulanSingkat(t.umum.bulanPendek, p),
    tertagih: r?.tertagih?.find(t => t.periode === p)?.jumlah ?? 0,
    masuk: r?.uangMasuk?.find(t => t.periode === p)?.jumlah ?? 0,
  })), [r, t]);
  if (!r) {
    if (ringkasan.galat) return <Galat teks={tg.galat} onCobaLagi={() => void ringkasan.muat()} />;
    return <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <KartuGrafik judul={tg.judulTertagih}><KerangkaGrafik tinggi={220} /></KartuGrafik>
      <KartuGrafik judul={tg.judulUmur}><KerangkaGrafik tinggi={220} /></KartuGrafik>
    </div>;
  }
  const u = r.umurPiutang;
  const ruas = [
    { label: tg.belumJatuhTempo, nilai: u?.belumJatuhTempo ?? 0, kelas: 'bg-chart-1' },
    { label: tg.h1_7, nilai: u?.h1_7 ?? 0, kelas: 'bg-warning' },
    { label: tg.h8_30, nilai: u?.h8_30 ?? 0, kelas: 'bg-warning/60' },
    { label: tg.lebih30, nilai: u?.lebih30 ?? 0, kelas: 'bg-destructive' },
  ];
  const jumlah = ruas.reduce((s, x) => s + x.nilai, 0);
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
    <KartuGrafik judul={tg.judulTertagih} ket={tg.ketTertagih}>
      <GrafikBatang data={data} x="x" format="rupiah" tinggi={220} legenda label={tg.ariaBatang}
        seri={[{ kunci: 'tertagih', label: tg.tertagih, warna: 'var(--chart-5)' }, { kunci: 'masuk', label: tg.masuk, warna: 'var(--chart-1)' }]} />
    </KartuGrafik>
    <KartuGrafik judul={tg.judulUmur} nilai={rupiah(jumlah)} ket={tg.ketUmur}>
      {jumlah === 0
        ? <p className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-4 text-sm text-muted-foreground"><CheckCircle2 className="size-4" />{tg.tidakAda}</p>
        : <div className="grid gap-4">
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={tg.ariaUmur(ruas.map(x => `${x.label} ${rupiah(x.nilai)}`).join(', '))}>
            {ruas.filter(x => x.nilai > 0).map(x => <span key={x.label} className={cn('h-full border-r-2 border-card last:border-0', x.kelas)} style={{ width: `${(x.nilai / jumlah) * 100}%` }} />)}
          </div>
          <ul className="grid gap-2 text-sm">
            {ruas.map(x => <li key={x.label} className="flex items-center gap-2">
              <span className={cn('size-2.5 shrink-0 rounded-[3px]', x.kelas)} />
              <span className="text-muted-foreground">{x.label}</span>
              <span className={cn('ml-auto font-medium tabular', x.nilai === 0 && 'text-muted-foreground')}>{rupiah(x.nilai)}</span>
            </li>)}
          </ul>
        </div>}
    </KartuGrafik>
  </div>;
}

function DaftarTagihan({ sp, ubah, daftar, jumlahTerbuka }: {
  sp: URLSearchParams; ubah: (p: Record<string, string | null>) => void; daftar: ReturnType<typeof useData<Tagihan[]>>; jumlahTerbuka?: number;
}) {
  const param = sp.get('alur');
  const saring: Saring = param === 'lunas' || param === 'batal' || param === 'semua' ? param : 'terbuka';
  const tu = useT().uang;
  const nav = useNavigate();
  const [pratinjau, setPratinjau] = useState<Tagihan | null>(null);
  const { tampil } = useToast();
  const aksi = useAksi();
  const nilai = (t: Tagihan) => (saring === 'terbuka' ? t.sisa : t.netto);

  const kolom = useMemo<ColumnDef<Tagihan>[]>(() => [
    ...(saring === 'terbuka' || saring === 'semua' ? [pilihKolom<Tagihan>()] : []),
    {
      accessorKey: 'waliNama', header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.waliMurid} />,
      cell: ({ row: { original: t } }) => <span className="flex items-center gap-3">
        <InisialAvatar nama={t.waliNama} ukuran="sm" />
        <span className="grid min-w-0"><span className="truncate font-medium">{t.waliNama}</span><span className="truncate text-xs text-muted-foreground">{t.muridNama}</span></span>
      </span>,
    },
    { id: 'nomor', accessorKey: 'nomor', meta: { judul: tu.tabel.nomor }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.nomor} />, cell: ({ row }) => <span className="tabular text-muted-foreground">{row.original.nomor}</span> },
    { id: 'deskripsi', accessorKey: 'deskripsi', meta: { judul: tu.tabel.keterangan }, enableSorting: false, header: tu.tabel.keterangan, cell: ({ row: { original: t } }) => <span className="block max-w-56 truncate text-muted-foreground" title={t.deskripsi}>{t.deskripsi}</span> },
    { accessorKey: 'jatuhTempo', meta: { judul: tu.tabel.jatuhTempo }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.jatuhTempo} />, cell: ({ row }) => <Tempo t={row.original} /> },
    { id: 'status', accessorKey: 'status', meta: { judul: tu.tabel.status }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.status} />, cell: ({ row }) => <Status s={row.original.status} /> },
    { id: 'diskon', accessorKey: 'diskon', meta: { judul: tu.tabel.diskon, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.diskon} kanan />, cell: ({ row }) => <span className="tabular">{row.original.diskon ? rupiah(row.original.diskon) : '-'}</span> },
    { id: 'netto', accessorKey: 'netto', meta: { judul: tu.tabel.total, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.total} kanan />, cell: ({ row }) => <span className="tabular">{rupiah(row.original.netto)}</span> },
    { id: 'dibayar', accessorKey: 'dibayar', meta: { judul: tu.tabel.dibayar, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={tu.tabel.dibayar} kanan />, cell: ({ row }) => <span className="tabular">{rupiah(row.original.dibayar)}</span> },
    {
      id: 'sisa', accessorFn: t => nilai(t), meta: { judul: saring === 'terbuka' ? tu.tabel.sisa : tu.tabel.jumlah }, header: ({ column }) => <KepalaUrut column={column} judul={saring === 'terbuka' ? tu.tabel.sisa : tu.tabel.jumlah} kanan />,
      cell: ({ row: { original: t } }) => <span className={cn('block text-right font-semibold tabular', t.status === 'batal' && 'font-normal text-muted-foreground line-through')}>{rupiah(nilai(t))}</span>,
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [saring, tu]);

  const ts = tu.tabel.saring;
  const saringTabel = useMemo<SaringTabel<Tagihan>[]>(() => [
    ...(saring === 'terbuka' || saring === 'semua' ? [{ id: 'status', judul: ts.status, nilai: (t: Tagihan) => t.status, label: namaStatus }] : []),
    ...(saring === 'terbuka' || saring === 'semua' ? [{ id: 'umur', judul: ts.umur, nilai: umur,
      opsi: (['belum', 'h1_7', 'h8_30', 'lebih30'] as const).map(k => ({ nilai: k, label: ts.umurOpsi[k]! })) }] : []),
    { id: 'bulan', judul: ts.bulanTempo, nilai: t => t.jatuhTempo.slice(0, 7), label: namaBulan },
    { id: 'murid', judul: ts.murid, nilai: t => t.muridNama },
    { id: 'nominal', judul: ts.nominal, jenis: 'rentang', nilai: nilai },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [saring, tu]);

  const kartu = (t: Tagihan) => <Link to={`/uang/tagihan/${t.id}`} className={cn('flex min-h-11 items-center gap-3 rounded-xl border bg-card p-3.5 shadow-xs transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring', terbuka(t) && 'pr-12')}>
    <InisialAvatar nama={t.waliNama} />
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className="truncate font-semibold">{t.waliNama}</span>
      <span className="line-clamp-2 text-sm text-muted-foreground">{t.muridNama}, {t.deskripsi}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {(saring === 'semua' || t.status !== 'belum_bayar') && <Status s={t.status} />}
        {terbuka(t) && (t.terlambatHari > 0
          ? <span className="font-medium text-destructive tabular">{tu.tempo.terlambat(t.terlambatHari)}</span>
          : <span className="tabular">{tu.tempo.jatuhTempo(tgl(t.jatuhTempo))}</span>)}
      </span>
    </span>
    <span className="grid shrink-0 justify-items-end gap-0.5">
      <span className={cn('text-base font-semibold tabular', t.status === 'batal' && 'text-muted-foreground line-through')}>{rupiah(nilai(t))}</span>
      {saring === 'terbuka' && t.status === 'sebagian' && <span className="text-xs text-muted-foreground">{tu.tempo.sisaKecil}</span>}
    </span>
    {!terbuka(t) && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
  </Link>;

  const kirimPengingat = async (ids: string[], bersihkan: () => void) => {
    const h = await aksi.jalankan(() => ingatkan(ids));
    if (!h) return;
    const { pesan, jenis } = ringkasIngatkan(h);
    tampil(pesan, { jenis });
    bersihkan();
  };

  return <div className="grid gap-3 md:gap-4">
    <Tabs value={saring} onValueChange={v => ubah({ alur: v === 'terbuka' ? null : v })}>
      <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
        {URUT_SARING.map(p => <TabsTrigger key={p} value={p} className="min-h-9 flex-1 gap-1.5 sm:flex-none sm:px-4">
          {tu.saring[p]}
          {p === 'terbuka' && jumlahTerbuka != null && jumlahTerbuka > 0 && <Badge variant="secondary" className="tabular">{jumlahTerbuka}</Badge>}
        </TabsTrigger>)}
      </TabsList>
    </Tabs>
    <Galat teks={aksi.galat} />
    {daftar.data === null && daftar.memuat ? <KerangkaTabel baris={6} /> : <Data hasil={daftar} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={Receipt} judul={tu.kosong[saring].judul} ket={tu.kosong[saring].ket} aksi={<Tombol varian="utama" ke="/uang/baru"><Plus />{tu.buatTagihan}</Tombol>} />}>
      {d => <div className="grid gap-3">
        <p className="flex items-baseline justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm">
          <span className="text-muted-foreground tabular">{tu.tabel.ringkasTagihan(d.length, saring === 'terbuka')}</span>
          <span className="text-base font-semibold tabular">{rupiah(d.reduce((s, t) => s + nilai(t), 0))}</span>
        </p>
        <TabelData key={saring} data={d} kolom={kolom} idBaris={t => t.id} bisaDipilih={terbuka} kartu={kartu} onBaris={setPratinjau}
          saring={saringTabel} simpanKe={`uang-tagihan-${saring}`} sembunyiAwal={['nomor', 'diskon', 'netto', 'dibayar']}
          kaki={b => <span className="tabular text-muted-foreground">{tu.tabel.kaki(b.length, rupiah(b.reduce((x, t) => x + t.netto, 0)), rupiah(b.reduce((x, t) => x + t.dibayar, 0)), rupiah(b.reduce((x, t) => x + t.sisa, 0)))}</span>}
          cari={{ placeholder: tu.tabel.cariTagihan, kolom: ['waliNama', 'muridNama', 'nomor'] }}
          urutAwal={saring === 'terbuka' ? [{ id: 'jatuhTempo', desc: false }] : undefined}
          ekspor={{
            nama: `tagihan-${saring}-${hariIni()}`, kolom: [
              { judul: tu.tabel.csv.nomor, nilai: t => t.nomor }, { judul: tu.tabel.csv.wali, nilai: t => t.waliNama }, { judul: tu.tabel.csv.murid, nilai: t => t.muridNama },
              { judul: tu.tabel.csv.keterangan, nilai: t => t.deskripsi }, { judul: tu.tabel.csv.jatuhTempo, nilai: t => t.jatuhTempo }, { judul: tu.tabel.csv.status, nilai: t => namaStatus(t.status) },
              { judul: tu.tabel.csv.total, nilai: t => t.netto }, { judul: tu.tabel.csv.dibayar, nilai: t => t.dibayar }, { judul: tu.tabel.csv.sisa, nilai: t => t.sisa },
            ],
          }}
          aksiMassal={saring === 'lunas' || saring === 'batal' ? undefined : (dipilih, bersihkan) => {
            const buka = dipilih.filter(terbuka);
            return <Konfirmasi judul={tu.ingatkan.judul}
              pesan={tu.ingatkan.konfirmasiMassal(buka.length)}
              yaLabel={tu.ingatkan.kirimN(buka.length)} sibuk={aksi.sibuk} onYa={() => kirimPengingat(buka.map(t => t.id), bersihkan)}>
              {minta => <Tombol varian="utama" kecil disabled={buka.length === 0} sibuk={aksi.sibuk} onClick={minta}><MessageCircle />{tu.ingatkan.tombolMassal(buka.length)}</Tombol>}
            </Konfirmasi>;
          }} />
      </div>}
    </Data>}

    <Sheet open={!!pratinjau} onOpenChange={b => { if (!b) setPratinjau(null); }}>
      <SheetContent side="right" className="data-[side=right]:sm:max-w-lg">
        {pratinjau && <Pratinjau t={pratinjau} onBayar={() => nav(`/uang/tagihan/${pratinjau.id}?bayar=1`)} />}
      </SheetContent>
    </Sheet>
  </div>;
}

function Pratinjau({ t, onBayar }: { t: Tagihan; onBayar: () => void }) {
  const tp = useT().uang.pratinjau;
  const telat = terbuka(t) && t.terlambatHari > 0;
  return <>
    <SheetHeader className="border-b pr-14">
      <div className="flex items-center gap-3">
        <InisialAvatar nama={t.waliNama} ukuran="lg" />
        <div className="grid min-w-0 gap-0.5">
          <SheetTitle className="truncate text-lg">{t.muridNama}</SheetTitle>
          <SheetDescription className="truncate">{tp.wali(t.waliNama)}</SheetDescription>
        </div>
      </div>
    </SheetHeader>
    <div className="grid content-start gap-4 overflow-y-auto px-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <span className="font-semibold">{t.deskripsi}</span>
          <span className="text-xs text-muted-foreground tabular">{t.nomor}</span>
        </div>
        <Status s={t.status} />
      </div>
      <dl className="divide-y rounded-xl border px-4 text-sm">
        <div className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground">{tp.jatuhTempo}</dt>
          <dd className={cn('tabular', telat && 'font-medium text-destructive')}>{tgl(t.jatuhTempo)}{telat && `, ${tp.terlambat(t.terlambatHari)}`}</dd></div>
        {t.diskon > 0 && <div className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground">{tp.diskon}</dt><dd className="tabular text-success">-{rupiah(t.diskon)}</dd></div>}
        <div className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground">{tp.totalTagihan}</dt><dd className="font-medium tabular">{rupiah(t.netto)}</dd></div>
        <div className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground">{tp.sudahDibayar}</dt><dd className="tabular">{rupiah(t.dibayar)}</dd></div>
      </dl>
      <div className={cn('flex items-baseline justify-between gap-3 rounded-xl p-4', t.status === 'lunas' ? 'bg-success-soft text-success' : t.status === 'batal' ? 'bg-muted text-muted-foreground' : telat ? 'bg-danger-soft text-destructive' : 'bg-secondary')}>
        <span className="text-sm font-medium">{t.status === 'lunas' ? tp.lunas : t.status === 'batal' ? tp.dibatalkan : tp.sisa}</span>
        <span className={cn('text-2xl font-semibold tracking-tight tabular', t.status === 'batal' && 'line-through')}>{rupiah(t.sisa)}</span>
      </div>
    </div>
    <SheetFooter className="border-t sm:flex-row-reverse">
      {terbuka(t) && <Tombol varian="utama" besar className="sm:flex-1" onClick={onBayar}><HandCoins />{tp.catatPembayaran}</Tombol>}
      <Tombol besar ke={`/uang/tagihan/${t.id}`} className="sm:flex-1">{tp.bukaDetail}</Tombol>
    </SheetFooter>
  </>;
}

function UangMasuk({ sp, ubah }: { sp: URLSearchParams; ubah: (p: Record<string, string | null>) => void }) {
  const kamus = useT();
  const tu = kamus.uang;
  const tm = tu.masuk;
  const nav = useNavigate();
  const awal = bulanIni() + '-01';
  const dari = sp.get('dari') ?? awal;
  const sampai = sp.get('sampai') ?? hariIni();
  const hasil = useData<Masuk[]>(`/api/pembayaran${qs({ dari, sampai })}`);
  const sah = (m: Masuk) => !m.dibatalkanPada;

  const kolom = useMemo<ColumnDef<Masuk>[]>(() => [
    { accessorKey: 'tanggal', header: ({ column }) => <KepalaUrut column={column} judul={tm.tanggal} />, cell: ({ row }) => <span className="tabular">{tgl(row.original.tanggal)}</span> },
    {
      accessorKey: 'waliNama', header: ({ column }) => <KepalaUrut column={column} judul={tm.waliMurid} />,
      cell: ({ row: { original: m } }) => <span className="flex items-center gap-3"><InisialAvatar nama={m.waliNama} ukuran="sm" />
        <span className="grid min-w-0"><span className="truncate font-medium">{m.waliNama}</span><span className="truncate text-xs text-muted-foreground">{m.muridNama}</span></span></span>,
    },
    { id: 'deskripsi', accessorKey: 'deskripsi', meta: { judul: tm.untuk }, enableSorting: false, header: tm.untuk, cell: ({ row: { original: m } }) => <span className="block max-w-52 truncate text-muted-foreground" title={m.deskripsi}>{m.deskripsi}</span> },
    { id: 'metode', accessorKey: 'metode', meta: { judul: tm.caraBayar }, header: ({ column }) => <KepalaUrut column={column} judul={tm.caraBayar} />, cell: ({ row }) => namaMetode(kamus, row.original.metode, row.original.kanal) },
    { id: 'tagihan', accessorKey: 'tagihanNomor', meta: { judul: tm.kolomTagihan }, header: ({ column }) => <KepalaUrut column={column} judul={tm.kolomTagihan} />,
      cell: ({ row: { original: m } }) => <Link to={`/uang/tagihan/${m.tagihanId}`} onClick={e => e.stopPropagation()} className="rounded-sm tabular text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{m.tagihanNomor}</Link> },
    {
      id: 'kuitansi', accessorKey: 'nomor', meta: { judul: tm.kuitansi }, header: ({ column }) => <KepalaUrut column={column} judul={tm.kuitansi} />,
      cell: ({ row: { original: m } }) => <span className="flex items-center gap-1.5">
        <Link to={`/uang/kuitansi/${m.id}`} onClick={e => e.stopPropagation()} className="rounded-sm tabular text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{m.nomor}</Link>
        {m.adaBukti && <Paperclip className="size-3.5 text-muted-foreground" aria-label={tm.adaBukti} />}
        {!sah(m) && <Status s="batal" />}
      </span>,
    },
    {
      accessorKey: 'jumlah', header: ({ column }) => <KepalaUrut column={column} judul={tm.jumlah} kanan />,
      cell: ({ row: { original: m } }) => <span className={cn('block text-right font-semibold tabular', !sah(m) && 'font-normal text-muted-foreground line-through')}>{rupiah(m.jumlah)}</span>,
    },
  ], [tu]);
  const ms = tm.saring;
  const saringMasuk = useMemo<SaringTabel<Masuk>[]>(() => [
    { id: 'metode', judul: ms.metode, nilai: m => m.metode, label: v => tu.metode[v] ?? tu.metode.lain! },
    { id: 'status', judul: ms.status, nilai: m => (sah(m) ? 'tercatat' : 'dibatalkan'), opsi: [{ nilai: 'tercatat', label: ms.tercatat }, { nilai: 'dibatalkan', label: ms.dibatalkan }] },
    { id: 'bukti', judul: ms.bukti, nilai: m => (m.adaBukti ? 'ada' : 'tidak'), opsi: [{ nilai: 'ada', label: ms.ada }, { nilai: 'tidak', label: ms.tidak }] },
    { id: 'murid', judul: ms.murid, nilai: m => m.muridNama },
    { id: 'nominal', judul: ms.nominal, jenis: 'rentang', nilai: m => m.jumlah },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [tu]);

  return <div className="grid gap-3 md:gap-4">
    <div className="flex flex-wrap items-center gap-2">
      <PilihRentang dari={dari} sampai={sampai} onChange={(a, b) => ubah({ dari: a === awal ? null : a, sampai: b === hariIni() ? null : b })} />
    </div>
    {hasil.data === null && hasil.memuat ? <KerangkaTabel baris={6} /> : <Data hasil={hasil} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={HandCoins} judul={tm.kosongJudul} ket={tm.kosongKet} aksi={<Tombol varian="utama" ke="/uang">{tm.lihatTagihan}</Tombol>} />}>
      {d => {
        const total = d.filter(sah).reduce((s, m) => s + m.jumlah, 0);
        return <div className="grid gap-3">
          <p className="flex items-baseline justify-between gap-3 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm">
            <span className="text-muted-foreground tabular">{tm.ringkas(d.filter(sah).length)}</span>
            <span className="text-base font-semibold tabular">{rupiah(total)}</span>
          </p>
          {d.length >= 2000 && <p role="status" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{tm.batas}</p>}
          <TabelData data={d} kolom={kolom} idBaris={m => m.id} urutAwal={[{ id: 'tanggal', desc: true }]}
            saring={saringMasuk} simpanKe="uang-masuk" sembunyiAwal={['tagihan']}
            kaki={b => <span className="tabular text-muted-foreground">{tm.kaki(b.filter(sah).length, rupiah(b.filter(sah).reduce((x, m) => x + m.jumlah, 0)))}</span>}
            cari={{ placeholder: tm.cari, kolom: ['waliNama', 'muridNama', 'nomor', 'tagihanNomor'] }}
            onBaris={m => nav(`/uang/kuitansi/${m.id}`)}
            ekspor={{
              nama: `uang-masuk-${dari}-${sampai}`, kolom: [
                { judul: tm.csv.tanggal, nilai: m => m.tanggal }, { judul: tm.csv.kuitansi, nilai: m => m.nomor }, { judul: tm.csv.tagihan, nilai: m => m.tagihanNomor },
                { judul: tm.csv.wali, nilai: m => m.waliNama }, { judul: tm.csv.murid, nilai: m => m.muridNama }, { judul: tm.csv.untuk, nilai: m => m.deskripsi },
                { judul: tm.csv.caraBayar, nilai: m => namaMetode(kamus, m.metode, m.kanal) }, { judul: tm.csv.jumlah, nilai: m => m.jumlah },
                { judul: tm.csv.status, nilai: m => (sah(m) ? tm.csv.tercatat : tm.csv.dibatalkan) },
              ],
            }}
            kartu={m => <Link to={`/uang/kuitansi/${m.id}`} className="flex min-h-11 items-center gap-3 rounded-xl border bg-card p-3.5 shadow-xs transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
              <InisialAvatar nama={m.waliNama} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate font-semibold">{m.waliNama}</span>
                <span className="line-clamp-2 text-sm text-muted-foreground">{m.muridNama}, {m.deskripsi}</span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular">{tgl(m.tanggal)}</span><span>{namaMetode(kamus, m.metode, m.kanal)}</span>{!sah(m) && <Status s="batal" />}
                </span>
              </span>
              <span className={cn('shrink-0 text-base font-semibold tabular', !sah(m) && 'font-normal text-muted-foreground line-through')}>{rupiah(m.jumlah)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>} />
        </div>;
      }}
    </Data>}
  </div>;
}

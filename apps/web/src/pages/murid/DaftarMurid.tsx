import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronRight, Download, FileSpreadsheet, LayoutList, Search, SearchX, Table2, UserPlus, Users } from 'lucide-react';
import { hariIni, tampilNomor, tgl } from '../../api';
import { BarSisa, Data, InisialAvatar, Kosong, Layar, Status, Tombol, NADA, namaStatus, useData } from '../../ui';
import { cn } from '@/lib/utils';
import { useT, type Kamus } from '@/i18n';
import { Badge } from '@/components/ui/badge';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { KerangkaTabel } from '@/components/pola/Ringan';
import { KepalaUrut, TabelData, pilihKolom, unduhCsv, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { keadaanMurid, namaJenjang, muridHabis, paketBerjalan, paketHampirHabis, paketUtamaMurid, ringkasPaket, type BarisMurid } from './bersama';
import { IsiDetailMurid } from './DetailMurid';

const SARING = ['semua', 'hampir', 'habis', 'nonaktif'] as const;

function useLebar() {
  const q = '(min-width: 64rem)';
  const [lebar, setLebar] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setLebar(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return lebar;
}

const sisaPertemuan = paketUtamaMurid;

const kolomEkspor = (t: Kamus) => {
  const c = t.murid.daftar.csv;
  return [
    { judul: c.nama, nilai: (m: BarisMurid) => m.nama },
    { judul: c.jenjang, nilai: (m: BarisMurid) => (m.jenjang ? namaJenjang(m.jenjang) : '') },
    { judul: c.sekolah, nilai: (m: BarisMurid) => m.sekolah ?? '' },
    { judul: c.wali, nilai: (m: BarisMurid) => m.waliNama },
    { judul: c.nomorWa, nilai: (m: BarisMurid) => tampilNomor(m.waliMsisdn) },
    { judul: c.paket, nilai: (m: BarisMurid) => (m.aktif ? ringkasPaket(m).teks : t.murid.daftar.nonaktif) },
    { judul: c.sisa, nilai: (m: BarisMurid) => sisaPertemuan(m)?.sisa ?? '' },
    { judul: c.kedaluwarsa, nilai: (m: BarisMurid) => sisaPertemuan(m)?.kedaluwarsaEfektif ?? '' },
    { judul: c.kelas, nilai: (m: BarisMurid) => (m.kelas ?? []).join('; ') },
    { judul: c.status, nilai: (m: BarisMurid) => namaKeadaan(t, keadaanMurid(m)) },
  ];
};

const namaKeadaan = (t: Kamus, k: string) => k === 'hampir' ? t.murid.ringkas.hampirHabis : namaStatus(k);
/** Days from today to the main package's effective expiry; null without one. */
const hariSampai = (m: BarisMurid) => {
  const k = sisaPertemuan(m)?.kedaluwarsaEfektif;
  if (!k) return null;
  return Math.round((Date.parse(`${k}T00:00:00Z`) - Date.parse(`${hariIni()}T00:00:00Z`)) / 86_400_000);
};
const jenisPaket = (m: BarisMurid) => {
  const jalan = m.paket.filter(p => ['aktif', 'dibekukan', 'belum_mulai', 'habis'].includes(p.status));
  return [...new Set(jalan.map(p => p.tipe))];
};

const saringTabel = (t: Kamus): Saring<BarisMurid>[] => {
  const f = t.murid.daftar.filter;
  return [
    { id: 'keadaan', judul: f.keadaan, nilai: m => keadaanMurid(m), label: v => namaKeadaan(t, v) },
    { id: 'jenjang', judul: f.jenjang, nilai: m => m.jenjang, label: v => namaJenjang(v) },
    { id: 'sekolah', judul: f.sekolah, nilai: m => m.sekolah },
    { id: 'kelas', judul: f.kelas, nilai: m => m.kelas ?? [] },
    { id: 'jenisPaket', judul: f.jenisPaket, nilai: m => jenisPaket(m), opsi: [{ nilai: 'paket', label: f.paketPertemuan }, { nilai: 'spp', label: f.spp }] },
    { id: 'perpanjang', judul: f.perpanjang, nilai: m => (m.paket.some(p => p.perpanjangDimintaPada) ? 'ya' : 'tidak'), opsi: [{ nilai: 'ya', label: f.ya }, { nilai: 'tidak', label: f.tidak }] },
    { id: 'sisa', judul: f.sisa, jenis: 'rentang', nilai: m => sisaPertemuan(m)?.sisa ?? null },
    { id: 'hari', judul: f.hari, jenis: 'rentang', nilai: hariSampai, satuan: f.hariSatuan },
  ];
};

const kolomTabel = (t: Kamus): ColumnDef<BarisMurid, any>[] => [
  pilihKolom<BarisMurid>(),
  {
    id: 'nama', accessorFn: m => m.nama, enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.murid} />,
    cell: ({ row: { original: m } }) => <div className="flex min-w-0 items-center gap-3">
      <InisialAvatar nama={m.nama} ukuran="sm" />
      <div className="grid min-w-0"><span className="truncate text-sm font-semibold">{m.nama}</span><span className="truncate text-xs text-muted-foreground">{m.jenjang ? namaJenjang(m.jenjang) : t.murid.jenjang.belumDiisi}</span></div>
    </div>,
  },
  {
    id: 'jenjang', accessorFn: m => m.jenjang ?? '', meta: { judul: t.murid.daftar.kolom.jenjang }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.jenjang} />,
    cell: ({ row: { original: m } }) => <span className="text-sm">{m.jenjang ? namaJenjang(m.jenjang) : '-'}</span>,
  },
  {
    id: 'sekolah', accessorFn: m => m.sekolah ?? '', meta: { judul: t.murid.daftar.kolom.sekolah }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.sekolah} />,
    cell: ({ row: { original: m } }) => <span className="line-clamp-2 text-sm">{m.sekolah || '-'}</span>,
  },
  {
    id: 'kelas', accessorFn: m => (m.kelas ?? []).join(', '), meta: { judul: t.murid.daftar.kolom.kelas }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.kelas} />,
    cell: ({ row: { original: m } }) => (m.kelas ?? []).length ? <div className="flex max-w-56 flex-wrap gap-1">{m.kelas!.map(k => <Badge key={k} variant="secondary" className="font-normal">{k}</Badge>)}</div> : <span className="text-sm text-muted-foreground">-</span>,
  },
  {
    id: 'wali', accessorFn: m => m.waliNama, meta: { judul: t.murid.daftar.kolom.wali }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.wali} />,
    cell: ({ row: { original: m } }) => <div className="grid min-w-0"><span className="truncate text-sm">{m.waliNama}</span><span className="tabular text-xs text-muted-foreground">{tampilNomor(m.waliMsisdn)}</span></div>,
  },
  {
    id: 'namaPaket', accessorFn: m => sisaPertemuan(m)?.nama ?? paketBerjalan(m)[0]?.nama ?? '', meta: { judul: t.murid.daftar.kolom.namaPaket }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.namaPaket} />,
    cell: ({ row: { original: m } }) => <span className="line-clamp-2 text-sm">{sisaPertemuan(m)?.nama ?? paketBerjalan(m)[0]?.nama ?? '-'}</span>,
  },
  {
    id: 'paket', accessorFn: m => (m.aktif ? sisaPertemuan(m)?.sisa ?? 999 : 1000), meta: { judul: t.murid.daftar.kolom.paket }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.paket} />,
    cell: ({ row: { original: m } }) => <KeadaanPaket m={m} rata="kiri" />,
  },
  {
    id: 'kedaluwarsa', accessorFn: m => sisaPertemuan(m)?.kedaluwarsaEfektif ?? '9999', meta: { judul: t.murid.daftar.kolom.kedaluwarsa }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.kedaluwarsa} />,
    cell: ({ row: { original: m } }) => {
      const h = hariSampai(m);
      return h === null ? <span className="text-sm text-muted-foreground">-</span> : <div className="grid">
        <span className="text-sm tabular">{tgl(sisaPertemuan(m)!.kedaluwarsaEfektif)}</span>
        <span className={cn('text-xs tabular', h < 0 ? 'text-destructive' : h <= 7 ? 'text-warning' : 'text-muted-foreground')}>{t.murid.daftar.sisaHari(h)}</span>
      </div>;
    },
  },
  {
    id: 'status', accessorFn: m => keadaanMurid(m), meta: { judul: t.murid.daftar.kolom.status }, header: ({ column }) => <KepalaUrut column={column} judul={t.murid.daftar.kolom.status} />,
    cell: ({ row: { original: m } }) => {
      const k = keadaanMurid(m);
      return k === 'hampir' ? <Badge variant="outline" className={cn('font-medium', NADA.warn)}>{t.murid.ringkas.hampirHabis}</Badge> : <Status s={k} />;
    },
  },
];

/** Package state on the right side of the row. */
function KeadaanPaket({ m, rata = 'kanan' }: { m: BarisMurid; rata?: 'kiri' | 'kanan' }) {
  const t = useT();
  if (!m.aktif) return <Status s="dilepas" />;
  if (m.paket.some(p => p.perpanjangDimintaPada)) return <Badge variant="outline" className={cn('font-medium', NADA.warn)}>{t.murid.ringkas.waliMintaPerpanjang}</Badge>;
  const pertemuan = paketUtamaMurid(m);
  if (pertemuan) {
    const sisa = pertemuan.sisa ?? 0;
    const total = pertemuan.totalPertemuan ?? 0;
    return <div className={cn('grid w-20 gap-1.5 sm:w-24', rata === 'kanan' ? 'justify-items-end' : 'justify-items-start')}>
      <span className={cn('text-xs font-medium tabular', sisa <= 0 ? 'text-destructive' : sisa <= 2 ? 'text-warning' : 'text-muted-foreground')}>{t.murid.ringkas.sisaKecil(sisa, total)}</span>
      <BarSisa sisa={sisa} total={total} className="h-1.5 w-full [&>span]:h-1.5" />
    </div>;
  }
  if (paketBerjalan(m).some(p => p.tipe === 'spp')) return <Badge variant="outline" className={cn('font-medium', NADA.info)}>{t.murid.ringkas.sppLencana}</Badge>;
  if (muridHabis(m)) return <Status s="habis" />;
  if (m.paket.some(p => p.status === 'kedaluwarsa')) return <Status s="kedaluwarsa" />;
  return <span className="text-xs text-muted-foreground">{t.murid.ringkas.belumAdaPaket}</span>;
}

/** Summary line under the table, for the filtered students. */
function Ringkasan({ baris }: { baris: BarisMurid[] }) {
  const d = useT().murid.daftar;
  const hampir = baris.filter(m => keadaanMurid(m) === 'hampir').length;
  const habis = baris.filter(m => m.aktif && muridHabis(m)).length;
  const sisa = baris.reduce((s, m) => s + (m.aktif ? sisaPertemuan(m)?.sisa ?? 0 : 0), 0);
  return <span className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground tabular">
    <span><strong className="font-semibold text-foreground">{baris.length}</strong> {d.ringkasMurid}</span>
    <span><strong className="font-semibold text-warning">{hampir}</strong> {d.ringkasHampir}</span>
    <span><strong className="font-semibold text-destructive">{habis}</strong> {d.ringkasHabis}</span>
    <span><strong className="font-semibold text-foreground">{sisa}</strong> {d.ringkasSisa}</span>
  </span>;
}

export default function DaftarMurid() {
  const t = useT();
  const d = t.murid.daftar;
  const KOLOM_EKSPOR = kolomEkspor(t);
  const KOLOM_TABEL = kolomTabel(t);
  const SARING_TABEL = saringTabel(t);
  const hasil = useData<BarisMurid[]>('/api/murid');
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const lebar = useLebar();
  const cari = params.get('q') ?? '';
  const saring = params.get('f') ?? 'semua';
  const pilih = params.get('pilih');
  // Wide screens open in the table; the list with a side panel is one click away.
  const tabel = lebar && params.get('v') !== 'daftar';
  const ubah = (k: string, v: string) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const jumlah = hasil.data?.filter(m => m.aktif).length;
  const tindakan = <>
    <Tombol ke="/murid/impor"><FileSpreadsheet className="size-4" />{d.impor}</Tombol>
    <Tombol ke="/murid/baru" varian="utama"><UserPlus className="size-4" />{d.tambah}</Tombol>
  </>;

  const kosongAwal = <Kosong ikon={Users} judul={d.kosongJudul} ket={d.kosongKet}
    aksi={<><Tombol ke="/murid/baru" varian="utama"><UserPlus className="size-4" />{d.tambah}</Tombol><Tombol ke="/murid/impor"><FileSpreadsheet className="size-4" />{d.impor}</Tombol></>} />;

  if (hasil.data === null && hasil.memuat) return <Layar judul={t.murid.judul} aksi={tindakan}><KerangkaTabel baris={8} /></Layar>;

  return <Layar judul={t.murid.judul} ket={jumlah !== undefined ? d.aktifN(jumlah) : undefined} aksi={tindakan}>
    <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={kosongAwal}>{semua => {
      const kata = cari.trim().toLowerCase();
      const cocokKata = (m: BarisMurid) => !kata || m.nama.toLowerCase().includes(kata) || m.waliNama.toLowerCase().includes(kata) || (m.sekolah ?? '').toLowerCase().includes(kata);
      const cocokSaring = (m: BarisMurid, s: string) => {
        if (s === 'nonaktif') return !m.aktif;
        if (!m.aktif) return false;
        if (s === 'hampir') return paketHampirHabis(m);
        if (s === 'habis') return muridHabis(m);
        return true;
      };
      const hitung = (s: string) => semua.filter(m => cocokKata(m) && cocokSaring(m, s)).length;
      const tampil = semua.filter(m => cocokKata(m) && cocokSaring(m, saring));
      const terpilih = lebar && !tabel ? tampil.find(m => m.id === pilih) ?? null : null;

      const kontrol = <>
        <div className="flex items-center gap-2">
          {/* One search for both views (kept in the URL), so switching views never hides an active search. */}
          <InputGroup className={cn('h-11 flex-1 bg-card md:h-9', tabel && 'max-w-sm')}>
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupInput type="search" placeholder={d.cari} aria-label={d.cari} value={cari} onChange={e => ubah('q', e.target.value)} />
          </InputGroup>
          {tabel && <div className="flex-1" />}
          {lebar && <ToggleGroup type="single" variant="outline" spacing={0} aria-label={d.tampilan} value={tabel ? 'tabel' : 'daftar'}
            onValueChange={v => { if (v) ubah('v', v === 'daftar' ? 'daftar' : ''); }} className="shrink-0 bg-card">
            <ToggleGroupItem value="daftar" aria-label={d.tampilanDaftar} className="gap-1.5 px-3"><LayoutList className="size-4" />{d.daftar}</ToggleGroupItem>
            <ToggleGroupItem value="tabel" aria-label={d.tampilanTabel} className="gap-1.5 px-3"><Table2 className="size-4" />{d.tabel}</ToggleGroupItem>
          </ToggleGroup>}
        </div>
        <Tabs value={saring} onValueChange={v => ubah('f', v === 'semua' ? '' : v)} className="min-w-0">
          <div className="relative">
          <div className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0">
            <TabsList aria-label={d.saringLabel} className="w-max justify-start group-data-horizontal/tabs:h-11 md:group-data-horizontal/tabs:h-9">
              {SARING.map(s => <TabsTrigger key={s} value={s} className="flex-none gap-2 px-3">
                {d.saring[s]}<Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-xs tabular">{hitung(s)}</Badge>
              </TabsTrigger>)}
            </TabsList>
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 -right-4 w-10 bg-linear-to-r from-transparent to-background md:hidden" />
          </div>
        </Tabs>
      </>;

      const kosongCocok = <Kosong ikon={SearchX} judul={d.kosongCocokJudul} ket={d.kosongCocokKet} aksi={<Tombol kecil className="h-11 md:h-7" onClick={() => setParams({}, { replace: true })}>{d.tampilkanSemua}</Tombol>} />;

      if (tabel) return <div className="grid min-w-0 gap-3">
        {kontrol}
        {tampil.length === 0 ? kosongCocok : <TabelData<BarisMurid> data={tampil} kolom={KOLOM_TABEL} idBaris={m => m.id} ukuranHalaman={25} ukuranPilihan={[25, 50, 100, 200]}
          saring={SARING_TABEL} simpanKe="murid" sembunyiAwal={['jenjang', 'namaPaket']}
          kaki={b => <Ringkasan baris={b} />}
          onBaris={m => nav(`/murid/${m.id}`)}
          aksiMassal={(dipilih, bersihkan) => <Tombol kecil onClick={() => { unduhCsv(d.berkasTerpilih, KOLOM_EKSPOR, dipilih); bersihkan(); }}><Download className="size-4" />{d.eksporTerpilih}</Tombol>}
          ekspor={{ nama: d.berkas, kolom: KOLOM_EKSPOR }} />}
      </div>;

      return <div className="grid items-start gap-5 lg:grid-cols-[26rem_minmax(0,1fr)] lg:gap-6">
        <div className="grid min-w-0 gap-3 lg:sticky lg:top-20">
          {kontrol}
          {tampil.length === 0
            ? kosongCocok
            : <ul className="overflow-hidden rounded-xl border bg-card shadow-xs lg:max-h-[calc(100svh-15rem)] lg:overflow-y-auto">{tampil.map(m => {
              const ke = lebar ? `/murid?${new URLSearchParams({ ...(cari && { q: cari }), ...(saring !== 'semua' && { f: saring }), pilih: m.id })}` : `/murid/${m.id}`;
              const aktif = terpilih?.id === m.id;
              return <li key={m.id} className="border-b last:border-b-0">
                <Link to={ke} replace={lebar} aria-current={aktif ? 'page' : undefined}
                  className={cn('flex min-h-16 items-center gap-3 px-3 py-3 transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-4', aktif && 'bg-accent')}>
                  <InisialAvatar nama={m.nama} />
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-sm font-semibold">{m.nama}</span>
                    <span className="truncate text-xs text-muted-foreground">{m.waliNama}{m.jenjang ? `, ${namaJenjang(m.jenjang)}` : ''}</span>
                    <span className="tabular truncate text-xs text-muted-foreground lg:hidden">{tampilNomor(m.waliMsisdn)}</span>
                  </div>
                  <KeadaanPaket m={m} />
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>;
            })}</ul>}
        </div>
        {lebar && <div className="min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto lg:pr-1">
          {terpilih ? <IsiDetailMurid key={terpilih.id} id={terpilih.id} />
            : <div className="grid min-h-[24rem]"><Kosong ikon={Users} judul={d.pilihJudul} ket={d.pilihKet} /></div>}
        </div>}
      </div>;
    }}</Data>
  </Layar>;
}

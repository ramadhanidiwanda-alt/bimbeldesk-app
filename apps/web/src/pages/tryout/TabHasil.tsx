/* Results tab: ranking, per-question analysis, share with parents. Scores come from the server (computed from answers). */
import { useMemo } from 'react';
import { BarChart3, Send, Trophy, Users } from 'lucide-react';
import { post, tgl, tglJam } from '../../api';
import { Bagian, Data, Galat, InisialAvatar, Konfirmasi, Kosong, Statistik, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { KepalaUrut, TabelData, type ColumnDef } from '@/components/pola/TabelData';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { huruf, type Analisis, type BarisPeringkat, type Hasil, type TryoutDetail } from './bersama';
import { TeksSoal, gambarStaf } from '@/components/soal/TeksSoal';
import { TombolKartuHasil, type IsiKartuHasil } from '@/components/hasil/KartuHasil';

type Tingkat = 'mudah' | 'sedang' | 'sulit';
const tingkat = (p: number): Tingkat => (p >= 70 ? 'mudah' : p >= 40 ? 'sedang' : 'sulit');
const NADA_TINGKAT: Record<Tingkat, string> = { mudah: 'bg-success', sedang: 'bg-warning', sulit: 'bg-destructive' };
const median = (xs: number[]) => { if (!xs.length) return 0; const a = [...xs].sort((x, y) => x - y), m = Math.floor(a.length / 2); return a.length % 2 ? a[m]! : Math.round((a[m - 1]! + a[m]!) / 2); };
const rata = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
const namaBerkas = (judul: string) => judul.replace(/[^\w-]+/g, '-').toLowerCase();

function BatangBenar({ p }: { p: number }) {
  const h = useT().tryout.hasil;
  return <span className="flex min-w-32 items-center gap-2">
    <span className="h-2 flex-1 rounded-full bg-muted" role="img" aria-label={h.persenBenar(p)}>
      <span className={cn('block h-full rounded-full', NADA_TINGKAT[tingkat(p)])} style={{ width: `${p}%` }} />
    </span>
    <span className="w-10 shrink-0 text-right text-sm font-medium tabular">{p}%</span>
  </span>;
}

/** Answers per option as small bars; the key is green. */
function Distribusi({ a }: { a: Analisis }) {
  const h = useT().tryout.hasil;
  const maks = Math.max(1, ...a.pilihan, a.kosong);
  return <ul className="flex flex-wrap gap-1.5" aria-label={h.kunci(huruf(a.kunci))}>
    {a.opsi.map((_, i) => <li key={i} className={cn('relative overflow-hidden rounded-md border px-2 py-0.5 text-xs tabular', i === a.kunci ? 'border-success/40 text-success font-semibold' : 'text-muted-foreground')}>
      <span aria-hidden className={cn('absolute inset-y-0 left-0', i === a.kunci ? 'bg-success-soft' : 'bg-muted')} style={{ width: `${Math.round(((a.pilihan[i] ?? 0) / maks) * 100)}%` }} />
      <span className="relative">{h.pilihanJumlah(huruf(i), a.pilihan[i] ?? 0)}</span>
    </li>)}
    {a.kosong > 0 && <li className="rounded-md border border-dashed px-2 py-0.5 text-xs text-muted-foreground tabular">{h.kosongPilih(a.kosong)}</li>}
  </ul>;
}

function KartuAnalisis({ a }: { a: Analisis }) {
  return <div className="grid gap-2 rounded-xl border bg-card px-4 py-3 shadow-xs">
    <div className="flex items-start gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-primary tabular">{a.nomor}</span>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <TeksSoal teks={a.teks} gambarUrl={gambarStaf} className="line-clamp-3 text-sm [&_img]:max-h-24" />
        <BatangBenar p={a.persenBenar} />
      </div>
    </div>
    <div className="ml-10"><Distribusi a={a} /></div>
  </div>;
}

export function TabHasil({ d, muatDetail }: { d: TryoutDetail; muatDetail: () => Promise<void> }) {
  const t = useT();
  const h = t.tryout.hasil;
  const x = t.tryout.tabel;
  const { pengelola, saya } = useSaya();
  const { tampil } = useToast();
  const data = useData<Hasil>(`/api/tryout/${d.id}/hasil`);
  const bagikan = useAksi();
  const banyakBagian = d.bagian.length > 1;

  // Result card for one student, in the institution's parent language (it is meant for families).
  const jumlahSoal = data.data?.jumlahSoal ?? null, jumlahPeserta = data.data?.peringkat.length ?? 0;
  const kartuHasil = (b: BarisPeringkat, ikonSaja: boolean) => {
    const isi: IsiKartuHasil = { nama: b.nama, judul: d.judul, lembaga: saya.nama, nilai: b.nilai, benar: b.benar, jumlahSoal, peringkat: b.peringkat, jumlahPeserta, tanggal: b.selesaiPada };
    return <TombolKartuHasil isi={isi} bahasa={saya.bahasaWali ?? 'id'} kecil varian="hantu" ikonSaja={ikonSaja} />;
  };

  const kolomPeringkat = useMemo<ColumnDef<BarisPeringkat>[]>(() => [
    { accessorKey: 'peringkat', enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={h.peringkat} />,
      cell: ({ row: { original: b } }) => <span className={cn('grid size-7 place-items-center rounded-full text-sm font-semibold tabular', b.peringkat <= 3 ? 'bg-warning-soft text-warning' : 'text-muted-foreground')}>{b.peringkat}</span> },
    { accessorKey: 'nama', enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={h.nama} />,
      cell: ({ row: { original: b } }) => <span className="flex items-center gap-2.5"><InisialAvatar nama={b.nama} ukuran="sm" /><span className="font-medium">{b.nama}</span></span> },
    { accessorKey: 'nilai', meta: { judul: h.nilai, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.nilai} kanan />,
      cell: ({ row: { original: b } }) => <span className="text-base font-semibold">{b.nilai}</span> },
    { accessorKey: 'skor', meta: { judul: h.skor, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.skor} kanan /> },
    { accessorKey: 'benar', meta: { judul: h.benar, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.benar} kanan />, cell: ({ row: { original: b } }) => <span className="text-success">{b.benar}</span> },
    { accessorKey: 'salah', meta: { judul: h.salah, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.salah} kanan />, cell: ({ row: { original: b } }) => <span className="text-destructive">{b.salah}</span> },
    { accessorKey: 'kosong', meta: { judul: h.kosongJawab, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.kosongJawab} kanan /> },
    { accessorKey: 'durasiDetik', meta: { judul: h.durasi, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={h.durasi} kanan />,
      cell: ({ row: { original: b } }) => <span className="text-muted-foreground">{t.tryout.durasi(b.durasiDetik)}</span> },
    { accessorKey: 'selesaiPada', meta: { judul: x.selesaiPada }, header: ({ column }) => <KepalaUrut column={column} judul={x.selesaiPada} />,
      cell: ({ row: { original: b } }) => <span className="whitespace-nowrap text-muted-foreground">{tglJam(b.selesaiPada)}</span> },
    { id: 'kartu', enableSorting: false, enableHiding: false, header: () => <span className="sr-only">{t.kartuHasil.tombol}</span>, cell: ({ row: { original: b } }) => kartuHasil(b, true) },
  ], [t, jumlahSoal, jumlahPeserta, saya, d.judul]);

  const kolomAnalisis = useMemo<ColumnDef<Analisis>[]>(() => [
    { accessorKey: 'nomor', enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={x.nomor} />,
      cell: ({ row: { original: a } }) => <span className="grid size-7 place-items-center rounded-full bg-secondary text-xs font-semibold text-primary tabular">{a.nomor}</span> },
    { accessorKey: 'teks', enableSorting: false, enableHiding: false, header: () => x.teksSoal,
      cell: ({ row: { original: a } }) => <TeksSoal teks={a.teks} gambarUrl={gambarStaf} className="line-clamp-2 max-w-md min-w-48 text-sm whitespace-normal [&_img]:max-h-16" /> },
    { accessorKey: 'bagian', meta: { judul: x.bagian }, header: ({ column }) => <KepalaUrut column={column} judul={x.bagian} /> },
    { id: 'topik', accessorFn: a => a.topik ?? '', meta: { judul: x.topik }, header: ({ column }) => <KepalaUrut column={column} judul={x.topik} />,
      cell: ({ row: { original: a } }) => a.topik ?? <span className="text-muted-foreground">-</span> },
    { accessorKey: 'persenBenar', meta: { judul: x.persen }, header: ({ column }) => <KepalaUrut column={column} judul={x.persen} />, cell: ({ row: { original: a } }) => <BatangBenar p={a.persenBenar} /> },
    { accessorKey: 'jumlahJawab', meta: { judul: x.jawab, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.jawab} kanan /> },
    { accessorKey: 'kosong', meta: { judul: x.kosong, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.kosong} kanan /> },
    { id: 'distribusi', enableSorting: false, meta: { judul: x.distribusi }, header: () => x.distribusi, cell: ({ row: { original: a } }) => <Distribusi a={a} /> },
  ], [t]);

  const tombolBagikan = d.hasilDibagikanPada
    ? <p className="text-sm text-muted-foreground">{h.dibagikan(tgl(d.hasilDibagikanPada))}</p>
    : !pengelola ? <p className="text-sm text-muted-foreground">{h.hanyaPengelola}</p>
    : d.status !== 'ditutup' ? <p className="text-sm text-muted-foreground">{h.bagikanSetelahTutup}</p>
    : <Konfirmasi pesan={h.bagikanTanya} yaLabel={h.bagikan} onYa={async () => {
        const r = await bagikan.jalankan(() => post(`/api/tryout/${d.id}/bagikan-hasil`));
        if (r !== undefined) { tampil(h.bagikanToast); await muatDetail(); }
      }}>{minta => <Tombol varian="utama" onClick={minta}><Send className="size-4" />{h.bagikan}</Tombol>}</Konfirmasi>;

  return <Data hasil={data} kosong={r => r.peringkat.length === 0}
    kosongTampil={<Kosong ikon={Trophy} judul={h.kosong} ket={h.kosongKet} />}>
    {r => {
      const nilai = r.peringkat.map(b => b.nilai);
      return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="grid grid-cols-3 gap-2 md:gap-3">
          <Statistik ikon={BarChart3} label={h.rataRata} nilai={rata(nilai)} />
          <Statistik ikon={Trophy} label={h.tertinggi} nilai={Math.max(...nilai)} nada="ok" />
          <Statistik ikon={Users} label={h.selesai} nilai={`${r.peringkat.length}/${r.peringkat.length + r.belumSelesai.length}`} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">{tombolBagikan}</div>
        <Galat teks={bagikan.galat} />
        {r.belumSelesai.length > 0 && <p className="text-sm text-muted-foreground">{h.belumSelesai(r.belumSelesai.length)}</p>}

        <Bagian judul={h.peringkat}>
          <TabelData data={r.peringkat} kolom={kolomPeringkat} idBaris={b => b.pesertaId} simpanKe={`tryout-peringkat:${d.id}`}
            urutAwal={[{ id: 'peringkat', desc: false }]} sembunyiAwal={['selesaiPada']}
            cari={{ placeholder: x.cariSiswa, kolom: ['nama'] }}
            saring={[
              { id: 'nilai', judul: h.nilai, jenis: 'rentang', nilai: b => b.nilai },
              { id: 'skor', judul: h.skor, jenis: 'rentang', nilai: b => b.skor },
              { id: 'salah', judul: h.salah, jenis: 'rentang', nilai: b => b.salah },
              { id: 'kosong', judul: h.kosongJawab, jenis: 'rentang', nilai: b => b.kosong },
            ]}
            kaki={b => { const v = b.map(y => y.nilai); return x.kakiHasil(b.length, rata(v), median(v), v.length ? Math.max(...v) : 0, v.length ? Math.min(...v) : 0); }}
            ekspor={{ nama: h.berkas(namaBerkas(d.judul)), kolom: [
              { judul: h.peringkat, nilai: b => b.peringkat }, { judul: h.nama, nilai: b => b.nama }, { judul: h.nilai, nilai: b => b.nilai }, { judul: h.skor, nilai: b => b.skor },
              { judul: h.benar, nilai: b => b.benar }, { judul: h.salah, nilai: b => b.salah }, { judul: h.kosongJawab, nilai: b => b.kosong },
              { judul: h.durasi, nilai: b => t.tryout.durasi(b.durasiDetik) }, { judul: x.selesaiPada, nilai: b => tglJam(b.selesaiPada) },
            ] }}
            kartu={b => <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-xs">
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular', b.peringkat <= 3 ? 'bg-warning-soft text-warning' : 'bg-muted text-muted-foreground')}>{b.peringkat}</span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-sm font-medium">{b.nama}</span>
                <span className="text-xs text-muted-foreground tabular">{`${h.benar} ${b.benar}, ${h.salah} ${b.salah}, ${h.kosongJawab} ${b.kosong}, ${t.tryout.durasi(b.durasiDetik)}`}</span>
              </div>
              <span className="text-lg font-semibold tabular">{b.nilai}</span>
              {kartuHasil(b, true)}
            </div>} />
        </Bagian>

        <Bagian judul={h.analisis} ket={h.analisisKet}>
          <TabelData data={r.analisis} kolom={kolomAnalisis} idBaris={a => a.soalId} simpanKe={`tryout-analisis:${d.id}`}
            urutAwal={[{ id: 'persenBenar', desc: false }]} sembunyiAwal={[...(banyakBagian ? [] : ['bagian']), 'jumlahJawab']}
            cari={{ placeholder: x.cariSoal, kolom: ['teks', 'topik'] }}
            saring={[
              { id: 'tingkat', judul: x.tingkat, nilai: a => tingkat(a.persenBenar), opsi: (['sulit', 'sedang', 'mudah'] as const).map(k => ({ nilai: k, label: x[k] })) },
              ...(banyakBagian ? [{ id: 'bagian', judul: x.bagian, nilai: (a: Analisis) => a.bagian }] : []),
              { id: 'topik', judul: x.topik, nilai: a => a.topik },
              { id: 'persen', judul: x.persen, jenis: 'rentang', satuan: '%', nilai: a => a.persenBenar },
            ]}
            kaki={a => x.kakiAnalisis(a.length, rata(a.map(y => y.persenBenar)))}
            ekspor={{ nama: x.berkasAnalisis(namaBerkas(d.judul)), kolom: [
              { judul: x.nomor, nilai: a => a.nomor }, { judul: x.bagian, nilai: a => a.bagian }, { judul: x.topik, nilai: a => a.topik ?? '' },
              { judul: x.teksSoal, nilai: a => a.teks }, { judul: x.kunci, nilai: a => huruf(a.kunci) }, { judul: x.persen, nilai: a => a.persenBenar },
              ...['A', 'B', 'C', 'D', 'E'].map((l, i) => ({ judul: l, nilai: (a: Analisis) => a.pilihan[i] ?? '' })), { judul: x.kosong, nilai: a => a.kosong },
            ] }}
            kartu={a => <KartuAnalisis a={a} />} />
        </Bagian>
      </div>;
    }}
  </Data>;
}

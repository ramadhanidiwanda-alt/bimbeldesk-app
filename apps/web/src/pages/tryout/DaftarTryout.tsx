/* Tryout list and the "new tryout" dialog. */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronRight, ClipboardCheck, Library, Plus, Presentation } from 'lucide-react';
import { post, tgl } from '../../api';
import { Data, Galat, Isian, Kosong, Layar, Tombol, useAksi, useData, useToast } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { KepalaUrut, TabelData, type ColumnDef } from '@/components/pola/TabelData';
import { useT } from '@/i18n';
import { StatusTryoutBadge, type TryoutRingkas } from './bersama';
import { bagianKeApi, bagianSah, EditorBagian, PilihPeserta, type BagianForm } from './FormTryout';

function DialogBaru({ buka, setBuka }: { buka: boolean; setBuka: (b: boolean) => void }) {
  const t = useT();
  const f = t.tryout.form;
  const nav = useNavigate();
  const { tampil } = useToast();
  const simpan = useAksi();
  const [judul, setJudul] = useState('');
  const [mapel, setMapel] = useState('');
  const [bagian, setBagian] = useState<BagianForm[]>([{ judul: f.bagianBawaan(1), durasiMenit: '60' }]);
  const [kelasIds, setKelasIds] = useState<string[]>([]);
  const [muridIds, setMuridIds] = useState<string[]>([]);
  const [cek, setCek] = useState(false);

  const kirim = async () => {
    setCek(true);
    if (!judul.trim() || !bagianSah(bagian)) return;
    const r = await simpan.jalankan(() => post<{ id: string }>('/api/tryout', {
      judul: judul.trim(), mapel: mapel.trim() || undefined, bagian: bagianKeApi(bagian), jadwalIds: kelasIds, muridIds,
    }));
    if (r) { tampil(f.dibuatToast); setBuka(false); nav(`/tryout/${r.id}`); }
  };

  return <DialogResponsif buka={buka} setBuka={setBuka} judul={f.judulBaru} ket={f.ketBaru} lebar="lg"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={simpan.sibuk} onClick={() => void kirim()}>{f.simpan}</Tombol>
    </>}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Isian label={f.judul} placeholder={f.judulContoh} value={judul} maxLength={120} autoFocus onChange={e => setJudul(e.target.value)} galat={cek && !judul.trim() ? f.galatJudul : null} />
      <Isian label={f.mapel} placeholder={f.mapelContoh} value={mapel} maxLength={80} onChange={e => setMapel(e.target.value)} />
    </div>
    <EditorBagian nilai={bagian} onUbah={setBagian} tampilGalat={cek} />
    <PilihPeserta kelasIds={kelasIds} muridIds={muridIds} onUbah={(k, m) => { setKelasIds(k); setMuridIds(m); }} />
    <Galat teks={simpan.galat} />
  </DialogResponsif>;
}

function Kartu({ r }: { r: TryoutRingkas }) {
  const t = useT();
  const d = t.tryout.daftar;
  const kapan = r.status === 'ditutup' && r.ditutupPada ? d.ditutup(tgl(r.ditutupPada)) : r.status === 'dibuka' && r.dibukaPada ? d.dibuka(tgl(r.dibukaPada)) : d.dibuat(tgl(r.dibuatPada));
  return <Link to={`/tryout/${r.id}`} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-xs transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
    <span className="grid min-w-0 flex-1 gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <span className="truncate font-medium">{r.judul}</span>
        <StatusTryoutBadge s={r.status} />
      </span>
      <span className="text-sm text-muted-foreground">{[r.mapel, t.tryout.jumlahSoal(r.jumlahSoal), d.pesertaSelesai(r.selesai, r.jumlahPeserta)].filter(Boolean).join(', ')}</span>
      <span className="text-xs text-muted-foreground">{kapan}</span>
    </span>
    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
  </Link>;
}

/** Finished out of participants, as a number and a thin bar. */
function Kemajuan({ selesai, total }: { selesai: number; total: number }) {
  const p = total ? Math.round((selesai / total) * 100) : 0;
  return <span className="inline-flex items-center justify-end gap-2">
    <span className="tabular">{selesai}/{total}</span>
    <span aria-hidden className="h-1.5 w-12 rounded-full bg-muted"><span className="block h-full rounded-full bg-success" style={{ width: `${p}%` }} /></span>
  </span>;
}

export default function DaftarTryout() {
  const t = useT();
  const d = t.tryout.daftar;
  const x = t.tryout.tabel;
  const nav = useNavigate();
  const hasil = useData<TryoutRingkas[]>('/api/tryout');
  const [buka, setBuka] = useState(false);
  const tombolBaru = <Tombol varian="utama" onClick={() => setBuka(true)}><Plus className="size-4" />{d.buat}</Tombol>;
  const tanggal = (v: string | null) => v ? <span className="whitespace-nowrap text-muted-foreground">{tgl(v)}</span> : <span className="text-muted-foreground">-</span>;

  const kolom = useMemo<ColumnDef<TryoutRingkas>[]>(() => [
    { accessorKey: 'judul', enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={d.kolomJudul} />,
      cell: ({ row: { original: r } }) => <Link to={`/tryout/${r.id}`} className="font-medium hover:underline">{r.judul}</Link> },
    { id: 'mapel', accessorFn: r => r.mapel ?? '', meta: { judul: x.mapel }, header: ({ column }) => <KepalaUrut column={column} judul={x.mapel} />,
      cell: ({ row: { original: r } }) => r.mapel ?? <span className="text-muted-foreground">-</span> },
    { accessorKey: 'status', meta: { judul: x.status }, header: ({ column }) => <KepalaUrut column={column} judul={x.status} />, cell: ({ row: { original: r } }) => <StatusTryoutBadge s={r.status} /> },
    { accessorKey: 'jumlahSoal', meta: { judul: x.soal, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.soal} kanan /> },
    { accessorKey: 'jumlahPeserta', meta: { judul: x.peserta, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.peserta} kanan /> },
    { id: 'selesai', accessorFn: r => r.jumlahPeserta ? r.selesai / r.jumlahPeserta : 0, meta: { judul: x.kemajuan, kanan: true },
      header: ({ column }) => <KepalaUrut column={column} judul={x.kemajuan} kanan />, cell: ({ row: { original: r } }) => <Kemajuan selesai={r.selesai} total={r.jumlahPeserta} /> },
    { accessorKey: 'dibuatPada', meta: { judul: x.dibuat }, header: ({ column }) => <KepalaUrut column={column} judul={x.dibuat} />, cell: ({ row: { original: r } }) => tanggal(r.dibuatPada) },
    { id: 'dibukaPada', accessorFn: r => r.dibukaPada ?? '', meta: { judul: x.dibuka }, header: ({ column }) => <KepalaUrut column={column} judul={x.dibuka} />, cell: ({ row: { original: r } }) => tanggal(r.dibukaPada) },
    { id: 'ditutupPada', accessorFn: r => r.ditutupPada ?? '', meta: { judul: x.ditutup }, header: ({ column }) => <KepalaUrut column={column} judul={x.ditutup} />, cell: ({ row: { original: r } }) => tanggal(r.ditutupPada) },
    { id: 'hasilDibagikanPada', accessorFn: r => r.hasilDibagikanPada ?? '', meta: { judul: x.dibagikan }, header: ({ column }) => <KepalaUrut column={column} judul={x.dibagikan} />, cell: ({ row: { original: r } }) => tanggal(r.hasilDibagikanPada) },
    { id: 'buka', enableSorting: false, enableHiding: false, header: () => <span className="sr-only">{d.buka}</span>, cell: () => <ChevronRight aria-hidden className="size-4 text-muted-foreground" /> },
  ], [t]);

  return <Layar judul={d.judul} ket={d.ket} lebar="penuh"
    aksi={<><Tombol ke="/papan"><Presentation className="size-4" />{t.papan.daftar.judul}</Tombol><Tombol ke="/bank-soal"><Library className="size-4" />{d.bank}</Tombol>{tombolBaru}</>}>
    <Data hasil={hasil} kosong={r => r.length === 0}
      kosongTampil={<Kosong ikon={ClipboardCheck} judul={d.kosong} ket={d.kosongKet} aksi={tombolBaru} />}>
      {rows => <TabelData data={rows} kolom={kolom} simpanKe="tryout-daftar" idBaris={r => r.id}
        urutAwal={[{ id: 'dibuatPada', desc: true }]} sembunyiAwal={['dibukaPada', 'ditutupPada']}
        cari={{ placeholder: x.cariTryout, kolom: ['judul', 'mapel'] }}
        saring={[
          { id: 'status', judul: x.status, nilai: r => r.status, opsi: (['draf', 'dibuka', 'ditutup'] as const).map(s => ({ nilai: s, label: t.tryout.status[s] ?? s })) },
          { id: 'mapel', judul: x.mapel, nilai: r => r.mapel },
          { id: 'dibagikan', judul: x.dibagikan, nilai: r => r.hasilDibagikanPada ? 'ya' : 'tidak', opsi: [{ nilai: 'ya', label: x.sudah }, { nilai: 'tidak', label: x.belum }] },
          { id: 'jumlahSoal', judul: x.soal, jenis: 'rentang', nilai: r => r.jumlahSoal },
        ]}
        onBaris={r => nav(`/tryout/${r.id}`)} kartu={r => <Kartu r={r} />}
        kaki={b => x.kakiDaftar(b.length, b.filter(r => r.status === 'dibuka').length, b.filter(r => r.status === 'draf').length)}
        ekspor={{ nama: x.berkasDaftar, kolom: [
          { judul: d.kolomJudul, nilai: r => r.judul }, { judul: x.mapel, nilai: r => r.mapel ?? '' }, { judul: x.status, nilai: r => t.tryout.status[r.status] ?? r.status },
          { judul: x.soal, nilai: r => r.jumlahSoal }, { judul: x.peserta, nilai: r => r.jumlahPeserta }, { judul: x.kemajuan, nilai: r => r.selesai },
          { judul: x.dibuat, nilai: r => r.dibuatPada.slice(0, 10) }, { judul: x.dibuka, nilai: r => r.dibukaPada?.slice(0, 10) ?? '' },
          { judul: x.ditutup, nilai: r => r.ditutupPada?.slice(0, 10) ?? '' }, { judul: x.dibagikan, nilai: r => r.hasilDibagikanPada?.slice(0, 10) ?? '' },
        ] }} />}
    </Data>
    {buka && <DialogBaru buka={buka} setBuka={setBuka} />}
  </Layar>;
}

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowUpRight, ChevronRight, FilePlus2, FileText, Info, Send } from 'lucide-react';
import { bulanIni, bulanLalu, namaBulan, post, qs } from '../../api';
import { Data, Galat, InisialAvatar, Konfirmasi, Kosong, Layar, Status, Tombol, namaStatus, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { KerangkaDetail, KerangkaTabel } from '@/components/pola/Ringan';
import { PilihBulan } from '@/components/pola/Tanggal';
import { KepalaUrut, pilihKolom, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { useT } from '@/i18n';
import { LembarSamping, periodeSah } from './umum';
import { SumberAiLaporan, useStatusAi } from './KunciAi';

export interface Kehadiran { hadir: number; izin: number; sakit: number; alpa: number; total: number; }
interface Baris { id: string; muridId: string; muridNama: string; periode: string; status: 'draf' | 'disetujui'; sumberEvaluasi: string | null; kehadiran: Kehadiran | null; }

export function RingkasHadir({ k }: { k: Kehadiran | null }) {
  const x = useT().lainnya.laporan;
  if (!k) return <>{x.ringkasKosong}</>;
  return <>{x.ringkas(k.hadir, k.total, k.izin, k.sakit, k.alpa)}</>;
}

function StatusLaporan({ r }: { r: Baris }) {
  const x = useT().lainnya.laporan;
  return <span className="inline-flex flex-wrap items-center gap-1.5">
    <Status s={r.status} />
    {r.status === 'draf' && r.sumberEvaluasi === 'manual' && <Badge variant="secondary">{x.diubahManual}</Badge>}
  </span>;
}

export default function Halaman() {
  const t = useT();
  const x = t.lainnya.laporan;
  const { pengelola } = useSaya();
  const { tampil } = useToast();
  const [sp, setSp] = useSearchParams();
  const p = sp.get('periode');
  const periode = periodeSah(p) ? p : bulanLalu();
  const hasil = useData<Baris[]>(pengelola ? `/api/laporan${qs({ periode })}` : null);
  const [lihat, setLihat] = useState<Baris | null>(null);
  const ai = useStatusAi(pengelola);
  const buat = useAksi();
  const setuju = useAksi();
  // The last "Create drafts" run. It belongs to the month it was started for, whichever month is on screen now.
  const [jalan, setJalan] = useState<{ periode: string; sudah: number; sisa: number; ditahan: number } | null>(null);

  const draf = (hasil.data ?? []).filter(r => r.status === 'draf');

  const buatDraf = async () => {
    // The server writes for a limited time per request and says how many students remain.
    let jumlah = 0, lain = 0, ditahan = 0;
    setJalan({ periode, sudah: 0, sisa: 0, ditahan });
    const selesai = await buat.jalankan(async () => {
      for (let lanjut = {}; ;) {
        const r = await post<{ diproses: number; sisa: number; dikerjakanLain: number; ditahan: number; sejak: string; gagalBeruntun: number }>('/api/laporan-draf', { periode, ...lanjut });
        jumlah += r.diproses; lain += r.dikerjakanLain; ditahan += r.ditahan;
        setJalan({ periode, sudah: jumlah + ditahan, sisa: r.sisa, ditahan });
        if (!r.sisa) return true;
        lanjut = { sejak: r.sejak, gagalBeruntun: r.gagalBeruntun };
      }
    });
    if (selesai && (jumlah || !ditahan)) tampil(`${namaBulan(periode)}: ${!jumlah && lain ? x.drafLain : x.draftToast(jumlah)}`);
    // Reloads only while that month is still on screen (useData).
    await Promise.all([hasil.muat(), ai.muat()]);
  };
  const setujui = async (ids: string[], bersihkan: () => void) => {
    const r = await setuju.jalankan(() => post<{ disetujui: number }>('/api/laporan-setujui', { ids }));
    if (r) { tampil(x.setujuToast(r.disetujui)); bersihkan(); await hasil.muat(); }
  };
  const tombolBuat = (utama: boolean) => <Tombol varian={utama ? 'utama' : 'biasa'} sibuk={buat.sibuk} onClick={() => void buatDraf()}><FilePlus2 />{x.buatDraf}</Tombol>;

  const kolom = useMemo<ColumnDef<Baris>[]>(() => [
    pilihKolom<Baris>(),
    { accessorKey: 'muridNama', header: ({ column }) => <KepalaUrut column={column} judul={x.kolomMurid} />,
      cell: ({ row: { original: r } }) => <span className="flex items-center gap-2.5"><InisialAvatar nama={r.muridNama} ukuran="sm" /><span className="font-medium">{r.muridNama}</span></span> },
    { id: 'kehadiran', accessorFn: r => r.kehadiran ? (r.kehadiran.total ? r.kehadiran.hadir / r.kehadiran.total : 0) : -1, meta: { judul: x.kolomKehadiran }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomKehadiran} />,
      cell: ({ row: { original: r } }) => <span className="text-muted-foreground"><RingkasHadir k={r.kehadiran} /></span> },
    { id: 'sumber', accessorFn: r => r.sumberEvaluasi ?? '', meta: { judul: x.kolomEvaluasi }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomEvaluasi} />,
      cell: ({ row: { original: r } }) => <span className="text-muted-foreground">{r.sumberEvaluasi ? t.lainnya.detail.labelSumber[r.sumberEvaluasi] ?? r.sumberEvaluasi : '-'}</span> },
    { accessorKey: 'status', meta: { judul: x.kolomStatus }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomStatus} />, cell: ({ row: { original: r } }) => <StatusLaporan r={r} /> },
    { id: 'buka', enableSorting: false, header: () => <span className="sr-only">{x.buka}</span>, cell: () => <ChevronRight aria-hidden className="size-4 text-muted-foreground" /> },
  ], [t]);
  const saring = useMemo<Saring<Baris>[]>(() => [
    { id: 'status', judul: x.kolomStatus, nilai: r => r.status, label: namaStatus },
    { id: 'sumber', judul: x.kolomEvaluasi, nilai: r => r.sumberEvaluasi, label: v => t.lainnya.detail.labelSumber[v] ?? v },
    { id: 'hadir', judul: x.saringHadir, jenis: 'rentang', satuan: '%', nilai: r => r.kehadiran?.total ? Math.round(100 * r.kehadiran.hadir / r.kehadiran.total) : null },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t]);

  return <Layar judul={x.judul} ket={x.ket} kembali="/lainnya" kembaliTeks={x.kembali} lebar="penuh">
    {!pengelola ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} /> : <>
      <Alert>
        <Info />
        <AlertTitle>{x.opsionalJudul}</AlertTitle>
        <AlertDescription>{x.opsionalKet}</AlertDescription>
      </Alert>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PilihBulan value={periode} onChange={v => setSp({ periode: v }, { replace: true })} />
        {(hasil.data?.length ?? 0) > 0 && draf.length > 0 && tombolBuat(false)}
      </div>
      {periode === bulanIni() && <p className="text-sm text-muted-foreground">{x.bulanBerjalan}</p>}
      <SumberAiLaporan status={ai.data} />
      {jalan && buat.sibuk && jalan.sisa > 0 && <p role="status" className="text-sm font-medium">{x.drafBerjalan(namaBulan(jalan.periode), jalan.sudah, jalan.sisa)}</p>}
      {jalan?.periode === periode && !buat.sibuk && jalan.ditahan > 0 && <Alert role="status"><Info /><AlertDescription>{x.drafDitahan(jalan.ditahan)}</AlertDescription></Alert>}
      {jalan && buat.galat && <Galat teks={jalan.periode === periode ? buat.galat : `${namaBulan(jalan.periode)}: ${buat.galat}`} />}
      <Galat teks={setuju.galat} />
      {hasil.data === null && !hasil.galat ? <KerangkaTabel baris={5} /> : <Data hasil={hasil} kosong={d => d.length === 0}
        kosongTampil={<Kosong ikon={FileText} judul={x.kosongJudul(namaBulan(periode))} ket={x.kosongKet} aksi={tombolBuat(true)} />}>
        {d => <>
          <p className="text-sm text-muted-foreground">{x.ringkasanJumlah(draf.length, d.length - draf.length)}</p>
          <TabelData data={d} kolom={kolom} idBaris={r => r.id} bisaDipilih={r => r.status === 'draf'} onBaris={setLihat}
            cari={{ placeholder: x.cari, kolom: ['muridNama'] }} saring={saring} simpanKe="laporan" sembunyiAwal={['sumber']}
            kartu={r => <button type="button" onClick={() => setLihat(r)} className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 pr-12 text-left shadow-xs transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring">
              <InisialAvatar nama={r.muridNama} />
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="truncate text-sm font-semibold">{r.muridNama}</span>
                <span className="text-xs text-muted-foreground"><RingkasHadir k={r.kehadiran} /></span>
                <StatusLaporan r={r} />
              </span>
            </button>}
            aksiMassal={(dipilih, bersihkan) => <Konfirmasi sibuk={setuju.sibuk} pesan={x.setujuiTanya(dipilih.length)} yaLabel={x.setujuiYa} onYa={() => setujui(dipilih.map(r => r.id), bersihkan)}>
              {minta => <Tombol varian="utama" kecil onClick={minta}><Send />{x.setujuiTombol(dipilih.length)}</Tombol>}
            </Konfirmasi>} />
        </>}
      </Data>}
      {lihat && <Pratinjau r={lihat} tutup={() => setLihat(null)} />}
    </>}
  </Layar>;
}

interface RingkasDetail { evaluasi: string; data: { nilai: { rataRata: number | null; awal: number | null; akhir: number | null }; perluDilatih: string[] }; }

function Pratinjau({ r, tutup }: { r: Baris; tutup: () => void }) {
  const x = useT().lainnya.laporan;
  const hasil = useData<RingkasDetail>(`/api/laporan/${r.id}`);
  const d = hasil.data;
  return <LembarSamping buka setBuka={b => { if (!b) tutup(); }} judul={r.muridNama} ket={namaBulan(r.periode)} lebar="lg"
    kaki={<Tombol varian="utama" ke={`/laporan/${r.id}`}><ArrowUpRight />{x.bukaLengkap}</Tombol>}>
    <div className="flex flex-wrap items-center gap-2"><StatusLaporan r={r} /></div>
    <div className="rounded-xl border p-3 text-sm"><p className="mb-1 font-medium">{x.kehadiran}</p><p className="text-muted-foreground"><RingkasHadir k={r.kehadiran} /></p></div>
    {d === null ? (hasil.galat ? <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} /> : <KerangkaDetail />) : <>
      <div className="rounded-xl border p-3 text-sm">
        <p className="mb-1 font-medium">{x.nilaiLatihan}</p>
        <p className="text-muted-foreground">{d.data.nilai.awal === null || d.data.nilai.akhir === null ? x.belumNilai
          : x.nilaiDari(d.data.nilai.awal, d.data.nilai.akhir, d.data.nilai.rataRata)}</p>
        {d.data.perluDilatih.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{d.data.perluDilatih.map(m => <Badge key={m} variant="outline" className="border-warning/20 bg-warning-soft text-warning">{m}</Badge>)}</div>}
      </div>
      <div className="grid gap-1.5"><p className="text-sm font-medium">{x.evaluasiWali}</p><p className="whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-3 text-sm leading-relaxed">{d.evaluasi}</p></div>
    </>}
  </LembarSamping>;
}

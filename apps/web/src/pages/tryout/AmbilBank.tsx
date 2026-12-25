/* Pick questions from the question bank into a tryout section. Also exports the shared bank table pieces. */
import { useEffect, useMemo, useState } from 'react';
import { post, tgl } from '../../api';
import { Galat, Memuat, Tombol, useAksi, useData } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { KepalaUrut, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { TabelData } from '@/components/pola/TabelData';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useT, type Kamus } from '@/i18n';
import { huruf, type SoalBank } from './bersama';
import { TeksSoal, gambarStaf } from '@/components/soal/TeksSoal';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PilihSiap, type SoalSiap } from './BankSiap';

export function MetaSoal({ s }: { s: SoalBank }) {
  const t = useT();
  const b = t.tryout.bank;
  return <div className="flex flex-wrap gap-1.5">
    <Badge variant="secondary">{s.mapel || b.tanpaMapel}</Badge>
    {s.topik && <Badge variant="outline">{s.topik}</Badge>}
    {s.jenjang && <Badge variant="outline">{s.jenjang}</Badge>}
    <Badge variant="outline" className="text-muted-foreground">{b.sumber[s.sumber] ?? s.sumber}</Badge>
  </div>;
}

/** Filters shared by the bank page and the pick dialog. */
export const saringBank = (t: Kamus): Saring<SoalBank>[] => {
  const x = t.tryout.tabel;
  return [
    { id: 'mapel', judul: x.mapel, nilai: s => s.mapel },
    { id: 'topik', judul: x.topik, nilai: s => s.topik },
    { id: 'jenjang', judul: x.jenjang, nilai: s => s.jenjang },
    { id: 'sumber', judul: x.sumber, nilai: s => s.sumber, opsi: ['manual', 'excel', 'ai', 'siap'].map(k => ({ nilai: k, label: t.tryout.bank.sumber[k] ?? k })) },
  ];
};

/** Data columns shared by the bank page and the pick dialog (without selection and actions). */
export const kolomBank = (t: Kamus): ColumnDef<SoalBank>[] => {
  const x = t.tryout.tabel;
  const teks = (v: string | null) => v ?? <span className="text-muted-foreground">-</span>;
  return [
    { accessorKey: 'teks', enableHiding: false, header: () => x.teksSoal,
      cell: ({ row: { original: s } }) => <span className="grid max-w-lg min-w-56 gap-1 whitespace-normal">
        <TeksSoal teks={s.teks} gambarUrl={gambarStaf} className="line-clamp-2 text-sm [&_img]:max-h-16" />
        <span className="text-xs text-muted-foreground">{t.tryout.soal.kunci(huruf(s.kunci))}: <TeksSoal inline teks={s.opsi[s.kunci] ?? ''} gambarUrl={gambarStaf} className="[&_img]:max-h-10" /></span>
      </span> },
    { id: 'mapel', accessorFn: s => s.mapel ?? '', meta: { judul: x.mapel }, header: ({ column }) => <KepalaUrut column={column} judul={x.mapel} />, cell: ({ row: { original: s } }) => teks(s.mapel) },
    { id: 'topik', accessorFn: s => s.topik ?? '', meta: { judul: x.topik }, header: ({ column }) => <KepalaUrut column={column} judul={x.topik} />, cell: ({ row: { original: s } }) => teks(s.topik) },
    { id: 'jenjang', accessorFn: s => s.jenjang ?? '', meta: { judul: x.jenjang }, header: ({ column }) => <KepalaUrut column={column} judul={x.jenjang} />, cell: ({ row: { original: s } }) => teks(s.jenjang) },
    { accessorKey: 'sumber', meta: { judul: x.sumber }, header: ({ column }) => <KepalaUrut column={column} judul={x.sumber} />,
      cell: ({ row: { original: s } }) => <Badge variant="outline" className="text-muted-foreground">{t.tryout.bank.sumber[s.sumber] ?? s.sumber}</Badge> },
    { id: 'opsi', accessorFn: s => s.opsi.length, meta: { judul: x.kunci, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.kunci} kanan />,
      cell: ({ row: { original: s } }) => <span className="font-semibold">{huruf(s.kunci)}<span className="font-normal text-muted-foreground">/{huruf(s.opsi.length - 1)}</span></span> },
    { accessorKey: 'dibuatPada', meta: { judul: x.dibuat }, header: ({ column }) => <KepalaUrut column={column} judul={x.dibuat} />,
      cell: ({ row: { original: s } }) => <span className="whitespace-nowrap text-muted-foreground">{tgl(s.dibuatPada)}</span> },
  ];
};

export function AmbilBank({ buka, setBuka, tryoutId, bagianId, onSelesai }: {
  buka: boolean; setBuka: (b: boolean) => void; tryoutId: string; bagianId: string; onSelesai: (jumlah: number) => void;
}) {
  const t = useT();
  const b = t.tryout.bank;
  const x = t.tryout.tabel;
  const data = useData<SoalBank[]>(buka ? '/api/bank-soal' : null);
  const [pilih, setPilih] = useState<string[]>([]);
  // Second tab: the ready-made bank (starter questions), with its own selection.
  const [tab, setTab] = useState<'saya' | 'siap'>('saya');
  const siap = useData<SoalSiap[]>(buka && tab === 'siap' ? '/api/bank-siap' : null);
  const [pilihSiap, setPilihSiap] = useState<string[]>([]);
  const simpan = useAksi();
  useEffect(() => { if (buka) { setPilih([]); setPilihSiap([]); setTab('saya'); } }, [buka]);
  const balik = (id: string) => setPilih(p => (p.includes(id) ? p.filter(y => y !== id) : [...p, id]));

  // Selection lives here (not in the table) because the confirm button is in the dialog footer.
  const kolom = useMemo<ColumnDef<SoalBank>[]>(() => [
    { id: '_ambil', enableSorting: false, enableHiding: false, size: 36,
      header: ({ table }) => {
        const ids = table.getFilteredRowModel().rows.map(r => r.original.id);
        const semua = ids.length > 0 && ids.every(id => pilih.includes(id)), sebagian = !semua && ids.some(id => pilih.includes(id));
        return <Checkbox aria-label={x.pilihSemua} checked={semua || (sebagian && 'indeterminate')}
          onCheckedChange={v => setPilih(p => v ? [...new Set([...p, ...ids])] : p.filter(id => !ids.includes(id)))} />;
      },
      cell: ({ row: { original: s, index } }) => <Checkbox aria-label={b.pilihSoal(index + 1)} checked={pilih.includes(s.id)} onCheckedChange={() => balik(s.id)} /> },
    ...kolomBank(t),
  ], [t, pilih]);

  const jumlah = tab === 'siap' ? pilihSiap.length : pilih.length;
  const kirim = async () => {
    const r = await simpan.jalankan(() => tab === 'siap'
      ? post<{ ditambah: number }>(`/api/tryout/${tryoutId}/ambil-siap`, { bagianId, kode: pilihSiap })
      : post<{ ditambah: number }>(`/api/tryout/${tryoutId}/ambil-bank`, { bagianId, soalIds: pilih }));
    if (r) { onSelesai(r.ditambah); setBuka(false); }
  };

  return <DialogResponsif buka={buka} setBuka={setBuka} judul={b.pilihJudul} ket={tab === 'siap' ? t.bankSiap.ketTryout : b.pilihKet} lebar="xl"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={simpan.sibuk} disabled={jumlah === 0} onClick={() => void kirim()}>{b.tambahkan(jumlah)}</Tombol>
    </>}>
    <Tabs value={tab} onValueChange={v => setTab(v as 'saya' | 'siap')}>
      <TabsList><TabsTrigger value="saya">{t.bankSiap.tabSaya}</TabsTrigger><TabsTrigger value="siap">{t.bankSiap.tabSiap}</TabsTrigger></TabsList>
    </Tabs>
    {jumlah > 0 && <p className="text-sm font-medium tabular">{b.dipilih(jumlah)}</p>}
    {tab === 'siap' ? <>
      <Galat teks={siap.galat ?? simpan.galat} />
      {siap.data === null ? (siap.galat ? null : <Memuat jumlah={2} />) : <PilihSiap data={siap.data} pilih={pilihSiap} setPilih={setPilihSiap} simpanKe="tryout-ambil-siap" />}
    </> : <>
    <Galat teks={data.galat ?? simpan.galat} />
    {(data.data?.length ?? 0) >= 2000 && <p role="status" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{x.batasBank(2000)}</p>}
    {data.data === null ? <Memuat jumlah={2} /> : <TabelData data={data.data} kolom={kolom} idBaris={s => s.id} simpanKe="tryout-ambil-bank"
      urutAwal={[{ id: 'dibuatPada', desc: true }]} sembunyiAwal={['jenjang', 'sumber', 'opsi', 'dibuatPada']} ukuranHalaman={10}
      cari={{ placeholder: b.cari, kolom: ['teks', 'mapel', 'topik'] }} saring={saringBank(t)}
      onBaris={s => balik(s.id)}
      kosong={<p className="py-6 text-center text-sm text-muted-foreground">{b.kosongKet}</p>}
      kartu={s => { const on = pilih.includes(s.id); return <label className={cn('flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent/40', on && 'border-primary/50 bg-secondary/60')}>
        <Checkbox checked={on} onCheckedChange={() => balik(s.id)} aria-label={b.pilihSoal(data.data!.indexOf(s) + 1)} className="mt-0.5" />
        <span className="grid min-w-0 flex-1 gap-1.5">
          <TeksSoal inline teks={s.teks} gambarUrl={gambarStaf} className="line-clamp-3 text-sm [&_img]:max-h-24" />
          <span className="text-xs text-muted-foreground">{t.tryout.soal.kunci(huruf(s.kunci))}: <TeksSoal inline teks={s.opsi[s.kunci] ?? ''} gambarUrl={gambarStaf} className="[&_img]:max-h-12" /></span>
          <MetaSoal s={s} />
        </span>
      </label>; }} />}
    </>}
  </DialogResponsif>;
}

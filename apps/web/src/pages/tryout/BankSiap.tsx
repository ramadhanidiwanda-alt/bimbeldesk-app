/* Ready-made question bank: browse starter questions by level and subject, copy them into the bank or a tryout. */
import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { post } from '../../api';
import { Galat, Memuat, Tombol, useAksi, useData } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { KepalaUrut, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useT, type Kamus } from '@/i18n';
import { huruf } from './bersama';
import { TeksSoal, gambarStaf } from '@/components/soal/TeksSoal';

export interface SoalSiap { kode: string; jenjang: string; mapel: string; topik: string; teks: string; opsi: string[]; kunci: number; pembahasan: string; disalin: boolean; }

const saringSiap = (t: Kamus): Saring<SoalSiap>[] => {
  const s = t.bankSiap;
  return [
    { id: 'jenjang', judul: s.jenjang, nilai: q => q.jenjang },
    { id: 'mapel', judul: s.mapel, nilai: q => q.mapel },
    { id: 'topik', judul: s.topik, nilai: q => q.topik },
  ];
};

function MetaSiap({ q }: { q: SoalSiap }) {
  const s = useT().bankSiap;
  return <span className="flex flex-wrap gap-1.5">
    <Badge variant="secondary">{q.jenjang}</Badge>
    <Badge variant="outline">{q.mapel}</Badge>
    <Badge variant="outline">{q.topik}</Badge>
    {q.disalin && <Badge variant="outline" className="border-success/30 bg-success-soft text-success"><Check />{s.diBank}</Badge>}
  </span>;
}

/** Table (PC) or cards (phone) of starter questions with a selection held by the parent. */
export function PilihSiap({ data, pilih, setPilih, simpanKe }: { data: SoalSiap[]; pilih: string[]; setPilih: (f: (p: string[]) => string[]) => void; simpanKe: string }) {
  const t = useT();
  const s = t.bankSiap;
  const balik = (kode: string) => setPilih(p => (p.includes(kode) ? p.filter(y => y !== kode) : [...p, kode]));
  const kolom = useMemo<ColumnDef<SoalSiap>[]>(() => [
    { id: '_pilih', enableSorting: false, enableHiding: false, size: 36,
      header: ({ table }) => {
        const ids = table.getFilteredRowModel().rows.map(r => r.original.kode);
        const semua = ids.length > 0 && ids.every(id => pilih.includes(id)), sebagian = !semua && ids.some(id => pilih.includes(id));
        return <Checkbox aria-label={s.pilihSemua} checked={semua || (sebagian && 'indeterminate')}
          onCheckedChange={v => setPilih(p => v ? [...new Set([...p, ...ids])] : p.filter(id => !ids.includes(id)))} />;
      },
      cell: ({ row: { original: q, index } }) => <Checkbox aria-label={s.pilihSoal(index + 1)} checked={pilih.includes(q.kode)} onCheckedChange={() => balik(q.kode)} /> },
    { accessorKey: 'teks', enableHiding: false, header: () => t.tryout.tabel.teksSoal,
      cell: ({ row: { original: q } }) => <span className="grid max-w-xl min-w-56 gap-1 whitespace-normal">
        <TeksSoal teks={q.teks} gambarUrl={gambarStaf} className="line-clamp-3 text-sm" />
        <span className="text-xs text-muted-foreground">{s.kunci(huruf(q.kunci))}: <TeksSoal inline teks={q.opsi[q.kunci] ?? ''} gambarUrl={gambarStaf} /></span>
      </span> },
    { accessorKey: 'jenjang', meta: { judul: s.jenjang }, header: ({ column }) => <KepalaUrut column={column} judul={s.jenjang} /> },
    { accessorKey: 'mapel', meta: { judul: s.mapel }, header: ({ column }) => <KepalaUrut column={column} judul={s.mapel} /> },
    { accessorKey: 'topik', meta: { judul: s.topik }, header: ({ column }) => <KepalaUrut column={column} judul={s.topik} /> },
    { id: 'disalin', accessorFn: q => (q.disalin ? 1 : 0), meta: { judul: s.diBank }, header: ({ column }) => <KepalaUrut column={column} judul={s.diBank} />,
      cell: ({ row: { original: q } }) => q.disalin ? <Badge variant="outline" className="border-success/30 bg-success-soft text-success"><Check />{s.diBank}</Badge> : null },
  ], [t, pilih]);

  return <TabelData data={data} kolom={kolom} idBaris={q => q.kode} simpanKe={simpanKe} ukuranHalaman={10}
    cari={{ placeholder: s.cari, kolom: ['teks', 'mapel', 'topik', 'jenjang'] }} saring={saringSiap(t)}
    onBaris={q => balik(q.kode)} kaki={r => s.jumlah(r.length)}
    kosong={<p className="py-6 text-center text-sm text-muted-foreground">{s.kosongCari}</p>}
    kartu={q => { const on = pilih.includes(q.kode); return <label className={cn('flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent/40', on && 'border-primary/50 bg-secondary/60')}>
      <Checkbox checked={on} onCheckedChange={() => balik(q.kode)} aria-label={s.pilihSoal(data.indexOf(q) + 1)} className="mt-0.5" />
      <span className="grid min-w-0 flex-1 gap-1.5">
        <TeksSoal inline teks={q.teks} gambarUrl={gambarStaf} className="line-clamp-4 text-sm" />
        <span className="text-xs text-muted-foreground">{s.kunci(huruf(q.kunci))}: <TeksSoal inline teks={q.opsi[q.kunci] ?? ''} gambarUrl={gambarStaf} /></span>
        <MetaSiap q={q} />
      </span>
    </label>; }} />;
}

/** Bank page: copy picked starter questions into the institution's own bank. */
export function DialogBankSiap({ buka, setBuka, onSelesai }: { buka: boolean; setBuka: (b: boolean) => void; onSelesai: (baru: number, ada: number) => void }) {
  const t = useT();
  const s = t.bankSiap;
  const data = useData<SoalSiap[]>(buka ? '/api/bank-siap' : null);
  const [pilih, setPilih] = useState<string[]>([]);
  const salin = useAksi();
  useEffect(() => { if (buka) setPilih([]); }, [buka]);
  const kirim = async () => {
    const r = await salin.jalankan(() => post<{ disalin: number; sudahAda: number }>('/api/bank-siap/salin', { kode: pilih }));
    if (r) { onSelesai(r.disalin, r.sudahAda); setBuka(false); }
  };
  return <DialogResponsif buka={buka} setBuka={setBuka} judul={s.judul} ket={s.ket} lebar="xl"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={salin.sibuk} disabled={pilih.length === 0} onClick={() => void kirim()}>{s.salin(pilih.length)}</Tombol>
    </>}>
    {pilih.length > 0 && <p className="text-sm font-medium tabular">{s.dipilih(pilih.length)}</p>}
    <Galat teks={data.galat ?? salin.galat} onCobaLagi={data.galat ? () => void data.muat() : undefined} />
    {data.data === null ? (data.galat ? null : <Memuat jumlah={2} />) : <PilihSiap data={data.data} pilih={pilih} setPilih={setPilih} simpanKe="bank-siap" />}
  </DialogResponsif>;
}

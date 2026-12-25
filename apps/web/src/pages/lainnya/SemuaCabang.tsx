// All branches (owner only): this month's figures per branch and the total. Each row is computed
// on the server by the same functions as that branch's own Home and Finance pages.
import { useMemo, useState } from 'react';
import { Banknote, Clock, HandCoins, Users } from 'lucide-react';
import { namaBulan, rupiah } from '../../api';
import { Data, Galat, Kosong, Layar, Statistik, useData, useSaya } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { KepalaUrut, TabelData, type ColumnDef } from '@/components/pola/TabelData';
import { useT } from '@/i18n';
import { pindahCabang } from './Cabang';

interface Baris {
  id: string; nama: string; kota: string | null; periode: string; muridAktif: number; uangMasuk: number; ditagih: number;
  piutang: number; terlambat: number; honor: number; sisaSetelahHonor: number;
}
interface Ringkasan { cabang: Baris[]; total: Omit<Baris, 'id' | 'nama' | 'kota' | 'periode'> }

const kanan = (n: number, tebal?: boolean) => <span className={`block text-right tabular ${tebal ? 'font-medium' : ''}`}>{rupiah(n)}</span>;

export default function SemuaCabang() {
  const x = useT().lainnya.cabang;
  const { saya } = useSaya();
  const hasil = useData<Ringkasan>(saya.peran === 'owner' ? '/api/cabang/ringkasan' : null);
  const [galat, setGalat] = useState<string | null>(null);
  const buka = (b: Baris) => {
    if (b.id === saya.id) return;
    pindahCabang(b.id).catch(() => setGalat(x.pindahGagal));
  };

  const kolom = useMemo<ColumnDef<Baris>[]>(() => [
    { accessorKey: 'nama', header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.cabang} />,
      cell: ({ row: { original: b } }) => <span className="grid gap-0.5">
        <span className="flex items-center gap-2 font-medium">{b.nama}{b.id === saya.id && <Badge variant="secondary">{x.sedangDibuka}</Badge>}</span>
        {b.kota && <span className="text-xs text-muted-foreground">{b.kota}</span>}
      </span> },
    { accessorKey: 'muridAktif', meta: { judul: x.kolom.murid }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.murid} kanan />,
      cell: ({ row: { original: b } }) => <span className="block text-right tabular">{b.muridAktif}</span> },
    { accessorKey: 'uangMasuk', meta: { judul: x.kolom.uangMasuk }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.uangMasuk} kanan />, cell: ({ row: { original: b } }) => kanan(b.uangMasuk, true) },
    { accessorKey: 'ditagih', meta: { judul: x.kolom.ditagih }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.ditagih} kanan />, cell: ({ row: { original: b } }) => kanan(b.ditagih) },
    { accessorKey: 'piutang', meta: { judul: x.kolom.piutang }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.piutang} kanan />,
      cell: ({ row: { original: b } }) => <span className="grid justify-items-end tabular"><span>{rupiah(b.piutang)}</span>
        {b.terlambat > 0 && <span className="text-xs text-warning">{x.terlambat(rupiah(b.terlambat))}</span>}</span> },
    { accessorKey: 'honor', meta: { judul: x.kolom.honor }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.honor} kanan />, cell: ({ row: { original: b } }) => kanan(b.honor) },
    { accessorKey: 'sisaSetelahHonor', meta: { judul: x.kolom.sisa }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolom.sisa} kanan />, cell: ({ row: { original: b } }) => kanan(b.sisaSetelahHonor, true) },
  ], [x, saya.id]);

  if (saya.peran !== 'owner') return <Layar judul={x.judul}><Kosong judul={x.hanyaOwner} /></Layar>;

  return <Layar judul={x.judul} ket={x.ket}>
    <Data hasil={hasil}>{d => {
      const bulan = d.cabang[0] ? namaBulan(d.cabang[0].periode) : '';
      return <div className="grid gap-5 md:gap-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Statistik ikon={Users} label={x.stat.murid} nilai={d.total.muridAktif} ket={x.stat.cabang(d.cabang.length)} />
          <Statistik ikon={Banknote} nada="ok" label={x.stat.uangMasuk} nilai={rupiah(d.total.uangMasuk)} ket={bulan} />
          <Statistik ikon={Clock} nada={d.total.terlambat > 0 ? 'warn' : ''} label={x.stat.piutang} nilai={rupiah(d.total.piutang)}
            ket={d.total.terlambat > 0 ? x.terlambat(rupiah(d.total.terlambat)) : x.stat.tidakAdaTerlambat} />
          <Statistik ikon={HandCoins} label={x.stat.sisa} nilai={rupiah(d.total.sisaSetelahHonor)} ket={x.stat.sisaKet} />
        </div>
        <Galat teks={galat} />
        <TabelData data={d.cabang} kolom={kolom} idBaris={b => b.id} simpanKe="cabang" onBaris={buka}
          kaki={() => <span className="flex flex-wrap justify-between gap-x-6 gap-y-1"><span className="font-medium">{x.total}</span>
            <span className="tabular">{x.kakiTotal(d.total.muridAktif, rupiah(d.total.uangMasuk), rupiah(d.total.piutang))}</span></span>}
          ekspor={{ nama: `cabang-${d.cabang[0]?.periode ?? ''}`, kolom: [
            { judul: x.kolom.cabang, nilai: b => b.nama }, { judul: x.kolom.murid, nilai: b => b.muridAktif }, { judul: x.kolom.uangMasuk, nilai: b => b.uangMasuk },
            { judul: x.kolom.ditagih, nilai: b => b.ditagih }, { judul: x.kolom.piutang, nilai: b => b.piutang }, { judul: x.kolom.honor, nilai: b => b.honor },
            { judul: x.kolom.sisa, nilai: b => b.sisaSetelahHonor },
          ] }}
          kartu={b => <button type="button" onClick={() => buka(b)} className="grid w-full gap-3 rounded-xl border bg-card p-4 text-left shadow-xs">
            <span className="flex items-center justify-between gap-2">
              <span className="grid min-w-0"><span className="truncate font-semibold">{b.nama}</span>{b.kota && <span className="truncate text-xs text-muted-foreground">{b.kota}</span>}</span>
              {b.id === saya.id && <Badge variant="secondary">{x.sedangDibuka}</Badge>}
            </span>
            <span className="grid grid-cols-2 gap-2 text-sm">
              <span className="grid"><span className="text-xs text-muted-foreground">{x.kolom.uangMasuk}</span><span className="font-medium tabular">{rupiah(b.uangMasuk)}</span></span>
              <span className="grid"><span className="text-xs text-muted-foreground">{x.kolom.piutang}</span><span className="tabular">{rupiah(b.piutang)}</span></span>
              <span className="grid"><span className="text-xs text-muted-foreground">{x.kolom.murid}</span><span className="tabular">{b.muridAktif}</span></span>
              <span className="grid"><span className="text-xs text-muted-foreground">{x.kolom.sisa}</span><span className="tabular">{rupiah(b.sisaSetelahHonor)}</span></span>
            </span>
          </button>} />
        <p className="text-xs text-muted-foreground">{x.catatan}</p>
      </div>;
    }}</Data>
  </Layar>;
}

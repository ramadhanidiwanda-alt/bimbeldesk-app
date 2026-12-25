import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { BadgeCheck, Banknote, Clock, Printer, ReceiptText, Wallet } from 'lucide-react';
import { bulanIni, bulanLalu, namaBulan, pesanKode, post, qs, rupiah } from '../../api';
import { Data, InisialAvatar, Konfirmasi, Kosong, Layar, Statistik, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableFooter, TableRow } from '@/components/ui/table';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { GrafikBatang, KartuGrafik, KerangkaTabel } from '@/components/pola/Ringan';
import { PilihBulan } from '@/components/pola/Tanggal';
import { KepalaUrut, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { periodeSah, tglPendek } from './umum';

interface Baris {
  tutorId: string; nama: string; peran: string; tarif: number | string; sesi: number;
  dibayarSesi: number | null; dibayarJumlah: number | string | null; dibayarPada: string | null; pembayaranId: string | null; jumlah: number;
}
interface Angka { sesi: number; tarif: number; jumlah: number; dibayar: boolean; pada: string | null; }

/** The figures shown: once paid, use the figures frozen at payment time. */
function angka(r: Baris): Angka {
  if (r.pembayaranId) {
    const sesi = Number(r.dibayarSesi ?? 0); const jumlah = Number(r.dibayarJumlah ?? 0);
    return { sesi, jumlah, tarif: sesi > 0 ? Math.round(jumlah / sesi) : Number(r.tarif), dibayar: true, pada: r.dibayarPada };
  }
  return { sesi: r.sesi, tarif: Number(r.tarif), jumlah: Number(r.jumlah), dibayar: false, pada: null };
}

/** Forms of address that often start a tutor's name ("Kak Rani", "Pak Dimas"); a chart label skips them. */
const SAPAAN = new Set(['kak', 'kakak', 'pak', 'bapak', 'bu', 'ibu', 'mas', 'mbak', 'mba', 'bang', 'miss', 'mr', 'mrs', 'ms', 'dr']);

/** Short chart labels: the given name without a form of address, or two words where two tutors would share one. */
function labelGrafik(nama: string[]): string[] {
  const kata = nama.map(n => { const k = n.trim().split(/\s+/); return k.length > 1 && SAPAAN.has(k[0]!.toLowerCase().replace(/\.$/, '')) ? k.slice(1) : k; });
  const pendek = kata.map(k => k[0] ?? '');
  return kata.map((k, i) => pendek.filter(p => p === pendek[i]).length > 1 ? k.slice(0, 2).join(' ') : pendek[i]!);
}

function StatusBayar({ a }: { a: Angka }) {
  const x = useT().lainnya.honor;
  return <Badge variant="outline" className={cn('font-medium', a.dibayar ? 'border-success/20 bg-success-soft text-success' : 'border-warning/20 bg-warning-soft text-warning')}>
    {a.dibayar ? x.dibayar(tglPendek(a.pada)) : x.belumDibayar}
  </Badge>;
}

export default function Halaman() {
  const t = useT();
  const x = t.lainnya.honor;
  const { saya, pengelola } = useSaya();
  const [sp, setSp] = useSearchParams();
  const p = sp.get('periode');
  const periode = periodeSah(p) ? p : bulanLalu();
  const hasil = useData<Baris[]>(`/api/honor${qs({ periode })}`);
  const [slip, setSlip] = useState<Baris | null>(null);
  const berjalan = periode >= bulanIni();

  return <Layar judul={pengelola ? x.judulPengelola : x.judulSaya} ket={x.ket} kembali="/lainnya" kembaliTeks={t.lainnya.menu.judul} lebar="penuh">
    <div className="grid gap-5 md:gap-6 print:hidden">
      <PilihBulan value={periode} onChange={v => setSp({ periode: v }, { replace: true })} />
      <Alert>
        <ReceiptText />
        <AlertDescription>{x.catatan}</AlertDescription>
      </Alert>
      {hasil.data === null && !hasil.galat ? <KerangkaTabel baris={4} /> : <Data hasil={hasil} kosong={d => d.length === 0}
        kosongTampil={<Kosong ikon={Wallet} judul={x.kosongJudul(namaBulan(periode))} ket={x.kosongKet} />}>
        {d => <Isi d={d} periode={periode} berjalan={berjalan} pengelola={pengelola} muat={hasil.muat} bukaSlip={setSlip} />}
      </Data>}
    </div>
    {slip && <Slip r={slip} periode={periode} lembaga={saya.nama} kota={saya.kota} tutup={() => setSlip(null)} />}
  </Layar>;
}

function Isi({ d, periode, berjalan, pengelola, muat, bukaSlip }: { d: Baris[]; periode: string; berjalan: boolean; pengelola: boolean; muat: () => Promise<void>; bukaSlip: (r: Baris) => void }) {
  const t = useT();
  const x = t.lainnya.honor;
  const total = d.reduce((a, r) => a + angka(r).jumlah, 0);
  const dibayar = d.reduce((a, r) => a + (r.pembayaranId ? angka(r).jumlah : 0), 0);
  const sesi = d.reduce((a, r) => a + angka(r).sesi, 0);
  const bisaBayar = (r: Baris) => pengelola && !berjalan && !r.pembayaranId && angka(r).jumlah > 0;
  const tarifNol = pengelola && d.some(r => !r.pembayaranId && angka(r).tarif === 0);
  const label = labelGrafik(d.map(r => r.nama));
  const dataGrafik = d.map((r, i) => { const a = angka(r); return { x: label[i]!, dibayar: a.dibayar ? a.jumlah : 0, belum: a.dibayar ? 0 : a.jumlah }; });

  const kolom = useMemo<ColumnDef<Baris>[]>(() => [
    { accessorKey: 'nama', header: ({ column }) => <KepalaUrut column={column} judul={x.kolomTutor} />,
      cell: ({ row: { original: r } }) => <span className="flex items-center gap-2.5"><InisialAvatar nama={r.nama} ukuran="sm" /><span className="font-medium">{r.nama}</span></span> },
    { id: 'sesi', accessorFn: r => angka(r).sesi, meta: { judul: x.kolomSesi }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomSesi} kanan />, cell: ({ row: { original: r } }) => <span className="block text-right tabular">{angka(r).sesi}</span> },
    { id: 'tarif', accessorFn: r => angka(r).tarif, meta: { judul: x.kolomTarif }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomTarif} kanan />, cell: ({ row: { original: r } }) => <span className="block text-right tabular">{rupiah(angka(r).tarif)}</span> },
    { id: 'jumlah', accessorFn: r => angka(r).jumlah, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomJumlah} kanan />, cell: ({ row: { original: r } }) => <span className="block text-right font-medium tabular">{rupiah(angka(r).jumlah)}</span> },
    { id: 'status', accessorFn: r => (angka(r).dibayar ? 1 : 0), meta: { judul: x.kolomStatus }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomStatus} />, cell: ({ row: { original: r } }) => <StatusBayar a={angka(r)} /> },
    { id: 'aksi', enableSorting: false, header: () => <span className="sr-only">{x.kolomAksi}</span>,
      cell: ({ row: { original: r } }) => <div className="flex justify-end gap-2">
        {bisaBayar(r) && <Bayar r={r} periode={periode} muat={muat} />}
        <Tombol kecil onClick={() => bukaSlip(r)}>{x.lihatSlip}</Tombol>
      </div> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [periode, berjalan, pengelola, muat, bukaSlip, t]);
  const saring = useMemo<Saring<Baris>[]>(() => d.length > 3 ? [
    { id: 'status', judul: x.kolomStatus, nilai: r => (angka(r).dibayar ? 'dibayar' : 'belum'), opsi: [{ nilai: 'belum', label: x.belumDibayar }, { nilai: 'dibayar', label: x.dibayarCsv }] },
    { id: 'jumlah', judul: x.kolomJumlah, jenis: 'rentang', nilai: r => angka(r).jumlah },
  ] : [], [d.length, x]);

  return <div className="grid gap-5 md:gap-6">
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Statistik ikon={Banknote} label={x.totalHonor} nilai={rupiah(total)} />
      <Statistik ikon={BadgeCheck} nada="ok" label={x.sudahDibayar} nilai={rupiah(dibayar)} />
      <Statistik ikon={Clock} nada={total - dibayar > 0 ? 'warn' : ''} label={x.belumDibayarStat} nilai={rupiah(total - dibayar)} />
      <Statistik ikon={ReceiptText} label={x.sesiDihitung} nilai={sesi} />
    </div>

    {tarifNol && <Alert className="border-warning/30 bg-warning-soft text-warning">
      <Clock />
      <AlertDescription className="text-foreground/80">{x.tarifNolPre}<Link to="/pengaturan" className="font-medium underline underline-offset-4">{x.tarifNolLink}</Link>{x.tarifNolPost}</AlertDescription>
    </Alert>}
    {pengelola && berjalan && <Alert className="border-warning/30 bg-warning-soft text-warning">
      <Clock />
      <AlertDescription className="text-foreground/80">{pesanKode('PERIODE_BELUM_SELESAI')}{x.belumSelesai}</AlertDescription>
    </Alert>}
    {!pengelola && berjalan && <Alert><Clock /><AlertDescription>{x.belumSelesaiSaya}</AlertDescription></Alert>}

    {pengelola && total === 0 && <p className="rounded-xl border border-dashed bg-card px-4 py-3 text-sm text-muted-foreground">{x.kosongBarisPre(namaBulan(periode))}<Link to="/pengaturan" className="font-medium text-primary underline underline-offset-4">{x.kosongBarisLink}</Link>{x.kosongBarisPost}</p>}
    {pengelola && total > 0 && <KartuGrafik judul={x.grafikJudul} nilai={rupiah(total)} ket={namaBulan(periode)}>
      <GrafikBatang label={x.grafikLabel(namaBulan(periode))} data={dataGrafik} format="rupiah" tumpuk legenda mendatar tinggi={Math.max(160, d.length * 44 + 64)}
        seri={[{ kunci: 'dibayar', label: x.seriDibayar, warna: 'var(--chart-2)' }, { kunci: 'belum', label: x.seriBelum, warna: 'var(--chart-3)' }]} />
    </KartuGrafik>}

    <TabelData data={d} kolom={kolom} idBaris={r => r.tutorId} saring={saring} simpanKe="honor" cari={d.length > 6 ? { placeholder: x.cari, kolom: ['nama'] } : undefined}
      ekspor={{ nama: `honor-${periode}`, kolom: [
        { judul: x.csv.tutor, nilai: r => r.nama }, { judul: x.csv.sesi, nilai: r => angka(r).sesi }, { judul: x.csv.tarif, nilai: r => angka(r).tarif },
        { judul: x.csv.jumlah, nilai: r => angka(r).jumlah }, { judul: x.csv.status, nilai: r => (angka(r).dibayar ? x.dibayarCsv : x.belumDibayar) },
      ] }}
      kartu={r => {
        const a = angka(r);
        return <div className="rounded-xl border bg-card shadow-xs">
          <div className="grid gap-3 p-4">
            <div className="flex items-center gap-3">
              <InisialAvatar nama={r.nama} />
              <div className="grid min-w-0 flex-1 gap-0.5"><span className="truncate text-sm font-semibold">{r.nama}</span>
                <span className="text-xs text-muted-foreground"><span className="tabular">{x.sesiKaliTarif(a.sesi, rupiah(a.tarif))}</span></span></div>
              <StatusBayar a={a} />
            </div>
            <div className="flex items-baseline justify-between"><span className="text-sm text-muted-foreground">{x.honor}</span><span className="text-xl font-semibold tabular">{rupiah(a.jumlah)}</span></div>
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-b-xl border-t bg-muted/30 px-4 py-3">
            {bisaBayar(r) ? <Bayar r={r} periode={periode} muat={muat} /> : <span />}
            <Tombol onClick={() => bukaSlip(r)} className={bisaBayar(r) ? '' : 'col-span-2'}>{x.lihatSlip}</Tombol>
          </div>
        </div>;
      }} />
    {d.length > 1 && <p className="flex items-baseline justify-between rounded-xl border bg-card px-4 py-3 text-sm font-medium shadow-xs"><span>{x.jumlah}</span><span className="text-base font-semibold tabular">{rupiah(total)}</span></p>}
  </div>;
}

function Bayar({ r, periode, muat }: { r: Baris; periode: string; muat: () => Promise<void> }) {
  const x = useT().lainnya.honor;
  const { tampil } = useToast();
  const aksi = useAksi();
  const a = angka(r);
  useEffect(() => { if (aksi.galat) tampil(aksi.galat, { jenis: 'galat' }); }, [aksi.galat]); // eslint-disable-line react-hooks/exhaustive-deps
  const bayar = async () => {
    const ok = await aksi.jalankan(() => post('/api/honor-bayar', { tutorId: r.tutorId, periode }));
    if (ok) { tampil(x.bayarToast(r.nama)); await muat(); }
  };
  return <>
    <Konfirmasi sibuk={aksi.sibuk} pesan={x.bayarTanya(r.nama, rupiah(a.jumlah), namaBulan(periode))} yaLabel={x.bayarYa} onYa={bayar}>
      {minta => <Tombol varian="utama" kecil onClick={minta}><BadgeCheck />{x.tandaiDibayar}</Tombol>}
    </Konfirmasi>
  </>;
}

function Slip({ r, periode, lembaga, kota, tutup }: { r: Baris; periode: string; lembaga: string; kota: string | null; tutup: () => void }) {
  const x = useT().lainnya.honor;
  const a = angka(r);
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.slipJudul(r.nama)} ket={namaBulan(periode)} lebar="md"
    kaki={<div className="contents print:hidden"><Tombol onClick={tutup}>{x.tutup}</Tombol><Tombol varian="utama" onClick={() => window.print()}><Printer />{x.cetakSlip}</Tombol></div>}>
    <article className="grid gap-5 print:gap-4">
      <header className="grid gap-1 border-b pb-4 text-center">
        <h2 className="text-lg font-semibold">{lembaga}</h2>
        {kota && <p className="text-sm text-muted-foreground">{kota}</p>}
        <p className="text-sm">{x.slipHeader(namaBulan(periode))}</p>
      </header>
      <p className="text-base font-semibold">{r.nama}</p>
      <Table>
        <TableBody>
          <TableRow><TableCell>{x.sesiDihitung}</TableCell><TableCell className="text-right tabular">{a.sesi}</TableCell></TableRow>
          <TableRow><TableCell>{x.tarifPerSesi}</TableCell><TableCell className="text-right tabular">{rupiah(a.tarif)}</TableCell></TableRow>
        </TableBody>
        <TableFooter><TableRow><TableCell className="text-base">{x.honor}</TableCell><TableCell className="text-right text-base tabular">{rupiah(a.jumlah)}</TableCell></TableRow></TableFooter>
      </Table>
      <div className="grid gap-1 text-sm text-muted-foreground">
        <p>{a.dibayar ? x.slipDibayar(tglPendek(a.pada)) : x.slipBelum}</p>
        <p>{x.slipCatatan}</p>
      </div>
    </article>
  </DialogResponsif>;
}

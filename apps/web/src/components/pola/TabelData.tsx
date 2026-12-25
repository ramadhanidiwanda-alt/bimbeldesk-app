// Data table (TanStack Table v8 + shadcn Table): search, sorting, column filters with counts,
// number ranges, active-filter chips, show/hide columns, rows per page, row selection with a
// bulk-action bar, CSV export, a summary footer, settings remembered per table, and a card view on phones.
//
//   const kolom: ColumnDef<Baris>[] = [
//     pilihKolom<Baris>(),                                           // optional: checkbox
//     { accessorKey: 'nama', meta: { judul: 'Nama' }, header: ({ column }) => <KepalaUrut column={column} judul="Nama" />, cell: ... },
//   ];
//   <TabelData data={rows} kolom={kolom} cari={{ placeholder: 'Cari murid', kolom: ['nama', 'wali'] }}
//     saring={[{ id: 'status', judul: 'Status', nilai: b => b.status, label: v => namaStatus(v) },
//              { id: 'nilai', judul: 'Nilai', jenis: 'rentang', nilai: b => b.nilai }]}
//     simpanKe="murid"                                                 // remembers sort, filters, columns, page size
//     kaki={rows => <>Rata-rata {avg(rows)}</>}                        // summary of the filtered rows
//     kartu={(b) => <KartuHp .../>} onBaris={(b) => nav(...)} aksiMassal={(dipilih, bersihkan) => <Tombol .../>}
//     ekspor={{ nama: 'tagihan', kolom: [{ judul: 'Nomor', nilai: b => b.nomor }] }} kosong={<Kosong .../>} alat={<filter lain/>} />
//
// Columns with `meta.judul` can be hidden from the "Columns" menu; `sembunyiAwal` hides some by default.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable,
  type Column, type ColumnDef, type RowData, type RowSelectionState, type SortingState, type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, Download, ListFilter, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { kamusAktif, useT } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export type { ColumnDef } from '@tanstack/react-table';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Column name in the "Columns" menu; a column without it cannot be hidden. */
    judul?: string;
    /** Right-align (numbers). */
    kanan?: boolean;
  }
}

export function KepalaUrut<T>({ column, judul, kanan }: { column: Column<T, unknown>; judul: string; kanan?: boolean }) {
  const arah = column.getIsSorted();
  const tb = useT().pola.tabel;
  return <button type="button" onClick={() => column.toggleSorting(arah === 'asc')}
    aria-label={arah === 'asc' ? tb.urutTurun(judul) : tb.urutNaik(judul)}
    className={cn('-mx-2 inline-flex h-8 items-center gap-1 rounded-md px-2 font-medium hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring', kanan && 'ml-auto flex-row-reverse')}>
    {judul}{arah === 'asc' ? <ArrowUp className="size-3.5" /> : arah === 'desc' ? <ArrowDown className="size-3.5" /> : <ArrowUpDown className="size-3.5 opacity-40" />}
  </button>;
}

export function pilihKolom<T>(): ColumnDef<T> {
  return {
    id: '_pilih', enableSorting: false, enableHiding: false, size: 36,
    header: ({ table }) => <Checkbox aria-label={kamusAktif().pola.tabel.pilihSemua} checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')}
      onCheckedChange={v => table.toggleAllPageRowsSelected(!!v)} onClick={e => e.stopPropagation()} />,
    cell: ({ row }) => <Checkbox aria-label={kamusAktif().pola.tabel.pilihBaris} checked={row.getIsSelected()} disabled={!row.getCanSelect()} onCheckedChange={v => row.toggleSelected(!!v)} onClick={e => e.stopPropagation()} />,
  };
}

// Text starting with = + - @ (or tab/CR) gets a leading ' so Excel does not run it as a formula.
const sel = (v: unknown) => {
  let t = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",;\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
/** Download CSV (comma separator, BOM so Excel reads UTF-8). */
export function unduhCsv<T>(nama: string, kolom: { judul: string; nilai: (b: T) => unknown }[], baris: T[]) {
  const isi = [kolom.map(k => sel(k.judul)).join(','), ...baris.map(b => kolom.map(k => sel(k.nilai(b))).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + isi], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `${nama}.csv`; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** A filter shown as a button above the table. */
export type Saring<T> = {
  id: string; judul: string;
} & ({
  /** Pick one or more values (OR); the menu shows how many rows each value has. Default. */
  jenis?: 'pilihan';
  /** The row's value(s): an array means the row has several (tags, classes). null/'' = "(empty)". */
  nilai: (b: T) => string | number | boolean | null | undefined | (string | number)[];
  /** Fixed options and their order; otherwise taken from the data. */
  opsi?: { nilai: string; label: string }[];
  /** Label for a value taken from the data. */
  label?: (v: string) => string;
} | {
  /** Number range (min and/or max, inclusive). */
  jenis: 'rentang';
  nilai: (b: T) => number | null | undefined;
  /** Unit shown after the inputs, e.g. "%" or "min". */
  satuan?: string;
});

type NilaiSaring = string[] | { min?: number; max?: number };
type Tersimpan = { sorting?: SortingState; saring?: Record<string, NilaiSaring>; kolom?: VisibilityState; ukuran?: number };
const KOSONG = '__kosong__';
// Saved settings can hold names (e.g. a student filter): they are kept per signed-in user and
// removed on sign-out, so the next person on a shared device never sees them.
const AWALAN = 'bimbeldesk:tabel:';
let pemilik = 'anon';
/** Called by the app shell once the signed-in user is known. */
export const aturPemilikTabel = (id: string | null | undefined) => { pemilik = id || 'anon'; };
/** Removes every saved table setting on this device (sign-out). */
export function hapusTabelTersimpan() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(AWALAN)) localStorage.removeItem(k); } catch { /* storage blocked */ }
}
const kunciSimpan = (k: string) => `${AWALAN}${pemilik}:${k}`;
const objek = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Saved state is untrusted (older versions, other tables): keep only well-formed parts. */
function bacaSimpan(k?: string): Tersimpan {
  if (!k) return {};
  let v: unknown;
  try { v = JSON.parse(localStorage.getItem(kunciSimpan(k)) ?? '{}'); } catch { return {}; }
  if (!objek(v)) return {};
  const hasil: Tersimpan = {};
  if (Array.isArray(v.sorting)) hasil.sorting = v.sorting.filter((x): x is { id: string; desc: boolean } => objek(x) && typeof x.id === 'string' && typeof x.desc === 'boolean');
  if (objek(v.saring)) hasil.saring = v.saring as Record<string, NilaiSaring>;
  if (objek(v.kolom)) hasil.kolom = Object.fromEntries(Object.entries(v.kolom).filter(([, b]) => typeof b === 'boolean')) as VisibilityState;
  if (typeof v.ukuran === 'number') hasil.ukuran = v.ukuran;
  return hasil;
}
/** A saved filter value only counts if its shape fits the filter's type. */
const sahUntuk = <T,>(f: Saring<T>, v: unknown): v is NilaiSaring => f.jenis === 'rentang'
  ? objek(v) && Object.entries(v).every(([k, n]) => (k === 'min' || k === 'max') && typeof n === 'number' && Number.isFinite(n))
  : Array.isArray(v) && v.every(x => typeof x === 'string');
/** Numbers as people type them here: "500.000" and "1.500.000" are thousands, "2,5" is a decimal. */
export function bacaAngka(x: string): number | undefined {
  const t = x.trim().replace(/^rp\s*/i, '').replace(/\s/g, '');
  if (t === '') return undefined;
  const bersih = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.');
  const n = Number(bersih);
  return Number.isFinite(n) ? n : Number.NaN;
}
const nilaiPilihan = (v: unknown): string[] => {
  const xs = Array.isArray(v) ? v : [v];
  const hasil = xs.map(x => x === null || x === undefined || x === '' ? KOSONG : String(x));
  return hasil.length ? hasil : [KOSONG];
};
const aktif = (v: NilaiSaring | undefined) => !!v && (Array.isArray(v) ? v.length > 0 : v.min !== undefined || v.max !== undefined);
function cocok<T>(s: Saring<T>, v: NilaiSaring | undefined, b: T): boolean {
  if (!aktif(v)) return true;
  if (s.jenis === 'rentang') {
    const r = v as { min?: number; max?: number }, n = s.nilai(b);
    if (n === null || n === undefined || Number.isNaN(n)) return false;
    return (r.min === undefined || n >= r.min) && (r.max === undefined || n <= r.max);
  }
  const dipilih = v as string[];
  return nilaiPilihan(s.nilai(b)).some(x => dipilih.includes(x));
}

export function TabelData<T>({ data, kolom, cari, saring, kartu, onBaris, aksiMassal, ekspor, kosong, alat, kaki, ukuranHalaman = 20, ukuranPilihan = [10, 20, 50, 100],
  bisaDipilih, idBaris, urutAwal, simpanKe, sembunyiAwal }: {
  data: T[]; kolom: ColumnDef<T, any>[];
  cari?: { placeholder: string; kolom: string[] };
  saring?: Saring<T>[];
  kartu?: (b: T) => ReactNode; onBaris?: (b: T) => void;
  aksiMassal?: (dipilih: T[], bersihkan: () => void) => ReactNode;
  ekspor?: { nama: string; kolom: { judul: string; nilai: (b: T) => unknown }[] };
  kosong?: ReactNode; alat?: ReactNode;
  /** Summary under the table, for the rows that pass search and filters (all pages). */
  kaki?: (baris: T[]) => ReactNode;
  ukuranHalaman?: number; ukuranPilihan?: number[];
  bisaDipilih?: (b: T) => boolean; idBaris?: (b: T) => string; urutAwal?: SortingState;
  /** Remember sorting, filters, hidden columns and page size on this device under this key. */
  simpanKe?: string;
  /** Column ids hidden until the user shows them. */
  sembunyiAwal?: string[];
}) {
  const t = useT(); const tb = t.pola.tabel;
  const awal = useMemo(() => bacaSimpan(simpanKe), [simpanKe]);
  const [sorting, setSorting] = useState<SortingState>(awal.sorting ?? urutAwal ?? []);
  const [kata, setKata] = useState('');
  const [nilaiSaring, setNilaiSaring] = useState<Record<string, NilaiSaring>>(() => {
    // Only filters that still exist and, for choices, values that are still offered.
    const s: Record<string, NilaiSaring> = {};
    for (const f of saring ?? []) { const v = awal.saring?.[f.id]; if (sahUntuk(f, v) && aktif(v)) s[f.id] = v; }
    return s;
  });
  const [kolomTampil, setKolomTampil] = useState<VisibilityState>(() => {
    // Only columns the user can toggle back on are restored; the defaults apply to the rest.
    const bisa = new Set(kolom.filter(c => c.meta?.judul && c.enableHiding !== false).map(c => c.id ?? (c as { accessorKey?: string }).accessorKey));
    const bawaan: VisibilityState = Object.fromEntries((sembunyiAwal ?? []).map(id => [id, false]));
    return { ...bawaan, ...Object.fromEntries(Object.entries(awal.kolom ?? {}).filter(([id]) => bisa.has(id))) };
  });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: awal.ukuran && ukuranPilihan.includes(awal.ukuran) ? awal.ukuran : ukuranHalaman });

  useEffect(() => {
    if (!simpanKe) return;
    try { localStorage.setItem(kunciSimpan(simpanKe), JSON.stringify({ sorting, saring: nilaiSaring, kolom: kolomTampil, ukuran: pagination.pageSize } satisfies Tersimpan)); } catch { /* storage blocked */ }
  }, [simpanKe, sorting, nilaiSaring, kolomTampil, pagination.pageSize]);

  const ubahSaring = (id: string, v: NilaiSaring | undefined) => {
    setNilaiSaring(s => { const n = { ...s }; if (aktif(v)) n[id] = v!; else delete n[id]; return n; });
    setRowSelection({}); setPagination(p => ({ ...p, pageIndex: 0 }));
  };
  // A filter that is no longer offered (e.g. shown only above a row count) must not keep filtering invisibly.
  const idSaring = (saring ?? []).map(f => f.id).join('|');
  useEffect(() => {
    const ada = new Set(idSaring.split('|'));
    setNilaiSaring(s => Object.keys(s).every(k => ada.has(k)) ? s : Object.fromEntries(Object.entries(s).filter(([k]) => ada.has(k))));
  }, [idSaring]);
  const resetSaring = () => { setNilaiSaring({}); setKata(''); setRowSelection({}); setPagination(p => ({ ...p, pageIndex: 0 })); };

  const daftarSaring = saring ?? [];
  const lolos = useMemo(() => data.filter(b => daftarSaring.every(s => cocok(s, nilaiSaring[s.id], b))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, nilaiSaring, saring]);

  const globalFilterFn = useMemo(() => (row: { original: T }, _id: string, nilai: string) => {
    if (!cari || !nilai) return true;
    const o = row.original as Record<string, unknown>;
    return cari.kolom.some(k => String(o[k] ?? '').toLowerCase().includes(nilai.toLowerCase()));
  }, [cari]);
  const tabel = useReactTable({
    data: lolos, columns: kolom, state: { sorting, globalFilter: kata, rowSelection, columnVisibility: kolomTampil, pagination },
    onSortingChange: setSorting, onGlobalFilterChange: v => { setKata(v); setRowSelection({}); }, onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setKolomTampil, onPaginationChange: setPagination, autoResetPageIndex: false,
    globalFilterFn: globalFilterFn as never, enableRowSelection: bisaDipilih ? (r => bisaDipilih(r.original)) : true,
    getRowId: idBaris ? (b => idBaris(b)) : undefined,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getPaginationRowModel: getPaginationRowModel(),
  });
  // Only selected rows that are still visible (pass search and filters) take part in the bulk action.
  const dipilih = tabel.getFilteredSelectedRowModel().rows.map(r => r.original);
  const baris = tabel.getRowModel().rows;
  // Filtered and sorted, all pages: what export and the footer use, in on-screen order.
  const tersaring = tabel.getPrePaginationRowModel().rows;
  const halaman = tabel.getPageCount();
  const { pageIndex, pageSize } = tabel.getState().pagination;
  // Keep the page in range when filters shrink the data.
  useEffect(() => { if (pageIndex > 0 && pageIndex >= halaman) setPagination(p => ({ ...p, pageIndex: Math.max(0, halaman - 1) })); }, [pageIndex, halaman]);
  const bersihkan = () => setRowSelection({});
  const bisaSembunyi = tabel.getAllLeafColumns().filter(c => c.getCanHide() && c.columnDef.meta?.judul);
  const adaSaring = Object.keys(nilaiSaring).length > 0;
  const terpotong = data.length > 0 && tersaring.length === 0 && (adaSaring || !!kata);

  /** Values and counts for a choice filter, counted on rows that pass every OTHER filter (faceting). */
  const opsiUntuk = (s: Extract<Saring<T>, { nilai: (b: T) => unknown }> & { jenis?: 'pilihan' }) => {
    const dasar = data.filter(b => daftarSaring.every(x => x.id === s.id || cocok(x, nilaiSaring[x.id], b)));
    const hitung = new Map<string, number>();
    for (const b of dasar) for (const v of new Set(nilaiPilihan(s.nilai(b)))) hitung.set(v, (hitung.get(v) ?? 0) + 1);
    const label = (v: string) => v === KOSONG ? tb.kosongNilai : s.label ? s.label(v) : v;
    const tetap = s.opsi?.map(o => ({ nilai: o.nilai, label: o.label, n: hitung.get(o.nilai) ?? 0 }));
    if (tetap) return [...tetap, ...(hitung.has(KOSONG) && !s.opsi!.some(o => o.nilai === KOSONG) ? [{ nilai: KOSONG, label: tb.kosongNilai, n: hitung.get(KOSONG)! }] : [])];
    return [...hitung.entries()].map(([nilai, n]) => ({ nilai, label: label(nilai), n }))
      .sort((a, b) => a.nilai === KOSONG ? 1 : b.nilai === KOSONG ? -1 : a.label.localeCompare(b.label, undefined, { numeric: true }));
  };

  const chip = (s: Saring<T>) => {
    const v = nilaiSaring[s.id];
    if (!aktif(v)) return null;
    let teks: string;
    if (s.jenis === 'rentang') {
      const r = v as { min?: number; max?: number }, u = s.satuan ? ` ${s.satuan}` : '';
      teks = r.min !== undefined && r.max !== undefined ? `${r.min}–${r.max}${u}` : r.min !== undefined ? `≥ ${r.min}${u}` : `≤ ${r.max}${u}`;
    } else {
      const semua = opsiUntuk(s);
      teks = (v as string[]).map(x => semua.find(o => o.nilai === x)?.label ?? (x === KOSONG ? tb.kosongNilai : x)).join(', ');
    }
    return <Badge key={s.id} variant="secondary" className="h-7 max-w-full gap-1 pr-1 pl-2.5 text-xs font-normal">
      <span className="truncate"><span className="font-medium">{s.judul}:</span> {teks}</span>
      <button type="button" onClick={() => ubahSaring(s.id, undefined)} aria-label={tb.hapusSaring(s.judul)} className="grid size-5 place-items-center rounded-full hover:bg-background/70"><X className="size-3" /></button>
    </Badge>;
  };

  const adaAlat = cari || alat || ekspor || daftarSaring.length > 0 || bisaSembunyi.length > 0;

  return <div className="grid gap-3 min-w-0">
    {adaAlat && <div className="flex flex-wrap items-center gap-2">
      {cari && <InputGroup className="h-11 w-full bg-card sm:w-72 md:h-9">
        <InputGroupAddon><Search /></InputGroupAddon>
        <InputGroupInput type="search" placeholder={cari.placeholder} value={kata} onChange={e => { setKata(e.target.value); setRowSelection({}); setPagination(p => ({ ...p, pageIndex: 0 })); }} aria-label={cari.placeholder} />
        {kata && <InputGroupAddon align="inline-end"><button type="button" onClick={() => { setKata(''); setRowSelection({}); }} aria-label={tb.hapusCari} className="rounded p-0.5 hover:bg-accent"><X className="size-4" /></button></InputGroupAddon>}
      </InputGroup>}
      {daftarSaring.map(s => s.jenis === 'rentang'
        ? <SaringRentang key={s.id} s={s} v={nilaiSaring[s.id] as { min?: number; max?: number } | undefined} onUbah={v => ubahSaring(s.id, v)} />
        : <SaringPilihan key={s.id} judul={s.judul} opsi={opsiUntuk(s)} v={(nilaiSaring[s.id] as string[] | undefined) ?? []} onUbah={v => ubahSaring(s.id, v)} />)}
      {alat}
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
        {bisaSembunyi.length > 0 && <DropdownMenu>
          {/* Phones show cards, which ignore column choices: no point offering them there. */}
          <DropdownMenuTrigger asChild><Button type="button" variant="outline" className={cn('h-11 md:h-9', kartu && 'hidden md:inline-flex')}><Columns3 />{tb.kolom}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>{tb.kolomTampil}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {bisaSembunyi.map(c => <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={v => c.toggleVisibility(!!v)} onSelect={e => e.preventDefault()}>
              {c.columnDef.meta!.judul}
            </DropdownMenuCheckboxItem>)}
          </DropdownMenuContent>
        </DropdownMenu>}
        {ekspor && <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => unduhCsv(ekspor.nama, ekspor.kolom, (dipilih.length ? dipilih : tersaring.map(r => r.original)))}>
          <Download />{dipilih.length ? tb.eksporN(dipilih.length) : tb.ekspor}
        </Button>}
      </div>
    </div>}

    {(adaSaring || (kata && daftarSaring.length > 0)) && <div className="flex flex-wrap items-center gap-1.5" aria-label={tb.saringAktif}>
      {daftarSaring.map(chip)}
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={resetSaring}>{tb.resetSaring}</Button>
      <span className="text-xs text-muted-foreground tabular" aria-live="polite">{tb.cocokDari(tersaring.length, data.length)}</span>
    </div>}

    {aksiMassal && dipilih.length > 0 && <div role="region" aria-label={tb.aksiTerpilih}
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-card px-3 py-2 shadow-lg md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2 md:min-w-[28rem] print:hidden">
      <span className="text-sm font-medium text-secondary-foreground tabular">{tb.dipilih(dipilih.length)}</span>
      <Button type="button" variant="ghost" size="sm" onClick={bersihkan}>{tb.batalPilih}</Button>
      <div className="ml-auto flex flex-wrap gap-2">{aksiMassal(dipilih, bersihkan)}</div>
    </div>}

    {tersaring.length === 0 ? (terpotong
      ? <div className="grid justify-items-center gap-2 rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
        <ListFilter className="size-5" />{kata && !adaSaring ? tb.tidakAdaHasil(kata) : tb.tidakCocok}
        <Button type="button" variant="outline" size="sm" onClick={resetSaring}>{tb.resetSaring}</Button>
      </div>
      : (kosong ?? <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">{tb.belumAdaData}</p>)) : <>
      <div className={cn('overflow-hidden rounded-xl border bg-card shadow-xs', kartu && 'hidden md:block')}>
        <Table>
          <TableHeader className="bg-muted/40">
            {tabel.getHeaderGroups().map(g => <TableRow key={g.id} className="hover:bg-transparent">
              {g.headers.map(h => <TableHead key={h.id} style={h.column.columnDef.size && h.column.id === '_pilih' ? { width: h.column.columnDef.size } : undefined}
                aria-sort={h.column.getIsSorted() === 'asc' ? 'ascending' : h.column.getIsSorted() === 'desc' ? 'descending' : undefined}
                className={cn('h-10 text-xs text-muted-foreground first:pl-4 last:pr-4', h.column.columnDef.meta?.kanan && 'text-right')}>
                {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
              </TableHead>)}
            </TableRow>)}
          </TableHeader>
          <TableBody>
            {baris.map(r => <TableRow key={r.id} data-state={r.getIsSelected() ? 'selected' : undefined}
              className={cn(onBaris && 'cursor-pointer')} onClick={onBaris ? (e => { if ((e.target as HTMLElement).closest('a,button,[role=checkbox],input,label')) return; onBaris(r.original); }) : undefined}
              tabIndex={onBaris ? 0 : undefined} onKeyDown={onBaris ? (e => { if (e.key === 'Enter' && e.target === e.currentTarget) onBaris(r.original); }) : undefined}>
              {r.getVisibleCells().map(c => <TableCell key={c.id} className={cn('py-3 first:pl-4 last:pr-4', c.column.columnDef.meta?.kanan && 'text-right tabular')}>{flexRender(c.column.columnDef.cell, c.getContext())}</TableCell>)}
            </TableRow>)}
          </TableBody>
        </Table>
      </div>
      {kartu && <ul className="grid gap-2 md:hidden">
        {baris.map(r => <li key={r.id} className="relative">
          {aksiMassal && <div className="absolute top-3 right-3 z-10"><Checkbox aria-label={tb.pilih} checked={r.getIsSelected()} disabled={!r.getCanSelect()} onCheckedChange={v => r.toggleSelected(!!v)} /></div>}
          {kartu(r.original)}
        </li>)}
      </ul>}
      {kaki && <div className="rounded-xl border bg-muted/30 px-4 py-2.5 text-sm">{kaki(tersaring.map(r => r.original))}</div>}
      {(halaman > 1 || tersaring.length > Math.min(...ukuranPilihan)) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-3">
          <span className="tabular">{tb.rentang(pageIndex * pageSize + 1, Math.min(tersaring.length, (pageIndex + 1) * pageSize), tersaring.length)}</span>
          <label className="flex items-center gap-1.5">
            <span className="hidden sm:inline">{tb.barisPerHalaman}</span>
            <select className="h-9 rounded-md border bg-card px-2 text-sm text-foreground" value={pageSize} aria-label={tb.barisPerHalaman}
              onChange={e => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}>
              {ukuranPilihan.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        {halaman > 1 && <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="hidden sm:inline-flex" onClick={() => tabel.firstPage()} disabled={!tabel.getCanPreviousPage()} aria-label={tb.pertama}><ChevronsLeft /></Button>
          <Button type="button" variant="outline" size="icon" onClick={() => tabel.previousPage()} disabled={!tabel.getCanPreviousPage()} aria-label={tb.sebelumnya}><ChevronLeft /></Button>
          <span className="px-2 tabular">{tb.halamanKe(pageIndex + 1, halaman)}</span>
          <Button type="button" variant="outline" size="icon" onClick={() => tabel.nextPage()} disabled={!tabel.getCanNextPage()} aria-label={tb.berikutnya}><ChevronRight /></Button>
          <Button type="button" variant="outline" size="icon" className="hidden sm:inline-flex" onClick={() => tabel.lastPage()} disabled={!tabel.getCanNextPage()} aria-label={tb.terakhir}><ChevronsRight /></Button>
        </div>}
      </div>}
    </>}
  </div>;
}

function SaringPilihan({ judul, opsi, v, onUbah }: { judul: string; opsi: { nilai: string; label: string; n: number }[]; v: string[]; onUbah: (v: string[]) => void }) {
  const tb = useT().pola.tabel;
  const [cari, setCari] = useState('');
  const tampil = opsi.filter(o => !cari || o.label.toLowerCase().includes(cari.toLowerCase()));
  const balik = (x: string) => onUbah(v.includes(x) ? v.filter(y => y !== x) : [...v, x]);
  return <Popover>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" className={cn('h-11 border-dashed md:h-9', v.length > 0 && 'border-solid border-primary/40 bg-secondary')}>
        <ListFilter />{judul}{v.length > 0 && <Badge className="ml-0.5 h-5 min-w-5 px-1.5 text-xs tabular">{v.length}</Badge>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-64 p-0">
      {opsi.length > 7 && <div className="border-b p-2"><Input value={cari} onChange={e => setCari(e.target.value)} placeholder={tb.cariOpsi} aria-label={tb.cariOpsi} className="h-9" /></div>}
      <ul className="max-h-72 overflow-y-auto p-1" aria-label={judul}>
        {tampil.length === 0 && <li className="px-2 py-3 text-center text-sm text-muted-foreground">{tb.tidakAdaOpsi}</li>}
        {tampil.map(o => <li key={o.nilai}>
          <label className={cn('flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent', o.n === 0 && !v.includes(o.nilai) && 'opacity-50')}>
            <Checkbox checked={v.includes(o.nilai)} onCheckedChange={() => balik(o.nilai)} />
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            <span className="text-xs text-muted-foreground tabular">{o.n}</span>
          </label>
        </li>)}
      </ul>
      {v.length > 0 && <div className="border-t p-1"><Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => onUbah([])}>{tb.hapusPilihan}</Button></div>}
    </PopoverContent>
  </Popover>;
}

function SaringRentang<T>({ s, v, onUbah }: { s: Saring<T> & { jenis: 'rentang' }; v: { min?: number; max?: number } | undefined; onUbah: (v: { min?: number; max?: number } | undefined) => void }) {
  const tb = useT().pola.tabel;
  const [min, setMin] = useState(v?.min?.toString() ?? '');
  const [max, setMax] = useState(v?.max?.toString() ?? '');
  useEffect(() => { setMin(v?.min?.toString() ?? ''); setMax(v?.max?.toString() ?? ''); }, [v?.min, v?.max]);
  const [salah, setSalah] = useState(false);
  const terapkan = () => {
    const a = bacaAngka(min), b = bacaAngka(max);
    if (Number.isNaN(a) || Number.isNaN(b)) { setSalah(true); return; }
    setSalah(false);
    onUbah(a === undefined && b === undefined ? undefined : { ...(a !== undefined ? { min: a } : {}), ...(b !== undefined ? { max: b } : {}) });
  };
  const isi = aktif(v);
  return <Popover>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" className={cn('h-11 border-dashed md:h-9', isi && 'border-solid border-primary/40 bg-secondary')}><ListFilter />{s.judul}</Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="grid w-64 gap-3">
      <form className="grid gap-3" onSubmit={e => { e.preventDefault(); terapkan(); }}>
        <div className="flex items-end gap-2">
          <label className="grid flex-1 gap-1 text-xs text-muted-foreground">{tb.dari}<Input inputMode="decimal" value={min} aria-invalid={salah || undefined} onChange={e => setMin(e.target.value)} className="h-9" /></label>
          <span className="pb-2 text-muted-foreground">–</span>
          <label className="grid flex-1 gap-1 text-xs text-muted-foreground">{tb.sampai}<Input inputMode="decimal" value={max} aria-invalid={salah || undefined} onChange={e => setMax(e.target.value)} className="h-9" /></label>
          {s.satuan && <span className="pb-2 text-sm text-muted-foreground">{s.satuan}</span>}
        </div>
        {salah && <p role="alert" className="text-xs text-destructive">{tb.bukanAngka}</p>}
        <div className="flex gap-2">
          {isi && <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={() => onUbah(undefined)}>{tb.hapusPilihan}</Button>}
          <Button type="submit" size="sm" className="flex-1">{tb.terapkan}</Button>
        </div>
      </form>
    </PopoverContent>
  </Popover>;
}

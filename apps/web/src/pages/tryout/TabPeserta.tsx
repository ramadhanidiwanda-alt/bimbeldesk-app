/* Participants tab: who has not started, who is working, who finished; unlock devices or erase an attempt. */
import { useMemo, useState } from 'react';
import { Lock, MoreHorizontal, RotateCcw, Unlock, Users } from 'lucide-react';
import { pesanGalat, post, tglJam } from '../../api';
import { Galat, InisialAvatar, Konfirmasi, Kosong, Tombol, useToast } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { KepalaUrut, pilihKolom, TabelData, type ColumnDef } from '@/components/pola/TabelData';
import { useT } from '@/i18n';
import { KonfirmasiTerkendali, StatusPesertaBadge, type Peserta, type TryoutDetail } from './bersama';

const URUT: Record<Peserta['status'], number> = { mengerjakan: 0, belum: 1, selesai: 2 };
/** Seconds from start to finish (or to now while working); null before starting. */
const durasi = (x: Peserta) => x.mulaiPada ? Math.max(0, Math.round(((x.selesaiPada ? Date.parse(x.selesaiPada) : Date.now()) - Date.parse(x.mulaiPada)) / 1000)) : null;

export function TabPeserta({ d, muat }: { d: TryoutDetail; muat: () => Promise<void> }) {
  const t = useT();
  const p = t.tryout.peserta;
  const x = t.tryout.tabel;
  const { tampil } = useToast();
  const [tanya, setTanya] = useState<{ jenis: 'reset' | 'ulang'; peserta: Peserta } | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  const jalankan = async (pesertaId: string, ulang: boolean) => {
    setGalat(null);
    try { await post(`/api/tryout-peserta/${pesertaId}/reset`, { ulang }); tampil(ulang ? p.ulangToast : p.resetToast); await muat(); }
    catch (e) { setGalat(pesanGalat(e)); }
  };
  const resetBanyak = async (daftar: Peserta[], bersihkan: () => void) => {
    setGalat(null);
    let n = 0;
    try { for (const y of daftar) { await post(`/api/tryout-peserta/${y.id}/reset`, { ulang: false }); n++; } }
    catch (e) { setGalat(pesanGalat(e)); }
    if (n) tampil(x.resetMassalToast(n));
    bersihkan(); await muat();
  };

  const menu = (y: Peserta) => (y.terkunci || y.mulaiPada) ? <DropdownMenu>
    <DropdownMenuTrigger asChild><Tombol varian="hantu" kecil aria-label={p.aksi(y.nama)} className="size-8 p-0"><MoreHorizontal className="size-4" /></Tombol></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      {y.terkunci && <DropdownMenuItem onSelect={() => setTanya({ jenis: 'reset', peserta: y })}><Unlock />{p.reset}</DropdownMenuItem>}
      {y.mulaiPada && <DropdownMenuItem variant="destructive" onSelect={() => setTanya({ jenis: 'ulang', peserta: y })}><RotateCcw />{p.ulang}</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu> : null;
  const kunci = (y: Peserta) => y.terkunci
    ? <Badge variant="outline" title={p.terkunciKet} className="gap-1 text-muted-foreground"><Lock className="size-3" aria-hidden />{p.terkunci}</Badge>
    : <span className="text-muted-foreground">{x.bebas}</span>;
  const waktu = (v: string | null) => v ? <span className="whitespace-nowrap text-muted-foreground">{tglJam(v)}</span> : <span className="text-muted-foreground">-</span>;

  const kolom = useMemo<ColumnDef<Peserta>[]>(() => [
    pilihKolom<Peserta>(),
    { accessorKey: 'nama', enableHiding: false, header: ({ column }) => <KepalaUrut column={column} judul={x.nama} />,
      cell: ({ row: { original: y } }) => <span className="flex items-center gap-2.5"><InisialAvatar nama={y.nama} ukuran="sm" /><span className="font-medium">{y.nama}</span></span> },
    { id: 'jenjang', accessorFn: y => y.jenjang ?? '', meta: { judul: x.jenjang }, header: ({ column }) => <KepalaUrut column={column} judul={x.jenjang} />,
      cell: ({ row: { original: y } }) => y.jenjang ?? <span className="text-muted-foreground">-</span> },
    { id: 'status', accessorFn: y => URUT[y.status], meta: { judul: x.status }, header: ({ column }) => <KepalaUrut column={column} judul={x.status} />,
      cell: ({ row: { original: y } }) => <StatusPesertaBadge s={y.status} /> },
    { id: 'terkunci', accessorFn: y => (y.terkunci ? 1 : 0), meta: { judul: x.perangkat }, header: ({ column }) => <KepalaUrut column={column} judul={x.perangkat} />,
      cell: ({ row: { original: y } }) => kunci(y) },
    { id: 'mulaiPada', accessorFn: y => y.mulaiPada ?? '', meta: { judul: x.mulai }, header: ({ column }) => <KepalaUrut column={column} judul={x.mulai} />, cell: ({ row: { original: y } }) => waktu(y.mulaiPada) },
    { id: 'selesaiPada', accessorFn: y => y.selesaiPada ?? '', meta: { judul: x.selesai }, header: ({ column }) => <KepalaUrut column={column} judul={x.selesai} />, cell: ({ row: { original: y } }) => waktu(y.selesaiPada) },
    { id: 'durasi', accessorFn: y => durasi(y) ?? -1, meta: { judul: x.durasi, kanan: true }, header: ({ column }) => <KepalaUrut column={column} judul={x.durasi} kanan />,
      cell: ({ row: { original: y } }) => { const s = durasi(y); return s === null ? <span className="text-muted-foreground">-</span> : t.tryout.durasi(s); } },
    { id: 'aksi', enableSorting: false, enableHiding: false, header: () => <span className="sr-only">{x.aksi}</span>, cell: ({ row: { original: y } }) => menu(y) },
  ], [t]);

  if (d.peserta.length === 0) return <Kosong ikon={Users} judul={p.kosong} ket={p.kosongKet} />;
  const n = (s: Peserta['status']) => d.peserta.filter(y => y.status === s).length;

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <div className="grid gap-0.5">
      <p className="text-sm font-medium tabular">{p.ringkas(n('belum'), n('mengerjakan'), n('selesai'))}</p>
      {d.status === 'dibuka' && <p className="text-xs text-muted-foreground">{p.segarOtomatis}</p>}
    </div>
    <Galat teks={galat} />
    <TabelData data={d.peserta} kolom={kolom} idBaris={y => y.id} simpanKe={`tryout-peserta:${d.id}`}
      urutAwal={[{ id: 'status', desc: false }, { id: 'nama', desc: false }]} sembunyiAwal={['jenjang']}
      cari={{ placeholder: x.cariPeserta, kolom: ['nama'] }}
      saring={[
        { id: 'status', judul: x.status, nilai: y => y.status, opsi: (['belum', 'mengerjakan', 'selesai'] as const).map(s => ({ nilai: s, label: t.tryout.statusPeserta[s] ?? s })) },
        { id: 'perangkat', judul: x.perangkat, nilai: y => (y.terkunci ? 'terkunci' : 'bebas'), opsi: [{ nilai: 'terkunci', label: x.terkunci }, { nilai: 'bebas', label: x.bebas }] },
        { id: 'jenjang', judul: x.jenjang, nilai: y => y.jenjang },
      ]}
      bisaDipilih={y => y.terkunci}
      aksiMassal={(dipilih, bersihkan) => <Konfirmasi pesan={x.resetMassalTanya(dipilih.length)} yaLabel={x.resetMassal(dipilih.length)} onYa={() => resetBanyak(dipilih, bersihkan)}>
        {minta => <Tombol kecil varian="utama" onClick={minta}><Unlock className="size-4" />{x.resetMassal(dipilih.length)}</Tombol>}
      </Konfirmasi>}
      ekspor={{ nama: x.berkasPeserta(d.judul.replace(/[^\w-]+/g, '-').toLowerCase()), kolom: [
        { judul: x.nama, nilai: y => y.nama }, { judul: x.jenjang, nilai: y => y.jenjang ?? '' }, { judul: x.status, nilai: y => t.tryout.statusPeserta[y.status] ?? y.status },
        { judul: x.perangkat, nilai: y => (y.terkunci ? x.terkunci : x.bebas) }, { judul: x.mulai, nilai: y => y.mulaiPada ? tglJam(y.mulaiPada) : '' },
        { judul: x.selesai, nilai: y => y.selesaiPada ? tglJam(y.selesaiPada) : '' }, { judul: x.durasi, nilai: y => { const s = durasi(y); return s === null ? '' : t.tryout.durasi(s); } },
      ] }}
      kartu={y => <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 pr-12 shadow-xs">
        <InisialAvatar nama={y.nama} ukuran="sm" />
        <div className="grid min-w-0 flex-1 gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{y.nama}</span>
            <StatusPesertaBadge s={y.status} />
            {y.terkunci && kunci(y)}
          </span>
          {(y.selesaiPada || y.mulaiPada) && <span className="text-xs text-muted-foreground">{y.selesaiPada ? p.selesai(tglJam(y.selesaiPada)) : p.mulai(tglJam(y.mulaiPada!))}</span>}
        </div>
        {menu(y)}
      </div>} />
    <KonfirmasiTerkendali buka={!!tanya} setBuka={v => { if (!v) setTanya(null); }} bahaya={tanya?.jenis === 'ulang'}
      pesan={tanya ? (tanya.jenis === 'ulang' ? p.ulangTanya(tanya.peserta.nama) : p.resetTanya(tanya.peserta.nama)) : ''}
      yaLabel={tanya?.jenis === 'ulang' ? p.ulang : p.reset}
      onYa={async () => { if (tanya) await jalankan(tanya.peserta.id, tanya.jenis === 'ulang'); }} />
  </div>;
}

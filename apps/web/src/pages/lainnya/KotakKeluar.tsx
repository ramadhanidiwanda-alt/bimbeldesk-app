import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Ban, CheckCheck, ChevronRight, Inbox, Info, SquareArrowOutUpRight } from 'lucide-react';
import { Data, Galat, InisialAvatar, Konfirmasi, Kosong, Layar, Status, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { post, pesanKode, tampilNomor } from '../../api';
import { kamusAktif, useT } from '@/i18n';
import { KerangkaTabel } from '@/components/pola/Ringan';
import { KepalaUrut, pilihKolom, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Gelembung, LembarSamping, waktu } from './umum';

interface Kiriman {
  id: string; pemicu: string; tujuan: string; teks: string; status: string; alasan: string | null;
  kirimSetelah: string | null; dikirimPada: string | null; dibuatPada: string; waliNama: string | null; tautanManual: string | null;
}
const FILTER = ['semua', 'antre', 'gagal', 'tidak_pasti'];

/** A reason code from the server becomes a short sentence. */
function namaAlasan(a: string | null): string | null {
  const x = kamusAktif().lainnya.kotak;
  if (!a) return null;
  if (a === 'KEDALUWARSA') return x.alasanKedaluwarsa;
  if (a === 'MANUAL') return x.alasanManual;
  const p = pesanKode(a);
  if (p) return p;
  if (a.startsWith('GOWA_')) return x.alasanDitolak;
  return x.alasanLain;
}
/** Status label specific to the outbox: "antre" reads as "Waiting to send". */
function StatusKiriman({ s }: { s: string }) {
  const x = useT().lainnya.kotak;
  return s === 'antre' ? <Badge variant="outline" className="border-primary/20 bg-secondary font-medium text-primary">{x.menungguDikirim}</Badge> : <Status s={s} />;
}
const penerimaDari = (k: Kiriman) => k.waliNama ?? tampilNomor(k.tujuan);
const iniWaktu = (k: Kiriman) => k.status === 'terkirim' ? k.dikirimPada : k.status === 'antre' ? k.kirimSetelah : k.dibuatPada;
const labelWaktu = (k: Kiriman) => { const x = kamusAktif().lainnya.kotak; return k.status === 'terkirim' ? x.labelDikirim : k.status === 'antre' ? x.labelDijadwalkan : x.labelDibuat; };

export default function Halaman() {
  const t = useT();
  const x = t.lainnya.kotak;
  const namaPemicu = (p: string) => t.lainnya.umum.pemicu[p] ?? p;
  const { pengelola } = useSaya();
  const { tampil } = useToast();
  const [sp, setSp] = useSearchParams();
  const s = sp.get('status') ?? '';
  const status = FILTER.some(f => f === s && f !== 'semua') ? s : '';
  const hasil = useData<Kiriman[]>(pengelola ? '/api/wa-kiriman' : null);
  const [buka, setBuka] = useState<Kiriman | null>(null);
  const massal = useAksi();

  const semua = hasil.data ?? [];
  const jumlah = (n: string) => n === 'semua' ? semua.length : semua.filter(k => k.status === n).length;
  const tampilData = useMemo(() => status ? semua.filter(k => k.status === status) : semua, [semua, status]);

  const kolom = useMemo<ColumnDef<Kiriman>[]>(() => [
    pilihKolom<Kiriman>(),
    { id: 'waktu', accessorFn: k => iniWaktu(k) ?? '', header: ({ column }) => <KepalaUrut column={column} judul={x.kolomWaktu} />,
      cell: ({ row: { original: k } }) => <span className="grid gap-0.5"><span className="tabular">{waktu(iniWaktu(k))}</span><span className="text-xs text-muted-foreground">{labelWaktu(k)}</span></span> },
    { id: 'penerima', accessorFn: penerimaDari, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomPenerima} />,
      cell: ({ row: { original: k } }) => <span className="flex items-center gap-2.5"><InisialAvatar nama={penerimaDari(k)} ukuran="sm" />
        <span className="grid min-w-0"><span className="truncate font-medium">{penerimaDari(k)}</span>{k.waliNama && <span className="text-xs tabular text-muted-foreground">{tampilNomor(k.tujuan)}</span>}</span></span> },
    { id: 'jenis', accessorFn: k => namaPemicu(k.pemicu), meta: { judul: x.kolomJenis }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomJenis} />,
      cell: ({ row: { original: k } }) => <Badge variant="secondary" className="font-medium">{namaPemicu(k.pemicu)}</Badge> },
    { accessorKey: 'status', meta: { judul: x.kolomStatus }, header: ({ column }) => <KepalaUrut column={column} judul={x.kolomStatus} />, cell: ({ row: { original: k } }) => <StatusKiriman s={k.status} /> },
    { id: 'alasan', meta: { judul: x.kolomAlasan }, header: x.kolomAlasan, enableSorting: false,
      cell: ({ row: { original: k } }) => <span className="line-clamp-2 max-w-64 text-muted-foreground">{namaAlasan(k.alasan) ?? (k.status === 'tidak_pasti' ? x.belumAdaKepastian : '-')}</span> },
  ], [t]);
  const saring = useMemo<Saring<Kiriman>[]>(() => [
    { id: 'jenis', judul: x.kolomJenis, nilai: k => k.pemicu, label: namaPemicu },
    { id: 'alasan', judul: x.kolomAlasan, nilai: k => k.alasan, label: v => namaAlasan(v) ?? v },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t]);

  const batalkanBanyak = async (dipilih: Kiriman[], bersihkan: () => void) => {
    let ok = 0, gagal = 0;
    for (const k of dipilih) {
      const r = await massal.jalankan(() => post(`/api/wa-kiriman/${k.id}/batal`));
      if (r === undefined) gagal++; else ok++;
    }
    bersihkan();
    tampil(gagal === 0 ? x.massalSemua(ok) : x.massalSebagian(ok, gagal));
    await hasil.muat();
  };

  return <Layar judul={x.judul} ket={x.ket} kembali="/whatsapp" kembaliTeks={x.kembali} lebar="penuh">
    {!pengelola ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} /> : <>
      <Tabs value={status || 'semua'} onValueChange={v => setSp(v === 'semua' ? {} : { status: v }, { replace: true })}>
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-fit" aria-label={x.saring}>
          {FILTER.map(f => <TabsTrigger key={f} value={f} className="min-h-9 flex-none gap-2 px-3">
            {x.filter[f]}<Badge variant="secondary" className="h-5 min-w-5 justify-center px-1.5 tabular">{jumlah(f)}</Badge>
          </TabsTrigger>)}
        </TabsList>
      </Tabs>
      <Alert>
        <Info />
        <AlertTitle>{x.artiBelumPastiJudul}</AlertTitle>
        <AlertDescription>{x.artiBelumPasti}</AlertDescription>
      </Alert>
      <Galat teks={massal.galat} />
      {hasil.data === null && !hasil.galat ? <KerangkaTabel /> : <Data hasil={hasil}>
        {() => <TabelData data={tampilData} kolom={kolom} idBaris={k => k.id} bisaDipilih={k => k.status === 'antre'} onBaris={setBuka} urutAwal={[{ id: 'waktu', desc: true }]}
          saring={saring} simpanKe="wa-kotak-keluar"
          cari={{ placeholder: x.cariPlaceholder, kolom: ['waliNama', 'tujuan', 'teks'] }}
          kosong={<Kosong ikon={Inbox} judul={status ? x.kosongJudulFilter : x.kosongJudul} ket={status ? x.kosongKetFilter : x.kosongKet} />}
          kartu={k => <KartuHp k={k} onBuka={() => setBuka(k)} />}
          aksiMassal={(dipilih, bersihkan) => {
            const antre = dipilih.filter(k => k.status === 'antre');
            return <Konfirmasi bahaya sibuk={massal.sibuk} judul={x.batalkanJudul} pesan={x.batalkanPesan(antre.length)} yaLabel={x.batalkanYa} tidakLabel={x.batalkanTidak} onYa={() => batalkanBanyak(antre, bersihkan)}>
              {minta => <Tombol varian="bahaya" kecil disabled={antre.length === 0} onClick={minta}><Ban />{x.batalkanAntrean(antre.length)}</Tombol>}
            </Konfirmasi>;
          }} />}
      </Data>}
      {buka && <Rincian k={buka} tutup={() => setBuka(null)} muat={hasil.muat} />}
    </>}
  </Layar>;
}

function KartuHp({ k, onBuka }: { k: Kiriman; onBuka: () => void }) {
  const t = useT();
  const penerima = penerimaDari(k);
  return <button type="button" onClick={onBuka} className="grid w-full gap-2 rounded-xl border bg-card p-4 pr-12 text-left shadow-xs transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring">
    <span className="flex items-center gap-3">
      <InisialAvatar nama={penerima} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-sm font-semibold">{penerima}</span>
        <span className="text-xs text-muted-foreground">{labelWaktu(k)} <span className="tabular">{waktu(iniWaktu(k))}</span></span>
      </span>
    </span>
    <span className="flex flex-wrap items-center gap-2"><StatusKiriman s={k.status} /><Badge variant="secondary" className="font-medium">{t.lainnya.umum.pemicu[k.pemicu] ?? k.pemicu}</Badge></span>
    <span className="line-clamp-2 whitespace-pre-line break-words text-sm text-foreground/80">{k.teks}</span>
    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{namaAlasan(k.alasan) ?? ''}</span><ChevronRight aria-hidden className="size-4 shrink-0" /></span>
  </button>;
}

function Rincian({ k, tutup, muat }: { k: Kiriman; tutup: () => void; muat: () => Promise<void> }) {
  const t = useT();
  const x = t.lainnya.kotak;
  const { tampil } = useToast();
  const aksi = useAksi();
  const penerima = penerimaDari(k);
  // Sign-in link messages contain a secret token: no manual send from the outbox (resend from the Team menu).
  const bisaManual = ['gagal', 'tidak_pasti', 'batal'].includes(k.status) && !!k.tautanManual;
  const alasan = namaAlasan(k.alasan);

  const batalkan = async () => {
    const ok = await aksi.jalankan(() => post(`/api/wa-kiriman/${k.id}/batal`));
    if (ok) { tampil(x.batalkanToast); tutup(); await muat(); }
  };
  const tandai = async () => {
    const ok = await aksi.jalankan(() => post(`/api/wa-kiriman/${k.id}/manual`));
    if (ok) { tampil(x.tandaiToast); tutup(); await muat(); }
  };
  const kaki = (k.status === 'antre' || bisaManual) ? <>
    {bisaManual && <Tombol varian="utama" onClick={() => window.open(k.tautanManual!, '_blank', 'noopener,noreferrer')}><SquareArrowOutUpRight />{x.kirimManual}</Tombol>}
    {bisaManual && <Konfirmasi sibuk={aksi.sibuk} pesan={x.tandaiTanya} yaLabel={x.tandaiYa} onYa={tandai}>
      {minta => <Tombol onClick={minta}><CheckCheck />{x.tandaiTerkirim}</Tombol>}
    </Konfirmasi>}
    {k.status === 'antre' && <Konfirmasi bahaya sibuk={aksi.sibuk} pesan={x.batalkanPesanIni} yaLabel={x.batalkanPesanYa} tidakLabel={x.batalkanTidak} onYa={batalkan}>
      {minta => <Tombol varian="bahaya" onClick={minta}><Ban />{x.batalkan}</Tombol>}
    </Konfirmasi>}
  </> : undefined;

  return <LembarSamping buka setBuka={b => { if (!b) tutup(); }} judul={x.rincian} ket={t.lainnya.umum.pemicu[k.pemicu] ?? k.pemicu} kaki={kaki}>
    <div className="flex items-center gap-3">
      <InisialAvatar nama={penerima} ukuran="lg" />
      <div className="grid min-w-0 gap-0.5">
        <p className="truncate text-base font-semibold">{penerima}</p>
        <p className="text-sm tabular text-muted-foreground">{tampilNomor(k.tujuan)}</p>
      </div>
      <span className="ml-auto"><StatusKiriman s={k.status} /></span>
    </div>
    <div className="grid gap-1.5"><p className="text-sm font-medium">{x.isiPesan}</p><Gelembung teks={k.teks} /></div>
    <dl className="grid gap-2 rounded-xl border p-3 text-sm">
      <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.labelDibuat}</dt><dd className="tabular">{waktu(k.dibuatPada)}</dd></div>
      {k.kirimSetelah && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.labelDijadwalkan}</dt><dd className="tabular">{waktu(k.kirimSetelah)}</dd></div>}
      {k.dikirimPada && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.labelDikirim}</dt><dd className="tabular">{waktu(k.dikirimPada)}</dd></div>}
    </dl>
    <Alert><Info /><AlertTitle>{x.artiStatus}</AlertTitle><AlertDescription>{x.penjelasan[k.status] ?? x.statusPesan}{alasan && <> {alasan}</>}</AlertDescription></Alert>
    <Galat teks={aksi.galat} />
  </LembarSamping>;
}

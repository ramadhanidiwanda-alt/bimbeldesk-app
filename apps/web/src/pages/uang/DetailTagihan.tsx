import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { hariIni, pesanGalat, post, rupiah, tampilNomor, tgl } from '../../api';
import { Ban, CalendarClock, ChevronDown, ChevronRight, CreditCard, FilePlus2, HandCoins, MessageCircle, MoreHorizontal, Receipt, Send, Wallet, XCircle, type LucideIcon } from 'lucide-react';
import { Bagian, Data, Galat, InisialAvatar, Konfirmasi, Layar, Status, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianRupiah } from '@/components/pola/IsianAngka';
import { KerangkaDetail } from '@/components/pola/Ringan';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { useT } from '../../i18n';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ingatkan, ringkasIngatkan } from './ingatkan';
import { namaMetode } from '@/kanal';
import { PilihFoto, kirimBukti } from './bukti';
import { kamusDokumen, tglDokumen } from '@/i18n/dokumen';
import { BagianCicilan, BeriDiskon, IkonDiskon, type Cicilan } from './Lancar';

interface Bayar { id: string; nomor: string; jumlah: number; metode: Metode | 'online'; kanal?: string | null; dibayarPada: string; catatan: string | null; dibatalkanPada: string | null; alasanBatal: string | null; }
interface Detail {
  id: string; nomor: string; muridNama: string; waliNama: string; waliMsisdn: string; deskripsi: string; jumlah: number; diskon: number; catatanDiskon: string | null;
  netto: number; dibayar: number; sisa: number; jatuhTempo: string; status: 'belum_bayar' | 'sebagian' | 'lunas' | 'batal'; terlambatHari: number; pembayaran: Bayar[];
  jenisDiskon: string | null; penggantiDari: string | null; cicilan: Cicilan[]; cicilanBerikut: Cicilan | null;
  /** An online payment the parent has started that is not confirmed yet. */
  onlineBerjalan?: { jumlah: number; status: string } | null;
}
type Metode = 'tunai' | 'transfer' | 'lain';

/** Manual reminder message for the guardian, in the guardian's language (not the app language). */
function teksIngat(d: Detail, bahasaWali: 'en' | 'id' | undefined) {
  const td = kamusDokumen(bahasaWali);
  return td.uang.pesanWali.ingat({ wali: d.waliNama, deskripsi: d.deskripsi, murid: d.muridNama, sisa: rupiah(d.sisa), tempo: tglDokumen(td, d.jatuhTempo), telat: d.terlambatHari > 0 });
}

export default function Halaman() {
  const { id = '' } = useParams();
  const t = useT().uang.detail;
  const hasil = useData<Detail>(`/api/tagihan/${id}`);
  return <Layar judul={hasil.data ? t.judulNomor(hasil.data.nomor) : t.judul} lebar="sedang" kembali="/uang" kembaliTeks={t.kembali}>
    {hasil.data === null && hasil.memuat ? <KerangkaDetail /> : <Data hasil={hasil}>{d => <Isi d={d} muat={hasil.muat} />}</Data>}
  </Layar>;
}

function Baris({ label, children, kuat }: { label: ReactNode; children: ReactNode; kuat?: boolean }) {
  return <div className="flex items-baseline justify-between gap-4 py-2">
    <dt className={cn('text-sm', kuat ? 'font-medium' : 'text-muted-foreground')}>{label}</dt>
    <dd className={cn('text-right tabular', kuat && 'font-semibold')}>{children}</dd>
  </div>;
}

function Isi({ d, muat }: { d: Detail; muat: () => Promise<void> }) {
  const kamus = useT();
  const tu = kamus.uang;
  const t = tu.detail;
  const tl = tu.lancar;
  const { saya } = useSaya();
  const [bukaDiskon, setBukaDiskon] = useState(false);
  const tercatat = d.pembayaran.filter(p => !p.dibatalkanPada);
  const terbuka = d.status === 'belum_bayar' || d.status === 'sebagian';
  const bisaBatal = d.status !== 'batal' && tercatat.length === 0;
  const batal = useAksi();
  const { tampil } = useToast();
  const [sp, setSp] = useSearchParams();
  const [bukaBayar, setBukaBayar] = useState(() => sp.get('bayar') === '1' && (d.status === 'belum_bayar' || d.status === 'sebagian'));
  const ingat = useAksi();
  const telat = terbuka && d.terlambatHari > 0;
  const tutupBayar = (b: boolean) => { setBukaBayar(b); if (!b && sp.has('bayar')) { const n = new URLSearchParams(sp); n.delete('bayar'); setSp(n, { replace: true }); } };
  const kirimIngat = async () => {
    const h = await ingat.jalankan(() => ingatkan([d.id]));
    if (!h) return;
    const { pesan, jenis } = ringkasIngatkan(h);
    tampil(pesan, { jenis });
  };

  return <div className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="grid gap-5 md:gap-6">
      <article aria-label={t.rincian} className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="flex items-start justify-between gap-3 border-b bg-muted/40 px-4 py-3 md:px-6">
          <div className="grid gap-0.5">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t.judul}</span>
            <span className="text-base font-semibold tabular">{d.nomor}</span>
          </div>
          <Status s={d.status} />
        </header>
        <div className="grid gap-5 p-4 md:p-6">
          <div className="flex items-center gap-3">
            <InisialAvatar nama={d.waliNama} ukuran="lg" />
            <div className="grid min-w-0 gap-0.5">
              <span className="truncate text-lg font-semibold leading-tight">{d.muridNama}</span>
              <span className="truncate text-sm text-muted-foreground">{t.waliKontak(d.waliNama, tampilNomor(d.waliMsisdn))}</span>
            </div>
          </div>
          <div className="grid gap-0.5">
            <h2 className="text-base font-semibold">{d.deskripsi}</h2>
            <p className={cn('flex items-center gap-1.5 text-sm', telat ? 'font-medium text-destructive' : 'text-muted-foreground')}>
              <CalendarClock className="size-4" />
              <span className="tabular">{d.cicilanBerikut
                ? tl.berikut(d.cicilanBerikut.ke, rupiah(d.cicilanBerikut.sisa), tgl(d.cicilanBerikut.jatuhTempo))
                : t.jatuhTempoBaris(tgl(d.jatuhTempo), telat ? d.terlambatHari : 0)}</span>
            </p>
            {d.penggantiDari && <Link to={`/uang/tagihan/${d.penggantiDari}`} className="text-xs text-muted-foreground underline-offset-2 hover:underline">{tl.pengganti}</Link>}
          </div>
          <Separator />
          <dl className="divide-y">
            {d.diskon > 0 && <>
              <Baris label={t.hargaAwal}>{rupiah(d.jumlah)}</Baris>
              <Baris label={<>{d.jenisDiskon && <span className="mr-1.5 inline-flex rounded-md bg-success-soft px-1.5 py-0.5 text-xs font-medium text-success">{tl.jenisDiskon[d.jenisDiskon]}</span>}{t.diskon(d.catatanDiskon)}</>}>
                <span className="text-success">-{rupiah(d.diskon)}</span></Baris>
            </>}
            <Baris label={t.totalTagihan} kuat>{rupiah(d.netto)}</Baris>
            <Baris label={t.sudahDibayar}>{rupiah(d.dibayar)}</Baris>
          </dl>
          <div className={cn('flex items-baseline justify-between gap-3 rounded-xl p-4', d.status === 'lunas' ? 'bg-success-soft text-success' : d.status === 'batal' ? 'bg-muted text-muted-foreground' : telat ? 'bg-danger-soft text-destructive' : 'bg-secondary')}>
            <span className="text-sm font-medium">{d.status === 'lunas' ? t.lunas : d.status === 'batal' ? t.dibatalkan : t.sisa}</span>
            <span className={cn('text-3xl font-semibold tracking-tight tabular', d.status === 'batal' && 'line-through')}>{rupiah(d.sisa)}</span>
          </div>
        </div>
      </article>

      {d.onlineBerjalan && <Alert><CreditCard /><AlertDescription>{(d.onlineBerjalan.status === 'tertahan' ? kamus.bayarOnline.staf.ditahan : kamus.bayarOnline.staf.berjalan)(rupiah(d.onlineBerjalan.jumlah))}</AlertDescription></Alert>}

      {terbuka && <div className="grid gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button size="lg" className="h-12 flex-1 text-base" onClick={() => tutupBayar(true)}><HandCoins data-icon="inline-start" />{t.catatPembayaran}</Button>
          <div className="flex gap-px sm:flex-1">
            <Konfirmasi judul={t.ingatkan} pesan={t.konfirmasiIngat(rupiah(d.sisa), d.waliNama, tampilNomor(d.waliMsisdn))}
              yaLabel={t.kirimPengingat} sibuk={ingat.sibuk} onYa={kirimIngat}>
              {minta => <Button variant="outline" size="lg" className="h-12 flex-1 rounded-r-none" disabled={ingat.sibuk} onClick={minta}><MessageCircle data-icon="inline-start" />{t.ingatkan}</Button>}
            </Konfirmasi>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="lg" className="h-12 w-12 rounded-l-none px-0" aria-label={t.pilihanIngatkan}><ChevronDown /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <a href={`https://wa.me/${d.waliMsisdn}?text=${encodeURIComponent(teksIngat(d, saya.bahasaWali))}`} target="_blank" rel="noopener noreferrer"><Send />{t.kirimSendiri}</a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <Galat teks={ingat.galat} />
        <p className="text-xs text-muted-foreground">{t.otomatis}</p>
      </div>}

      <BagianCicilan id={d.id} netto={d.netto} cicilan={d.cicilan} terbuka={terbuka} jatuhTempo={d.jatuhTempo} muat={muat} />

      <Aktivitas d={d} />
    </div>

    <div className="grid gap-5 md:gap-6 lg:sticky lg:top-20">
      <Bagian judul={t.pembayaran} ket={d.pembayaran.length > 0 ? t.tercatatN(tercatat.length) : undefined}
        aksi={bisaBatal ? <Konfirmasi bahaya pesan={t.konfirmasiBatal(d.nomor, rupiah(d.netto), d.muridNama)} yaLabel={t.yaBatal} sibuk={batal.sibuk}
          onYa={async () => { if (await batal.jalankan(() => post(`/api/tagihan/${d.id}/batal`))) { tampil(t.dibatalkanToast); await muat(); } }}>
          {minta => <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t.aksiLain}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {d.jumlah > 0 && <DropdownMenuItem onSelect={() => setBukaDiskon(true)}><IkonDiskon />{tl.beriDiskon}</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={minta}><Ban />{t.batalkanTagihan}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </Konfirmasi> : undefined}>
        <Galat teks={batal.galat} />
        {d.pembayaran.length === 0
          ? <div className="grid justify-items-center gap-2 py-4 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><Wallet className="size-5" /></span>
            <p className="text-sm text-muted-foreground">{t.belumAdaBayar}</p>
          </div>
          : <ol className="relative grid gap-1 before:absolute before:bottom-4 before:left-[0.95rem] before:top-4 before:w-px before:bg-border">
            {d.pembayaran.map(p => <li key={p.id}>
              <Link to={`/uang/kuitansi/${p.id}`} className="relative flex items-start gap-3 rounded-lg p-2 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
                <span className={cn('relative z-10 grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-card', p.dibatalkanPada ? 'bg-muted text-muted-foreground' : 'bg-success-soft text-success')}><Receipt className="size-3.5" /></span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className={cn('font-semibold tabular', p.dibatalkanPada && 'text-muted-foreground line-through')}>{rupiah(p.jumlah)}</span>
                  <span className="text-xs text-muted-foreground"><span className="tabular">{tgl(p.dibayarPada)}</span>, {namaMetode(kamus, p.metode, p.kanal)}</span>
                  <span className="text-xs text-muted-foreground tabular">{p.nomor}{p.dibatalkanPada ? t.pembayaranDibatalkan : ''}</span>
                </span>
                <ChevronRight className="mt-1.5 size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>)}
          </ol>}
      </Bagian>
    </div>

    {terbuka && <FormBayar d={d} muat={muat} buka={bukaBayar} setBuka={tutupBayar} />}
    {bisaBatal && bukaDiskon && <BeriDiskon id={d.id} jumlah={d.jumlah} buka={bukaDiskon} setBuka={setBukaDiskon} />}
  </div>;
}

type Kejadian = { kunci: string; ikon: LucideIcon; nada: 'ok' | 'bad' | 'info' | ''; judul: ReactNode; waktu?: string | null; ket?: ReactNode; ke?: string };

/** Invoice history: issued, payments, and cancellation, from the data already loaded. */
function Aktivitas({ d }: { d: Detail }) {
  const kamus = useT();
  const tu = kamus.uang;
  const t = tu.detail;
  const bayar: Kejadian[] = d.pembayaran.map(p => ({
    kunci: p.id, ikon: Receipt, nada: p.dibatalkanPada ? '' : 'ok', waktu: p.dibayarPada, ke: `/uang/kuitansi/${p.id}`,
    judul: <span className="tabular">{t.kejadian.pembayaranTercatat(rupiah(p.jumlah))}</span>,
    ket: <span className="tabular">{t.kejadian.kuitansi(namaMetode(kamus, p.metode, p.kanal), p.nomor)}</span>,
  }));
  const batalBayar: Kejadian[] = d.pembayaran.filter(p => p.dibatalkanPada).map(p => ({
    kunci: `b-${p.id}`, ikon: XCircle, nada: 'bad', waktu: p.dibatalkanPada, judul: t.kejadian.pembayaranDibatalkan, ket: p.alasanBatal ? t.kejadian.alasan(p.alasanBatal) : undefined,
  }));
  const urut = [...bayar, ...batalBayar].sort((a, b) => String(a.waktu).localeCompare(String(b.waktu)));
  const semua: Kejadian[] = [
    { kunci: 'terbit', ikon: FilePlus2, nada: 'info', judul: t.kejadian.terbit, ket: t.kejadian.terbitKet(d.deskripsi, rupiah(d.netto)) },
    ...urut,
    ...(d.status === 'batal' ? [{ kunci: 'batal', ikon: Ban, nada: 'bad' as const, judul: t.kejadian.tagihanDibatalkan, ket: t.kejadian.tagihanDibatalkanKet }] : []),
  ];
  return <Bagian judul={t.aktivitas}>
    <ol className="relative grid gap-4 before:absolute before:bottom-3 before:left-[0.95rem] before:top-3 before:w-px before:bg-border">
      {semua.map(k => {
        const isi = <>
          <span className={cn('relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-card',
            k.nada === 'ok' ? 'bg-success-soft text-success' : k.nada === 'bad' ? 'bg-danger-soft text-destructive' : k.nada === 'info' ? 'bg-secondary text-primary' : 'bg-muted text-muted-foreground')}><k.ikon className="size-4" /></span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-sm font-medium">{k.judul}</span>
            {k.ket && <span className="text-xs text-muted-foreground">{k.ket}</span>}
            {k.waktu && <span className="text-xs text-muted-foreground tabular">{tgl(k.waktu)}</span>}
          </span>
        </>;
        return <li key={k.kunci}>{k.ke
          ? <Link to={k.ke} className="-m-1 flex items-start gap-3 rounded-lg p-1 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">{isi}</Link>
          : <div className="flex items-start gap-3">{isi}</div>}</li>;
      })}
    </ol>
  </Bagian>;
}

function FormBayar({ d, muat, buka, setBuka }: { d: Detail; muat: () => Promise<void>; buka: boolean; setBuka: (b: boolean) => void }) {
  const tu = useT().uang;
  const tb = tu.bayar;
  const aksi = useAksi();
  const { tampil } = useToast();
  const [jumlah, setJumlah] = useState<number | null>(d.sisa);
  const [metode, setMetode] = useState<Metode>('tunai');
  const [tanggal, setTanggal] = useState(hariIni());
  const [foto, setFoto] = useState<string | null>(null);
  const [kunciFoto, setKunciFoto] = useState(0);
  const [coba, setCoba] = useState(false);
  useEffect(() => { setJumlah(d.sisa); }, [d.sisa]);

  const g = {
    jumlah: jumlah == null || jumlah < 1 ? tb.galatJumlah : jumlah > d.sisa ? tb.melebihi(rupiah(d.sisa)) : null,
    tanggal: !tanggal ? tb.galatTanggal : tanggal > hariIni() ? tb.masaDepan : null,
  };
  const ada = Object.values(g).some(Boolean);

  const kirim = async () => {
    if (jumlah == null) return;
    const h = await aksi.jalankan(() => post<{ id: string; nomor: string }>(`/api/tagihan/${d.id}/bayar`, { jumlah, metode, dibayarPada: tanggal }));
    if (!h) return;
    let pesan = tb.tercatat(rupiah(jumlah), h.nomor);
    if (foto) {
      try { await kirimBukti(h.id, foto); } catch (e) { pesan += tb.buktiGagal(pesanGalat(e)); }
    }
    tampil(pesan);
    setFoto(null); setKunciFoto(k => k + 1); setCoba(false); setBuka(false);
    await muat();
  };

  return <DialogResponsif buka={buka} setBuka={setBuka} judul={tb.judul}
    ket={tb.ket(rupiah(d.sisa), d.waliNama)}
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{tb.batal}</Tombol>
      <Konfirmasi pesan={tb.konfirmasi(rupiah(jumlah ?? 0), d.waliNama)}
        yaLabel={tb.ya} sibuk={aksi.sibuk} onYa={kirim}>
        {minta => <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => { setCoba(true); if (!ada) minta(); }}>{tb.judul}</Tombol>}
      </Konfirmasi>
    </>}>
    <form noValidate className="grid gap-4" onSubmit={e => e.preventDefault()}>
      <IsianRupiah label={tb.jumlah} nilai={jumlah} onUbah={setJumlah} galat={coba ? g.jumlah : null} />
      <div className="grid gap-1.5">
        <span className="text-sm font-medium" id="cara-bayar">{tb.caraBayar}</span>
        <ToggleGroup type="single" variant="outline" aria-labelledby="cara-bayar" value={metode} onValueChange={v => setMetode((v || metode) as Metode)}
          className="grid w-full grid-cols-1 gap-1 rounded-lg bg-muted/60 p-1 shadow-none min-[360px]:grid-cols-3 *:data-[slot=toggle-group-item]:h-10 *:data-[slot=toggle-group-item]:flex-1 *:data-[slot=toggle-group-item]:rounded-md! *:data-[slot=toggle-group-item]:border-0 *:data-[slot=toggle-group-item]:text-muted-foreground data-[spacing=0]:*:data-[slot=toggle-group-item]:border-l-0">
          {(['tunai', 'transfer', 'lain'] as Metode[]).map(m => <ToggleGroupItem key={m} value={m} className="font-medium data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm">{tu.metode[m]}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>
      <IsianTanggal label={tb.tanggal} value={tanggal} max={hariIni()} onChange={setTanggal} galat={coba ? g.tanggal : null} />
      <PilihFoto key={kunciFoto} onPilih={setFoto} />
      <Galat teks={aksi.galat} />
    </form>
  </DialogResponsif>;
}

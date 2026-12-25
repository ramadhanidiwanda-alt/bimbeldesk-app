import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Ban, ChevronLeft, ImageUp, MoreHorizontal, Paperclip, Printer, Share2 } from 'lucide-react';
import { post, rupiah } from '../../api';
import { Data, Galat, Isian, Konfirmasi, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { BAHASA, useT, type Bahasa, type Kamus } from '../../i18n';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { KerangkaDetail } from '@/components/pola/Ringan';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { PilihFoto, kirimBukti } from './bukti';
import { kamusDokumen, tglDokumen } from '@/i18n/dokumen';
import { RincianKuitansiLancar, type Cicilan } from './Lancar';
import { namaMetode } from '@/kanal';
import { LogoLembaga, urlLogoStaf } from '@/components/pola/LogoLembaga';

interface Kuitansi {
  id: string; nomor: string; jumlah: number; metode: 'tunai' | 'transfer' | 'lain' | 'online'; kanal?: string | null; dibayarPada: string; dibatalkanPada: string | null; adaBukti: boolean;
  nomorTagihan: string; deskripsi: string; muridNama: string; waliNama: string; lembagaNama: string; lembagaKota: string | null; totalDibayar: number; sisaTagihan: number;
  jumlahTagihan: number; diskon: number; jenisDiskon: string | null; catatanDiskon: string | null; cicilan?: Cicilan[];
}

/** An empty city or a placeholder value is not shown. */
const kotaSah = (k: string | null) => { const t = (k ?? '').trim(); return t.length > 1 && !/^[-.\s]+$/.test(t) && !/^(kota|contoh.*|belum diisi|isi kota|null|undefined)$/i.test(t) ? t : null; };

/** Receipt summary to share via WhatsApp, in the receipt language. Without anyone's phone number. */
const teksBagikan = (k: Kuitansi, td: Kamus) => td.uang.pesanWali.bagikan({
  nomor: k.nomor, lembaga: k.lembagaNama, tanggal: tglDokumen(td, k.dibayarPada), murid: k.muridNama, untuk: k.deskripsi,
  metode: namaMetode(td, k.metode, k.kanal), jumlah: rupiah(k.jumlah), sisa: rupiah(k.sisaTagihan),
});

export default function Halaman() {
  const { id = '' } = useParams();
  const t = useT().uang.kuitansiApp;
  const { saya } = useSaya();
  // Receipt language (the printed paper): defaults to the institution's guardian language, the owner can change it for one session.
  const [bahasa, setBahasa] = useState<Bahasa>(saya.bahasaWali ?? 'id');
  const td = kamusDokumen(bahasa);
  const hasil = useData<Kuitansi>(`/api/pembayaran/${id}`);
  useEffect(() => { document.title = hasil.data ? td.uang.kuitansi.judulDok(hasil.data.nomor) : td.uang.kuitansi.judulDokKosong; }, [hasil.data, td]);
  // Does not use Layar: the Layar header would be printed too, while only the receipt should be printed.
  return <main className="mx-auto grid w-full max-w-2xl content-start gap-5 md:gap-6 print:max-w-none">
    <Link to="/uang" className="-ml-1 inline-flex w-fit items-center gap-1 rounded-md py-1 pr-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring print:hidden"><ChevronLeft className="size-4" />{t.kembali}</Link>
    {hasil.data === null && hasil.memuat ? <KerangkaDetail /> : <Data hasil={hasil}>{k => <Isi k={k} muat={hasil.muat} bahasa={bahasa} setBahasa={setBahasa} td={td} />}</Data>}
  </main>;
}

function Isi({ k, muat, bahasa, setBahasa, td }: { k: Kuitansi; muat: () => Promise<void>; bahasa: Bahasa; setBahasa: (b: Bahasa) => void; td: Kamus }) {
  const t = useT().uang.kuitansiApp;
  const online = useT().bayarOnline.staf;
  const tk = td.uang.kuitansi;
  const { saya } = useSaya();
  const logo = saya.logo?.tampil ? urlLogoStaf(saya.logo.versi) : null;
  const batal = useAksi();
  const unggah = useAksi();
  const { tampil } = useToast();
  const [alasan, setAlasan] = useState('');
  const [alasanGalat, setAlasanGalat] = useState<string | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const [kunciFoto, setKunciFoto] = useState(0);
  const [bukaFoto, setBukaFoto] = useState(false);
  const [bukaBatal, setBukaBatal] = useState(false);

  const sudahBatal = !!k.dibatalkanPada;
  const lunas = !sudahBatal && k.sisaTagihan === 0;
  const kirimBatal = async () => {
    if (await batal.jalankan(() => post(`/api/pembayaran/${k.id}/batal`, { alasan: alasan.trim() }))) { tampil(t.dibatalkan); setBukaBatal(false); await muat(); }
  };
  const kirimFoto = async () => {
    if (!foto) return;
    if (await unggah.jalankan(async () => { await kirimBukti(k.id, foto); return true; })) { tampil(t.fotoTersimpan); setFoto(null); setKunciFoto(n => n + 1); setBukaFoto(false); await muat(); }
  };

  return <>
    <div className="flex flex-wrap items-center gap-2 print:hidden" role="toolbar" aria-label={t.aksi}>
      <Button onClick={() => window.print()}><Printer data-icon="inline-start" />{t.cetak}</Button>
      {!sudahBatal && <Button asChild variant="outline"><a href={`https://wa.me/?text=${encodeURIComponent(teksBagikan(k, td))}`} target="_blank" rel="noopener noreferrer"><Share2 data-icon="inline-start" />{t.bagikan}</a></Button>}
      {k.adaBukti
        ? <Button asChild variant="outline"><a href={`/api/pembayaran/${k.id}/bukti`} target="_blank" rel="noopener noreferrer"><Paperclip data-icon="inline-start" />{t.lihatBukti}</a></Button>
        : !sudahBatal && <Button variant="outline" onClick={() => setBukaFoto(true)}><ImageUp data-icon="inline-start" />{t.unggahBukti}</Button>}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span id="bahasa-kuitansi">{t.bahasa}</span>
        <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="bahasa-kuitansi" value={bahasa} onValueChange={v => { if (v === 'en' || v === 'id') setBahasa(v); }}>
          {BAHASA.map(b => <ToggleGroupItem key={b.kode} value={b.kode}>{b.nama}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>
      {!sudahBatal && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label={t.aksiLain} className="ml-auto"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {k.adaBukti && <><DropdownMenuItem onSelect={() => setBukaFoto(true)}><ImageUp />{t.gantiBukti}</DropdownMenuItem><DropdownMenuSeparator /></>}
          <DropdownMenuItem variant="destructive" onSelect={() => setBukaBatal(true)}><Ban />{t.batalkan}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>

    <article aria-label={tk.aria(k.nomor)} className="relative overflow-hidden rounded-xl border bg-card p-6 shadow-sm sm:p-10 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      {(sudahBatal || lunas) && <span aria-hidden className={cn('pointer-events-none absolute right-5 top-8 -rotate-12 select-none rounded-lg border-4 px-3 py-0.5 text-2xl font-extrabold uppercase tracking-widest opacity-80 sm:right-8 sm:text-3xl',
        sudahBatal ? 'border-destructive text-destructive' : 'border-success text-success')}>{sudahBatal ? tk.stempelBatal : tk.stempelLunas}</span>}
      <header className="grid gap-1 border-b-2 border-foreground pb-4">
        {logo && <LogoLembaga nama={k.lembagaNama} src={logo} ukuran="xl" className="mb-2" />}
        <span className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">{tk.jenis}</span>
        <h1 className="text-2xl font-semibold tracking-tight tabular">{tk.heading(k.nomor)}</h1>
        <span className="text-base font-medium">{k.lembagaNama}</span>
        {kotaSah(k.lembagaKota) && <span className="text-sm text-muted-foreground">{kotaSah(k.lembagaKota)}</span>}
      </header>

      <dl className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-sm">
        <dt className="text-muted-foreground">{tk.tanggal}</dt><dd className="text-right tabular">{tglDokumen(td, k.dibayarPada)}</dd>
        <dt className="text-muted-foreground">{tk.murid}</dt><dd className="text-right font-medium">{k.muridNama}</dd>
        <dt className="text-muted-foreground">{tk.diterimaDari}</dt><dd className="text-right">{k.waliNama}</dd>
        <dt className="text-muted-foreground">{tk.untuk}</dt><dd className="text-right">{k.deskripsi}</dd>
        <dt className="text-muted-foreground">{tk.noTagihan}</dt><dd className="text-right tabular">{k.nomorTagihan}</dd>
        <dt className="text-muted-foreground">{tk.caraBayar}</dt><dd className="text-right">{namaMetode(td, k.metode, k.kanal)}</dd>
      </dl>

      <div className="my-6 grid gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center">
        <span className="text-sm text-muted-foreground">{tk.jumlah}</span>
        <span className={cn('text-4xl font-semibold tracking-tight tabular sm:text-5xl', sudahBatal && 'text-muted-foreground line-through')}>{rupiah(k.jumlah)}</span>
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 border-t pt-4 text-sm">
        <dt className="text-muted-foreground">{tk.totalDibayar}</dt><dd className="text-right tabular">{rupiah(k.totalDibayar)}</dd>
        <dt className="font-medium">{tk.sisa}</dt><dd className="text-right font-semibold tabular">{rupiah(k.sisaTagihan)}</dd>
      </dl>
      <div className="mt-4"><RincianKuitansiLancar k={k} tk={tk} tglDok={s => tglDokumen(td, s)} namaStatus={s => td.umum.status[s as keyof typeof td.umum.status] ?? s} /></div>

      {sudahBatal && <p className="mt-5 rounded-lg bg-danger-soft px-3 py-2 text-sm text-destructive">{tk.dibatalkanPada(tglDokumen(td, k.dibatalkanPada))}</p>}
      <p className="mt-8 text-center text-xs text-muted-foreground">{tk.otomatis}</p>
    </article>

    <DialogResponsif buka={bukaFoto} setBuka={setBukaFoto} judul={k.adaBukti ? t.fotoJudulGanti : t.fotoJudul} lebar="sm"
      ket={t.fotoKet}
      kaki={<Tombol varian="utama" sibuk={unggah.sibuk} disabled={!foto} onClick={() => void kirimFoto()}>{t.simpanFoto}</Tombol>}>
      <PilihFoto key={kunciFoto} onPilih={setFoto} label={t.fotoLabel} />
      <Galat teks={unggah.galat} />
    </DialogResponsif>

    <DialogResponsif buka={bukaBatal} setBuka={setBukaBatal} judul={t.batalJudul} lebar="sm"
      ket={t.batalKet}
      kaki={<Konfirmasi bahaya pesan={t.konfirmasiBatal(rupiah(k.jumlah), k.nomor)}
        yaLabel={t.yaBatal} sibuk={batal.sibuk} onYa={kirimBatal}>
        {minta => <Tombol varian="bahaya" onClick={() => { if (alasan.trim().length < 3) setAlasanGalat(t.alasanGalat); else minta(); }}>{t.batalkan}</Tombol>}
      </Konfirmasi>}>
      {k.metode === 'online' && <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">{online.batalKet}</p>}
      <Isian jenis="teks-panjang" label={t.alasan} value={alasan} maxLength={200} onChange={e => { setAlasan(e.target.value); setAlasanGalat(null); }} galat={alasanGalat} />
      <Galat teks={batal.galat} />
    </DialogResponsif>
  </>;
}

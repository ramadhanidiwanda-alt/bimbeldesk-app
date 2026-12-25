import { useId, useRef, useState } from 'react';
import { Info, Pencil, RotateCcw, TriangleAlert } from 'lucide-react';
import { put } from '../../api';
import { Data, Galat, Kosong, Layar, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { KerangkaTabel } from '@/components/pola/Ringan';
import { kamusDokumen } from '@/i18n/dokumen';
import { useT } from '@/i18n';
import { Gelembung, LembarSamping } from './umum';

/** `bahasa` is the language the message is sent in (parent language for parent triggers, the owner's for staff ones). */
interface Templat { pemicu: string; teks: string; aktif: boolean; bawaan: string; bahasa: 'en' | 'id'; }

const variabelDari = (teks: string) => [...new Set([...teks.matchAll(/\{([a-z_]+)\}/g)].map(m => m[1]!))];
/** Sample values in the language the message is really sent in. */
const contohUntuk = (t: Templat) => kamusDokumen(t.bahasa).lainnya.templat.contoh;
const isi = (teks: string, contoh: Record<string, string>) => teks.replace(/\{([a-z_]+)\}/g, (m, k: string) => contoh[k] ?? m).trim();

export default function Halaman() {
  const x = useT().lainnya.templat;
  const { pengelola } = useSaya();
  const hasil = useData<Templat[]>(pengelola ? '/api/wa-templat' : null);
  return <Layar judul={x.judul} ket={x.ket} kembali="/whatsapp" kembaliTeks={x.kembali} lebar="sedang">
    {!pengelola ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} /> : <>
      <Alert>
        <Info />
        <AlertTitle>{x.placeholderJudul}</AlertTitle>
        <AlertDescription>{x.placeholderKet}</AlertDescription>
      </Alert>
      {hasil.data === null && !hasil.galat ? <KerangkaTabel baris={5} /> : <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong judul={x.kosong} />}>
        {d => <ul className="grid gap-3">{d.map(t => <li key={t.pemicu}><Kartu t={t} /></li>)}</ul>}
      </Data>}
    </>}
  </Layar>;
}

function Kartu({ t }: { t: Templat }) {
  const k = useT().lainnya;
  const x = k.templat;
  const contoh = contohUntuk(t);
  const { tampil } = useToast();
  const aktifAksi = useAksi();
  const [buka, setBuka] = useState(false);
  const [teksSimpan, setTeksSimpan] = useState(t.teks);
  const [aktif, setAktif] = useState(t.aktif);
  const nama = k.umum.pemicu[t.pemicu] ?? t.pemicu;

  const ubahAktif = async (v: boolean) => {
    setAktif(v);
    const ok = await aktifAksi.jalankan(() => put('/api/wa-templat', { pemicu: t.pemicu, aktif: v }));
    if (!ok) setAktif(!v);
    else tampil(v ? x.dinyalakan(nama) : x.dimatikan(nama));
  };

  return <section className="rounded-xl border bg-card shadow-xs">
    <div className="grid gap-3 p-4">
      <div className="flex items-center gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="text-sm font-semibold leading-snug">{nama}</h2>
          {k.umum.ketPemicu[t.pemicu] && <p className="text-xs text-muted-foreground">{k.umum.ketPemicu[t.pemicu]}</p>}
        </div>
        <Badge variant="outline" className={cn('hidden sm:inline-flex', aktif ? 'border-success/20 bg-success-soft text-success' : 'bg-muted text-muted-foreground')}>{aktif ? x.aktif : x.mati}</Badge>
        <Switch checked={aktif} disabled={aktifAksi.sibuk} onCheckedChange={v => void ubahAktif(v)} aria-label={x.aktifLabel(nama)} />
      </div>
      <p className="line-clamp-2 whitespace-pre-line break-words rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground/80">{isi(teksSimpan, contoh) || k.umum.pesanKosong}</p>
      <Galat teks={aktifAksi.galat} />
    </div>
    <button type="button" onClick={() => setBuka(true)}
      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-b-xl border-t px-4 text-sm font-medium text-primary transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      {x.ubahIsi}<Pencil aria-hidden className="size-4" />
    </button>
    {buka && <Editor t={t} nama={nama} awal={teksSimpan} tutup={() => setBuka(false)} diSimpan={setTeksSimpan} />}
  </section>;
}

function Editor({ t, nama, awal, tutup, diSimpan }: { t: Templat; nama: string; awal: string; tutup: () => void; diSimpan: (s: string) => void }) {
  const k = useT().lainnya;
  const x = k.templat;
  const contoh = contohUntuk(t);
  const { tampil } = useToast();
  const simpanAksi = useAksi();
  const [tersimpan, setTersimpan] = useState(awal);
  const [teks, setTeks] = useState(awal);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const tersedia = variabelDari(t.bawaan);
  const asing = variabelDari(teks).filter(v => !tersedia.includes(v));
  const kosong = teks.trim().length === 0;
  const lewat = teks.length > 1000;

  const sisip = (v: string) => {
    const el = area.current;
    const awalPos = el?.selectionStart ?? teks.length;
    const akhir = el?.selectionEnd ?? teks.length;
    const tag = `{${v}}`;
    setTeks(teks.slice(0, awalPos) + tag + teks.slice(akhir));
    window.setTimeout(() => { el?.focus(); el?.setSelectionRange(awalPos + tag.length, awalPos + tag.length); }, 0);
  };
  const simpan = async () => {
    // Text identical to the default goes back to "use the default", so it follows the language later.
    const ok = await simpanAksi.jalankan(() => put('/api/wa-templat', { pemicu: t.pemicu, teks: teks.trim() === t.bawaan.trim() ? null : teks.trim() }));
    if (ok) { setTersimpan(teks.trim()); setTeks(teks.trim()); diSimpan(teks.trim()); tampil(x.tersimpan); tutup(); }
  };
  const kembalikan = async () => {
    const ok = await simpanAksi.jalankan(() => put('/api/wa-templat', { pemicu: t.pemicu, teks: null }));
    if (ok) { setTeks(t.bawaan); setTersimpan(t.bawaan); diSimpan(t.bawaan); tampil(x.dikembalikan); }
  };

  return <LembarSamping buka setBuka={b => { if (!b && !simpanAksi.sibuk) tutup(); }} judul={nama} ket={k.umum.ketPemicu[t.pemicu]} lebar="lg"
    kaki={<>
      <Tombol varian="utama" sibuk={simpanAksi.sibuk} disabled={kosong || lewat || teks.trim() === tersimpan} onClick={() => void simpan()}>{x.simpan}</Tombol>
      <Tombol disabled={simpanAksi.sibuk || (teks === t.bawaan && tersimpan === t.bawaan)} onClick={() => void kembalikan()}><RotateCcw />{x.kembalikan}</Tombol>
    </>}>
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-teks`}>{x.isiPesan}</Label>
      <Textarea id={`${id}-teks`} ref={area} rows={8} value={teks} onChange={e => setTeks(e.target.value)} aria-describedby={`${id}-hitung`} className="bg-card text-base md:text-sm" />
      <span id={`${id}-hitung`} className={cn('text-right text-xs text-muted-foreground', lewat && 'font-medium text-destructive')}>{x.hitung(teks.length)}</span>
    </div>
    <div className="grid gap-2">
      <p className="text-xs text-muted-foreground">{x.ketukKata}</p>
      <div className="flex flex-wrap gap-2">
        {tersedia.map(v => <Badge key={v} asChild variant="secondary" className="h-9 cursor-pointer px-3 text-xs hover:bg-secondary/70 md:h-8">
          <button type="button" onClick={() => sisip(v)}>{x.labelVar[v] ?? v}</button>
        </Badge>)}
      </div>
    </div>
    {asing.length > 0 && <Alert className="border-warning/30 bg-warning-soft text-warning" role="status">
      <TriangleAlert />
      <AlertDescription className="text-foreground/80">{x.asing(asing.map(v => `{${v}}`).join(', '), asing.length)}</AlertDescription>
    </Alert>}
    <div className="grid gap-1.5">
      <p className="text-sm font-medium">{x.pratinjau}</p>
      <Gelembung teks={isi(teks, contoh)} />
      <p className="text-xs text-muted-foreground">{x.contohSaja}</p>
    </div>
    <Galat teks={simpanAksi.galat} />
  </LembarSamping>;
}

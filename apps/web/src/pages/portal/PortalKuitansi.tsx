import { useState } from 'react';
import { useParams } from 'react-router';
import { Check, Printer, Share2 } from 'lucide-react';
import { rupiah, tgl } from '../../api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { namaMetode } from '@/kanal';
import { RincianKuitansiLancar, type Cicilan } from '../uang/Lancar';
import { LogoLembaga, urlLogoWali } from '@/components/pola/LogoLembaga';
import { Balik, BahasaPortal, KeadaanGalat, Kerangka, Kop, Rangka, useDataPortal, useHalamanPortal } from './portal-umum';

interface Kuitansi {
  id: string; nomor: string; jumlah: number; dibayarPada: string; metode?: string; kanal?: string | null; dibatalkanPada: string | null; nomorTagihan: string; deskripsi: string;
  muridNama: string; lembagaNama: string; lembagaKota: string | null; totalDibayar: number; sisaTagihan: number;
  jumlahTagihan: number; diskon: number; jenisDiskon: string | null; catatanDiskon: string | null; cicilan?: Cicilan[];
  /** Version of the institution's own logo, null when none is shown. */
  logo?: string | null;
}

export default function PortalKuitansi() {
  const { token = '', id = '' } = useParams();
  const sumber = useDataPortal<Kuitansi>(`/api/publik/wali/${encodeURIComponent(token)}/kuitansi/${encodeURIComponent(id)}`);
  return <BahasaPortal data={sumber.data}><IsiKuitansi token={token} sumber={sumber} /></BahasaPortal>;
}

function IsiKuitansi({ token, sumber: { data, galat, memuat, muat } }: { token: string; sumber: ReturnType<typeof useDataPortal<Kuitansi>> }) {
  const [disalin, setDisalin] = useState(false);
  const kamus = useT();
  const t = kamus.portal.kuitansiHalaman;
  useHalamanPortal(data ? t.judulHalaman(data.nomor) : t.judul);
  const balik = <Balik ke={`/w/${token}`} teks={kamus.umum.kembali} />;

  if (!data) return <Kerangka>
    {balik}<Kop />
    {memuat ? <Rangka /> : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} /> : null}
  </Kerangka>;

  const batal = !!data.dibatalkanPada;
  const lunas = !batal && data.sisaTagihan === 0;
  async function bagikan() {
    // Only a text summary is shared. This page's link contains the guardian's secret key, so it is not shared.
    const teks = t.teksBagikan(data!.nomor, data!.lembagaNama, data!.deskripsi, rupiah(data!.jumlah), tgl(data!.dibayarPada));
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: t.label(data!.nomor), text: teks }); } catch { /* cancelled */ }
      return;
    }
    try { await navigator.clipboard.writeText(teks); setDisalin(true); setTimeout(() => setDisalin(false), 2500); } catch { window.prompt(t.salinTeks, teks); }
  }
  const baris: [string, React.ReactNode][] = [
    [t.nomor, <span className="tabular">{data.nomor}</span>],
    [t.tanggalBayar, <span className="tabular">{tgl(data.dibayarPada)}</span>],
    ...(data.metode ? [[kamus.uang.kuitansi.caraBayar, namaMetode(kamus, data.metode, data.kanal)] as [string, React.ReactNode]] : []),
    [t.murid, data.muridNama],
    [t.untuk, data.deskripsi],
    [t.totalDibayar, <span className="tabular">{rupiah(data.totalDibayar)}</span>],
    [t.sisaTagihan, <span className="tabular">{rupiah(data.sisaTagihan)}</span>],
  ];
  return <Kerangka>
    {balik}
    <article aria-label={t.label(data.nomor)} className="relative overflow-hidden rounded-xl border bg-card p-5 shadow-sm print:rounded-none print:border-0 print:shadow-none sm:p-6">
      <div className="absolute inset-x-0 top-0 h-1.5 bg-primary" aria-hidden />
      <header className="flex items-start justify-between gap-3 border-b border-dashed pb-4 pt-1">
        <div className="flex min-w-0 items-center gap-3">
          {data.logo && <LogoLembaga nama={data.lembagaNama} src={urlLogoWali(token, data.logo)} ukuran="lg" />}
          <div className="grid">
            <p className="text-base font-semibold">{data.lembagaNama}</p>
            {data.lembagaKota && <p className="text-sm text-muted-foreground">{data.lembagaKota}</p>}
          </div>
        </div>
        {(batal || lunas) && <span className={cn('rotate-3 rounded-md border-2 px-2.5 py-0.5 text-sm font-bold uppercase tracking-wider', batal ? 'border-destructive text-destructive' : 'border-success text-success')}>{batal ? t.dibatalkan : t.lunas}</span>}
      </header>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">{t.judul}</h1>
      {batal && <p className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-base text-destructive">{t.dibatalkanPada}<span className="tabular">{tgl(data.dibatalkanPada!)}</span>{t.tidakBerlaku}</p>}
      <div className="mt-4 grid gap-1 rounded-xl bg-secondary p-4">
        <p className="text-sm text-secondary-foreground">{t.jumlahDibayar}</p>
        <p className={cn('text-3xl font-semibold tracking-tight tabular', batal && 'text-muted-foreground line-through')}>{rupiah(data.jumlah)}</p>
      </div>
      <dl className="mt-2 grid">{baris.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b py-3 text-base last:border-0">
        <dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium [overflow-wrap:anywhere]">{v}</dd>
      </div>)}</dl>
      <RincianKuitansiLancar k={data} tk={kamus.uang.kuitansi} tglDok={tgl} namaStatus={s => kamus.umum.status[s as keyof typeof kamus.umum.status] ?? s} />
    </article>
    <div className="grid gap-2 print:hidden">
      <Button size="lg" className="h-12 w-full text-base" onClick={() => window.print()}><Printer />{t.cetak}</Button>
      <Button variant="outline" size="lg" className="h-12 w-full text-base" onClick={() => void bagikan()}>{disalin ? <><Check />{t.disalin}</> : <><Share2 />{t.bagikan}</>}</Button>
    </div>
  </Kerangka>;
}

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, LinkIcon, RefreshCw, WifiOff } from 'lucide-react';
import { ApiError, get } from '../../api';
import { Memuat, Tombol } from '../../ui';
import { LogoLembaga } from '@/components/pola/LogoLembaga';
import { BAHASA, BahasaProvider, bahasaSah, useBahasa, useT, type Bahasa } from '../../i18n';
import { cn } from '@/lib/utils';

/** Portal pages must not be indexed by search engines. */
export function useHalamanPortal(judul: string) {
  useEffect(() => {
    document.title = judul;
    const meta = document.createElement('meta');
    meta.name = 'robots'; meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, [judul]);
}

/** Errors are stored as a kind only; the text is chosen at display time so it follows the active language. */
export type GalatPortal = { jenis: 'tidak-berlaku' | 'terlalu-sering' | 'lain' | 'offline' };

function galatDari(e: unknown): GalatPortal {
  if (e instanceof ApiError) {
    if (e.status === 404) return { jenis: 'tidak-berlaku' };
    if (e.status === 429) return { jenis: 'terlalu-sering' };
    return { jenis: 'lain' };
  }
  return { jenis: 'offline' };
}

/** Default language from the institution, read defensively: top-level `bahasa`, or `lembaga.bahasa`; otherwise Indonesian. */
export function bahasaLembaga(data: unknown): Bahasa {
  const d = data as { bahasa?: unknown; lembaga?: { bahasa?: unknown } } | null | undefined;
  const b = d?.bahasa ?? d?.lembaga?.bahasa;
  return bahasaSah(b) ? b : 'id';
}

/**
 * Portal language: the institution's default, unless the guardian has already chosen one on this device.
 * `key` remounts the provider when the server default arrives, so the guardian's choice still wins.
 */
export function BahasaPortal({ data, children }: { data: unknown; children: ReactNode }) {
  const bawaan = bahasaLembaga(data);
  return <BahasaProvider key={bawaan} wali bawaan={bawaan}>{children}</BahasaProvider>;
}

/** Language button clearly visible at the top of the portal page. */
export function PilihBahasaWali() {
  const { bahasa, ubah } = useBahasa();
  const t = useT();
  return <div role="group" aria-label={t.umum.bahasa} className="ml-auto flex overflow-hidden rounded-lg border bg-card text-sm print:hidden">
    {BAHASA.map(b => <button key={b.kode} type="button" lang={b.kode} aria-pressed={bahasa === b.kode} onClick={() => ubah(b.kode)}
      className={cn('min-h-11 px-3 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', bahasa === b.kode ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent/60')}>{b.nama}</button>)}
  </div>;
}

/** Loads public data. Uses no session; errors are mapped to three kinds. */
export function useDataPortal<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [galat, setGalat] = useState<GalatPortal | null>(null);
  const [memuat, setMemuat] = useState(true);
  const muat = useCallback(async () => {
    try { setData(await get<T>(url)); setGalat(null); }
    catch (e) { setGalat(galatDari(e)); }
    finally { setMemuat(false); }
  }, [url]);
  useEffect(() => { setMemuat(true); setData(null); void muat(); }, [muat]);
  return { data, galat, memuat, muat, setData };
}

/** Single-column frame for all portal pages. When printed, the background and spacing are removed. */
export function Kerangka({ children, className }: { children: ReactNode; className?: string }) {
  return <div className="min-h-dvh bg-muted/40 print:bg-white">
    <div className={cn('mx-auto grid w-full max-w-lg content-start gap-5 px-4 py-5 text-base sm:py-8 print:max-w-none print:p-0', className)}><div className="flex"><PilihBahasaWali /></div>{children}</div>
  </div>;
}

/** Page header: institution logo (or initials), name, and (if any) a greeting card. */
export function Kop({ lembaga, sapaan, logo }: { lembaga?: string; sapaan?: ReactNode; logo?: string | null }) {
  const t = useT().portal;
  return <header className="grid gap-4">
    <div className="flex items-center gap-3">
      <LogoLembaga nama={lembaga ?? t.kop.lembagaBawaan} src={logo} ukuran="lg" />
      <div className="grid min-w-0 gap-0.5">
        <p className="text-sm text-muted-foreground">{t.kop.label}</p>
        <h2 className="truncate text-xl font-semibold tracking-tight">{lembaga ?? t.kop.lembagaBawaan}</h2>
      </div>
    </div>
    {sapaan && <p className="rounded-xl border bg-card p-4 text-base leading-relaxed shadow-xs print:hidden">{sapaan}</p>}
  </header>;
}

export function KeadaanGalat({ galat, onCobaLagi }: { galat: GalatPortal; onCobaLagi: () => void }) {
  const kamus = useT();
  const t = kamus.portal.galat;
  if (galat.jenis === 'tidak-berlaku') {
    return <div className="grid justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-xs" role="alert">
      <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground"><LinkIcon className="size-7" /></span>
      <h1 className="text-xl font-semibold">{t.tidakBerlaku}</h1>
      <p className="text-base text-muted-foreground">{t.tidakBerlakuKet}</p>
    </div>;
  }
  return <div className="grid justify-items-center gap-3 rounded-xl border border-destructive/30 bg-danger-soft p-6 text-center" role="alert">
    <WifiOff className="size-7 text-destructive" />
    <p className="text-base font-medium">{{ 'terlalu-sering': t.terlaluSering, lain: t.lain, offline: t.offline }[galat.jenis]}</p>
    {(galat.jenis === 'lain' || galat.jenis === 'offline') && <Tombol besar onClick={onCobaLagi}><RefreshCw />{kamus.umum.cobaLagi}</Tombol>}
  </div>;
}

export function Rangka() { return <Memuat jumlah={3} />; }

export function Balik({ ke, teks }: { ke: string; teks: string }) {
  return <Link to={ke} className="inline-flex min-h-12 w-fit items-center gap-1 rounded-lg pr-3 text-base font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring print:hidden"><ChevronLeft className="size-5" />{teks}</Link>;
}

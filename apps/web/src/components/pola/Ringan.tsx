// Lightweight pattern components (no heavy dependencies): per-shape loading skeletons, progress ring,
// sticky action bar, chart card, and lazy chart loaders.
import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { kamusAktif } from '@/i18n';

export function KerangkaGrafik({ tinggi = 240 }: { tinggi?: number }) {
  return <div className="flex items-end gap-2 px-2" style={{ height: tinggi }} role="status" aria-label={kamusAktif().pola.memuatGrafik}>
    {[40, 65, 50, 80, 60, 90].map((h, i) => <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />)}
  </div>;
}
export function KerangkaTabel({ baris = 6 }: { baris?: number }) {
  return <div className="overflow-hidden rounded-xl border bg-card" role="status" aria-label={kamusAktif().pola.memuatTabel}>
    <div className="flex gap-4 border-b bg-muted/40 px-4 py-3">{[30, 20, 20, 15].map((w, i) => <Skeleton key={i} className="h-3" style={{ width: `${w}%` }} />)}</div>
    {Array.from({ length: baris }, (_, i) => <div key={i} className="flex items-center gap-4 border-b px-4 py-3 last:border-0">
      <Skeleton className="size-8 rounded-full" /><Skeleton className="h-3 w-1/4" /><Skeleton className="h-3 w-1/5" /><Skeleton className="ml-auto h-3 w-16" />
    </div>)}
  </div>;
}
export function KerangkaDetail() {
  return <div className="grid gap-4" role="status" aria-label={kamusAktif().umum.memuat}>
    <div className="flex items-center gap-4 rounded-xl border bg-card p-5"><Skeleton className="size-14 rounded-full" /><div className="grid flex-1 gap-2"><Skeleton className="h-5 w-1/3" /><Skeleton className="h-3 w-1/2" /></div></div>
    <div className="grid gap-3 rounded-xl border bg-card p-5"><Skeleton className="h-4 w-1/4" /><Skeleton className="h-10 w-1/3" /><Skeleton className="h-2 w-full" /></div>
  </div>;
}

/** Small progress ring (SVG), e.g. attendance rate. */
export function Cincin({ persen, ukuran = 56, tebal = 6, label, nada = 'primary' }: { persen: number; ukuran?: number; tebal?: number; label: string; nada?: 'primary' | 'success' | 'warning' | 'destructive' }) {
  const r = (ukuran - tebal) / 2, k = 2 * Math.PI * r, p = Math.max(0, Math.min(100, persen));
  return <svg width={ukuran} height={ukuran} viewBox={`0 0 ${ukuran} ${ukuran}`} role="img" aria-label={kamusAktif().pola.cincin(label, Math.round(p))} className="shrink-0 -rotate-90">
    <circle cx={ukuran / 2} cy={ukuran / 2} r={r} fill="none" strokeWidth={tebal} className="stroke-muted" />
    <circle cx={ukuran / 2} cy={ukuran / 2} r={r} fill="none" strokeWidth={tebal} strokeLinecap="round" strokeDasharray={k} strokeDashoffset={k * (1 - p / 100)}
      className={cn(nada === 'success' ? 'stroke-success' : nada === 'warning' ? 'stroke-warning' : nada === 'destructive' ? 'stroke-destructive' : 'stroke-primary')} />
    <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="rotate-90 fill-foreground text-[0.7rem] font-semibold tabular" style={{ transformOrigin: 'center' }}>{Math.round(p)}%</text>
  </svg>;
}

/** Card holding a chart with a title, headline number, and caption. */
export function KartuGrafik({ judul, nilai, ket, aksi, children, className }: { judul: string; nilai?: ReactNode; ket?: ReactNode; aksi?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cn('grid grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5 min-w-0', className)}>
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="grid gap-0.5">
        <h2 className="text-sm font-medium text-muted-foreground">{judul}</h2>
        {nilai != null && <p className="text-2xl font-semibold tracking-tight tabular">{nilai}</p>}
        {ket && <p className="text-xs text-muted-foreground">{ket}</p>}
      </div>
      {aksi}
    </header>
    {children}
  </section>;
}

/** Action bar stuck to the bottom (above the bottom tabs on phones). */
export function BilahAksi({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border md:shadow-sm print:hidden', className)}>{children}</div>;
}

const GrafikBatangLazy = lazy(() => import('./Grafik').then(m => ({ default: m.GrafikBatang })));
const GrafikGarisLazy = lazy(() => import('./Grafik').then(m => ({ default: m.GrafikGaris })));
/** Bar chart loaded lazily (Recharts stays out of the initial bundle). */
export function GrafikBatang(p: ComponentProps<typeof GrafikBatangLazy>) {
  return <Suspense fallback={<KerangkaGrafik tinggi={(p as { tinggi?: number }).tinggi} />}><GrafikBatangLazy {...p} /></Suspense>;
}
/** Line/area chart loaded lazily. */
export function GrafikGaris(p: ComponentProps<typeof GrafikGarisLazy>) {
  return <Suspense fallback={<KerangkaGrafik tinggi={(p as { tinggi?: number }).tinggi} />}><GrafikGarisLazy {...p} /></Suspense>;
}

const GrafikDonatLazy = lazy(() => import('./Grafik').then(m => ({ default: m.GrafikDonat })));
/** Donut chart loaded lazily. */
export function GrafikDonat(p: ComponentProps<typeof GrafikDonatLazy>) {
  const t = (p as { tinggi?: number }).tinggi ?? 200;
  return <Suspense fallback={<Skeleton className="mx-auto aspect-square rounded-full" style={{ height: t, width: t }} />}><GrafikDonatLazy {...p} /></Suspense>;
}

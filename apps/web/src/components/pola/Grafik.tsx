// Ready-made charts (shadcn Chart + Recharts). This file is heavy: import it lazily.
//
//   const GrafikBatang = lazy(() => import('@/components/pola/Grafik').then(m => ({ default: m.GrafikBatang })));
//   <Suspense fallback={<KerangkaGrafik />}><GrafikBatang data={[{x:'Jul', a: 100}]} seri={[{kunci:'a', label:'Uang masuk', warna:'var(--chart-1)'}]} format="rupiah" /></Suspense>
//
// format: 'rupiah' | 'angka' | 'persen' (axis and tooltip).
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { cn } from '@/lib/utils';
import { useBahasa, type Bahasa } from '@/i18n';

const gerak = typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Seri { kunci: string; label: string; warna: string; }
type Format = 'rupiah' | 'angka' | 'persen';
type Baris = Record<string, string | number | null>;

/** Tick abbreviations and number format follow the active language: en "k", "M", "B"; id "rb", "jt", "M". */
const SATUAN = {
  en: { lokal: 'en-US', ribu: 'k', juta: 'M', miliar: 'B' },
  id: { lokal: 'id-ID', ribu: 'rb', juta: 'jt', miliar: 'M' },
} as const;
const singkat = (n: number, f: Format, b: Bahasa) => {
  if (f === 'persen') return `${n}%`;
  const u = SATUAN[b];
  const awal = f === 'rupiah' ? 'Rp' : '';
  const sp = b === 'id' ? ' ' : '';
  if (Math.abs(n) >= 1_000_000_000) return `${awal}${(n / 1_000_000_000).toLocaleString(u.lokal, { maximumFractionDigits: 1 })}${sp}${u.miliar}`;
  if (Math.abs(n) >= 1_000_000) return `${awal}${(n / 1_000_000).toLocaleString(u.lokal, { maximumFractionDigits: 1 })}${sp}${u.juta}`;
  if (Math.abs(n) >= 1_000) return `${awal}${(n / 1_000).toLocaleString(u.lokal, { maximumFractionDigits: 0 })}${sp}${u.ribu}`;
  return `${awal}${n.toLocaleString(u.lokal)}`;
};
const penuh = (n: number, f: Format, b: Bahasa) => f === 'rupiah' ? `Rp${n.toLocaleString(SATUAN[b].lokal)}` : f === 'persen' ? `${n}%` : n.toLocaleString(SATUAN[b].lokal);

function konfig(seri: Seri[]): ChartConfig {
  return Object.fromEntries(seri.map(s => [s.kunci, { label: s.label, color: s.warna }]));
}
const tooltip = (f: Format, b: Bahasa) => <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={<ChartTooltipContent
  formatter={(v, nama, item) => <div className="flex w-full items-center gap-2">
    <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: (item as { color?: string }).color }} />
    <span className="text-muted-foreground">{String(nama)}</span>
    <span className="ml-auto font-medium tabular text-foreground">{v == null ? '-' : penuh(Number(v), f, b)}</span>
  </div>} />} />;

export function GrafikBatang({ data, seri, x = 'x', format = 'angka', tumpuk, tinggi = 240, legenda, className, label, mendatar }: {
  data: Baris[]; seri: Seri[]; x?: string; format?: Format; tumpuk?: boolean; tinggi?: number; legenda?: boolean; className?: string; label: string;
  /** Horizontal bars with the category (for example a name) on the left axis, so every label shows in full on a phone. */
  mendatar?: boolean;
}) {
  const { bahasa } = useBahasa();
  const angka = (v: unknown) => singkat(Number(v), format === 'rupiah' ? 'angka' : format, bahasa);
  const ujung = (i: number): [number, number, number, number] | number => tumpuk && i !== seri.length - 1 ? 0 : mendatar ? [0, 6, 6, 0] : [6, 6, 0, 0];
  return <ChartContainer config={konfig(seri)} className={cn('aspect-auto w-full min-w-0', className)} style={{ height: tinggi }} role="img" aria-label={label}>
    <BarChart data={data} layout={mendatar ? 'vertical' : 'horizontal'} margin={{ left: 4, right: mendatar ? 12 : 4, top: 8 }} accessibilityLayer>
      <CartesianGrid vertical={!!mendatar} horizontal={!mendatar} strokeDasharray="3 3" />
      {mendatar ? <>
        <XAxis type="number" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} minTickGap={16} tickFormatter={angka} />
        <YAxis type="category" dataKey={x} tickLine={false} axisLine={false} width={96} fontSize={12} interval={0} />
      </> : <>
        <XAxis dataKey={x} tickLine={false} axisLine={false} tickMargin={8} fontSize={12} interval="preserveStartEnd" minTickGap={8} />
        <YAxis tickLine={false} axisLine={false} width={56} fontSize={12} tickFormatter={angka} />
      </>}
      {tooltip(format, bahasa)}
      {legenda && <ChartLegend content={<ChartLegendContent />} />}
      {seri.map((s, i) => <Bar key={s.kunci} dataKey={s.kunci} name={s.label} fill={`var(--color-${s.kunci})`} stackId={tumpuk ? 'a' : undefined}
        radius={ujung(i)} maxBarSize={mendatar ? 28 : 44} isAnimationActive={gerak} />)}
    </BarChart>
  </ChartContainer>;
}

export function GrafikGaris({ data, seri, x = 'x', format = 'angka', tinggi = 240, area = true, legenda, className, label, domain }: {
  data: Baris[]; seri: Seri[]; x?: string; format?: Format; tinggi?: number; area?: boolean; legenda?: boolean; className?: string; label: string; domain?: [number, number];
}) {
  const { bahasa } = useBahasa();
  const sumbu = <>
    <CartesianGrid vertical={false} strokeDasharray="3 3" />
    <XAxis dataKey={x} tickLine={false} axisLine={false} tickMargin={8} fontSize={12} interval="preserveStartEnd" minTickGap={8} />
    <YAxis tickLine={false} axisLine={false} width={56} fontSize={12} domain={domain} tickFormatter={v => singkat(Number(v), format === 'rupiah' ? 'angka' : format, bahasa)} />
    {tooltip(format, bahasa)}
    {legenda && <ChartLegend content={<ChartLegendContent />} />}
  </>;
  return <ChartContainer config={konfig(seri)} className={cn('aspect-auto w-full min-w-0', className)} style={{ height: tinggi }} role="img" aria-label={label}>
    {area
      ? <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }} accessibilityLayer>
          <defs>{seri.map(s => <linearGradient key={s.kunci} id={`isi-${s.kunci}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={`var(--color-${s.kunci})`} stopOpacity={0.25} /><stop offset="95%" stopColor={`var(--color-${s.kunci})`} stopOpacity={0.02} />
          </linearGradient>)}</defs>
          {sumbu}
          {seri.map(s => <Area key={s.kunci} type="monotone" dataKey={s.kunci} name={s.label} stroke={`var(--color-${s.kunci})`} strokeWidth={2} fill={`url(#isi-${s.kunci})`} connectNulls dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={gerak} />)}
        </AreaChart>
      : <LineChart data={data} margin={{ left: 4, right: 8, top: 8 }} accessibilityLayer>
          {sumbu}
          {seri.map(s => <Line key={s.kunci} type="monotone" dataKey={s.kunci} name={s.label} stroke={`var(--color-${s.kunci})`} strokeWidth={2} connectNulls dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={gerak} />)}
        </LineChart>}
  </ChartContainer>;
}

/** Donut: share of a whole (e.g. income per program). Each slice carries its own colour; the total sits in the hole. */
export function GrafikDonat({ data, format = 'rupiah', tinggi = 200, tengah, tengahKet, className, label }: {
  data: { kunci: string; label: string; nilai: number; warna: string }[]; format?: Format; tinggi?: number; tengah?: string; tengahKet?: string; className?: string; label: string;
}) {
  const { bahasa } = useBahasa();
  const config = Object.fromEntries(data.map(d => [d.kunci, { label: d.label, color: d.warna }])) satisfies ChartConfig;
  return <ChartContainer config={config} className={cn('relative mx-auto aspect-square w-full min-w-0', className)} style={{ height: tinggi, maxWidth: tinggi }} role="img" aria-label={label}>
    <PieChart>
      <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="kunci"
        formatter={(v, _n, item) => <div className="flex w-full items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: (item.payload as { warna?: string }).warna }} />
          <span className="text-muted-foreground">{(item.payload as { label?: string }).label}</span>
          <span className="ml-auto font-medium tabular text-foreground">{penuh(Number(v), format, bahasa)}</span>
        </div>} />} />
      <Pie data={data} dataKey="nilai" nameKey="kunci" innerRadius="62%" outerRadius="100%" paddingAngle={data.length > 1 ? 2 : 0} strokeWidth={0} isAnimationActive={gerak}>
        {data.map(d => <Cell key={d.kunci} fill={d.warna} />)}
      </Pie>
    </PieChart>
    {tengah && <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
      <span className="text-base font-semibold tabular">{tengah}</span>
      {tengahKet && <span className="text-xs text-muted-foreground">{tengahKet}</span>}
    </div>}
  </ChartContainer>;
}

export default GrafikBatang;

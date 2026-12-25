// Indonesian-language date picker (replaces <input type="date">).
//
//   <IsianTanggal label="Jatuh tempo" value="2026-12-20" onChange={setTempo} min={hariIni()} galat={...} />
//   <PilihTanggal value onChange min? max? />                 button + calendar only
//   <PilihRentang dari sampai onChange={(dari, sampai) => ...} />  with quick presets
//   <PilihBulan value="2026-12" onChange jumlah={6} />           this month and earlier ones
// All values are "YYYY-MM-DD" / "YYYY-MM" text in the institution's zone.
import { useId, useState, type ReactNode } from 'react';
import { enGB, id as localeId } from 'date-fns/locale';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { bulanIni, hariIni, namaBulan, tgl } from '@/api';
import { cn } from '@/lib/utils';
import { useBahasa, useT } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const keDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y!, m! - 1, d!); };
const keTeks = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Calendar locale for the active language. */
const useLokal = () => (useBahasa().bahasa === 'id' ? localeId : enGB);
export const geserHari = (s: string, n: number) => { const d = keDate(s); d.setDate(d.getDate() + n); return keTeks(d); };

export function PilihTanggal({ value, onChange, min, max, placeholder, id, invalid, disabled, className, tahunan }: {
  value: string; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string; id?: string; invalid?: boolean; disabled?: boolean; className?: string;
  /** Month and year dropdowns, for dates years away (a date of birth). Needs `min` and `max`. */
  tahunan?: boolean;
}) {
  const t = useT(); const lokal = useLokal();
  const [buka, setBuka] = useState(false);
  const pilih = value ? keDate(value) : undefined;
  return <Popover open={buka} onOpenChange={setBuka}>
    <PopoverTrigger asChild>
      <Button id={id} type="button" variant="outline" disabled={disabled} aria-invalid={invalid || undefined}
        className={cn('w-full justify-start bg-card font-normal', !value && 'text-muted-foreground', className)}>
        <CalendarDays className="text-muted-foreground" />
        <span className="tabular">{value ? tgl(value) : placeholder ?? t.pola.tanggal.pilih}</span>
        <ChevronDown className="ml-auto text-muted-foreground" />
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0" align="start">
      <Calendar mode="single" locale={lokal} weekStartsOn={1} selected={pilih} defaultMonth={pilih}
        {...(tahunan && min && max ? { captionLayout: 'dropdown' as const, startMonth: keDate(min), endMonth: keDate(max) } : {})}
        disabled={[...(min ? [{ before: keDate(min) }] : []), ...(max ? [{ after: keDate(max) }] : [])]}
        onSelect={d => { if (d) { onChange(keTeks(d)); setBuka(false); } }} />
      <div className="flex justify-between gap-2 border-t p-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(hariIni()); setBuka(false); }}
          disabled={(!!min && hariIni() < min) || (!!max && hariIni() > max)}>{t.pola.tanggal.hariIni}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setBuka(false)}>{t.pola.tanggal.tutup}</Button>
      </div>
    </PopoverContent>
  </Popover>;
}

export function IsianTanggal({ label, petunjuk, galat, ...rest }: { label: string; petunjuk?: ReactNode; galat?: string | null } & Omit<Parameters<typeof PilihTanggal>[0], 'id' | 'invalid'>) {
  const id = useId();
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <PilihTanggal id={id} invalid={!!galat} {...rest} />
    {petunjuk && !galat && <FieldDescription>{petunjuk}</FieldDescription>}
    {galat && <FieldError>{galat}</FieldError>}
  </Field>;
}

const CEPAT = [
  { kunci: 'tujuh', f: () => [geserHari(hariIni(), -6), hariIni()] },
  { kunci: 'tigaPuluh', f: () => [geserHari(hariIni(), -29), hariIni()] },
  { kunci: 'bulanIni', f: () => [`${bulanIni()}-01`, hariIni()] },
  { kunci: 'bulanLalu', f: () => { const a = keDate(`${bulanIni()}-01`); a.setMonth(a.getMonth() - 1); const b = keDate(`${bulanIni()}-01`); b.setDate(0); return [keTeks(a), keTeks(b)]; } },
] as const;

export function PilihRentang({ dari, sampai, onChange, className }: { dari: string; sampai: string; onChange: (dari: string, sampai: string) => void; className?: string }) {
  const t = useT(); const lokal = useLokal();
  const [buka, setBuka] = useState(false);
  const [sementara, setSementara] = useState<{ from?: Date; to?: Date } | undefined>({ from: keDate(dari), to: keDate(sampai) });
  return <Popover open={buka} onOpenChange={b => { setBuka(b); if (b) setSementara({ from: keDate(dari), to: keDate(sampai) }); }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" className={cn('justify-start bg-card font-normal', className)}>
        <CalendarDays className="text-muted-foreground" /><span className="tabular">{tgl(dari)} {t.pola.tanggal.sampai} {tgl(sampai)}</span><ChevronDown className="ml-auto text-muted-foreground" />
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0" align="start">
      <div className="flex flex-col sm:flex-row">
        <div className="flex flex-wrap gap-1 border-b p-2 sm:w-40 sm:flex-col sm:border-r sm:border-b-0">
          {CEPAT.map(c => <Button key={c.kunci} type="button" variant="ghost" size="sm" className="justify-start" onClick={() => { const [a, b] = c.f(); onChange(a, b); setBuka(false); }}>{t.pola.tanggal.cepat[c.kunci]}</Button>)}
        </div>
        <div>
          <Calendar mode="range" locale={lokal} weekStartsOn={1} numberOfMonths={1} selected={sementara as never} defaultMonth={keDate(sampai)}
            disabled={{ after: keDate(hariIni()) }} onSelect={(r: { from?: Date; to?: Date } | undefined) => setSementara(r)} />
          <div className="flex justify-end gap-2 border-t p-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setBuka(false)}>{t.pola.tanggal.batal}</Button>
            <Button type="button" size="sm" disabled={!sementara?.from} onClick={() => { const a = sementara!.from!; const b = sementara!.to ?? a; onChange(keTeks(a), keTeks(b)); setBuka(false); }}>{t.pola.tanggal.terapkan}</Button>
          </div>
        </div>
      </div>
    </PopoverContent>
  </Popover>;
}

/** List of months from this month going back `jumlah` months. */
export function daftarBulan(jumlah = 6): string[] {
  const hasil: string[] = []; let [y, m] = bulanIni().split('-').map(Number) as [number, number];
  for (let i = 0; i < jumlah; i++) { hasil.push(`${y}-${String(m).padStart(2, '0')}`); m -= 1; if (m === 0) { m = 12; y -= 1; } }
  return hasil;
}

export function PilihBulan({ value, onChange, jumlah = 6, label, className }: { value: string; onChange: (v: string) => void; jumlah?: number; label?: string; className?: string }) {
  const t = useT();
  const bulan = daftarBulan(jumlah);
  if (!bulan.includes(value)) bulan.push(value);
  return <Select value={value} onValueChange={onChange}>
    <SelectTrigger aria-label={label ?? t.pola.tanggal.bulan} className={cn('w-full sm:w-fit sm:min-w-52', className)}><CalendarDays className="text-muted-foreground" /><SelectValue className="flex-1 text-left" /></SelectTrigger>
    <SelectContent>{bulan.map(b => <SelectItem key={b} value={b}>{namaBulan(b)}{b === bulanIni() ? t.pola.tanggal.berjalan : ''}</SelectItem>)}</SelectContent>
  </Select>;
}

/**
 * 24-hour time input ("16:30"), independent of the browser's clock format (which may show "04:00 PM").
 *   <IsianJam label="Jam mulai" value="16:00" onChange={setJam} />
 */
export function IsianJam({ label, value, onChange, galat, petunjuk, menitLangkah = 5, dariJam = 5, sampaiJam = 22 }: {
  label: string; value: string; onChange: (v: string) => void; galat?: string | null; petunjuk?: ReactNode; menitLangkah?: number; dariJam?: number; sampaiJam?: number;
}) {
  const id = useId();
  const t = useT();
  const [j, m] = (value || '').split(':');
  const jamOpsi = Array.from({ length: sampaiJam - dariJam + 1 }, (_, i) => String(dariJam + i).padStart(2, '0'));
  const menitOpsi = Array.from({ length: 60 / menitLangkah }, (_, i) => String(i * menitLangkah).padStart(2, '0'));
  if (m && !menitOpsi.includes(m)) menitOpsi.push(m);
  if (j && !jamOpsi.includes(j)) jamOpsi.push(j);
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <div className="flex items-center gap-2">
      <Select value={j || undefined} onValueChange={v => onChange(`${v}:${m || '00'}`)}>
        <SelectTrigger id={id} aria-label={t.pola.tanggal.jamLabel(label)} className="w-24 bg-card tabular"><SelectValue placeholder={t.pola.tanggal.jam} /></SelectTrigger>
        <SelectContent className="max-h-64">{jamOpsi.map(x => <SelectItem key={x} value={x} className="tabular">{x}</SelectItem>)}</SelectContent>
      </Select>
      <span className="text-muted-foreground" aria-hidden>:</span>
      <Select value={m || undefined} onValueChange={v => onChange(`${j || String(dariJam).padStart(2, '0')}:${v}`)}>
        <SelectTrigger aria-label={t.pola.tanggal.menitLabel(label)} className="w-24 bg-card tabular"><SelectValue placeholder={t.pola.tanggal.menit} /></SelectTrigger>
        <SelectContent className="max-h-64">{menitOpsi.map(x => <SelectItem key={x} value={x} className="tabular">{x}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {petunjuk && !galat && <FieldDescription>{petunjuk}</FieldDescription>}
    {galat && <FieldError>{galat}</FieldError>}
  </Field>;
}

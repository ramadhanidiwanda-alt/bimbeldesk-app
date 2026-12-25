// Searchable combobox (replaces a long <select>).
//
//   <PilihSatu label="Murid" opsi={[{nilai, label, ket?, avatar?: nama}]} value onChange placeholder? />
//   <PilihBanyak label="Murid" opsi value={string[]} onChange />   with badges for the selected items
import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { InisialAvatar } from '@/ui';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface OpsiPilih { nilai: string; label: string; ket?: string; avatar?: string; nonaktif?: boolean; }

function Daftar({ opsi, terpilih, onPilih, cari, kosong }: { opsi: OpsiPilih[]; terpilih: (n: string) => boolean; onPilih: (n: string) => void; cari: string; kosong: string }) {
  return <Command filter={(nilai, kata) => { const o = opsi.find(x => x.nilai === nilai); const t = `${o?.label ?? ''} ${o?.ket ?? ''}`.toLowerCase(); return t.includes(kata.toLowerCase()) ? 1 : 0; }}>
    <CommandInput placeholder={cari} />
    <CommandList>
      <CommandEmpty>{kosong}</CommandEmpty>
      <CommandGroup>
        {opsi.map(o => <CommandItem key={o.nilai} value={o.nilai} disabled={o.nonaktif} onSelect={() => onPilih(o.nilai)} className="gap-2.5">
          {o.avatar && <InisialAvatar nama={o.avatar} ukuran="sm" className="size-7" />}
          <span className="grid min-w-0 flex-1"><span className="truncate">{o.label}</span>{o.ket && <span className="truncate text-xs text-muted-foreground">{o.ket}</span>}</span>
          <Check className={cn('size-4 text-primary', terpilih(o.nilai) ? 'opacity-100' : 'opacity-0')} />
        </CommandItem>)}
      </CommandGroup>
    </CommandList>
  </Command>;
}

function Bingkai({ id, label, galat, petunjuk, children }: { id: string; label?: string; galat?: string | null; petunjuk?: ReactNode; children: ReactNode }) {
  if (!label) return <>{children}</>;
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label}</FieldLabel>{children}
    {petunjuk && !galat && <FieldDescription>{petunjuk}</FieldDescription>}
    {galat && <FieldError>{galat}</FieldError>}
  </Field>;
}

export function PilihSatu({ label, opsi, value, onChange, placeholder, cari, kosong, galat, petunjuk, disabled, className }: {
  label?: string; opsi: OpsiPilih[]; value: string; onChange: (v: string) => void; placeholder?: string; cari?: string; kosong?: string; galat?: string | null; petunjuk?: ReactNode; disabled?: boolean; className?: string;
}) {
  const id = useId();
  const p = useT().pola.pilih;
  const [buka, setBuka] = useState(false);
  const pilih = opsi.find(o => o.nilai === value);
  return <Bingkai id={id} label={label} galat={galat} petunjuk={petunjuk}>
    <Popover open={buka} onOpenChange={setBuka}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={buka} disabled={disabled} aria-invalid={galat ? true : undefined}
          className={cn('w-full justify-between bg-card font-normal', !pilih && 'text-muted-foreground', className)}>
          <span className="flex min-w-0 items-center gap-2">{pilih?.avatar && <InisialAvatar nama={pilih.avatar} ukuran="sm" className="size-6 text-[0.65rem]" />}<span className="truncate">{pilih ? pilih.label : placeholder ?? p.placeholder}</span></span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Daftar opsi={opsi} terpilih={n => n === value} onPilih={n => { onChange(n); setBuka(false); }} cari={cari ?? p.cari} kosong={kosong ?? p.kosong} />
      </PopoverContent>
    </Popover>
  </Bingkai>;
}

export function PilihBanyak({ label, opsi, value, onChange, placeholder, cari, kosong, galat, petunjuk }: {
  label?: string; opsi: OpsiPilih[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string; cari?: string; kosong?: string; galat?: string | null; petunjuk?: ReactNode;
}) {
  const id = useId();
  const p = useT().pola.pilih;
  const [buka, setBuka] = useState(false);
  const balik = (n: string) => onChange(value.includes(n) ? value.filter(x => x !== n) : [...value, n]);
  const terpilih = opsi.filter(o => value.includes(o.nilai));
  return <Bingkai id={id} label={label} galat={galat} petunjuk={petunjuk}>
    <div className="grid gap-2">
      <Popover open={buka} onOpenChange={setBuka}>
        <PopoverTrigger asChild>
          <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={buka} className="w-full justify-between bg-card font-normal text-muted-foreground">
            <span className="truncate">{value.length ? p.dipilih(value.length) : placeholder ?? p.placeholder}</span><ChevronsUpDown />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
          <Daftar opsi={opsi} terpilih={n => value.includes(n)} onPilih={balik} cari={cari ?? p.cari} kosong={kosong ?? p.kosong} />
        </PopoverContent>
      </Popover>
      {terpilih.length > 0 && <div className="flex flex-wrap gap-1.5">
        {terpilih.map(o => <Badge key={o.nilai} variant="secondary" className="h-7 gap-1 pr-1 text-sm">
          {o.label}
          <button type="button" onClick={() => balik(o.nilai)} aria-label={p.hapus(o.label)} className="grid size-5 place-items-center rounded-full hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-ring"><X className="size-3" /></button>
        </Badge>)}
      </div>}
    </div>
  </Bingkai>;
}

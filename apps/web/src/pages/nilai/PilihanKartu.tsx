import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** One choice out of a few, each with a line of explanation (the look of the sign-up form). */
export function PilihanKartu({ label, pilihan, value, onChange }: { label: string; pilihan: { nilai: string; judul: string; ket: string }[]; value: string; onChange: (v: string) => void }) {
  return <div className="grid gap-1.5">
    <span className="text-sm font-medium">{label}</span>
    <ToggleGroup type="single" variant="outline" spacing={2} value={value} onValueChange={v => { if (v) onChange(v); }} aria-label={label} className="grid w-full grid-cols-1 gap-2">
      {pilihan.map(p => <ToggleGroupItem key={p.nilai} value={p.nilai} className="h-auto min-h-14 w-full flex-col items-start justify-start gap-0.5 rounded-lg! border px-3 py-2.5 text-left whitespace-normal md:h-auto data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground">
        <span className="font-semibold">{p.judul}</span><span className="text-xs font-normal text-muted-foreground">{p.ket}</span>
      </ToggleGroupItem>)}
    </ToggleGroup>
  </div>;
}

/* Shared helpers for the More pages. */
import { useId, type ComponentType, type ReactNode } from 'react';
import { tgl } from '../../api';
import { kamusAktif, useT } from '@/i18n';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import type { LucideProps } from 'lucide-react';

/** Opens a chat with whoever runs this server; null when they set no SUPPORT_WHATSAPP (hide the link then). */
export const tautanBantuan = (nomor: string | null | undefined, pesan: string = kamusAktif().lainnya.umum.bantuanPesan) =>
  nomor ? `https://wa.me/${nomor}?text=${encodeURIComponent(pesan)}` : null;

/** Device-local time from an ISO string: "9 Des 2026, 09:12". */
export function waktu(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${tgl(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "2026-12-01" becomes "01/12". */
export const tglPendek = (s?: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '');

/** Settings row with a Switch: title, caption, toggle on the right. */
export function Sakelar({ label, ket, checked, onChange, disabled, className }: { label: string; ket?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; className?: string }) {
  const id = useId();
  return <div className={cn('flex items-center justify-between gap-4 py-3', className)}>
    <div className="grid min-w-0 gap-0.5">
      <Label htmlFor={id} className="text-sm font-medium leading-snug">{label}</Label>
      {ket && <p className="text-sm text-muted-foreground">{ket}</p>}
    </div>
    <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
  </div>;
}

/** A valid "YYYY-MM" period from the URL parameter. */
export const periodeSah = (p: string | null): p is string => !!p && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

/** Side sheet: from the right on desktop, from the bottom on phones. Content is wrapped so it can scroll. */
export function LembarSamping({ buka, setBuka, judul, ket, kaki, children, lebar = 'md' }: {
  buka: boolean; setBuka: (b: boolean) => void; judul: ReactNode; ket?: ReactNode; kaki?: ReactNode; children: ReactNode; lebar?: 'md' | 'lg';
}) {
  const hp = useIsMobile();
  return <Sheet open={buka} onOpenChange={setBuka}>
    <SheetContent side={hp ? 'bottom' : 'right'} className={cn('gap-0 p-0', hp ? 'max-h-[92dvh] rounded-t-2xl' : lebar === 'lg' ? 'w-full sm:max-w-xl' : 'w-full sm:max-w-md')}>
      <SheetHeader className="border-b px-4 py-4 pr-14">
        <SheetTitle className="text-base font-semibold">{judul}</SheetTitle>
        {ket && <SheetDescription>{ket}</SheetDescription>}
      </SheetHeader>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4">{children}</div>
      {kaki && <div className="flex flex-wrap items-center gap-2 border-t bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{kaki}</div>}
    </SheetContent>
  </Sheet>;
}

/** WhatsApp chat bubble for previewing message content. */
export function Gelembung({ teks, kosong, waktuTeks }: { teks: string; kosong?: string; waktuTeks?: string }) {
  const t = useT();
  return <div className="rounded-xl bg-muted/60 p-3">
    <div className="ml-auto w-fit max-w-[92%] rounded-2xl rounded-tr-sm bg-success-soft px-3.5 py-2.5 text-sm shadow-xs">
      <p className="whitespace-pre-wrap break-words">{teks || <span className="text-muted-foreground">{kosong ?? t.lainnya.umum.pesanKosong}</span>}</p>
      {waktuTeks && <p className="mt-1 text-right text-[0.7rem] tabular text-muted-foreground">{waktuTeks}</p>}
    </div>
  </div>;
}

export type NadaIkon = 'biru' | 'hijau' | 'kuning' | 'merah' | 'abu';
const KELAS_IKON: Record<NadaIkon, string> = {
  biru: 'bg-secondary text-primary', hijau: 'bg-success-soft text-success', kuning: 'bg-warning-soft text-warning', merah: 'bg-danger-soft text-destructive', abu: 'bg-muted text-muted-foreground',
};
/** Icon in a softly coloured box. */
export function KotakIkon({ ikon: Ikon, nada = 'biru', className }: { ikon: ComponentType<LucideProps>; nada?: NadaIkon; className?: string }) {
  return <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-lg', KELAS_IKON[nada], className)}><Ikon className="size-[18px]" /></span>;
}

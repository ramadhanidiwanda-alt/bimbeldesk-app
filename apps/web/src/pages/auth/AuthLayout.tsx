import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ClipboardCheck, Eye, EyeOff, Globe, GraduationCap, MessageCircle, Wallet } from 'lucide-react';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { BAHASA, useBahasa, useT, type Bahasa } from '../../i18n';

export function Logo({ terang }: { terang?: boolean }) {
  return <Link to="/masuk" className="inline-flex w-fit items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring" aria-label="BimbelDesk">
    <span className={terang ? 'grid size-10 place-items-center rounded-xl bg-primary-foreground text-primary' : 'grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs'}><GraduationCap className="size-6" /></span>
    <span className="text-xl font-semibold tracking-tight">BimbelDesk</span>
  </Link>;
}

const IKON_MANFAAT = [ClipboardCheck, Wallet, MessageCircle];

/** Compact language picker for public pages (sign-in, sign-up, legal). */
export function PilihBahasa({ className }: { className?: string }) {
  const { bahasa, ubah } = useBahasa();
  const t = useT();
  return <span className={cn('relative inline-flex items-center text-muted-foreground', className)}>
    <Globe className="pointer-events-none absolute left-2.5 size-4" aria-hidden />
    <select aria-label={t.umum.bahasa} value={bahasa} onChange={e => ubah(e.target.value as Bahasa)}
      className="h-10 cursor-pointer rounded-md border bg-background py-1 pl-8 pr-2 text-sm font-medium text-foreground shadow-xs focus-visible:outline-2 focus-visible:outline-ring md:h-9">
      {BAHASA.map(b => <option key={b.kode} value={b.kode} lang={b.kode}>{b.nama}</option>)}
    </select>
  </span>;
}

/** Frame for the sign-in and sign-up pages: brand panel on desktop, form only on phones. */
export function AuthLayout({ judul, ket, children, kaki }: { judul: string; ket: string; children: ReactNode; kaki?: ReactNode }) {
  const t = useT().auth;
  return <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
    <aside className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex xl:p-16">
      <Logo terang />
      <div className="grid max-w-md gap-8">
        <div className="grid gap-3">
          <p className="text-3xl font-semibold leading-tight tracking-tight text-balance xl:text-4xl">{t.panel.judul}</p>
          <p className="text-base text-primary-foreground/80">{t.panel.ket}</p>
        </div>
        <ul className="grid gap-4">
          {t.panel.manfaat.map((teks, i) => { const Ikon = IKON_MANFAAT[i] ?? MessageCircle; return <li key={i} className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-foreground/15"><Ikon className="size-5" /></span>
            <span className="text-base">{teks}</span>
          </li>; })}
        </ul>
      </div>
      <p className="text-sm text-primary-foreground/90">{t.panel.kaki}</p>
    </aside>

    <main className="flex flex-col justify-start px-4 pb-8 pt-5 sm:px-8 sm:pt-10 lg:justify-center lg:px-12 lg:py-8">
      <div className="mx-auto grid w-full max-w-md gap-6">
        <div className="flex items-center justify-between gap-3">
          <div className="lg:hidden"><Logo /></div>
          <PilihBahasa className="ml-auto" />
        </div>
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight md:text-[1.75rem]">{judul}</h1>
          <p className="text-sm text-muted-foreground md:text-base">{ket}</p>
        </div>
        {children}
        {kaki}
      </div>
    </main>
  </div>;
}

/** Password field with a show/hide button. */
export function KataSandi({ label, value, onChange, onBlur, baru, petunjuk, galat, bawah }: { label?: string; value: string; onChange: (v: string) => void; onBlur?: () => void; baru?: boolean; petunjuk?: string; galat?: string | null; bawah?: ReactNode }) {
  const id = useId();
  const t = useT().auth.kataSandi;
  const [lihat, setLihat] = useState(false);
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{label ?? t.label}</FieldLabel>
    <InputGroup className="h-11 md:h-9">
      <InputGroupInput id={id} type={lihat ? 'text' : 'password'} autoComplete={baru ? 'new-password' : 'current-password'} required value={value} onChange={e => onChange(e.target.value)} onBlur={onBlur}
        aria-invalid={galat ? true : undefined} className="text-base md:text-sm" />
      <InputGroupAddon align="inline-end">
        <InputGroupButton type="button" size="icon-sm" aria-label={lihat ? t.sembunyikan : t.tampilkan} aria-pressed={lihat} onClick={() => setLihat(v => !v)}>
          {lihat ? <EyeOff /> : <Eye />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
    {bawah}
    {petunjuk && !galat && <FieldDescription>{petunjuk}</FieldDescription>}
    {galat && <FieldError>{galat}</FieldError>}
  </Field>;
}

/** Password strength: 1 weak, 2 medium, 3 strong. */
function kekuatan(s: string): 0 | 1 | 2 | 3 {
  if (!s) return 0;
  const ragam = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(s)).length;
  if (s.length < 8 || ragam < 2) return 1;
  return s.length >= 12 && ragam >= 3 ? 3 : s.length >= 10 || ragam >= 3 ? 2 : 1;
}
const TINGKAT = [null, { teks: 'lemah', bar: '[&>[data-slot=progress-indicator]]:bg-destructive', warna: 'text-destructive' }, { teks: 'sedang', bar: '[&>[data-slot=progress-indicator]]:bg-warning', warna: 'text-warning' }, { teks: 'kuat', bar: '[&>[data-slot=progress-indicator]]:bg-success', warna: 'text-success' }] as const;
export function MeterSandi({ sandi }: { sandi: string }) {
  const kt = useT().auth.kekuatan;
  const k = kekuatan(sandi), t = TINGKAT[k];
  if (!t) return null;
  return <div className="grid gap-1" aria-live="polite">
    <Progress value={(k / 3) * 100} aria-label={kt.label} className={cn('h-2', t.bar)} />
    <p className="text-xs text-muted-foreground">{kt.awal} <span className={cn('font-semibold', t.warna)}>{kt[t.teks]}</span>{k === 1 && `. ${kt.saran}`}</p>
  </div>;
}

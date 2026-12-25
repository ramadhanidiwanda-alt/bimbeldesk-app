import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, GraduationCap } from 'lucide-react';
import { useT } from '../../i18n';
import { PilihBahasa } from '../auth/AuthLayout';

/** Legal document frame: comfortable reading width, section headings, lists. */
export function Dokumen({ judul, ket, children }: { judul: string; ket: string; children: ReactNode }) {
  const id = useId();
  const t = useT();
  return <div className="min-h-dvh bg-muted/40">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/masuk" className="inline-flex min-h-11 items-center gap-1 rounded-md pr-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><ChevronLeft className="size-4" />{t.umum.kembali}</Link>
        <span className="inline-flex items-center gap-2 text-sm font-semibold"><span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground"><GraduationCap className="size-4" /></span>BimbelDesk</span>
        <PilihBahasa />
      </div>
    </header>
    <main className="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <article aria-labelledby={id} className="rounded-xl border bg-card p-5 shadow-xs sm:p-8 md:p-10
        [&_h2]:mt-8 [&_h2]:border-t [&_h2]:pt-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight
        [&_p]:mt-3 [&_p]:text-base [&_p]:leading-7 [&_p]:text-foreground/85
        [&_ul]:mt-3 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-2 [&_ul]:pl-5 [&_ul]:text-base [&_ul]:leading-7 [&_ul]:text-foreground/85 [&_ul]:marker:text-muted-foreground">
        <h1 id={id} className="text-3xl font-semibold tracking-tight text-balance">{judul}</h1>
        <p className="!text-muted-foreground">{ket}</p>
        {children}
      </article>
    </main>
  </div>;
}

export const Tautan = ({ ke, children }: { ke: string; children: ReactNode }) => <Link to={ke} className="font-medium text-primary underline underline-offset-4">{children}</Link>;
export const Isi = ({ children }: { children: ReactNode }) => <span className="rounded bg-warning-soft px-1 py-0.5 text-warning">{children}</span>;

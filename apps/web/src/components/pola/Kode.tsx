// Text meant to be copied: a code sample, a key or a secret.
import { useId, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { useT } from '@/i18n';
import { Tombol, useToast } from '../../ui';

export function useSalin() {
  const x = useT().apiPublik;
  const { tampil } = useToast();
  return async (teks: string) => {
    try { await navigator.clipboard.writeText(teks); tampil(x.tersalin); }
    catch { tampil(x.gagalSalin, { jenis: 'galat' }); }
  };
}

/** A code sample. Focusable, because a long line scrolls sideways inside the box. */
export function BlokKode({ kode, judul }: { kode: string; judul: string }) {
  const x = useT().apiPublik;
  const salin = useSalin();
  return <figure className="my-4 grid min-w-0 overflow-hidden rounded-lg border bg-muted/50">
    <figcaption className="flex items-center justify-between gap-3 border-b py-1 pl-4 pr-1 text-sm text-muted-foreground">
      <span className="min-w-0 truncate">{judul}</span>
      <Tombol varian="hantu" kecil onClick={() => void salin(kode)} aria-label={`${x.docs.salinKode}: ${judul}`}><Copy />{x.salin}</Tombol>
    </figcaption>
    <pre tabIndex={0} role="region" aria-label={judul} className="min-w-0 overflow-x-auto p-4 text-sm leading-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"><code className="font-mono">{kode}</code></pre>
  </figure>;
}

/** A secret shown once: whole, selectable, with a copy button. */
export function TampilRahasia({ label, nilai, ket }: { label: string; nilai: string; ket?: ReactNode }) {
  const x = useT().apiPublik;
  const salin = useSalin();
  const id = useId();
  return <div className="grid gap-2">
    <span id={id} className="text-sm font-medium">{label}</span>
    <code aria-labelledby={id} role="textbox" aria-readonly tabIndex={0} className="block rounded-lg border bg-muted/50 p-3 font-mono text-sm break-all select-all focus-visible:outline-2 focus-visible:outline-ring">{nilai}</code>
    <div className="flex flex-wrap items-center gap-3"><Tombol varian="utama" onClick={() => void salin(nilai)}><Copy />{x.salin}</Tombol>{ket && <p className="min-w-0 flex-1 text-sm text-muted-foreground">{ket}</p>}</div>
  </div>;
}

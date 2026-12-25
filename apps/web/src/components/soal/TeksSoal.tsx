/*
 * Question text renderer: plain text with line breaks, LaTeX formulas and images.
 *
 *   $...$            inline formula        $$...$$   display formula (own line)
 *   \$               a literal dollar sign  $\ce{2H2 + O2 -> 2H2O}$   chemistry (mhchem)
 *   [gambar:<uuid>]  an uploaded image
 *
 * KaTeX, mhchem and the KaTeX stylesheet are loaded lazily the first time a formula is shown,
 * so pages without questions never download them. Until then (and for invalid LaTeX) the
 * formula source is shown as muted text: a broken formula never breaks the page.
 */
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

export type Potong =
  | { k: 'teks'; v: string }
  | { k: 'rumus'; v: string; blok: boolean }
  | { k: 'gambar'; id: string };

const POLA_GAMBAR = /\[gambar:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/gi;

/** Index of the next unescaped `pembatas` from `dari`, or -1. */
function cariTutup(s: string, pembatas: string, dari: number): number {
  for (let i = dari; i <= s.length - pembatas.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s.startsWith(pembatas, i)) return i;
  }
  return -1;
}

function pecahGambar(teks: string, keluar: Potong[]) {
  let akhir = 0;
  for (const m of teks.matchAll(POLA_GAMBAR)) {
    if (m.index! > akhir) keluar.push({ k: 'teks', v: teks.slice(akhir, m.index) });
    keluar.push({ k: 'gambar', id: m[1]!.toLowerCase() });
    akhir = m.index! + m[0].length;
  }
  if (akhir < teks.length) keluar.push({ k: 'teks', v: teks.slice(akhir) });
}

/** Splits question text into text, formula and image pieces. `$$` is matched before `$`; an unclosed `$` stays literal. */
export function urai(teks: string): Potong[] {
  const hasil: Potong[] = [];
  let buf = '';
  const tutupTeks = () => { if (buf) { pecahGambar(buf, hasil); buf = ''; } };
  for (let i = 0; i < teks.length; i++) {
    const c = teks[i]!;
    if (c === '\\' && teks[i + 1] === '$') { buf += '$'; i++; continue; }
    if (c === '$') {
      const blok = teks[i + 1] === '$';
      const buka = blok ? 2 : 1;
      const tutup = cariTutup(teks, blok ? '$$' : '$', i + buka);
      const isi = tutup >= 0 ? teks.slice(i + buka, tutup) : '';
      if (tutup >= 0 && isi.trim()) {
        // A display formula is its own block: drop one line break around it so no blank line appears.
        if (blok && buf.endsWith('\n')) buf = buf.slice(0, -1);
        tutupTeks();
        hasil.push({ k: 'rumus', v: isi, blok });
        i = tutup + buka - 1;
        if (blok && teks[i + 1] === '\n') i++;
        continue;
      }
    }
    buf += c;
  }
  tutupTeks();
  return hasil;
}

/** Does the text contain anything worth previewing (a formula or an image)? */
export const adaFormat = (teks: string | null | undefined) => !!teks && urai(teks).some(p => p.k !== 'teks');

type Katex = typeof import('katex')['default'];
let muatan: Promise<Katex> | null = null;
let siap: Katex | null = null;
/** Loads KaTeX + mhchem + stylesheet once. */
export function muatKatex(): Promise<Katex> {
  muatan ??= (async () => {
    const [k] = await Promise.all([import('katex'), import('katex/dist/katex.min.css')]);
    await import('katex/contrib/mhchem');
    siap = k.default;
    return k.default;
  })().catch(e => { muatan = null; throw e; });
  return muatan;
}

function useKatex(perlu: boolean): Katex | null {
  const [k, setK] = useState<Katex | null>(siap);
  useEffect(() => {
    if (!perlu || k) return;
    let hidup = true;
    muatKatex().then(x => { if (hidup) setK(() => x); }).catch(() => { /* offline: keep showing the source */ });
    return () => { hidup = false; };
  }, [perlu, k]);
  return k;
}

const cache = new Map<string, string | null>();
function htmlRumus(katex: Katex, v: string, blok: boolean): string | null {
  const kunci = `${blok ? 'B' : 'I'}${v}`;
  if (cache.has(kunci)) return cache.get(kunci)!;
  let html: string | null;
  try {
    // trust:false (default) keeps \href, \includegraphics etc. out; KaTeX escapes everything else.
    html = katex.renderToString(v, { displayMode: blok, throwOnError: true, strict: 'ignore', output: 'htmlAndMathml', maxExpand: 500, maxSize: 20 });
  } catch { html = null; }
  if (cache.size > 2000) cache.clear();
  cache.set(kunci, html);
  return html;
}

function Rumus({ v, blok, katex }: { v: string; blok: boolean; katex: Katex | null }) {
  const html = katex ? htmlRumus(katex, v, blok) : undefined;
  const sumber = blok ? `$$${v}$$` : `$${v}$`;
  if (!html) {
    return <code className={cn('rounded bg-muted px-1 font-mono text-[0.9em] text-muted-foreground', blok && 'my-1 block w-fit max-w-full overflow-x-auto')}>{sumber}</code>;
  }
  return blok
    ? <span className="my-1 block max-w-full overflow-x-auto overflow-y-hidden py-1" dangerouslySetInnerHTML={{ __html: html }} />
    : <span className="max-w-full [&_.katex]:text-[1.05em]" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Gambar({ src, perbesar }: { src: string; perbesar?: boolean }) {
  const t = useT();
  const [buka, setBuka] = useState(false);
  const [gagal, setGagal] = useState(false);
  const alt = t.tryout.rumus.altGambar;
  if (gagal) return <span className="my-1 block w-fit rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">{t.tryout.rumus.gambarGagal}</span>;
  const img = <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setGagal(true)}
    className="block h-auto max-h-[60vh] max-w-full rounded-md border bg-white object-contain" />;
  if (!perbesar) return <span className="my-1.5 block">{img}</span>;
  return <span className="my-1.5 block">
    <button type="button" onClick={() => setBuka(true)} aria-label={t.tryout.rumus.perbesar}
      className="block max-w-full cursor-zoom-in rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{img}</button>
    <Dialog open={buka} onOpenChange={setBuka}>
      <DialogContent className="max-h-[95vh] w-[96vw] max-w-[96vw] overflow-auto p-2 sm:max-w-3xl">
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        <img src={src} alt={alt} className="mx-auto h-auto max-w-full touch-pinch-zoom bg-white" />
      </DialogContent>
    </Dialog>
  </span>;
}

/**
 * Renders question text. `gambarUrl` turns an image id into a URL (staff and students use different routes).
 * `perbesar` makes images tappable to zoom (student exam). `inline` renders as a span for use inside labels.
 */
export function TeksSoal({ teks, gambarUrl, perbesar, inline, className }: {
  teks: string | null | undefined; gambarUrl: (id: string) => string; perbesar?: boolean; inline?: boolean; className?: string;
}) {
  const potong = teks ? urai(teks) : [];
  const katex = useKatex(potong.some(p => p.k === 'rumus'));
  const Wadah = inline ? 'span' : 'div';
  return <Wadah className={cn('whitespace-pre-wrap [overflow-wrap:anywhere]', className)}>
    {potong.map((p, i) => p.k === 'teks' ? <span key={i}>{p.v}</span>
      : p.k === 'rumus' ? <Rumus key={i} v={p.v} blok={p.blok} katex={katex} />
      : <Gambar key={i} src={gambarUrl(p.id)} perbesar={perbesar} />)}
  </Wadah>;
}

/** Image URLs on staff pages (session cookie). */
export const gambarStaf = (id: string) => `/api/gambar-soal/${id}`;
/** Image URLs on the student page (no session: allowed through the class link). */
export const gambarSiswa = (token: string) => (id: string) => `/api/publik/tryout/${encodeURIComponent(token)}/gambar?id=${id}`;

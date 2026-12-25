/*
 * Formula and symbol toolbar for question fields. It inserts at the cursor of the field that last had
 * focus (`useSasaran`), and keeps focus there. Structures (fraction, root, chemistry...) are wrapped in
 * `$...$` unless the cursor is already inside a formula; plain symbols are inserted as Unicode outside a
 * formula and as LaTeX inside one. "Insert image" downscales, uploads and inserts `[gambar:<id>]`.
 */
import { useRef, useState, type FocusEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { CircleHelp, ImagePlus } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { pesanGalat } from '../../api';
import { GalatGambar, unggahGambar } from './gambar';
import { TeksSoal, gambarStaf } from './TeksSoal';

type Kolom = HTMLTextAreaElement | HTMLInputElement;
export interface Sasaran { el: Kolom; set: (v: string) => void; }

/** Remembers the last focused question field. `daftar(set)` returns the onFocus handler for a field. */
export function useSasaran() {
  const ref = useRef<Sasaran | null>(null);
  const daftar = (set: (v: string) => void) => ({ onFocus: (e: FocusEvent<Kolom>) => { ref.current = { el: e.currentTarget, set }; } });
  return { ref, daftar };
}

/** Is position `pos` inside a `$...$` / `$$...$$` formula? (unescaped dollar runs toggle the state) */
export function dalamRumus(s: string, pos: number): boolean {
  let dalam = false;
  for (let i = 0; i < pos && i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '$') { if (s[i + 1] === '$' && i + 1 < pos) i++; dalam = !dalam; }
  }
  return dalam;
}

/** Inserts text at the cursor; `‸` marks where the cursor goes (the selection, if any, is placed there). */
export function sisip(s: Sasaran, potongan: string | ((dalam: boolean, pilihan: string) => string)) {
  const { el } = s;
  const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
  const pilihan = el.value.slice(a, b);
  const teks = typeof potongan === 'function' ? potongan(dalamRumus(el.value, a), pilihan) : potongan;
  const [kiri, kanan = ''] = teks.split('‸');
  const isiTengah = teks.includes('‸') ? pilihan : '';
  const baru = el.value.slice(0, a) + kiri + isiTengah + kanan + el.value.slice(b);
  // Commit the new value now, so the cursor can be placed right away (rAF is paused in background tabs).
  flushSync(() => s.set(baru));
  const pos = a + kiri!.length + isiTengah.length;
  el.focus();
  try { el.setSelectionRange(pos, pos); } catch { /* some input types refuse */ }
}

/** A structure: LaTeX body with a cursor mark, wrapped in dollars when outside a formula. */
const struktur = (badan: string) => (dalam: boolean) => (dalam ? badan : `$${badan}$`);
/** A symbol: Unicode outside a formula, LaTeX inside one. */
const simbol = (unicode: string, latex: string) => (dalam: boolean) => (dalam ? `${latex} ` : unicode);

type KunciTombol = 'pecahan' | 'akar' | 'pangkat' | 'indeks' | 'kali' | 'bagi' | 'plusMinus' | 'kurangSama' | 'lebihSama' | 'tidakSama'
  | 'pi' | 'theta' | 'alfa' | 'beta' | 'delta' | 'omega' | 'derajat' | 'panah' | 'kesetimbangan' | 'kimia' | 'integral' | 'sigma' | 'limit' | 'vektor';

const TOMBOL: { k: KunciTombol; tampil: string; isi: (dalam: boolean, pilihan: string) => string }[] = [
  { k: 'pecahan', tampil: 'a⁄b', isi: struktur('\\frac{‸}{}') },
  { k: 'akar', tampil: '√', isi: struktur('\\sqrt{‸}') },
  { k: 'pangkat', tampil: 'xⁿ', isi: (d, p) => (d ? '^{‸}' : p ? `$‸^{2}$` : '$x^{‸}$') },
  { k: 'indeks', tampil: 'xₙ', isi: (d, p) => (d ? '_{‸}' : p ? `$‸_{1}$` : '$x_{‸}$') },
  { k: 'kali', tampil: '×', isi: simbol('×', '\\times') },
  { k: 'bagi', tampil: '÷', isi: simbol('÷', '\\div') },
  { k: 'plusMinus', tampil: '±', isi: simbol('±', '\\pm') },
  { k: 'kurangSama', tampil: '≤', isi: simbol('≤', '\\le') },
  { k: 'lebihSama', tampil: '≥', isi: simbol('≥', '\\ge') },
  { k: 'tidakSama', tampil: '≠', isi: simbol('≠', '\\ne') },
  { k: 'pi', tampil: 'π', isi: simbol('π', '\\pi') },
  { k: 'theta', tampil: 'θ', isi: simbol('θ', '\\theta') },
  { k: 'alfa', tampil: 'α', isi: simbol('α', '\\alpha') },
  { k: 'beta', tampil: 'β', isi: simbol('β', '\\beta') },
  { k: 'delta', tampil: 'Δ', isi: simbol('Δ', '\\Delta') },
  { k: 'omega', tampil: 'Ω', isi: simbol('Ω', '\\Omega') },
  { k: 'derajat', tampil: '°', isi: simbol('°', '^\\circ') },
  { k: 'panah', tampil: '→', isi: simbol('→', '\\rightarrow') },
  { k: 'kesetimbangan', tampil: '⇌', isi: simbol('⇌', '\\rightleftharpoons') },
  { k: 'kimia', tampil: 'H₂O', isi: d => (d ? '\\ce{‸}' : '$\\ce{‸}$') },
  { k: 'integral', tampil: '∫', isi: struktur('\\int_{‸}^{} \\, dx') },
  { k: 'sigma', tampil: 'Σ', isi: struktur('\\sum_{i=1}^{n} ‸') },
  { k: 'limit', tampil: 'lim', isi: struktur('\\lim_{x \\to ‸} ') },
  { k: 'vektor', tampil: 'v⃗', isi: struktur('\\vec{‸}') },
];

const CONTOH = ['$\\frac{3}{4} + \\frac{1}{8}$', '$x^2 + 2x - 3 = 0$', '$\\sqrt{144}$', '$v = \\frac{s}{t}$', '$\\ce{2H2 + O2 -> 2H2O}$', '$\\ce{Fe^3+}$', '$$\\int_0^1 x^2\\,dx$$'];

function Bantuan() {
  const t = useT();
  const r = t.tryout.rumus;
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" aria-label={r.bantuan} className="grid h-8 shrink-0 place-items-center rounded-md px-2 text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
        <CircleHelp className="size-4" aria-hidden />
      </button>
    </PopoverTrigger>
    <PopoverContent align="end" className="grid max-h-[70vh] w-[min(22rem,calc(100vw-1.5rem))] gap-3 overflow-y-auto text-sm">
      <p className="font-semibold">{r.bantuanJudul}</p>
      <p className="text-muted-foreground">{r.bantuanKet}</p>
      <ul className="grid gap-2">
        {CONTOH.map(c => <li key={c} className="grid gap-1 rounded-md border bg-muted/30 px-2.5 py-2">
          <code className="font-mono text-xs break-all text-muted-foreground">{c}</code>
          <TeksSoal teks={c} gambarUrl={gambarStaf} />
        </li>)}
      </ul>
      <p className="text-muted-foreground">{r.bantuanDolar}</p>
      <p className="text-muted-foreground">{r.bantuanGambar}</p>
    </PopoverContent>
  </Popover>;
}

/**
 * The toolbar. `sasaran` is the last focused field; `cadangan` is used when no field has had focus yet
 * (usually the question text). Buttons don't take focus (pointer down is prevented) so the cursor stays put.
 */
export function AlatRumus({ sasaran, cadangan, className, gambar = true }: {
  sasaran: RefObject<Sasaran | null>; cadangan?: () => Sasaran | null; className?: string; /** show "Insert image" */ gambar?: boolean;
}) {
  const t = useT();
  const r = t.tryout.rumus;
  const berkas = useRef<HTMLInputElement>(null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const tujuan = () => sasaran.current?.el.isConnected ? sasaran.current : cadangan?.() ?? null;
  const tekan = (isi: (dalam: boolean, pilihan: string) => string) => { const s = tujuan(); if (s) sisip(s, isi); };

  const pilihGambar = async (file: File | undefined) => {
    if (!file) return;
    const s = tujuan();
    setGalat(null); setSibuk(true);
    try {
      const id = await unggahGambar(file);
      if (s) sisip(s, (_d, _p) => `${s.el.selectionStart && s.el.value[s.el.selectionStart - 1] !== '\n' ? '\n' : ''}[gambar:${id}]\n‸`);
    } catch (e) {
      setGalat(e instanceof GalatGambar ? r.galatGambar[e.kode] : pesanGalat(e));
    } finally { setSibuk(false); }
  };

  return <div className={cn('grid min-w-0 gap-1', className)}>
    <div role="toolbar" aria-label={r.alat} className="flex min-w-0 items-center gap-1 rounded-lg border bg-muted/40 p-1">
      <div className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto [scrollbar-width:thin]">
        {TOMBOL.map(b => <button key={b.k} type="button" title={r.tombol[b.k]} aria-label={r.tombol[b.k]}
          onPointerDown={e => e.preventDefault()} onClick={() => tekan(b.isi)}
          className="grid h-8 min-w-8 shrink-0 place-items-center rounded-md px-1.5 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
          <span aria-hidden>{b.tampil}</span>
        </button>)}
      </div>
      {gambar && <>
        <input ref={berkas} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/*" className="sr-only" tabIndex={-1}
          onChange={e => { void pilihGambar(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => berkas.current?.click()} disabled={sibuk}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border bg-card px-2 text-sm font-medium hover:bg-accent disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-ring">
          {sibuk ? <Spinner className="size-4" /> : <ImagePlus className="size-4" aria-hidden />}<span className="hidden sm:inline">{r.sisipGambar}</span><span className="sr-only sm:hidden">{r.sisipGambar}</span>
        </button>
      </>}
      <Bantuan />
    </div>
    <p aria-live="polite" className={cn('text-sm', galat ? 'text-destructive' : 'sr-only')}>{galat ?? (sibuk ? r.mengunggah : '')}</p>
  </div>;
}

/** Live preview under a field, shown only when the text has a formula or an image. */
export function Pratinjau({ teks, className }: { teks: string | null | undefined; className?: string }) {
  const t = useT();
  return <div className={cn('rounded-md border border-dashed bg-muted/20 px-2.5 py-1.5 text-sm', className)}>
    <span className="mb-0.5 block text-xs font-medium text-muted-foreground">{t.tryout.rumus.pratinjau}</span>
    <TeksSoal teks={teks} gambarUrl={gambarStaf} />
  </div>;
}

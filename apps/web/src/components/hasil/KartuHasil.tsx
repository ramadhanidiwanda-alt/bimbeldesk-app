/*
 * Shareable tryout result card: a portrait picture (1080 x 1350, fits WhatsApp and Instagram) drawn on a
 * canvas in the browser, downloadable as PNG and shared through the Web Share API (files) or, where that
 * is missing, wa.me with a short text plus a download to attach.
 *
 * Privacy (UU PDP): the card carries only this student's own name and score, never other students' names.
 * The text sent with it leaves the name out, so a forwarded message says nothing about the child on its own.
 *
 * Colours come from the theme tokens in index.css (the light ":root" values, so the picture looks the same
 * in dark mode). The picture's words use `bahasa` (the institution's parent language on staff pages).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Image as IkonGambar, Share2 } from 'lucide-react';
import { Galat, Tombol } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { Skeleton } from '@/components/ui/skeleton';
import { kamusUntuk, useBahasa, useT, type Bahasa, type Kamus } from '@/i18n';

export interface IsiKartuHasil {
  nama: string; judul: string; lembaga: string; nilai: number;
  /** Correct answers and question count, when known. */
  benar?: number | null; jumlahSoal?: number | null;
  /** Rank among finished participants; shown only when the ranking means something (see peringkatBermakna). */
  peringkat?: number | null; jumlahPeserta?: number | null;
  /** YYYY-MM-DD or an ISO timestamp. */
  tanggal: string;
}

/** A rank is worth showing from three finished participants up. */
export const peringkatBermakna = (peringkat?: number | null, jumlah?: number | null) => !!peringkat && !!jumlah && jumlah >= 3;

const L = 1080, T = 1350;
type Warna = Record<'primary' | 'primaryFg' | 'card' | 'fg' | 'muted' | 'mutedFg' | 'secondary' | 'secondaryFg' | 'success' | 'successSoft' | 'border', string>;

/** Light theme values from the stylesheet's :root rule, falling back to the computed value. */
function bacaWarna(): Warna {
  const akar: CSSStyleDeclaration[] = [];
  for (const lembar of Array.from(document.styleSheets)) {
    let aturan: CSSRuleList;
    try { aturan = lembar.cssRules; } catch { continue; }
    const jelajah = (daftar: CSSRuleList) => {
      for (const r of Array.from(daftar)) {
        if (r instanceof CSSStyleRule && r.selectorText === ':root') akar.push(r.style);
        else if ('cssRules' in r && (r as CSSGroupingRule).cssRules) jelajah((r as CSSGroupingRule).cssRules);
      }
    };
    jelajah(aturan);
  }
  const hitung = getComputedStyle(document.documentElement);
  const v = (n: string, cadangan: string) => {
    for (const s of akar) { const x = s.getPropertyValue(n).trim(); if (x) return x; }
    return hitung.getPropertyValue(n).trim() || cadangan;
  };
  return {
    primary: v('--primary', 'rgb(29 78 216)'), primaryFg: v('--primary-foreground', 'white'), card: v('--card', 'white'), fg: v('--foreground', 'black'),
    muted: v('--muted', 'rgb(238 242 248)'), mutedFg: v('--muted-foreground', 'gray'), secondary: v('--secondary', 'rgb(232 239 253)'),
    secondaryFg: v('--secondary-foreground', 'rgb(30 58 138)'), success: v('--success', 'green'), successSoft: v('--success-soft', 'rgb(231 246 236)'), border: v('--border', 'silver'),
  };
}

const inisial = (nama: string) => nama.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(k => k[0]!.toUpperCase()).join('') || '?';

function formatTanggal(k: Kamus, s: string) {
  const d = s.length > 10 ? new Date(s) : null;
  const [y, m, h] = d && !Number.isNaN(d.getTime())
    ? [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    : s.slice(0, 10).split('-').map(Number) as [number, number, number];
  return k.umum.tanggal(h!, k.umum.bulanPanjang[(m ?? 1) - 1]!, y!);
}

/** Splits text into at most `maks` lines that fit `lebar`; the last line gets an ellipsis when cut. */
function baris(ctx: CanvasRenderingContext2D, teks: string, lebar: number, maks: number): string[] {
  const kata = teks.trim().split(/\s+/);
  const hasil: string[] = [];
  let kini = '';
  for (const w of kata) {
    const coba = kini ? `${kini} ${w}` : w;
    if (ctx.measureText(coba).width <= lebar || !kini) kini = coba;
    else { hasil.push(kini); kini = w; }
  }
  if (kini) hasil.push(kini);
  if (hasil.length <= maks) return hasil.map(b => potong(ctx, b, lebar));
  const sisa = hasil.slice(0, maks);
  sisa[maks - 1] = potong(ctx, `${sisa[maks - 1]} ${hasil.slice(maks).join(' ')}`, lebar);
  return sisa;
}
function potong(ctx: CanvasRenderingContext2D, teks: string, lebar: number) {
  if (ctx.measureText(teks).width <= lebar) return teks;
  let s = teks;
  while (s.length > 1 && ctx.measureText(`${s}...`).width > lebar) s = s.slice(0, -1);
  return `${s.trimEnd()}...`;
}

function kotak(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Draws the card and returns it as a PNG blob. */
export async function gambarKartu(isi: IsiKartuHasil, k: Kamus): Promise<Blob> {
  const kh = k.kartuHasil;
  const w = bacaWarna();
  const keluarga = getComputedStyle(document.body).fontFamily || 'sans-serif';
  await Promise.all(['400', '600', '700'].map(b => document.fonts?.load(`${b} 48px ${keluarga}`).catch(() => null)));
  const kanvas = document.createElement('canvas');
  kanvas.width = L; kanvas.height = T;
  const ctx = kanvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  const huruf = (tebal: number, ukuran: number) => { ctx.font = `${tebal} ${ukuran}px ${keluarga}`; };
  const tulis = (teks: string, x: number, y: number, warna: string, rata: CanvasTextAlign = 'left') => { ctx.fillStyle = warna; ctx.textAlign = rata; ctx.fillText(teks, x, y); };

  // Background and soft decorative circles.
  ctx.fillStyle = w.primary; ctx.fillRect(0, 0, L, T);
  ctx.globalAlpha = 0.08; ctx.fillStyle = w.primaryFg;
  ctx.beginPath(); ctx.arc(L - 60, 90, 260, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(80, T - 40, 180, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';

  // Header: logo placeholder (initials), institution, label, tryout title.
  ctx.fillStyle = w.primaryFg; ctx.beginPath(); ctx.arc(130, 130, 54, 0, Math.PI * 2); ctx.fill();
  huruf(700, 40); ctx.textBaseline = 'middle'; tulis(inisial(isi.lembaga), 130, 132, w.primary, 'center'); ctx.textBaseline = 'alphabetic';
  huruf(600, 40); tulis(potong(ctx, isi.lembaga, L - 290), 210, 145, w.primaryFg);
  ctx.globalAlpha = 0.75; huruf(600, 30);
  ctx.letterSpacing = '6px'; tulis(kh.kepala, 80, 280, w.primaryFg); ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1;
  huruf(700, 58);
  const judul = baris(ctx, isi.judul, L - 160, 2);
  judul.forEach((b, i) => tulis(b, 80, 355 + i * 70, w.primaryFg));

  // White card.
  const atas = 355 + judul.length * 70 + 20, bawah = T - 150;
  ctx.fillStyle = w.card; kotak(ctx, 60, atas, L - 120, bawah - atas, 48); ctx.fill();
  const tengah = L / 2;
  let y = atas + 105;
  huruf(700, 52); tulis(potong(ctx, isi.nama, L - 220), tengah, y, w.fg, 'center');
  y += 75; huruf(500, 32); tulis(kh.nilai, tengah, y, w.mutedFg, 'center');
  y += 220; huruf(700, 230); tulis(String(isi.nilai), tengah, y, w.primary, 'center');
  y += 60; huruf(500, 32); tulis(kh.dari100, tengah, y, w.mutedFg, 'center');

  // Pills: rank (when meaningful) and correct answers (when known).
  const pil: { teks: string; bg: string; fg: string }[] = [];
  if (peringkatBermakna(isi.peringkat, isi.jumlahPeserta)) pil.push({ teks: kh.peringkat(isi.peringkat!, isi.jumlahPeserta!), bg: w.secondary, fg: w.secondaryFg });
  if (isi.benar !== null && isi.benar !== undefined && isi.jumlahSoal) pil.push({ teks: kh.benar(isi.benar, isi.jumlahSoal), bg: w.successSoft, fg: w.success });
  if (pil.length) {
    y += 95; huruf(600, 32);
    const pad = 32, jarak = 20, tinggi = 68;
    const lebar = pil.map(p => Math.min(ctx.measureText(p.teks).width + pad * 2, (L - 200 - jarak) / pil.length));
    let x = tengah - (lebar.reduce((a, b) => a + b, 0) + jarak * (pil.length - 1)) / 2;
    pil.forEach((p, i) => {
      ctx.fillStyle = p.bg; kotak(ctx, x, y - tinggi / 2 - 10, lebar[i]!, tinggi, tinggi / 2); ctx.fill();
      ctx.textBaseline = 'middle'; tulis(potong(ctx, p.teks, lebar[i]! - pad * 2), x + lebar[i]! / 2, y - 8, p.fg, 'center'); ctx.textBaseline = 'alphabetic';
      x += lebar[i]! + jarak;
    });
  }
  huruf(600, 36); tulis(potong(ctx, kh.ucapan(isi.nilai), L - 220), tengah, bawah - 70, w.fg, 'center');

  // Footer: date and product mark.
  huruf(500, 30); ctx.globalAlpha = 0.9; tulis(formatTanggal(k, isi.tanggal), 80, T - 65, w.primaryFg);
  ctx.globalAlpha = 0.7; tulis(kh.dibuatDengan, L - 80, T - 65, w.primaryFg, 'right'); ctx.globalAlpha = 1;

  return new Promise((ok, gagal) => kanvas.toBlob(b => (b ? ok(b) : gagal(new Error('toBlob'))), 'image/png'));
}

const namaBerkas = (k: Kamus, judul: string) => `${k.kartuHasil.berkas}-${judul.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'tryout'}.png`;

function unduhBlob(blob: Blob, nama: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * A button that opens the card: preview, download and share. `bahasa` sets the picture's language
 * (default: the page's language, which on the student and parent pages already is the parent language).
 */
export function TombolKartuHasil({ isi, bahasa, kecil, varian = 'biasa', ikonSaja }: {
  isi: IsiKartuHasil; bahasa?: Bahasa; kecil?: boolean; varian?: 'utama' | 'biasa' | 'hantu'; ikonSaja?: boolean;
}) {
  const t = useT();
  const kh = t.kartuHasil;
  const { bahasa: bahasaHalaman } = useBahasa();
  const kamus = kamusUntuk(bahasa ?? bahasaHalaman);
  const [buka, setBuka] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const kunci = JSON.stringify([isi, bahasa ?? bahasaHalaman]);
  const urlRef = useRef<string | null>(null);

  const buat = useCallback(async () => {
    setGalat(null); setBlob(null);
    try {
      const b = await gambarKartu(isi, kamus);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(b);
      setBlob(b); setUrl(urlRef.current);
    } catch { setGalat(kh.gagal); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kunci, kh]);
  useEffect(() => { if (buka) { setInfo(null); void buat(); } }, [buka, buat]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const berkas = namaBerkas(kamus, isi.judul);
  const pesan = kamus.kartuHasil.pesan(isi.judul, isi.lembaga, isi.nilai);
  const bagikan = async () => {
    if (!blob) return;
    setInfo(null);
    const file = new File([blob], berkas, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: pesan }); return; }
      catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
    }
    // No file sharing here (most desktop browsers): open WhatsApp with the text and download the picture to attach.
    unduhBlob(blob, berkas);
    window.open(`https://wa.me/?text=${encodeURIComponent(pesan)}`, '_blank', 'noopener,noreferrer');
    setInfo(kh.sudahDiunduh);
  };

  return <>
    <Tombol varian={varian} kecil={kecil} onClick={() => setBuka(true)} aria-label={ikonSaja ? kh.tombolLabel(isi.nama) : undefined}
      className={ikonSaja ? 'size-8 p-0' : undefined}>
      <IkonGambar className="size-4" />{!ikonSaja && kh.tombol}
    </Tombol>
    <DialogResponsif buka={buka} setBuka={setBuka} judul={kh.judul} ket={kh.ket}
      kaki={<>
        <Tombol disabled={!blob} onClick={() => blob && unduhBlob(blob, berkas)}><Download className="size-4" />{kh.unduh}</Tombol>
        <Tombol varian="utama" disabled={!blob} onClick={() => void bagikan()}><Share2 className="size-4" />{kh.bagikan}</Tombol>
      </>}>
      <div className="mx-auto w-full max-w-xs">
        {galat ? <Galat teks={galat} onCobaLagi={() => void buat()} />
          : url && blob ? <img src={url} alt={kh.alt(isi.nama, isi.nilai)} className="aspect-[4/5] w-full rounded-xl border shadow-xs" />
          : <div role="status" aria-label={kh.membuat}><Skeleton className="aspect-[4/5] w-full rounded-xl" /></div>}
      </div>
      {info && <p role="status" className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">{info}</p>}
    </DialogResponsif>
  </>;
}

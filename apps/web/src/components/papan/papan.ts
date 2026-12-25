/*
 * Whiteboard engine shared by the tutor page and the student page: the board state, how changes are
 * applied (the same rules as packages/modules/src/papan.ts on the server), and how strokes are drawn.
 *
 * Coordinates are page units (LEBAR x TINGGI, A4 proportions), so a stroke lands on the same word of
 * the question on every screen. Strokes are drawn with perfect-freehand: pen pressure makes the line
 * thicker or thinner; a mouse or finger (pressure stays 0.5) gets a simulated pressure instead.
 */
import { getStroke } from 'perfect-freehand';
import { muatKatex } from '@/components/soal/TeksSoal';

export const LEBAR = 1000;
export const TINGGI = 1414;

export const WARNA = ['hitam', 'merah', 'biru', 'hijau', 'oranye'] as const;
export type Warna = typeof WARNA[number];
/**
 * Ink colours. These are drawing content on white paper, not interface colours, so they are fixed
 * values and do not follow the light or dark theme.
 */
export const TINTA: Record<Warna, string> = { hitam: '#111827', merah: '#dc2626', biru: '#1d4ed8', hijau: '#15803d', oranye: '#ea580c' };
export const TEBAL = { tipis: 3, sedang: 6, tebalBesar: 12 } as const;
export const TEBAL_STABILO = 26;

export type Halaman = { jenis: 'kosong' } | { jenis: 'soal'; nomor: number; teks: string; opsi: string[] };
export interface Garis { id: string; alat: 'pena' | 'stabilo'; warna: Warna; tebal: number; titik: number[]; selesai: boolean }
export type Aksi =
  | { jenis: 'garis'; halaman: number; id: string; alat: Garis['alat']; warna: Warna; tebal: number; dari: number; titik: number[]; selesai: boolean }
  | { jenis: 'hapus'; halaman: number; id: string }
  | { jenis: 'bersihkan'; halaman: number }
  | { jenis: 'pindah'; halaman: number }
  | { jenis: 'tambah'; ke: number };

export interface KeadaanPapan { judul: string; halaman: Halaman[]; garis: Garis[][]; aktif: number }

/** Random id for a stroke or a browser tab. */
export const idAcak = () => {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/**
 * Mutable board state. `versi` changes on every change; `struktur[h]` only when strokes of page h are
 * removed (erase, clear) or the whole board is replaced, which tells the page to redraw from scratch
 * instead of only adding what is new.
 */
export class Papan {
  judul = '';
  halaman: Halaman[] = [];
  garis: Garis[][] = [];
  aktif = 0;
  versi = 0;
  struktur: number[] = [];

  ganti(k: KeadaanPapan) {
    // Start loading the formula renderer at once: text that changes height after strokes are drawn
    // over it would move away from them.
    if (k.halaman.some(h => h.jenis === 'soal' && [h.teks, ...h.opsi].some(v => v.includes('$')))) void muatKatex().catch(() => {});
    this.judul = k.judul;
    this.halaman = k.halaman;
    this.garis = k.halaman.map((_, i) => (k.garis[i] ?? []).map(g => ({ ...g, titik: [...g.titik] })));
    this.aktif = Math.min(k.aktif, k.halaman.length - 1);
    this.struktur = this.halaman.map((_, i) => (this.struktur[i] ?? 0) + 1);
    this.versi++;
  }

  /** Applies one change. Returns false when it changed nothing (a repeat, or a piece with a gap). */
  terapkan(a: Aksi): boolean {
    if (a.jenis === 'tambah') {
      if (this.halaman.length !== a.ke) return false;
      this.halaman = [...this.halaman, { jenis: 'kosong' }];
      this.garis.push([]);
      this.struktur.push(0);
      this.aktif = this.halaman.length - 1;
    } else if (a.halaman >= this.halaman.length) {
      return false;
    } else if (a.jenis === 'pindah') {
      if (this.aktif === a.halaman) return false;
      this.aktif = a.halaman;
    } else if (a.jenis === 'bersihkan') {
      if (!this.garis[a.halaman]!.length) return false;
      this.garis[a.halaman] = [];
      this.struktur[a.halaman]!++;
    } else if (a.jenis === 'hapus') {
      const d = this.garis[a.halaman]!;
      const i = d.findIndex(g => g.id === a.id);
      if (i < 0) return false;
      d.splice(i, 1);
      this.struktur[a.halaman]!++;
    } else {
      const d = this.garis[a.halaman]!;
      let g = d.find(x => x.id === a.id);
      if (!g) {
        if (a.dari !== 0) return false;
        g = { id: a.id, alat: a.alat, warna: a.warna, tebal: a.tebal, titik: [], selesai: false };
        d.push(g);
      }
      if (g.selesai) return false;
      const lewati = g.titik.length - a.dari;
      if (lewati < 0) return false;
      for (let i = lewati; i < a.titik.length; i++) g.titik.push(a.titik[i]!);
      if (a.selesai) g.selesai = true;
    }
    this.versi++;
    return true;
  }
}

// ---------- Drawing ----------
function jalurGaris(g: Garis, skala: number): Path2D | null {
  const t = g.titik;
  if (t.length < 3) return null;
  const titik: number[][] = [];
  for (let i = 0; i < t.length; i += 3) titik.push([t[i]! * skala, t[i + 1]! * skala, t[i + 2]!]);
  const stabilo = g.alat === 'stabilo';
  // Mouse and finger report a flat 0.5: let perfect-freehand simulate pressure from speed instead.
  const adaTekanan = titik.some(p => p[2] !== 0.5);
  const garis = getStroke(titik, {
    size: g.tebal * skala * (stabilo ? 1 : 1.6), thinning: stabilo ? 0 : 0.6, smoothing: 0.5, streamline: 0.35,
    simulatePressure: !stabilo && !adaTekanan, last: g.selesai,
    start: { cap: true }, end: { cap: true },
  });
  if (garis.length < 2) return null;
  const p = new Path2D();
  p.moveTo(garis[0]![0]!, garis[0]![1]!);
  for (let i = 1; i < garis.length; i++) {
    const [x0, y0] = garis[i]!;
    const [x1, y1] = garis[(i + 1) % garis.length]!;
    p.quadraticCurveTo(x0!, y0!, (x0! + x1!) / 2, (y0! + y1!) / 2);
  }
  p.closePath();
  return p;
}

/** Draws strokes on a canvas whose 2D context is already scaled for the device pixel ratio. */
export function gambarGaris(ctx: CanvasRenderingContext2D, daftar: Garis[], skala: number) {
  for (const g of daftar) {
    const p = jalurGaris(g, skala);
    if (!p) continue;
    ctx.save();
    ctx.fillStyle = TINTA[g.warna] ?? TINTA.hitam;
    // A highlighter is translucent and multiplies, so the question text stays readable underneath.
    if (g.alat === 'stabilo') { ctx.globalAlpha = 0.35; ctx.globalCompositeOperation = 'multiply'; }
    ctx.fill(p);
    ctx.restore();
  }
}

/** The stroke under a point (page units), for the eraser: the last drawn wins. */
export function garisDi(daftar: Garis[], x: number, y: number, radius: number): Garis | null {
  for (let i = daftar.length - 1; i >= 0; i--) {
    const g = daftar[i]!;
    const r = radius + g.tebal / 2;
    const t = g.titik;
    for (let j = 0; j < t.length; j += 3) {
      const dx = t[j]! - x, dy = t[j + 1]! - y;
      if (dx * dx + dy * dy <= r * r) return g;
      // Also between two points, so a fast straight line is easy to hit.
      if (j + 3 < t.length) {
        const ax = t[j]!, ay = t[j + 1]!, bx = t[j + 3]!, by = t[j + 4]!;
        const vx = bx - ax, vy = by - ay;
        const l = vx * vx + vy * vy;
        if (l > 0) {
          const k = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l));
          const ex = ax + k * vx - x, ey = ay + k * vy - y;
          if (ex * ex + ey * ey <= r * r) return g;
        }
      }
    }
  }
  return null;
}

// ---------- Live connection ----------
export type StatusAlir = 'menyambung' | 'tersambung' | 'terputus' | 'ditutup';

/**
 * Follows a board over Server-Sent Events. The browser's EventSource reconnects by itself; every
 * (re)connection starts with the whole board ('awal'), so nothing is missed while offline.
 */
export function ikutiPapan(url: string, h: {
  awal: (k: KeadaanPapan) => void;
  aksi: (klien: string, aksi: Aksi[]) => void;
  penonton?: (n: number) => void;
  judul?: (j: string) => void;
  status: (s: StatusAlir) => void;
}): () => void {
  let es: EventSource | null = null;
  let mati = false;
  let ulang: number | undefined;
  const buka = () => {
    h.status('menyambung');
    es = new EventSource(url);
    es.addEventListener('awal', e => { h.awal(JSON.parse((e as MessageEvent).data)); h.status('tersambung'); });
    es.addEventListener('aksi', e => { const d = JSON.parse((e as MessageEvent).data); h.aksi(d.klien, d.aksi); });
    es.addEventListener('penonton', e => h.penonton?.(JSON.parse((e as MessageEvent).data).jumlah));
    es.addEventListener('judul', e => h.judul?.(JSON.parse((e as MessageEvent).data).judul));
    es.addEventListener('tutup', () => { mati = true; es?.close(); h.status('ditutup'); });
    es.onerror = () => {
      if (mati) return;
      h.status('terputus');
      // A 404 or 429 makes EventSource give up (readyState CLOSED): try again ourselves, more slowly.
      if (es?.readyState === EventSource.CLOSED) { es.close(); ulang = window.setTimeout(buka, 5000); }
    };
  };
  buka();
  return () => { mati = true; window.clearTimeout(ulang); es?.close(); };
}

/* Question images: downscale in the browser, then upload. The server accepts at most 1 MB per image. */
import { post } from '../../api';

const BATAS_BYTE = 1_000_000;
const SISI_MAKS = 1600;

export class GalatGambar extends Error {
  constructor(public readonly kode: 'bukanGambar' | 'gagalBaca' | 'terlaluBesar') { super(kode); this.name = 'GalatGambar'; }
}

const keBlob = (c: HTMLCanvasElement, jenis: string, mutu: number) => new Promise<Blob | null>(r => c.toBlob(r, jenis, mutu));
const keDataUrl = (b: Blob) => new Promise<string>((ok, gagal) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => gagal(f.error); f.readAsDataURL(b); });

async function bacaGambar(file: File): Promise<{ sumber: CanvasImageSource; lebar: number; tinggi: number; selesai: () => void }> {
  try {
    const b = await createImageBitmap(file);
    return { sumber: b, lebar: b.width, tinggi: b.height, selesai: () => b.close() };
  } catch {
    // Older Safari: createImageBitmap may refuse some files; fall back to <img>.
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((ok, gagal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = gagal; i.src = url; });
      return { sumber: img, lebar: img.naturalWidth, tinggi: img.naturalHeight, selesai: () => URL.revokeObjectURL(url) };
    } catch { URL.revokeObjectURL(url); throw new GalatGambar('gagalBaca'); }
  }
}

/** Longest side at most 1600 px, WebP (JPEG where WebP encoding is unsupported), shrunk until it fits in 1 MB. White background for transparent images. */
export async function kecilkanGambar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new GalatGambar('bukanGambar');
  const g = await bacaGambar(file);
  try {
    if (!g.lebar || !g.tinggi) throw new GalatGambar('gagalBaca');
    let skala = Math.min(1, SISI_MAKS / Math.max(g.lebar, g.tinggi));
    for (let putaran = 0; putaran < 6; putaran++) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(g.lebar * skala));
      c.height = Math.max(1, Math.round(g.tinggi * skala));
      const ctx = c.getContext('2d');
      if (!ctx) throw new GalatGambar('gagalBaca');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(g.sumber, 0, 0, c.width, c.height);
      for (const mutu of [0.85, 0.75, 0.62]) {
        let b = await keBlob(c, 'image/webp', mutu);
        if (!b || b.type !== 'image/webp') b = await keBlob(c, 'image/jpeg', mutu);
        if (b && b.size <= BATAS_BYTE) return keDataUrl(b);
      }
      skala *= 0.75;
    }
    throw new GalatGambar('terlaluBesar');
  } finally { g.selesai(); }
}

/** Downscales and uploads one image; returns its id for a `[gambar:<id>]` token. */
export async function unggahGambar(file: File): Promise<string> {
  const dataUrl = await kecilkanGambar(file);
  const r = await post<{ id: string }>('/api/gambar-soal', { dataUrl });
  return r.id;
}

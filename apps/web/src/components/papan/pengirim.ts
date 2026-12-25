/*
 * Sends the tutor's changes to the server, in order, one request at a time. Changes are applied on
 * the screen at once; the network only follows. A stroke being written is sent in pieces every
 * JEDA_MS, so students see it grow while the pen is still down.
 *
 * A failed request is retried with the same changes: the server skips the parts of a stroke it already
 * has, and adding a page names the index it creates, so a retry never doubles anything. A change the
 * server refuses (4xx) is dropped and the caller reloads the board.
 */
import { ApiError, post } from '../../api';
import type { Aksi, Garis } from './papan';

const JEDA_MS = 40;
const MAKS_PER_KIRIM = 100;
/** Numbers per stroke piece the server accepts (300 points of x, y, pressure). */
const MAKS_ANGKA_POTONG = 900;

export class Pengirim {
  antre: Aksi[] = [];
  private jalan = false;
  private timer: number | undefined;
  private coba = 0;
  private garis: { halaman: number; g: Garis; terkirim: number; akhirTerkirim?: boolean } | null = null;

  constructor(private readonly url: string, private readonly klien: string, private readonly h: {
    status: (sibuk: boolean) => void;
    ditolak: (e: ApiError) => void;
  }) {}

  /** Starts following a stroke that is being written on page `halaman`. */
  mulaiGaris(halaman: number, g: Garis) { this.potong(); this.garis = { halaman, g, terkirim: 0 }; this.jadwal(); }
  /** The pen was lifted: send the last piece now, ahead of anything that comes after. */
  selesaiGaris() { this.potong(); this.jadwal(); }
  kirim(a: Aksi) { this.potong(); this.antre.push(a); this.jadwal(); }
  /** The stroke being written, if any (to draw it again after the board is reloaded). */
  garisAktif() { return this.garis; }
  sibuk() { return this.jalan || this.antre.length > 0 || !!this.garis; }

  /** Moves the new points of the stroke being written into the queue. */
  private potong() {
    const s = this.garis;
    if (!s) return;
    const { g } = s;
    // After a slow network many points may be waiting: send them as several pieces the server accepts.
    while (g.titik.length > s.terkirim || (g.selesai && s.terkirim === g.titik.length && !s.akhirTerkirim)) {
      const sampai = Math.min(g.titik.length, s.terkirim + MAKS_ANGKA_POTONG);
      const akhir = g.selesai && sampai === g.titik.length;
      this.antre.push({ jenis: 'garis', halaman: s.halaman, id: g.id, alat: g.alat, warna: g.warna, tebal: g.tebal,
        dari: s.terkirim, titik: g.titik.slice(s.terkirim, sampai), selesai: akhir });
      s.terkirim = sampai;
      if (akhir) s.akhirTerkirim = true;
    }
    if (g.selesai) this.garis = null;
  }

  private jadwal(tunda = JEDA_MS) {
    if (this.timer !== undefined) return;
    this.timer = window.setTimeout(() => { this.timer = undefined; void this.alir(); }, tunda);
  }

  private async alir() {
    this.potong();
    if (this.jalan) return;
    if (!this.antre.length) { this.h.status(this.sibuk()); if (this.garis) this.jadwal(); return; }
    this.jalan = true;
    this.h.status(true);
    const batch = this.antre.slice(0, MAKS_PER_KIRIM);
    try {
      await post(this.url, { klien: this.klien, aksi: batch });
      this.antre.splice(0, batch.length);
      this.coba = 0;
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 408) {
        this.antre.splice(0, batch.length);
        this.h.ditolak(e);
      } else {
        // Offline or the server is busy: keep the changes and try again, more slowly each time.
        this.coba++;
        this.jalan = false;
        this.jadwal(Math.min(10_000, 500 * 2 ** Math.min(this.coba, 5)));
        return;
      }
    }
    this.jalan = false;
    if (this.antre.length || this.garis) this.jadwal();
    else this.h.status(false);
  }

  /**
   * The page is closing: send whatever is still queued with keepalive requests, which the browser
   * finishes even after the page is gone (each body at most about 60 KB).
   */
  lepas() {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    if (this.garis && !this.garis.g.selesai) this.garis.g.selesai = true;
    this.potong();
    const sisa = this.antre.splice(0);
    for (let i = 0; i < sisa.length;) {
      let n = Math.min(MAKS_PER_KIRIM, sisa.length - i);
      let badan = JSON.stringify({ klien: this.klien, aksi: sisa.slice(i, i + n) });
      while (badan.length > 60_000 && n > 1) { n = Math.ceil(n / 2); badan = JSON.stringify({ klien: this.klien, aksi: sisa.slice(i, i + n) }); }
      void fetch(this.url, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: badan }).catch(() => {});
      i += n;
    }
  }
}

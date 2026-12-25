/*
 * Autosave for cells that two people may edit at the same time (grades, conduct). It lives outside
 * React on purpose: leaving the page in the middle of a save must not lose what was typed.
 *
 * - `lokal` holds what is typed and not confirmed yet; it is sent in batches after a short pause.
 * - A failed send is retried by itself with a growing pause, unless the server refused the content.
 * - A cell somebody else changed first comes back as a conflict: their value is shown, ours is kept
 *   beside it until the user chooses. Nothing is overwritten silently: every edit keeps the version
 *   it was typed over, whatever is loaded or answered in the meantime.
 * - A cell that no longer exists does not hold up the others; what was typed is listed.
 *
 * No imports and no DOM, so tests/penyimpan.test.ts runs it as it is.
 */
export interface Rekam<T> { nilai: T; versi: number }
export interface Kiriman<T> { kunci: string; nilai: T; versi: number }
/** `ditolak`: cells the server can never take (their assessment or student is gone, or the maximum was lowered). */
export interface Jawaban<T> { tersimpan: { kunci: string; versi: number }[]; bentrok: { kunci: string; nilai: T; versi: number }[]; ditolak?: { kunci: string; alasan: string }[] }
export type StatusSimpan = 'tersimpan' | 'menunggu' | 'menyimpan' | 'gagal' | 'tetap';
export interface OpsiPenyimpan<T> {
  kosong: T; sama: (a: T, b: T) => boolean;
  /** `sumber` is passed through unchanged: 'ketik' or 'impor'. */
  kirim: (sel: Kiriman<T>[], sumber: string) => Promise<Jawaban<T>>;
  /** True when sending the same again cannot help (the server refused it); false for a lost connection. */
  percuma: (e: unknown) => boolean;
  /** True when everything these cells belong to is gone, so none of them can ever be saved. */
  hilang?: (e: unknown) => boolean;
  /** Joins two edits of the same record that touch different parts; null when they really conflict. */
  gabung?: (dasar: T, milikku: T, mereka: T) => T | null;
  /** Keep our side of a conflict until it is settled, also when the record is edited again meanwhile. */
  tahanMilikku?: boolean;
  maks?: number; jeda?: (percobaan: number) => number;
}
/** A typed value with the version (and value) it was typed over. Only that version may be replaced by it. */
interface Lokal<T> { nilai: T; sumber: string; versi: number; dasar: T }
/** `sejak`: the version before our own saves in a row; no one else changed the cell between it and `versi`. */
interface Tersimpan<T> extends Rekam<T> { sejak?: number }

/** `gabung` for records: per field ours when only we changed it, theirs when only they did. */
export function gabungBidang<T extends object>(dasar: T, milikku: T, mereka: T, sama: (a: unknown, b: unknown) => boolean): T | null {
  const hasil = { ...mereka };
  for (const k of Object.keys(mereka) as (keyof T)[]) {
    if (sama(milikku[k], dasar[k]) || sama(milikku[k], mereka[k])) continue;
    if (!sama(mereka[k], dasar[k])) return null;
    hasil[k] = milikku[k];
  }
  return hasil;
}

export class Penyimpan<T> {
  private server = new Map<string, Tersimpan<T>>();
  private lokal = new Map<string, Lokal<T>>();
  private milikku = new Map<string, T>();
  private buang = new Map<string, { nilai: T; alasan: string }>();
  private pendengar = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private berjalan: Promise<void> | null = null;
  private percobaan = 0;
  private revisi = 0;
  status: StatusSimpan = 'tersimpan';
  galat: unknown = null;
  /** Typed text that is not a valid value, by a key of the caller's choice. Never sent, and never "saved" either. */
  salah: ReadonlyMap<string, string> = new Map();

  constructor(private readonly opsi: OpsiPenyimpan<T>) {}

  // ---------- Reading ----------
  baca = (kunci: string): T => (this.lokal.get(kunci) ?? this.server.get(kunci))?.nilai ?? this.opsi.kosong;
  /** Conflicts that wait for a choice: our value next to the one that is stored now. */
  bentrok = (): { kunci: string; milikku: T; mereka: T }[] => [...this.milikku].map(([kunci, m]) => ({ kunci, milikku: m, mereka: this.server.get(kunci)?.nilai ?? this.opsi.kosong }));
  /** Values that could not be saved because their place is gone, until the user has seen them. */
  ditolak = (): { kunci: string; nilai: T; alasan: string }[] => [...this.buang].map(([kunci, b]) => ({ kunci, ...b }));
  mengerti() { this.buang.clear(); this.kabari(); }
  /** The version an edit that starts now is typed over; hand it back to `ubah` when the edit ends later. */
  dasar = (kunci: string): number => (this.lokal.get(kunci) ?? this.server.get(kunci))?.versi ?? 0;
  bersih = () => this.lokal.size === 0 && !this.berjalan;
  /** Everything typed that the server does not have: unsent, in conflict, or not valid. */
  belum = () => new Set([...this.lokal.keys(), ...this.milikku.keys()]).size + this.salah.size;
  tuntas = () => this.bersih() && !this.belum() && !this.buang.size;
  langganan = (f: () => void) => { this.pendengar.add(f); return () => { this.pendengar.delete(f); }; };
  versiTampil = () => this.revisi;
  private kabari() { this.revisi++; for (const f of this.pendengar) f(); }

  /** Fresh data from the server. What is typed and not saved yet stays on top of it. */
  muat(rekam: Iterable<[string, Rekam<T>]>) {
    const baru = new Map<string, Tersimpan<T>>(rekam);
    // An answer that left the server before our own last save is older than what we know already.
    for (const [k, ada] of this.server) if (ada.versi >= (baru.get(k)?.versi ?? 0)) baru.set(k, ada);
    this.server = baru;
    for (const [k, l] of this.lokal) if (this.opsi.sama(l.nilai, this.server.get(k)?.nilai ?? this.opsi.kosong)) this.lokal.delete(k);
    this.selesai();
    this.kabari();
  }

  // ---------- Writing ----------
  /** `versi` (from `dasar`) belongs to an edit that began earlier: what others changed since then becomes a conflict. */
  ubah(sel: Iterable<readonly [kunci: string, nilai: T, versi?: number]>, { tunda = 600, sumber = 'ketik' }: { tunda?: number; sumber?: string } = {}) {
    for (const [k, nilai, versi] of sel) {
      const s = this.server.get(k), ada = this.lokal.get(k);
      // While a batch is on its way the stored value is about to change, so the edit is kept even if it looks like no change.
      if (!this.berjalan && this.opsi.sama(nilai, s?.nilai ?? this.opsi.kosong)) this.lokal.delete(k);
      else this.lokal.set(k, { nilai, sumber, dasar: ada?.dasar ?? s?.nilai ?? this.opsi.kosong,
        versi: versi === undefined ? ada?.versi ?? s?.versi ?? 0 : s && versi >= (s.sejak ?? s.versi) ? s.versi : versi });
      if (!this.opsi.tahanMilikku) this.milikku.delete(k);
      this.buang.delete(k);
    }
    if (this.lokal.size && this.status !== 'menyimpan') this.status = 'menunggu';
    this.selesai();
    this.jadwalkan(tunda);
    this.kabari();
  }
  aturSalah(salah: ReadonlyMap<string, string>) { this.salah = salah; this.kabari(); }
  /** Settles a conflict: ours is sent again on top of theirs, or dropped. */
  putuskan(kunci: string, pakaiMilikku: boolean) {
    const m = this.milikku.get(kunci);
    this.milikku.delete(kunci);
    if (m !== undefined && pakaiMilikku) this.ubah([[kunci, m]], { tunda: 0 });
    else this.kabari();
  }
  jadwalkan(tunda: number) {
    clearTimeout(this.timer);
    if (this.lokal.size) this.timer = setTimeout(() => { void this.siram(); }, tunda);
  }

  /** Drops everything: another person uses this tab now. */
  berhenti() { clearTimeout(this.timer); this.lokal.clear(); this.milikku.clear(); this.buang.clear(); this.salah = new Map(); }

  /** Sends everything that waits, and resolves when there is nothing left to send or it failed. */
  siram = async (): Promise<void> => {
    clearTimeout(this.timer);
    if (this.berjalan) await this.berjalan;
    if (!this.lokal.size) return;
    this.berjalan ??= this.kirimSemua().finally(() => { this.berjalan = null; this.selesai(); this.kabari(); });
    await this.berjalan;
  };
  private async kirimSemua() {
    this.status = 'menyimpan'; this.galat = null; this.kabari();
    while (this.lokal.size) {
      const sumber = [...this.lokal.values()][0]!.sumber;
      const paket = [...this.lokal].filter(([, l]) => l.sumber === sumber).slice(0, this.opsi.maks ?? 1000);
      try {
        const j = await this.opsi.kirim(paket.map(([kunci, l]) => ({ kunci, nilai: l.nilai, versi: l.versi })), sumber);
        const dikirim = new Map(paket);
        for (const { kunci, versi } of j.tersimpan) {
          const asal = dikirim.get(kunci), kini = this.lokal.get(kunci), lama = this.server.get(kunci);
          if (!asal) continue;
          if (!lama || lama.versi <= versi) this.server.set(kunci, { nilai: asal.nilai, versi, ...versi === asal.versi + 1 && { sejak: lama?.versi === asal.versi ? lama.sejak ?? asal.versi : asal.versi } });
          if (kini === asal) this.lokal.delete(kunci);
          // Typed again while it was on its way: that newer value still has to go, on top of this one.
          else if (kini) this.lokal.set(kunci, { ...kini, versi, dasar: asal.nilai });
        }
        for (const { kunci, versi, nilai } of j.bentrok) {
          const kini = this.lokal.get(kunci);
          if ((this.server.get(kunci)?.versi ?? 0) <= versi) this.server.set(kunci, { nilai, versi });
          // `kini` may be newer than what was sent. It was typed without seeing theirs, so it is part of the conflict.
          if (!kini) continue;
          const gabung = this.opsi.sama(kini.nilai, nilai) ? nilai : this.opsi.gabung?.(kini.dasar, kini.nilai, nilai) ?? null;
          if (gabung !== null && !this.opsi.sama(gabung, nilai)) { this.lokal.set(kunci, { ...kini, nilai: gabung, versi, dasar: nilai }); continue; }
          this.lokal.delete(kunci);
          if (gabung === null) this.milikku.set(kunci, kini.nilai);
        }
        for (const { kunci, alasan } of j.ditolak ?? []) this.tolak(kunci, alasan);
        // Never the same batch again and again when an answer leaves a cell out.
        if (paket.every(([kunci, l]) => this.lokal.get(kunci) === l)) throw new Error('INCOMPLETE_ANSWER');
        this.percobaan = 0;
        this.kabari();
      } catch (e) {
        if (this.opsi.hilang?.(e)) { for (const k of [...this.lokal.keys()]) this.tolak(k, 'hilang'); return; }
        this.galat = e;
        this.status = this.opsi.percuma(e) ? 'tetap' : 'gagal';
        if (this.status === 'gagal') this.jadwalkan((this.opsi.jeda ?? (n => Math.min(30_000, 2000 * 2 ** n)))(this.percobaan++));
        return;
      }
    }
  }
  private tolak(kunci: string, alasan: string) {
    const l = this.lokal.get(kunci);
    this.lokal.delete(kunci);
    if (l) this.buang.set(kunci, { nilai: l.nilai, alasan });
  }
  private selesai() { if (!this.lokal.size && !this.berjalan) { this.status = 'tersimpan'; this.galat = null; this.percobaan = 0; } }
}

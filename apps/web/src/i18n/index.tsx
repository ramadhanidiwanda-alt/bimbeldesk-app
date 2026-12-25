// Internationalisation: typed dictionaries, no string keys.
//
//   const t = useT();          // inside components; re-renders when the language changes
//   t.murid.judul              // plain string
//   t.uang.lewatHari(3)        // functions for interpolation and plurals
//   kamusAktif().galat[kode]   // outside React (api.ts, formatters)
//
// The English dictionary (./en) defines the shape; every other language must satisfy `Kamus`,
// so TypeScript fails the build when a translation is missing or has the wrong parameters.
//
// Two audiences, two preferences:
//   - the app (owner, admin, tutor): default English, stored per user on the server and in localStorage;
//   - parent-facing pages (portal): default from the institution's `bahasaWali` (Indonesian unless changed),
//     a parent may switch on their own device.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { en, type Kamus } from './en';
import { id } from './id';

export type Bahasa = 'en' | 'id';
export type { Kamus };
export const BAHASA: { kode: Bahasa; nama: string }[] = [{ kode: 'en', nama: 'English' }, { kode: 'id', nama: 'Bahasa Indonesia' }];
const KAMUS: Record<Bahasa, Kamus> = { en, id };
export const bahasaSah = (b: unknown): b is Bahasa => b === 'en' || b === 'id';

const KUNCI_APLIKASI = 'bimbeldesk:bahasa';
const KUNCI_WALI = 'bimbeldesk:bahasa-wali';
// Set only when the user picks a language while no server account is attached (before sign-in); cleared once it is sent to the server.
const KUNCI_PILIHAN = 'bimbeldesk:bahasa-pilihan';
const baca = (kunci: string): Bahasa | null => { try { const v = localStorage.getItem(kunci); return bahasaSah(v) ? v : null; } catch { return null; } };
const simpan = (kunci: string, b: Bahasa) => { try { localStorage.setItem(kunci, b); } catch { /* storage blocked */ } };

// The active language lives in a module variable so plain functions (formatters, error messages) can read it.
let aktif: Bahasa = baca(KUNCI_APLIKASI) ?? 'en';
export const bahasaAktif = () => aktif;
export const kamusAktif = (): Kamus => KAMUS[aktif];
/** The dictionary of a given language, for content in someone else's language (e.g. a parent-facing picture made on a staff page). */
export const kamusUntuk = (b: Bahasa): Kamus => KAMUS[b];
const terapkan = (b: Bahasa) => { aktif = b; if (typeof document !== 'undefined') document.documentElement.lang = b; };
terapkan(aktif);

type NilaiCtx = { bahasa: Bahasa; ubah: (b: Bahasa) => void; selaraskan: (b: unknown) => void };
const Ctx = createContext<NilaiCtx | null>(null);

/**
 * Provides the language to a subtree. `wali` switches to the parent-facing preference (separate storage key,
 * default from `bawaan`). `onUbah` persists a choice the user makes (e.g. on the server).
 */
export function BahasaProvider({ children, wali, bawaan, onUbah }: { children: ReactNode; wali?: boolean; bawaan?: Bahasa; onUbah?: (b: Bahasa) => void }) {
  const kunci = wali ? KUNCI_WALI : KUNCI_APLIKASI;
  const [bahasa, setBahasa] = useState<Bahasa>(() => { const b = baca(kunci) ?? bawaan ?? (wali ? 'id' : aktif); terapkan(b); return b; });
  const pasang = useCallback((b: Bahasa) => { terapkan(b); simpan(kunci, b); setBahasa(b); }, [kunci]);
  // A choice made by the user: apply, remember, and report (server persistence).
  const ubah = useCallback((b: Bahasa) => { pasang(b); if (!wali && !onUbah) simpan(KUNCI_PILIHAN, b); onUbah?.(b); }, [pasang, onUbah, wali]);
  // A preference coming from the server (after sign-in) or from the institution: apply without reporting back.
  const selaraskan = useCallback((b: unknown) => { if (bahasaSah(b)) pasang(b); }, [pasang]);
  const nilai = useMemo(() => ({ bahasa, ubah, selaraskan }), [bahasa, ubah, selaraskan]);
  if (aktif !== bahasa) terapkan(bahasa);
  return <Ctx.Provider value={nilai}>{children}</Ctx.Provider>;
}

/** Current dictionary. */
export function useT(): Kamus { const c = useContext(Ctx); return KAMUS[c?.bahasa ?? aktif]; }
/** Current language, a setter for user choices, and `selaraskan` for server/institution defaults. */
export function useBahasa(): NilaiCtx { const c = useContext(Ctx); return c ?? { bahasa: aktif, ubah: terapkan, selaraskan: b => { if (bahasaSah(b)) terapkan(b); } }; }
/** Did the user explicitly choose a language on this device (app: before signing in, not yet sent to the server)? */
export const adaPilihanBahasa = (wali?: boolean) => baca(wali ? KUNCI_WALI : KUNCI_PILIHAN) !== null;
export const hapusPilihanBahasa = () => { try { localStorage.removeItem(KUNCI_PILIHAN); } catch { /* storage blocked */ } };

import { useEffect, useState } from 'react';
import { get, post } from '../../api';
import { Galat, Tombol, useAksi } from '../../ui';
import { useT } from '../../i18n';
import type { GerbangTurnstile } from '@/components/pola/Turnstile';

/* Google's mark has to stay Google's: the brand guidelines allow no recolouring. */
export function TandaGoogle() {
  return <svg viewBox="0 0 18 18" aria-hidden="true" className="size-[18px]">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
    <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
  </svg>;
}

/** Public sign-up settings: the gate, whether Google is configured, and the Turnstile site key (null = off). */
export type Pendaftaran = { status: 'terbuka' | 'undangan' | 'tutup'; google: boolean; turnstile: string | null };

/** GET /api/auth/pendaftaran. Null while loading. */
export function usePendaftaran() {
  const [d, setD] = useState<Pendaftaran | null>(null);
  useEffect(() => { get<Pendaftaran>('/api/auth/pendaftaran').then(setD, () => setD({ status: 'terbuka', google: false, turnstile: null })); }, []);
  return d;
}

/**
 * "Continue with Google". The browser leaves for Google and comes back to /api/auth/callback/google,
 * which lands on `callbackURL` (signed in), `newUserCallbackURL` (new account, institution still to
 * make) or this page with ?error=… (read by `useGalatGoogle`).
 */
export function TombolGoogle({ daftar, gerbang }: { daftar?: boolean; gerbang?: GerbangTurnstile }) {
  const t = useT().auth.google;
  const aksi = useAksi();
  const pergi = async () => {
    const ok = await aksi.jalankan(async () => {
      const asal = daftar ? '/daftar' : '/masuk';
      const r = await post<{ url: string }>('/api/auth/sign-in/social', {
        provider: 'google', callbackURL: '/tugas', errorCallbackURL: asal,
        ...(daftar ? { requestSignUp: true, newUserCallbackURL: '/daftar/lengkapi' } : {}),
      }, gerbang?.header());
      location.assign(r.url);
      return true;
    });
    if (!ok) gerbang?.reset();
  };
  return <div className="grid gap-2">
    {gerbang?.elemen}
    <Tombol besar penuh sibuk={aksi.sibuk} disabled={gerbang ? !gerbang.siap : false} onClick={() => void pergi()}><TandaGoogle />{daftar ? t.daftar : t.masuk}</Tombol>
    <Galat teks={aksi.galat} />
  </div>;
}

/** The ?error=… Better Auth puts on the URL after a failed Google round trip, as a sentence. */
export function useGalatGoogle(): string | null {
  const t = useT().auth.google.galat;
  const [kode] = useState(() => new URLSearchParams(location.search).get('error'));
  useEffect(() => { if (kode) history.replaceState(null, '', location.pathname); }, [kode]);
  if (!kode) return null;
  return (t as Record<string, string>)[kode] ?? t.lainnya;
}

/** Link Google to the signed-in account (Settings): back on the same page afterwards. */
export async function hubungkanGoogle() {
  const kembali = location.pathname;
  const r = await post<{ url: string }>('/api/auth/link-social', { provider: 'google', callbackURL: `${kembali}?google=tertaut`, errorCallbackURL: kembali });
  location.assign(r.url);
}

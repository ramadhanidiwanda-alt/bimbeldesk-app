// Cloudflare Turnstile for the public actions that create something or send a message
// (sign-up, demo, forgot password, Google sign-up). The API checks the token; this only fetches one.
//
//   const gerbang = useTurnstile(pendaftaran ? pendaftaran.turnstile : undefined, 'demo');
//   {gerbang.elemen}                                     // renders nothing when Turnstile is off
//   <Tombol disabled={!gerbang.siap} onClick={async () => { if (!(await aksi.jalankan(() => post(url, body, gerbang.header())))) gerbang.reset(); }} />
//
// siteKey: undefined while /api/auth/pendaftaran is loading (not ready yet), null when off, else the key.
// The script loads only when a widget is actually mounted. Tokens are single-use, so call reset()
// after a failed submit to get a fresh one.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Galat } from '../../ui';
import { useBahasa, useT } from '../../i18n';

type TurnstileApi = {
  render: (el: HTMLElement, opsi: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: TurnstileApi } }

const SKRIP = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
export const TURNSTILE_HEADER = 'x-turnstile-token';
let memuat: Promise<TurnstileApi> | null = null;

function muatTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  memuat ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SKRIP;
    s.async = true;
    // Any failure forgets this attempt, so the next page tries again instead of inheriting it.
    const gagal = () => { memuat = null; s.remove(); reject(new Error('TURNSTILE_TIDAK_TERSEDIA')); };
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : gagal());
    s.onerror = gagal;
    document.head.appendChild(s);
  });
  return memuat;
}

function Widget({ siteKey, aksi, onToken, onGagal, daftarReset }: {
  siteKey: string; aksi: string; onToken: (t: string | null) => void; onGagal: () => void; daftarReset: (fn: (() => void) | null) => void;
}) {
  const { bahasa } = useBahasa();
  const wadah = useRef<HTMLDivElement>(null);
  const token = useRef(onToken); token.current = onToken;
  const gagal = useRef(onGagal); gagal.current = onGagal;
  const daftar = useRef(daftarReset); daftar.current = daftarReset;
  useEffect(() => {
    let batal = false;
    let id: string | null = null;
    muatTurnstile().then(api => {
      if (batal || !wadah.current) return;
      id = api.render(wadah.current, {
        sitekey: siteKey, action: aksi, language: bahasa, theme: 'auto', size: 'flexible',
        // Invisible unless Cloudflare wants the visitor to tick the box: the page keeps its look.
        appearance: 'interaction-only',
        callback: (t: string) => token.current(t),
        'expired-callback': () => token.current(null),
        'error-callback': () => { token.current(null); gagal.current(); },
      });
      daftar.current(() => { token.current(null); if (id) api.reset(id); });
    }).catch(() => { if (!batal) { token.current(null); gagal.current(); } });
    return () => {
      batal = true;
      token.current(null);
      daftar.current(null);
      if (id && window.turnstile) window.turnstile.remove(id);
    };
  }, [siteKey, aksi, bahasa]);
  return <div ref={wadah} className="empty:hidden" />;
}

export function useTurnstile(siteKey: string | null | undefined, aksi: string) {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [gagal, setGagal] = useState(false);
  const resetRef = useRef<(() => void) | null>(null);
  const onToken = useCallback((x: string | null) => { setToken(x); if (x) setGagal(false); }, []);
  const onGagal = useCallback(() => setGagal(true), []);
  const daftarReset = useCallback((fn: (() => void) | null) => { resetRef.current = fn; }, []);
  return {
    /** True once the action may be sent: Turnstile is off, or a token is waiting. */
    siap: siteKey === null || (siteKey !== undefined && token !== null),
    /** Headers for `post(url, body, headers)`. */
    header: (): Record<string, string> | undefined => (siteKey && token ? { [TURNSTILE_HEADER]: token } : undefined),
    reset: () => { setToken(null); resetRef.current?.(); },
    elemen: siteKey ? <div className="grid gap-2">
      <Widget siteKey={siteKey} aksi={aksi} onToken={onToken} onGagal={onGagal} daftarReset={daftarReset} />
      <Galat teks={gagal ? t.auth.turnstile.gagalMuat : null} />
    </div> : null,
  };
}

export type GerbangTurnstile = ReturnType<typeof useTurnstile>;

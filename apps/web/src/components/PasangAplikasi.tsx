// "Install app" entry for the account menu, with its dialog.
//   const pasang = usePasangAplikasi();
//   {pasang.item} inside the menu, {pasang.dialog} outside it (the menu unmounts when it closes)
// Shown only when the app can be installed and is not already running as an installed app:
// Chromium browsers offer the native prompt (beforeinstallprompt); iPhone and iPad Safari get
// the steps (Share, Add to Home Screen). "Don't show again" hides it on this device.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Download, Share, SquarePlus } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { Tombol } from '@/ui';
import { useT } from '@/i18n';

interface PromptPasang extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>; }

const KUNCI_SEMBUNYI = 'bimbeldesk.pasang.sembunyi';

// The event can fire before React renders, so it is caught as soon as this module loads.
let promptTertunda: PromptPasang | null = null;
const pendengar = new Set<() => void>();
const beritahu = () => pendengar.forEach(f => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptTertunda = e as PromptPasang; beritahu(); });
  window.addEventListener('appinstalled', () => { promptTertunda = null; beritahu(); });
}
const langgan = (f: () => void) => { pendengar.add(f); return () => { pendengar.delete(f); }; };
const usePrompt = () => useSyncExternalStore(langgan, () => promptTertunda, () => null);

const sudahTerpasang = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPhone and iPad Safari (iPadOS reports itself as a Mac with touch). Other iOS browsers cannot add to the home screen the same way. */
const iosSafari = () => {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
};
const tersembunyi = () => { try { return localStorage.getItem(KUNCI_SEMBUNYI) === '1'; } catch { return false; } };

export function usePasangAplikasi(): { item: ReactNode; dialog: ReactNode } {
  const t = useT().shell.pasang;
  const prompt = usePrompt();
  const [buka, setBuka] = useState(false);
  const [sembunyi, setSembunyi] = useState(tersembunyi);
  const [ios] = useState(iosSafari);
  const [terpasang, setTerpasang] = useState(sudahTerpasang);
  useEffect(() => {
    const m = window.matchMedia('(display-mode: standalone)');
    const ubah = () => setTerpasang(sudahTerpasang());
    m.addEventListener('change', ubah);
    return () => m.removeEventListener('change', ubah);
  }, []);

  if (terpasang || sembunyi || (!prompt && !ios)) return { item: null, dialog: null };

  const pasang = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    promptTertunda = null; beritahu(); // a prompt can be used only once
    if (outcome === 'accepted') setBuka(false);
  };
  const jangan = () => {
    try { localStorage.setItem(KUNCI_SEMBUNYI, '1'); } catch { /* private mode: hide for this session only */ }
    setSembunyi(true); setBuka(false);
  };

  return {
    item: <DropdownMenuItem onSelect={() => setBuka(true)}><Download />{t.menu}</DropdownMenuItem>,
    dialog: <DialogResponsif buka={buka} setBuka={setBuka} judul={t.judul} ket={t.ket} lebar="sm"
      kaki={<>
        <Tombol varian="hantu" onClick={jangan}>{t.jangan}</Tombol>
        {prompt ? <Tombol varian="utama" onClick={() => void pasang()}><Download />{t.pasang}</Tombol> : <Tombol varian="utama" onClick={() => setBuka(false)}>{t.mengerti}</Tombol>}
      </>}>
      {!prompt && <ol className="grid gap-3 text-sm">
        <li className="flex items-start gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-secondary-foreground"><Share className="size-4" /></span><span className="pt-1.5">{t.iosLangkah1}</span></li>
        <li className="flex items-start gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-secondary-foreground"><SquarePlus className="size-4" /></span><span className="pt-1.5">{t.iosLangkah2}</span></li>
      </ol>}
    </DialogResponsif>,
  };
}

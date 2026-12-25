import { useState } from 'react';
import { InisialAvatar } from '../../ui';
import { cn } from '@/lib/utils';

/** The logo for signed-in staff; the version in the URL lets the browser keep it (a new logo has a new URL). */
export const urlLogoStaf = (versi?: string | null) => (versi ? `/api/logo?v=${encodeURIComponent(versi)}` : null);
/** The logo on parent pages, loaded through the guardian's link. */
export const urlLogoWali = (token: string, versi?: string | null) => (versi ? `/api/publik/wali/${encodeURIComponent(token)}/logo?v=${encodeURIComponent(versi)}` : null);

const UKURAN = { sm: 'size-8', md: 'size-10', lg: 'size-14', xl: 'size-20' } as const;

/**
 * The institution's own logo (a Pro extra) or, without one, its initials. Decorative: the
 * institution's name is always written next to it, so the image has an empty alt.
 */
export function LogoLembaga({ nama, src, ukuran = 'md', className }: { nama: string; src: string | null | undefined; ukuran?: keyof typeof UKURAN; className?: string }) {
  const [rusak, setRusak] = useState<string | null>(null);
  if (!src || rusak === src) return <InisialAvatar nama={nama} ukuran={ukuran === 'xl' ? 'lg' : ukuran} className={className} />;
  return <img src={src} alt="" onError={() => setRusak(src)} className={cn('shrink-0 rounded-lg bg-card object-contain', UKURAN[ukuran], className)} />;
}

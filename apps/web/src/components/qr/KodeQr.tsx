// A QR code as inline SVG (uqr encodes; we draw). Always dark on white whatever the theme:
// many phone scanners cannot read an inverted code, so this is the one place fixed colours are used.
import { useMemo } from 'react';
import { encode } from 'uqr';
import { cn } from '@/lib/utils';

export function KodeQr({ teks, label, className }: { teks: string; label: string; className?: string }) {
  const { ukuran, jalur } = useMemo(() => {
    const qr = encode(teks, { ecc: 'M', border: 4 });
    let d = '';
    qr.data.forEach((baris, y) => baris.forEach((gelap, x) => { if (gelap) d += `M${x} ${y}h1v1h-1z`; }));
    return { ukuran: qr.size, jalur: d };
  }, [teks]);
  return <svg role="img" aria-label={label} viewBox={`0 0 ${ukuran} ${ukuran}`} shapeRendering="crispEdges"
    className={cn('block aspect-square w-full rounded-lg bg-white', className)}>
    <path d={jalur} className="fill-black" />
  </svg>;
}

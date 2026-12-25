// Upgrade prompts: where the API answers a plan limit (BATAS_MURID, BATAS_TIM, PERLU_PRO), say what
// the limit is and how to lift it, instead of a bare error. Nothing is lost at a limit: existing data
// keeps working, only growth stops (owner, 10 December 2026).
import { useContext } from 'react';
import { Gem } from 'lucide-react';
import { Galat, SayaContext, Tombol } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useT } from '@/i18n';

const KODE = new Set(['BATAS_MURID', 'BATAS_TIM', 'PERLU_PRO', 'BATAS_KELAS_NILAI']);
export const kodeNaikPaket = (kode: string | null | undefined) => !!kode && KODE.has(kode);

const angka = (v: unknown, cadangan: number) => typeof v === 'number' && Number.isFinite(v) ? v : cadangan;

/**
 * An error line, or the upgrade prompt when the error is a plan limit. The owner gets a link to the
 * plans; an admin is asked to talk to the owner (only owners can buy). `onKe` replaces the link, for a
 * dialog that must close before going to /harga.
 */
export function GalatPaket({ teks, kode, detail, onKe }: { teks: string | null | undefined; kode?: string | null; detail?: Record<string, unknown>; onKe?: () => void }) {
  const x = useT().langganan;
  const saya = useContext(SayaContext)?.saya;
  if (!teks) return null;
  if (!kodeNaikPaket(kode) || !saya?.berbayar) return <Galat teks={teks} />;
  const batas = angka(detail?.batas, 1);
  const paket = typeof detail?.paket === 'string' ? detail.paket : 'gratis';
  const [judul, ket] = kode === 'BATAS_MURID'
    ? [x.naik.murid.judul, typeof detail?.diminta === 'number' && detail.diminta > 1
      ? `${x.naik.muridImpor(angka(detail.sisa, 0), detail.diminta)} ${x.naik.murid.ket(batas)}` : x.naik.murid.ket(batas)]
    : kode === 'BATAS_TIM' ? [x.naik.tim.judul, x.naik.tim.ket(batas)]
    : kode === 'BATAS_KELAS_NILAI' ? [x.naik.kelasNilai.judul, x.naik.kelasNilai.ket(batas)]
    : [x.naik.cabang.judul, x.naik.cabang.ket(batas, paket)];
  return <Alert role="alert" className="border-primary/30 bg-secondary/60">
    <Gem />
    <AlertTitle>{judul}</AlertTitle>
    <AlertDescription className="grid gap-3">
      <p>{ket}</p>
      {saya.peran === 'owner' && !saya.demo
        ? <Tombol varian="utama" kecil className="w-fit" {...onKe ? { onClick: onKe } : { ke: '/harga' }}>{x.naik.lihatPaket}</Tombol>
        : <p className="font-medium text-foreground">{x.naik.mintaPemilik}</p>}
    </AlertDescription>
  </Alert>;
}

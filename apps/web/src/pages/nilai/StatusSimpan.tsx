import { Check, CloudOff, CloudUpload, TriangleAlert } from 'lucide-react';
import { pesanGalat } from '../../api';
import { Tombol } from '../../ui';
import { Spinner } from '@/components/ui/spinner';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { Penyimpan } from './penyimpan';

/** Whether everything is saved, always visible, with a way to try again when it is not. */
export function StatusSimpan({ p, className }: { p: Penyimpan<any>; className?: string }) {
  const x = useT().nilai.kisi;
  // Red text is not a value, so nothing waits to be sent; still it is not saved.
  const salah = p.status === 'tersimpan' && p.salah.size > 0;
  const gagal = p.status === 'gagal' || p.status === 'tetap';
  return <div role="status" data-status={salah ? 'salah' : p.status} className={cn('flex min-h-9 flex-wrap items-center gap-2 text-sm', gagal || salah ? 'font-medium text-destructive' : 'text-muted-foreground', className)}>
    {salah ? <TriangleAlert aria-hidden className="size-4" /> : p.status === 'tersimpan' ? <Check aria-hidden className="size-4 text-success" /> : p.status === 'menyimpan' ? <Spinner /> : gagal ? <CloudOff aria-hidden className="size-4" /> : <CloudUpload aria-hidden className="size-4" />}
    <span>{salah ? x.adaSalah : p.status === 'tersimpan' ? x.tersimpan : p.status === 'menyimpan' ? x.menyimpan : p.status === 'menunggu' ? x.menunggu : p.status === 'gagal' ? x.gagal : `${x.gagalTetap}. ${pesanGalat(p.galat)}`}</span>
    {gagal && <Tombol kecil onClick={() => void p.siram()}>{x.cobaLagi}</Tombol>}
  </div>;
}

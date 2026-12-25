import { useId, useRef, useState } from 'react';
import { ImageUp, RefreshCw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { post } from '../../api';
import { kamusAktif, useT } from '../../i18n';

export const BATAS_BUKTI = 2 * 1024 * 1024;
const JENIS_BUKTI = ['image/jpeg', 'image/png', 'image/webp'];

/** Reads a photo as a data URL. Returns an error (in the active language) if it does not qualify. */
export function bacaFoto(f: File): Promise<{ dataUrl?: string; galat?: string }> {
  const tb = kamusAktif().uang.bukti;
  if (!JENIS_BUKTI.includes(f.type)) return Promise.resolve({ galat: tb.jenis });
  if (f.size > BATAS_BUKTI) return Promise.resolve({ galat: tb.besar });
  return new Promise(res => {
    const r = new FileReader();
    r.onload = () => res({ dataUrl: String(r.result) });
    r.onerror = () => res({ galat: tb.tidakTerbaca });
    r.readAsDataURL(f);
  });
}

export const kirimBukti = (pembayaranId: string, dataUrl: string) => post(`/api/pembayaran/${pembayaranId}/bukti`, { dataUrl });

/** Pick a proof photo with a drag-and-drop box; tells the parent its data URL (or null). */
export function PilihFoto({ onPilih, label }: { onPilih: (dataUrl: string | null) => void; label?: string }) {
  const t = useT().uang.bukti;
  const id = useId();
  const [galat, setGalat] = useState<string | null>(null);
  const [nama, setNama] = useState<string | null>(null);
  const [pratinjau, setPratinjau] = useState<string | null>(null);
  const [tarik, setTarik] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const proses = async (f: File | undefined) => {
    setGalat(null); setNama(null); setPratinjau(null); onPilih(null);
    if (!f) return;
    const h = await bacaFoto(f);
    if (h.galat || !h.dataUrl) { setGalat(h.galat ?? t.tidakTerbaca); if (ref.current) ref.current.value = ''; return; }
    setNama(f.name); setPratinjau(h.dataUrl); onPilih(h.dataUrl);
  };
  const hapus = () => { if (ref.current) ref.current.value = ''; void proses(undefined); };

  return <div className="grid gap-1.5">
    <label htmlFor={id} className="text-sm font-medium">{label ?? t.labelBawaan}</label>
    <input id={id} ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
      aria-describedby={galat ? `${id}-g` : `${id}-p`} aria-invalid={galat ? true : undefined}
      onChange={e => void proses(e.target.files?.[0])} />
    {pratinjau
      ? <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
        <img src={pratinjau} alt={t.pratinjau} className="size-16 shrink-0 rounded-lg border object-cover" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate text-sm font-medium">{nama}</span>
          <span id={`${id}-p`} className="text-xs text-muted-foreground">{t.siap}</span>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()}><RefreshCw data-icon="inline-start" />{t.ganti}</Button>
          <Button type="button" variant="ghost" size="sm" aria-label={t.hapus} className="text-destructive hover:text-destructive" onClick={hapus}><Trash2 /></Button>
        </div>
      </div>
      : <label htmlFor={id}
        onDragOver={e => { e.preventDefault(); setTarik(true); }} onDragLeave={() => setTarik(false)}
        onDrop={e => { e.preventDefault(); setTarik(false); void proses(e.dataTransfer.files?.[0]); }}
        className={cn('flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed bg-muted/30 px-4 py-5 text-center transition-colors hover:border-primary/50 hover:bg-accent/40 has-[:focus-visible]:ring-3',
          tarik && 'border-primary bg-accent/60', galat && 'border-destructive/60 bg-danger-soft')}>
        <span className="grid size-10 place-items-center rounded-full bg-secondary text-primary"><ImageUp className="size-5" /></span>
        <span className="text-sm font-semibold text-primary">{t.pilih}</span>
        <span id={`${id}-p`} className="text-xs text-muted-foreground">{t.petunjuk}</span>
      </label>}
    {galat && <p id={`${id}-g`} role="alert" className="text-sm text-destructive">{galat}</p>}
  </div>;
}

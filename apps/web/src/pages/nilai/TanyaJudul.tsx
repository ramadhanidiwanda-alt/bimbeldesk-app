/* "Is the first row a heading?", asked before a paste writes anything, with what the first two students get in each case. */
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useT } from '@/i18n';
import { Tombol } from '../../ui';
import type { HasilTempel, SelTempel } from './tempel';

export function TanyaJudul({ tanya, baris, siswa, kolom, jawab, batal }: {
  tanya: NonNullable<HasilTempel['tanya']>; /** row of the first student who gets something */ baris: number; siswa: { id: string; nama: string }[]; /** column names, by index */ kolom: string[];
  jawab: (judul: boolean) => void; batal: () => void;
}) {
  const t = useT();
  const x = t.nilai.tanyaJudul;
  const isi = (sel: SelTempel[], b: number) => {
    const milik = sel.filter(s => s.baris === b), teks = milik.slice(0, 4).map(s => `${kolom[s.kolom]!}: ${s.teks || x.kosong}`).join(', ');
    return milik.length ? `${teks}${milik.length > 4 ? ` (+${milik.length - 4})` : ''}` : x.tidakDiisi;
  };
  return <AlertDialog open onOpenChange={b => { if (!b) batal(); }}><AlertDialogContent className="sm:max-w-lg">
    <AlertDialogHeader><AlertDialogTitle>{x.judul}</AlertDialogTitle>
      <AlertDialogDescription className="text-base break-words text-foreground/80">{x.ket(tanya.teks || x.kosong)}</AlertDialogDescription></AlertDialogHeader>
    <div className="grid gap-3 text-sm sm:grid-cols-2">{([[true, tanya.judul.sel], [false, tanya.bukan.sel]] as const).map(([judul, sel]) => <section key={String(judul)} aria-label={judul ? x.ya : x.bukan} className="grid content-between gap-3 rounded-lg border p-3">
      <dl className="grid gap-2">{siswa.slice(baris, baris + 2).map((s, i) => <div key={s.id} className="min-w-0"><dt className="font-medium break-words">{s.nama}</dt><dd className="break-words text-muted-foreground">{isi(sel, baris + i)}</dd></div>)}</dl>
      <Tombol varian="utama" onClick={() => jawab(judul)}>{judul ? x.ya : x.bukan}</Tombol>
    </section>)}</div>
    <AlertDialogFooter><AlertDialogCancel>{t.umum.batal}</AlertDialogCancel></AlertDialogFooter>
  </AlertDialogContent></AlertDialog>;
}

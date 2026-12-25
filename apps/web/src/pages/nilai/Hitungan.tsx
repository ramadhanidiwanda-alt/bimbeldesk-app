/* "How was this calculated": every step of one final grade, with the numbers the teacher typed. */
import { Badge } from '@/components/ui/badge';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { NADA, Tombol } from '../../ui';
import { angka } from './bersama';
import type { AturanRemedial, HasilNilai } from './hitung';

export function DialogHitungan({ nama, kkm, aturan, hasil, tutup }: { nama: string; kkm: number; aturan: AturanRemedial; hasil: HasilNilai; tutup: () => void }) {
  const t = useT();
  const x = t.nilai.hitung;
  const adaRemedial = hasil.komponen.some(k => k.butir.some(b => b.remedial !== null));
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} lebar="lg" judul={x.judul(nama)} ket={`${x.cara}${adaRemedial ? ` ${aturan === 'penuh' ? x.remedialPenuh : x.remedialKkm}` : ''}`} kaki={<Tombol onClick={tutup}>{t.umum.tutup}</Tombol>}>
    {hasil.alasan && <p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm text-warning">{hasil.alasan === 'bobot' ? x.bobotSalah(angka(hasil.totalBobot)) : x.kosong(hasil.kosong)}</p>}
    <table className="w-full text-sm">
      <thead><tr className="border-b text-left text-muted-foreground">
        <th className="py-2 pr-2 font-medium">{x.komponen}</th><th className="py-2 px-2 text-right font-medium">{x.rata}</th><th className="py-2 px-2 text-right font-medium">{x.bobot}</th><th className="py-2 pl-2 text-right font-medium">{x.poin}</th>
      </tr></thead>
      <tbody>{hasil.komponen.map(k => <tr key={k.id} className={cn('border-b align-top', !k.dihitung && 'text-muted-foreground')}>
        <th scope="row" className="py-2 pr-2 text-left font-medium">{k.nama}
          <ul className="mt-0.5 grid gap-0.5 text-xs font-normal text-muted-foreground">
            {k.butir.map(b => <li key={b.id} className="tabular">{b.nama}: {b.nilai === null ? <span className="text-warning">{x.selKosong}</span>
              : b.remedial !== null ? x.remedial(angka(b.nilai), angka(b.remedial), angka(b.dipakai!)) : b.maks !== 100 ? `${x.dariMaks(angka(b.nilai), angka(b.maks))} = ${angka(b.dipakai!)}` : angka(b.nilai)}</li>)}
          </ul>
        </th>
        <td className="px-2 py-2 text-right tabular">{k.rata === null || k.terisi < k.jumlah ? '-' : angka(k.rata)}</td>
        <td className="px-2 py-2 text-right tabular">{k.dihitung ? `${angka(k.bobot)}%` : <span className="text-xs">{x.tidakDihitung}</span>}</td>
        <td className="py-2 pl-2 text-right tabular">{k.poin === null ? '-' : angka(k.poin)}</td>
      </tr>)}</tbody>
      <tfoot><tr className="font-semibold"><td className="py-2 pr-2">{x.jumlah}</td><td /><td className="px-2 py-2 text-right tabular">{angka(hasil.totalBobot)}%</td><td className="py-2 pl-2 text-right tabular">{hasil.mentah === null ? '-' : angka(hasil.mentah)}</td></tr></tfoot>
    </table>
    {hasil.akhir !== null && <div className="flex flex-wrap items-center gap-2">
      <span className="text-lg font-semibold tabular">{x.dibulatkan(angka(hasil.akhir))}</span>
      <Badge variant="outline" className={NADA.info}>{x.predikat(hasil.predikat!)}</Badge>
      <Badge variant="outline" className={NADA[hasil.tuntas ? 'ok' : 'bad']}>{hasil.tuntas ? x.tuntas(angka(kkm)) : x.belumTuntas(angka(kkm))}</Badge>
    </div>}
  </DialogResponsif>;
}

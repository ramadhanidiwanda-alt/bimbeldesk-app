/* Values that could not be saved because their assessment, student or subject was removed meanwhile, with what was typed. */
import { useT } from '@/i18n';
import { Tombol } from '../../ui';
import { angka, useAntrean, type IsiCatatan, type Kelas } from './bersama';
import type { SelNilai } from './hitung';
import { BedaCatatan } from './BedaCatatan';

export function TidakTersimpan({ k }: { k: Kelas }) {
  const x = useT().nilai;
  const { terbuang, mengerti } = useAntrean(k);
  if (!terbuang.length) return null;
  const teks = (s: SelNilai) => (s.nilai === null ? x.kisi.nilaiKosong : `${angka(s.nilai)}${s.remedial !== null ? ` / ${angka(s.remedial)}` : ''}`);
  return <section role="alert" className="grid gap-3 rounded-xl border border-destructive/30 bg-danger-soft p-4 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-semibold">{x.terbuang.judul(terbuang.length)}</h2><p>{x.terbuang.ket}</p></div>
      <Tombol kecil onClick={mengerti}>{x.terbuang.mengerti}</Tombol>
    </div>
    <ul className="grid max-h-56 gap-2 overflow-y-auto" tabIndex={0} aria-label={x.terbuang.judul(terbuang.length)}>{terbuang.map(d => <li key={`${d.rak}${d.kunci}`}>
      <span className="font-medium">{d.nama.join(', ')}</span>: {d.mapelId === null ? <BedaCatatan isi={d.nilai as IsiCatatan} /> : <span className="tabular">{teks(d.nilai as SelNilai)}</span>}. {x.terbuang.alasan[d.alasan] ?? ''}
    </li>)}</ul>
  </section>;
}

import { useT } from '@/i18n';
import { CATATAN_KOSONG, samaBidang, type IsiCatatan } from './bersama';

/** Conduct in words; with `lain` only the fields where the two differ. */
export function BedaCatatan({ isi, lain = CATATAN_KOSONG }: { isi: IsiCatatan; lain?: IsiCatatan }) {
  const x = useT().nilai.sikap;
  const label: Record<keyof IsiCatatan, string> = { sikapPredikat: x.predikat, sikapDeskripsi: x.deskripsi, sakit: x.sakit, izin: x.izin, alpa: x.alpa, ekskul: x.ekskul, catatan: x.catatan };
  const teks = (v: IsiCatatan[keyof IsiCatatan]) => (v === null || v === '' || (Array.isArray(v) && !v.length) ? '-' : Array.isArray(v) ? v.map(e => [e.nama, e.keterangan].filter(Boolean).join(': ')).join('; ') : String(v));
  return <span className="whitespace-pre-line">{(Object.keys(label) as (keyof IsiCatatan)[]).filter(b => !samaBidang(isi[b], lain[b])).map(b => `${label[b]}: ${teks(isi[b])}`).join('\n')}</span>;
}

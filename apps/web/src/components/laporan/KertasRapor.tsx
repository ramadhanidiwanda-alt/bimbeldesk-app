/*
 * The school report card on paper: what a published snapshot (IsiRapor, packages/modules/src/rapor.ts)
 * looks like, one A4 page per student. The same component is the preview on screen, so what the
 * teacher checks is what comes out of the printer. Its language is the snapshot's, not the reader's.
 */
import type { ReactNode } from 'react';
import { LogoLembaga } from '@/components/pola/LogoLembaga';
import { kamusDokumen, tglDokumen } from '@/i18n/dokumen';
import { cn } from '@/lib/utils';
import { angka, type IsiRapor } from '@/pages/nilai/bersama';

/** Rendered once on a page that prints report cards. */
export const AturanCetakRapor = () => <style>{'@media print { @page { size: A4 portrait; margin: 12mm 14mm; } }'}</style>;

const sel = 'border border-black/50 px-2 py-1.5 align-top print:group-data-[padat=true]/rapor:px-1.5 print:group-data-[padat=true]/rapor:py-[3px]';
/** From this many subjects the paper is set tighter, so a normal school report still fits one page. */
const PADAT = 8;
function Blok({ judul, children }: { judul: string; children: ReactNode }) {
  return <section className="mt-4 break-inside-avoid print:group-data-[padat=true]/rapor:mt-2.5"><h3 className="mb-1 font-semibold">{judul}</h3>{children}</section>;
}

export function KertasRapor({ isi, terbit, logo, className }: { isi: IsiRapor; /** null = a draft that is not published */ terbit: { revisi: number; diterbitkanPada: string } | null; logo?: string | null; className?: string }) {
  const td = kamusDokumen(isi.bahasa);
  const x = td.nilai.kertas;
  const n = (v: number) => angka(v, isi.bahasa);
  const tanggal = terbit && tglDokumen(td, terbit.diterbitkanPada);
  const hari = (v: number | null) => (v === null ? '-' : x.hari(v));
  const data: [string, string][] = [[x.nama, isi.siswa.nama], [x.kelas, isi.kelas.nama], [x.nis, [isi.siswa.nis, isi.siswa.nisn].filter(Boolean).join(' / ') || '-'], [x.semester, String(isi.kelas.semester)],
    ...isi.kelas.tingkat ? [[x.tingkat, isi.kelas.tingkat] as [string, string]] : [], [x.tahunAjaran, isi.kelas.tahunAjaran]];
  return <article lang={isi.bahasa} aria-label={`${x.judul}, ${isi.siswa.nama}`} data-rapor data-padat={isi.mapel.length >= PADAT}
    className={cn('group/rapor mx-auto w-full max-w-[210mm] rounded-lg border bg-white p-4 text-[13px] leading-snug text-black shadow-sm sm:p-10 print:max-w-none print:break-after-page print:rounded-none print:border-0 print:p-0 print:text-[12px] print:data-[padat=true]:text-[11px] print:data-[padat=true]:leading-tight print:shadow-none print:last:break-after-auto print:[print-color-adjust:exact]', className)}>
    <header className="flex items-center gap-4 border-b-2 border-black pb-3">
      {logo && <LogoLembaga nama={isi.sekolah} src={logo} ukuran="lg" />}
      <div className="grid min-w-0 flex-1"><p className="text-lg font-semibold break-words">{isi.sekolah}</p>{isi.kota && <p>{isi.kota}</p>}</div>
      <h2 className="text-right text-lg font-semibold">{x.judul}</h2>
    </header>
    <dl className="mt-3 grid gap-x-8 gap-y-1 sm:grid-cols-2 print:grid-cols-2">{data.map(([a, b]) => <div key={a} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2"><dt>{a}</dt><dd className="font-medium break-words">{b}</dd></div>)}</dl>

    <table className="mt-4 w-full border-collapse">
      <thead><tr className="bg-black/5 text-left">
        <th scope="col" className={sel}>{x.mapel}</th><th scope="col" className={cn(sel, 'w-16 text-center print:group-data-[padat=true]/rapor:w-13 print:group-data-[padat=true]/rapor:px-0.5')}>{x.kkm}</th><th scope="col" className={cn(sel, 'w-16 text-center print:group-data-[padat=true]/rapor:w-13 print:group-data-[padat=true]/rapor:px-0.5')}>{x.nilai}</th><th scope="col" className={cn(sel, 'w-16 text-center print:group-data-[padat=true]/rapor:w-13 print:group-data-[padat=true]/rapor:px-0.5')}>{x.predikat}</th>
        <th scope="col" className={cn(sel, 'hidden w-[46%] sm:table-cell print:w-[56%] print:group-data-[padat=true]/rapor:w-[61%] print:table-cell')}>{x.deskripsi}</th>
      </tr></thead>
      <tbody>{isi.mapel.map(m => <tr key={m.mapelId} className="break-inside-avoid">
        <th scope="row" className={cn(sel, 'text-left font-medium break-words')}>{m.nama}{m.deskripsi && <span className="mt-1 block font-normal sm:hidden print:hidden">{m.deskripsi}</span>}</th>
        <td className={cn(sel, 'text-center tabular')}>{n(m.kkm)}</td>
        {m.akhir === null ? <td className={cn(sel, 'text-center')} colSpan={2}>{x.belum}</td> : <><td className={cn(sel, 'text-center font-semibold tabular')}>{n(m.akhir)}</td><td className={cn(sel, 'text-center')}>{m.predikat}</td></>}
        <td className={cn(sel, 'hidden break-words sm:table-cell print:table-cell')}>{m.deskripsi ?? '-'}</td>
      </tr>)}</tbody>
    </table>
    <p className="mt-1 text-[11px]">{x.ambang(n(isi.ambang.a), n(isi.ambang.b), n(isi.ambang.c))}</p>

    {(isi.sikap.predikat || isi.sikap.deskripsi) && <Blok judul={x.sikap}><p>{[isi.sikap.predikat && `${x.predikat} ${isi.sikap.predikat}.`, isi.sikap.deskripsi].filter(Boolean).join(' ')}</p></Blok>}
    <div className="grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
      <Blok judul={x.hadir}><dl className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5">{([[x.sakit, isi.hadir.sakit], [x.izin, isi.hadir.izin], [x.alpa, isi.hadir.alpa]] as const).map(([a, b]) => <div key={a} className="contents"><dt>{a}</dt><dd className="text-right tabular">{hari(b)}</dd></div>)}</dl></Blok>
      {isi.ekskul.length > 0 && <Blok judul={x.ekskul}><ul>{isi.ekskul.map((e, i) => <li key={i}>{e.nama}{e.keterangan ? `: ${e.keterangan}` : ''}</li>)}</ul></Blok>}
    </div>
    {isi.catatan && <Blok judul={x.catatan}><p className="border border-black/50 px-2 py-1.5 whitespace-pre-wrap break-words">{isi.catatan}</p></Blok>}

    <footer className="mt-8 print:group-data-[padat=true]/rapor:mt-4 grid grid-cols-2 gap-8 break-inside-avoid text-center">
      <div className="grid content-between gap-14 print:group-data-[padat=true]/rapor:gap-11"><p>{x.orangTua}</p><p className="mx-auto w-44 border-t border-black">&nbsp;</p></div>
      <div className="grid content-between gap-14 print:group-data-[padat=true]/rapor:gap-11"><p>{tanggal ? `${isi.kota ? `${isi.kota}, ` : ''}${tanggal}` : x.draf}<br />{x.wali}</p><p className="mx-auto w-44 border-t border-black pt-0.5 font-medium">{isi.kelas.waliKelas ?? <>&nbsp;</>}</p></div>
    </footer>
    <p className="mt-4 text-[11px] print:group-data-[padat=true]/rapor:mt-2">{tanggal ? `${x.diterbitkan(tanggal)}, ${x.revisi(terbit!.revisi)}` : x.draf}</p>
  </article>;
}

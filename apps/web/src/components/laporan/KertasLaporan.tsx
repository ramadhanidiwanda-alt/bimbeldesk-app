import { useEffect, type ReactNode } from 'react';
import { MessageCircle, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { kamusStatus, namaStatus } from '../../ui';
import { tglDokumen } from '@/i18n/dokumen';
import type { Kamus } from '@/i18n';
import { LogoLembaga } from '@/components/pola/LogoLembaga';

/*
 * The progress report as a parent receives it on paper or as a PDF: institution logo and name,
 * student, period, attendance summary, the evaluation paragraph and the month's sessions.
 * Used by the app (DetailLaporan) and the parent page (PortalLaporan), shown only when printing
 * (`hidden print:block`), so each screen keeps its own layout. "Download PDF" is the browser's
 * own print to PDF: no PDF library.
 */

export interface DataKertas {
  periode: string; evaluasi: string; disetujuiPada: string | null; lembagaNama: string; lembagaKota?: string | null;
  data: {
    murid: { nama: string; jenjang: string | null };
    kehadiran: { hadir: number; izin: number; sakit: number; alpa: number; total: number };
    sesi: { tanggal: string; judul: string; status: string | null; materi: string | null; capaian: string | null; nilai?: number | null }[];
  };
}

const bulanKertas = (td: Kamus, p: string) => { const [y, m] = p.split('-').map(Number); return td.umum.bulanTahun(td.umum.bulanPanjang[(m ?? 1) - 1]!, y!); };
export const namaBulanDokumen = bulanKertas;

function Angka({ label, nilai }: { label: string; nilai: number }) {
  return <div className="grid gap-0.5 rounded-md border px-3 py-2 break-inside-avoid">
    <span className="text-[11px] text-muted-foreground">{label}</span>
    <span className="text-lg font-semibold leading-tight tabular">{nilai}</span>
  </div>;
}

export function KertasLaporan({ d, td, logo, className }: { d: DataKertas; td: Kamus; logo: string | null | undefined; className?: string }) {
  const w = td.lainnya.detail.kertas;
  const r = td.orangtua.rapor;
  const k = d.data.kehadiran;
  const persen = k.total > 0 ? Math.round((k.hadir / k.total) * 100) : null;
  const status = (s: string) => kamusStatus(td)[s] ?? namaStatus(s);
  return <article aria-hidden className={cn('hidden bg-white text-[13px] leading-relaxed text-black print:block print:[print-color-adjust:exact]', className)}>
    <header className="flex items-center gap-4 border-b-2 border-black pb-4">
      <LogoLembaga nama={d.lembagaNama} src={logo} ukuran="xl" />
      <div className="grid min-w-0 flex-1">
        <p className="text-lg font-semibold">{d.lembagaNama}</p>
        {d.lembagaKota && <p className="text-sm text-muted-foreground">{d.lembagaKota}</p>}
      </div>
      <p className="text-right text-sm font-semibold uppercase tracking-[0.15em] text-muted-foreground">{w.judul}</p>
    </header>

    <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1">
      <dt className="text-muted-foreground">{r.labelMurid}</dt>
      <dd className="font-semibold">{d.data.murid.nama}{d.data.murid.jenjang && <span className="font-normal">, {d.data.murid.jenjang}</span>}</dd>
      <dt className="text-muted-foreground">{r.labelPeriode}</dt><dd>{bulanKertas(td, d.periode)}</dd>
    </dl>

    <section className="mt-5 grid gap-2 break-inside-avoid">
      <h2 className="text-sm font-semibold uppercase tracking-wide">{w.kehadiran}</h2>
      <div className="grid grid-cols-6 gap-2">
        <Angka label={w.hadir} nilai={k.hadir} />
        <Angka label={w.izin} nilai={k.izin} />
        <Angka label={w.sakit} nilai={k.sakit} />
        <Angka label={w.tidakDatang} nilai={k.alpa} />
        <Angka label={w.jumlahPertemuan} nilai={k.total} />
        <div className="grid gap-0.5 rounded-md border px-3 py-2">
          <span className="text-[11px] text-muted-foreground">{w.tingkat}</span>
          <span className="text-lg font-semibold leading-tight tabular">{persen === null ? '-' : `${persen}%`}</span>
        </div>
      </div>
    </section>

    <section className="mt-5 grid gap-2 break-inside-avoid">
      <h2 className="text-sm font-semibold uppercase tracking-wide">{w.evaluasi}</h2>
      <p className="whitespace-pre-wrap break-words rounded-md border-l-4 border-primary bg-secondary/50 px-4 py-3">{d.evaluasi}</p>
    </section>

    <section className="mt-5 grid gap-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide">{w.sesiBulan}</h2>
      {d.data.sesi.length === 0 ? <p className="text-muted-foreground">{w.tidakAdaSesi}</p>
        : <table className="w-full border-collapse text-left">
          <thead><tr className="border-b border-black text-[12px]">
            <th className="py-1.5 pr-3 font-semibold">{w.tanggal}</th><th className="py-1.5 pr-3 font-semibold">{w.materi}</th>
            <th className="py-1.5 pr-3 font-semibold">{w.capaian}</th><th className="py-1.5 text-right font-semibold">{w.nilai}</th>
          </tr></thead>
          <tbody>{d.data.sesi.map((s, i) => <tr key={`${s.tanggal}-${i}`} className="border-b border-border break-inside-avoid align-top">
            <td className="whitespace-nowrap py-1.5 pr-3 tabular">{tglDokumen(td, s.tanggal)}{s.status && <span className="block text-[11px] text-muted-foreground">{status(s.status)}</span>}</td>
            <td className="py-1.5 pr-3">{s.materi ?? s.judul}</td>
            <td className="py-1.5 pr-3">{s.capaian ? w.capaianMap[s.capaian] ?? s.capaian : '-'}</td>
            <td className="py-1.5 text-right tabular">{s.nilai ?? '-'}</td>
          </tr>)}</tbody>
        </table>}
    </section>

    {d.disetujuiPada && <p className="mt-6 text-right text-[12px] text-muted-foreground">{r.disetujuiPada(tglDokumen(td, d.disetujuiPada))}</p>}
  </article>;
}

/**
 * While this report is open the document title is the PDF's file name ("Report Rara December 2026"),
 * which browsers offer when saving as PDF. The old title comes back on leaving.
 */
export function useNamaBerkas(nama: string | null) {
  useEffect(() => {
    if (!nama) return;
    const lama = document.title;
    const pasang = () => { document.title = nama; };
    const kembali = () => { document.title = lama; };
    window.addEventListener('beforeprint', pasang);
    window.addEventListener('afterprint', kembali);
    return () => { window.removeEventListener('beforeprint', pasang); window.removeEventListener('afterprint', kembali); };
  }, [nama]);
}

/** "Download PDF" (print dialog) and a WhatsApp button, for both the app and the parent page. */
export function AksiRapor({ unduh, ket, wa, waLabel, besar, ekstra }: { unduh: string; ket: string; wa: string | null; waLabel: string; besar?: boolean; ekstra?: ReactNode }) {
  const ukuran = besar ? 'h-12 w-full text-base' : undefined;
  return <div className={cn('grid gap-2 print:hidden', !besar && 'sm:flex sm:flex-wrap sm:items-center')}>
    <Button size={besar ? 'lg' : 'default'} className={ukuran} onClick={() => window.print()}><Printer />{unduh}</Button>
    {wa && <Button asChild variant="outline" size={besar ? 'lg' : 'default'} className={ukuran}>
      <a href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle />{waLabel}</a>
    </Button>}
    {ekstra}
    <p className="text-xs text-muted-foreground sm:basis-full">{ket}</p>
  </div>;
}

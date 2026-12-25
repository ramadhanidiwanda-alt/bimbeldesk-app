import { useParams } from 'react-router';
import { namaBulan, tgl } from '../../api';
import { Badge } from '@/components/ui/badge';
import { AksiRapor, KertasLaporan, namaBulanDokumen, useNamaBerkas } from '@/components/laporan/KertasLaporan';
import { LogoLembaga, urlLogoWali } from '@/components/pola/LogoLembaga';
import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Balik, BahasaPortal, KeadaanGalat, Kerangka, Kop, Rangka, useDataPortal, useHalamanPortal } from './portal-umum';

interface Sesi { tanggal: string; judul: string; status: string | null; materi: string | null; capaian: string | null; nilai?: number | null }
interface Laporan {
  id: string; periode: string; evaluasi: string; disetujuiPada: string | null; lembagaNama: string; lembagaKota?: string | null;
  /** Version of the institution's own logo, null when it has none (or its plan does not show it). */
  logo?: string | null;
  data: { murid: { nama: string; jenjang: string | null }; kehadiran: { hadir: number; izin: number; sakit: number; alpa: number; total: number }; sesi: Sesi[] };
}
const HASIL: Record<string, string> = {
  paham: 'bg-success-soft text-success border-success/20',
  perlu_latihan: 'bg-warning-soft text-warning border-warning/20',
  belum: 'bg-muted text-muted-foreground border-transparent',
};

export default function PortalLaporan() {
  const { token = '', id = '' } = useParams();
  const sumber = useDataPortal<Laporan>(`/api/publik/wali/${encodeURIComponent(token)}/laporan/${encodeURIComponent(id)}`);
  return <BahasaPortal data={sumber.data}><IsiLaporan token={token} sumber={sumber} /></BahasaPortal>;
}

function IsiLaporan({ token, sumber: { data, galat, memuat, muat } }: { token: string; sumber: ReturnType<typeof useDataPortal<Laporan>> }) {
  const kamus = useT();
  const t = kamus.portal.laporan;
  useHalamanPortal(data ? t.judulHalaman(namaBulan(data.periode)) : t.belajar);
  const balik = <Balik ke={`/w/${token}`} teks={kamus.umum.kembali} />;
  const r = kamus.orangtua.rapor;
  useNamaBerkas(data ? r.namaBerkas(data.data.murid.nama, namaBulanDokumen(kamus, data.periode)) : null);

  if (!data) return <Kerangka>
    {balik}<Kop />
    {memuat ? <Rangka /> : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} /> : null}
  </Kerangka>;

  const k = data.data.kehadiran;
  const baris: { nama: string; n: number; kelas: string }[] = [
    { nama: t.hadir, n: k.hadir, kelas: 'bg-success-soft text-success' },
    { nama: t.izin, n: k.izin, kelas: 'bg-warning-soft text-warning' },
    { nama: t.sakit, n: k.sakit, kelas: 'bg-secondary text-primary' },
    { nama: t.tidakDatang, n: k.alpa, kelas: 'bg-danger-soft text-destructive' },
  ];
  const tampil = baris.filter(b => b.n > 0);
  const logo = urlLogoWali(token, data.logo);
  // Only a summary is shared: this page's link holds the guardian's private key (see PortalKuitansi).
  const wa = `https://wa.me/?text=${encodeURIComponent(r.ringkasWa(data.data.murid.nama, namaBulanDokumen(kamus, data.periode), data.lembagaNama, k.hadir, k.total, data.evaluasi))}`;
  return <Kerangka>
    {balik}
    <KertasLaporan d={data} td={kamus} logo={logo} />
    <article className="grid gap-5 rounded-xl border bg-card p-5 shadow-sm print:hidden sm:p-6" aria-label={t.judul(namaBulan(data.periode))}>
      <header className="flex items-center gap-3 border-b border-dashed pb-4">
        <LogoLembaga nama={data.lembagaNama} src={logo} />
        <div className="grid"><p className="text-base font-semibold">{data.lembagaNama}</p><p className="text-sm text-muted-foreground">{t.belajar}</p></div>
      </header>
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t.judul(namaBulan(data.periode))}</h1>
        <p className="text-base text-muted-foreground">{data.data.murid.nama}{data.data.murid.jenjang ? `, ${data.data.murid.jenjang}` : ''}</p>
      </div>

      <section aria-label={t.evaluasi} className="grid gap-2 rounded-xl bg-secondary p-4">
        <h2 className="text-base font-semibold">{t.evaluasi}</h2>
        <p className="text-lg leading-relaxed">{data.evaluasi}</p>
      </section>

      <section aria-label={t.kehadiranBulan(namaBulan(data.periode))} className="grid gap-3">
        <h2 className="text-lg font-semibold">{t.kehadiran}</h2>
        {tampil.length === 0 ? <p className="rounded-lg bg-muted px-4 py-3 text-base text-muted-foreground">{t.belumAda}</p>
          : <ul className="grid grid-cols-2 gap-2">{tampil.map(b => <li key={b.nama} className={cn('grid rounded-xl p-3', b.kelas)}><span className="text-3xl font-semibold leading-tight tabular">{b.n}</span><span className="text-base">{b.nama}</span></li>)}</ul>}
        <p className="text-base text-muted-foreground">{t.semua}<span className="font-semibold text-foreground tabular">{k.total}</span></p>
      </section>

      <section aria-label={t.pertemuanBulan(namaBulan(data.periode))} className="grid gap-3">
        <h2 className="text-lg font-semibold">{t.pertemuan}</h2>
        {data.data.sesi.length === 0 ? <p className="rounded-lg bg-muted px-4 py-3 text-base text-muted-foreground">{t.belumAdaBulan}</p> :
          <ul className="divide-y rounded-lg border">{data.data.sesi.map((s, i) => {
            const h = s.capaian ? HASIL[s.capaian] : undefined;
            return <li key={i} className="flex items-start justify-between gap-3 px-3 py-3">
              <div className="grid min-w-0"><span className="text-sm text-muted-foreground tabular">{tgl(s.tanggal)}</span><span className="text-base font-medium">{s.materi ?? s.judul}</span></div>
              {h ? <Badge variant="outline" className={cn('shrink-0 text-sm font-medium', h)}>{t.hasil[s.capaian!] ?? s.capaian}</Badge> : s.capaian ? <Badge variant="outline">{s.capaian}</Badge> : null}
            </li>;
          })}</ul>}
      </section>

      {data.disetujuiPada && <p className="border-t border-dashed pt-3 text-sm text-muted-foreground">{t.disetujui}<span className="tabular">{tgl(data.disetujuiPada)}</span></p>}
    </article>
    <AksiRapor besar unduh={r.unduhPdf} ket={r.unduhKet} wa={wa} waLabel={r.bagikanWa} />
  </Kerangka>;
}

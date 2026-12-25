// Owner-only trends under the finance page: active students, new students, students who stopped
// (with reasons) and money received, per month for the last 12 months. Built only from recorded facts.
import { TrendingUp, UserMinus } from 'lucide-react';
import { namaBulan, rupiah, tgl } from '../../api';
import { Data, InisialAvatar, Kosong, useData } from '../../ui';
import { Badge } from '@/components/ui/badge';
import { GrafikBatang, GrafikGaris, KartuGrafik, KerangkaGrafik } from '@/components/pola/Ringan';
import { useT } from '@/i18n';

interface Tren {
  hariIni: string;
  bulan: { periode: string; muridAktif: number; muridBaru: number; berhenti: number; uangMasuk: number }[];
  alasanBerhenti: { alasan: string; jumlah: number }[];
  berhentiTerakhir: { muridId: string; nama: string; alasan: string | null; catatan: string | null; tanggal: string }[];
}

export function TrenPemilik() {
  const t = useT();
  const x = t.kendali.tren;
  const hasil = useData<Tren>('/api/tren');
  const singkat = (p: string) => `${t.umum.bulanPendek[Number(p.slice(5, 7)) - 1] ?? p} ${p.slice(2, 4)}`;
  return <section aria-labelledby="judul-tren" className="grid gap-4">
    <div className="grid gap-1">
      <h2 id="judul-tren" className="flex items-center gap-2 text-base font-semibold"><TrendingUp aria-hidden className="size-4 text-primary" />{x.judul}</h2>
      <p className="text-sm text-muted-foreground">{x.ket}</p>
    </div>
    {hasil.data === null && !hasil.galat ? <div className="grid gap-4 lg:grid-cols-2"><KerangkaGrafik /><KerangkaGrafik /></div> : <Data hasil={hasil}>{d => {
      const kini = d.bulan.at(-1)!;
      const murid = d.bulan.map(b => ({ x: singkat(b.periode), aktif: b.muridAktif, baru: b.muridBaru, berhenti: b.berhenti }));
      const uang = d.bulan.map(b => ({ x: singkat(b.periode), masuk: b.uangMasuk }));
      const totalBerhenti = d.alasanBerhenti.reduce((a, r) => a + r.jumlah, 0);
      return <div className="grid gap-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <KartuGrafik judul={x.muridAktif} nilai={<span className="tabular">{kini.muridAktif}</span>} ket={x.muridAktifKet}>
            <GrafikBatang data={murid} format="angka" tinggi={220} legenda
              seri={[{ kunci: 'aktif', label: x.muridAktif, warna: 'var(--chart-1)' }, { kunci: 'baru', label: x.muridBaru, warna: 'var(--chart-2)' }, { kunci: 'berhenti', label: x.berhenti, warna: 'var(--chart-3)' }]}
              label={x.aria(d.bulan.map(b => `${namaBulan(b.periode)}: ${x.muridAktif} ${b.muridAktif}, ${x.muridBaru} ${b.muridBaru}, ${x.berhenti} ${b.berhenti}`).join('; '))} />
          </KartuGrafik>
          <KartuGrafik judul={x.uangMasuk} nilai={<span className="tabular">{rupiah(kini.uangMasuk)}</span>} ket={namaBulan(kini.periode)}>
            <GrafikGaris data={uang} format="rupiah" tinggi={220} seri={[{ kunci: 'masuk', label: x.uangMasuk, warna: 'var(--chart-1)' }]}
              label={x.aria(d.bulan.map(b => `${namaBulan(b.periode)}: ${rupiah(b.uangMasuk)}`).join('; '))} />
          </KartuGrafik>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <KartuGrafik judul={x.alasanJudul} nilai={<span className="tabular">{totalBerhenti}</span>} ket={x.berhentiKet}>
            {totalBerhenti === 0 ? <p className="text-sm text-muted-foreground">{x.kosongBerhenti}</p> : <ul className="grid gap-2.5">
              {d.alasanBerhenti.map(r => <li key={r.alasan} className="grid gap-1">
                <span className="flex items-baseline justify-between gap-2 text-sm"><span>{x.alasan[r.alasan] ?? r.alasan}</span><span className="font-semibold tabular">{r.jumlah}</span></span>
                <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${(r.jumlah / totalBerhenti) * 100}%` }} /></span>
              </li>)}
            </ul>}
          </KartuGrafik>
          <KartuGrafik judul={x.terakhirJudul}>
            {d.berhentiTerakhir.length === 0 ? <Kosong ikon={UserMinus} judul={x.kosongBerhenti} /> : <ul className="grid divide-y">
              {d.berhentiTerakhir.slice(0, 8).map((r, i) => <li key={`${r.muridId}-${i}`} className="flex min-h-11 items-center gap-3 py-2">
                <InisialAvatar nama={r.nama} />
                <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-medium">{r.nama}</span>
                  {r.catatan && <span className="truncate text-xs text-muted-foreground">{r.catatan}</span>}</span>
                <span className="grid shrink-0 justify-items-end gap-0.5">
                  <Badge variant="outline" className="font-normal">{x.alasan[r.alasan ?? 'tanpa_alasan']}</Badge>
                  <span className="text-xs text-muted-foreground tabular">{tgl(r.tanggal)}</span>
                </span>
              </li>)}
            </ul>}
          </KartuGrafik>
        </div>
      </div>;
    }}</Data>}
  </section>;
}

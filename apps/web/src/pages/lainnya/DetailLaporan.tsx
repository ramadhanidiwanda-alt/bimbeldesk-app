import { useState } from 'react';
import { useParams } from 'react-router';
import { CheckCheck, MessageCircle, Printer, Save } from 'lucide-react';
import { namaBulan, patch, post, tgl } from '../../api';
import { Data, Galat, Konfirmasi, Kosong, Layar, Status, Tombol, kamusStatus, namaStatus, useAksi, useData, useSaya, useToast } from '../../ui';
import { Cincin, GrafikGaris, KerangkaDetail } from '@/components/pola/Ringan';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { kamusDokumen } from '@/i18n/dokumen';
import { useT, type Kamus } from '@/i18n';
import type { Kehadiran } from './Laporan';
import { KertasLaporan, useNamaBerkas } from '@/components/laporan/KertasLaporan';
import { LogoLembaga, urlLogoStaf } from '@/components/pola/LogoLembaga';
import { Button } from '@/components/ui/button';

interface Sesi { tanggal: string; judul: string; tutor: string; status: string | null; materi: string | null; capaian: string | null; nilai: number | null; }
interface Detail {
  id: string; muridId: string; periode: string; status: 'draf' | 'disetujui'; evaluasi: string; sumberEvaluasi: 'ai' | 'templat' | 'manual';
  disetujuiPada: string | null; lembagaNama: string; lembagaKota: string | null;
  /** The guardian to send the report to, with the report's address on their parent page. */
  wali?: { nama: string; msisdn: string; tautanLaporan: string } | null;
  data: {
    murid: { nama: string; jenjang: string | null }; kehadiran: Kehadiran; sesi: Sesi[];
    nilai: { rataRata: number | null; awal: number | null; akhir: number | null }; perluDilatih: string[];
    paket: { nama: string; sisa: number | null; kedaluwarsa: string | null } | null;
  };
}
/** Dates and months for the report paper, in the guardian's language (not the app language). */
const tglKertas = (td: Kamus, s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return td.umum.tanggal(d!, td.umum.bulanPendek[(m ?? 1) - 1]!, y!); };
const bulanKertas = (td: Kamus, p: string) => { const [y, m] = p.split('-').map(Number); return td.umum.bulanTahun(td.umum.bulanPanjang[(m ?? 1) - 1]!, y!); };

export default function Halaman() {
  const { id = '' } = useParams();
  const { pengelola } = useSaya();
  const hasil = useData<Detail>(pengelola ? `/api/laporan/${id}` : null);
  const d = hasil.data;
  const x = useT().lainnya.detail;
  const judul = d ? `${d.data.murid.nama}, ${namaBulan(d.periode)}` : x.judul;
  return <Layar judul={judul} kembali={d ? `/laporan?periode=${d.periode}` : '/laporan'} kembaliTeks={x.kembali} lebar="sedang">
    {!pengelola ? <Kosong judul={x.hanyaPengelola} ket={x.hanyaPengelolaKet} />
      : hasil.data === null && !hasil.galat ? <KerangkaDetail /> : <Data hasil={hasil}>{x => <Isi d={x} muat={hasil.muat} />}</Data>}
  </Layar>;
}

function Chip({ label, nilai, nada }: { label: string; nilai: number; nada?: 'hijau' | 'kuning' | 'merah' }) {
  const kelas = nada === 'hijau' ? 'text-success' : nada === 'kuning' ? 'text-warning' : nada === 'merah' ? 'text-destructive' : 'text-foreground';
  return <div className="grid gap-0.5 rounded-lg border bg-background px-3 py-2">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span className={cn('text-xl font-semibold tabular', nilai > 0 ? kelas : 'text-muted-foreground')}>{nilai}</span>
  </div>;
}

function Isi({ d, muat }: { d: Detail; muat: () => Promise<void> }) {
  const x = useT().lainnya.detail;
  const { saya } = useSaya();
  // The report paper is read by the guardian: guardian's language, not the app language.
  const td = kamusDokumen(saya.bahasaWali);
  const w = td.lainnya.detail.kertas;
  const { tampil } = useToast();
  const simpan = useAksi();
  const setuju = useAksi();
  const [teks, setTeks] = useState<string | null>(null);
  const draf = d.status === 'draf';
  const nilaiTeks = teks ?? d.evaluasi;
  const kotor = draf && nilaiTeks.trim() !== d.evaluasi.trim();
  const k = d.data.kehadiran;
  const n = d.data.nilai;
  const statusKertas = (st: string) => kamusStatus(td)[st] ?? namaStatus(st);
  const persenHadir = k.total > 0 ? Math.round((k.hadir / k.total) * 100) : 0;
  const r = useT().orangtua.rapor;
  const logo = saya.logo?.tampil ? urlLogoStaf(saya.logo.versi) : null;
  useNamaBerkas(td.orangtua.rapor.namaBerkas(d.data.murid.nama, bulanKertas(td, d.periode)));
  // WhatsApp to the guardian with the parent-page link; only approved reports open there.
  const wa = !draf && d.wali ? `https://wa.me/${d.wali.msisdn}?text=${encodeURIComponent(td.orangtua.rapor.pesanWa(d.wali.nama, d.data.murid.nama, bulanKertas(td, d.periode), d.lembagaNama, d.wali.tautanLaporan))}` : null;
  const titikNilai = d.data.sesi.filter(p => p.nilai !== null).sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    .map(p => ({ x: tglKertas(td, p.tanggal).split(' ').slice(0, 2).join(' '), nilai: p.nilai as number }));

  const simpanEval = async () => {
    const ok = await simpan.jalankan(() => patch(`/api/laporan/${d.id}`, { evaluasi: nilaiTeks.trim() }));
    if (ok) { tampil(x.evaluasiTersimpan); setTeks(null); await muat(); }
  };
  const setujui = async () => {
    const ok = await setuju.jalankan(() => post('/api/laporan-setujui', { ids: [d.id] }));
    if (ok) { tampil(x.disetujuiToast); await muat(); }
  };

  return <div className="grid gap-4 md:gap-5">
    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <Status s={d.status} />
        {d.disetujuiPada && <span className="text-sm text-muted-foreground">{x.disetujui} <span className="tabular">{tgl(d.disetujuiPada)}</span></span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Tombol onClick={() => window.print()} title={r.unduhKet}><Printer />{r.unduhPdf}</Tombol>
        {wa && <Button asChild variant="outline"><a href={wa} target="_blank" rel="noopener noreferrer" title={r.kirimWaKet}><MessageCircle />{r.kirimWa}</a></Button>}
        {draf && <Konfirmasi sibuk={setuju.sibuk} pesan={x.setujuiTanya} yaLabel={x.setujuiYa} onYa={setujui}>
          {minta => <Tombol varian="utama" disabled={kotor} onClick={minta}><CheckCheck />{x.setujuiYa}</Tombol>}
        </Konfirmasi>}
      </div>
    </div>

    {draf && <p className="text-sm text-muted-foreground print:hidden">{r.belumDisetujui}</p>}
    <KertasLaporan d={{ ...d, evaluasi: nilaiTeks }} td={td} logo={logo} />
    <article className="grid gap-6 rounded-xl border bg-card p-5 shadow-sm md:p-8 print:hidden">
      <header className="grid gap-1 border-b pb-5">
        <div className="mb-2 flex items-center gap-3"><LogoLembaga nama={d.lembagaNama} src={logo} /><p className="text-sm font-medium text-muted-foreground">{w.judul}</p></div>
        <h2 className="text-xl font-semibold tracking-tight md:text-2xl">{d.data.murid.nama}</h2>
        <p className="text-sm text-muted-foreground">{bulanKertas(td, d.periode)}{d.data.murid.jenjang && <>, {d.data.murid.jenjang}</>}</p>
        <p className="text-sm text-muted-foreground">{d.lembagaNama}{d.lembagaKota && <>, {d.lembagaKota}</>}</p>
      </header>

      <section className="grid gap-3">
        <h3 className="text-base font-semibold">{w.kehadiran}</h3>
        <div className="flex flex-wrap items-center gap-4 sm:flex-nowrap">
          {k.total > 0 && <div className="flex items-center gap-3 rounded-lg border bg-background px-4 py-3">
            <Cincin persen={persenHadir} ukuran={64} tebal={7} label={w.tingkatLabel} nada={persenHadir >= 80 ? 'success' : persenHadir >= 60 ? 'warning' : 'destructive'} />
            <div className="grid gap-0.5"><span className="text-sm font-medium">{w.tingkat}</span><span className="text-xs text-muted-foreground tabular">{w.dariPertemuan(k.hadir, k.total)}</span></div>
          </div>}
          <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-5">
            <Chip label={w.hadir} nilai={k.hadir} nada="hijau" />
            <Chip label={w.izin} nilai={k.izin} nada="kuning" />
            <Chip label={w.sakit} nilai={k.sakit} nada="kuning" />
            <Chip label={w.tidakDatang} nilai={k.alpa} nada="merah" />
            <Chip label={w.jumlahPertemuan} nilai={k.total} />
          </div>
        </div>
      </section>

      <section className="grid gap-3">
        <h3 className="text-base font-semibold">{w.nilaiMateri}</h3>
        <p className="text-sm text-muted-foreground">{n.awal === null || n.akhir === null ? w.belumNilai
          : n.awal === n.akhir ? w.nilaiTetap(n.akhir)
          : w.nilaiBerubah(n.akhir > n.awal, n.awal, n.akhir)}
          {n.rataRata !== null && w.rataRata(n.rataRata)}</p>
        {titikNilai.length > 0 && <div className="rounded-lg border p-3 print:break-inside-avoid">
          <p className="mb-2 text-sm font-medium">{w.tren}</p>
          <GrafikGaris label={w.grafikLabel} data={titikNilai} seri={[{ kunci: 'nilai', label: w.seriNilai, warna: 'var(--chart-1)' }]} domain={[0, 100]} tinggi={200} />
        </div>}
        {d.data.perluDilatih.length > 0
          ? <div className="grid gap-2"><p className="text-sm font-medium">{w.perluDilatih}</p>
            <div className="flex flex-wrap gap-2">{d.data.perluDilatih.map(m => <Badge key={m} variant="outline" className="h-6 border-warning/20 bg-warning-soft px-2.5 text-warning">{m}</Badge>)}</div></div>
          : <p className="text-sm text-muted-foreground">{w.tidakAdaPerluDilatih}</p>}
        {d.data.paket && <p className="text-sm text-muted-foreground">{w.paket(d.data.paket.nama)}{d.data.paket.sisa !== null && w.sisa(d.data.paket.sisa)}</p>}
      </section>

      <section className="grid gap-3">
        <h3 className="text-base font-semibold">{w.sesiBulan}</h3>
        {d.data.sesi.length === 0 ? <p className="text-sm text-muted-foreground">{w.tidakAdaSesi}</p> : <>
          <div className="hidden rounded-lg border md:block print:block">
            <Table>
              <TableHeader><TableRow><TableHead>{w.tanggal}</TableHead><TableHead>{w.materi}</TableHead><TableHead>{w.capaian}</TableHead><TableHead className="text-right">{w.nilai}</TableHead></TableRow></TableHeader>
              <TableBody>{d.data.sesi.map((s, i) => <TableRow key={`${s.tanggal}-${i}`}>
                <TableCell className="whitespace-nowrap"><span className="tabular">{tglKertas(td, s.tanggal)}</span>{s.status && <span className="block text-xs text-muted-foreground">{statusKertas(s.status)}</span>}</TableCell>
                <TableCell className="whitespace-normal">{s.materi ?? s.judul}</TableCell>
                <TableCell>{s.capaian ? w.capaianMap[s.capaian] ?? s.capaian : '-'}</TableCell>
                <TableCell className="text-right tabular">{s.nilai ?? '-'}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>
          <ul className="grid gap-2 md:hidden print:hidden">
            {d.data.sesi.map((s, i) => <li key={`${s.tanggal}-${i}`} className="grid gap-1 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium tabular">{tglKertas(td, s.tanggal)}</span>
                <span className="text-sm tabular text-muted-foreground">{w.nilaiN(String(s.nilai ?? '-'))}</span>
              </div>
              <p className="text-sm">{s.materi ?? s.judul}</p>
              <p className="text-xs text-muted-foreground">{s.capaian ? w.capaianMap[s.capaian] ?? s.capaian : w.capaianBelum}{s.status && <>, {statusKertas(s.status)}</>}</p>
            </li>)}
          </ul>
        </>}
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">{w.evaluasi}</h3>
          <Badge variant="secondary" className="print:hidden">{x.labelSumber[d.sumberEvaluasi]}</Badge>
        </div>
        {draf && <div className="grid gap-1.5 print:hidden">
          <Label htmlFor="evaluasi">{x.evaluasiWali}</Label>
          <Textarea id="evaluasi" rows={8} maxLength={3000} value={nilaiTeks} onChange={e => setTeks(e.target.value)} className="bg-card text-base md:text-sm" aria-describedby="evaluasi-ket" />
          <p id="evaluasi-ket" className="text-xs text-muted-foreground">{x.sumber[d.sumberEvaluasi]}</p>
        </div>}
        <p className={cn('whitespace-pre-wrap break-words text-sm leading-relaxed', draf && 'hidden print:block')}>{draf ? nilaiTeks : d.evaluasi}</p>
        {!draf && <p className="text-xs text-muted-foreground print:hidden">{x.sumberFinal[d.sumberEvaluasi]}</p>}
        <Galat teks={simpan.galat} />
        <Galat teks={setuju.galat} />
        {draf && <div className="flex flex-wrap items-center gap-3 print:hidden">
          <Tombol varian={kotor ? 'utama' : 'biasa'} sibuk={simpan.sibuk} disabled={!kotor || nilaiTeks.trim().length === 0} onClick={() => void simpanEval()}><Save />{x.simpanEvaluasi}</Tombol>
          {kotor && <p className="text-xs text-muted-foreground">{x.simpanDulu}</p>}
        </div>}
      </section>
    </article>
  </div>;
}

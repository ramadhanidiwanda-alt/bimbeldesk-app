/* Print view of published report cards: a whole class (/nilai/:id/cetak) or one version (/nilai/rapor/:raporId). */
import { useParams } from 'react-router';
import { FileText, Printer } from 'lucide-react';
import { AturanCetakRapor, KertasRapor } from '@/components/laporan/KertasRapor';
import { useNamaBerkas } from '@/components/laporan/KertasLaporan';
import { urlLogoStaf } from '@/components/pola/LogoLembaga';
import { kamusDokumen } from '@/i18n/dokumen';
import { useT } from '@/i18n';
import { Galat, Kosong, Layar, Memuat, Tombol, useData, useSaya } from '../../ui';
import type { RaporTerbit } from './bersama';

export default function CetakRapor() {
  const { id, raporId } = useParams();
  const t = useT().nilai;
  const { saya } = useSaya();
  const hasil = useData<RaporTerbit[] | RaporTerbit>(raporId ? `/api/rapor-nilai/${raporId}` : `/api/kelas-nilai/${id}/cetak`);
  const daftar = hasil.data ? (Array.isArray(hasil.data) ? hasil.data : [hasil.data]) : [];
  const satu = daftar[0];
  useNamaBerkas(satu ? (raporId ? kamusDokumen(satu.isi.bahasa).nilai.cetak.berkasSatu(satu.isi.siswa.nama, satu.isi.kelas.nama) : kamusDokumen(satu.isi.bahasa).nilai.cetak.berkas(satu.isi.kelas.nama, satu.isi.kelas.tahunAjaran)) : null);
  const kelasId = id ?? satu?.kelasId;
  return <div className="contents print:block">
    <AturanCetakRapor />
    <div className="print:hidden"><Layar judul={t.cetak.judul} ket={t.cetak.ket} kembali={kelasId ? `/nilai/${kelasId}?tab=rapor${raporId ? `&siswa=${satu!.siswaId}` : ''}` : '/nilai'}
      aksi={daftar.length > 0 && <Tombol varian="utama" onClick={() => window.print()}><Printer className="size-4" />{t.cetak.cetak}</Tombol>}>
      {hasil.memuat && <Memuat />}
      <Galat teks={hasil.galat} onCobaLagi={() => void hasil.muat()} />
      {hasil.data && !daftar.length && <Kosong ikon={FileText} judul={t.cetak.kosong} ket={t.cetak.kosongKet} />}
      {raporId && satu?.ditarikPada && <p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm text-warning">{t.cetak.ditarik}</p>}
      {satu?.terbaru === false && <p className="rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-sm text-warning">{t.cetak.lama}</p>}
    </Layar></div>
    <div className="grid gap-6 print:block">{daftar.map(r => <KertasRapor key={r.id} isi={r.isi} terbit={r} logo={urlLogoStaf(saya.logo?.tampil ? saya.logo.versi : null)} />)}</div>
  </div>;
}

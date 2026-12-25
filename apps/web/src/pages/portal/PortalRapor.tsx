import { useParams } from 'react-router';
import { AksiRapor, useNamaBerkas } from '@/components/laporan/KertasLaporan';
import { AturanCetakRapor, KertasRapor } from '@/components/laporan/KertasRapor';
import { urlLogoWali } from '@/components/pola/LogoLembaga';
import { kamusDokumen } from '@/i18n/dokumen';
import { useT } from '../../i18n';
import { angka, type RaporTerbit } from '../nilai/bersama';
import { Balik, BahasaPortal, KeadaanGalat, Kerangka, Kop, Rangka, useDataPortal, useHalamanPortal } from './portal-umum';

type Rapor = RaporTerbit & { bahasa: 'id' | 'en'; logo: string | null };

/** A school report card on the guardian's page: the same paper the teacher prints. */
export default function PortalRapor() {
  const { token = '', id = '' } = useParams();
  const sumber = useDataPortal<Rapor>(`/api/publik/wali/${encodeURIComponent(token)}/rapor/${encodeURIComponent(id)}`);
  return <BahasaPortal data={sumber.data}><IsiPortalRapor token={token} sumber={sumber} /></BahasaPortal>;
}

function IsiPortalRapor({ token, sumber: { data, galat, memuat, muat } }: { token: string; sumber: ReturnType<typeof useDataPortal<Rapor>> }) {
  const kamus = useT();
  const t = kamus.nilai.portal;
  useHalamanPortal(t.judul);
  useNamaBerkas(data ? kamusDokumen(data.isi.bahasa).nilai.cetak.berkasSatu(data.isi.siswa.nama, data.isi.kelas.nama) : null);
  const balik = <Balik ke={`/w/${token}`} teks={kamus.umum.kembali} />;
  if (!data) return <Kerangka>{balik}<Kop />{memuat ? <Rangka /> : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} /> : null}</Kerangka>;
  const { isi } = data;
  // Only the result is shared: this page's address holds the guardian's private key.
  const wa = `https://wa.me/?text=${encodeURIComponent(t.ringkas(isi.siswa.nama, isi.kelas.nama, isi.sekolah, isi.mapel.map(m => `${m.nama}: ${m.akhir === null ? '-' : angka(m.akhir)}`).join('\n')))}`;
  return <Kerangka className="max-w-4xl">
    <AturanCetakRapor />
    <div className="print:hidden">{balik}</div>
    <h1 className="sr-only">{t.judul}, {isi.siswa.nama}</h1>
    <KertasRapor isi={isi} terbit={data} logo={urlLogoWali(token, data.logo)} />
    <AksiRapor besar unduh={t.unduh} ket={t.unduhKet} wa={wa} waLabel={t.wa} />
  </Kerangka>;
}

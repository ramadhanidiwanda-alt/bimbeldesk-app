import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { hariIni, post, rupiah } from '../../api';
import { useT } from '../../i18n';
import { Bagian, Data, Galat, Konfirmasi, Isian, Kosong, Layar, Tombol, useAksi, useData, useToast } from '../../ui';
import { Info, UserPlus } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Separator } from '@/components/ui/separator';
import { IsianRupiah } from '@/components/pola/IsianAngka';
import { PilihSatu } from '@/components/pola/Pilih';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { KerangkaDetail } from '@/components/pola/Ringan';
import { PilihJenisDiskon, type JenisDiskon } from './Lancar';

/** Segmented choice with a label above it. */
function Segmen<V extends string>({ label, ...rest }: { label: string; pilihan: { nilai: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return <div className="grid gap-1.5">
    <span className="text-sm font-medium">{label}</span>
    <ToggleGroup type="single" variant="outline" aria-label={label} value={rest.value} onValueChange={v => rest.onChange((v || rest.value) as V)}
      className="grid w-full grid-cols-1 gap-1 rounded-lg bg-muted/60 p-1 shadow-none min-[360px]:grid-cols-3 *:data-[slot=toggle-group-item]:rounded-md! *:data-[slot=toggle-group-item]:border-0 *:data-[slot=toggle-group-item]:text-muted-foreground data-[spacing=0]:*:data-[slot=toggle-group-item]:border-l-0">
      {rest.pilihan.map(p => <ToggleGroupItem key={p.nilai} value={p.nilai}
        className="font-medium data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm">{p.label}</ToggleGroupItem>)}
    </ToggleGroup>
  </div>;
}

interface Murid { id: string; nama: string; waliNama: string; aktif: boolean; }
type Jenis = 'pendaftaran' | 'buku' | 'lain';
type Diskon = 'tanpa' | 'rupiah' | 'persen';

/** Same as the backend: floor((jumlah * round(persen * 100) + 5000) / 10000). */
export const hitungDiskonPersen = (jumlah: number, persen: number) => Math.floor((jumlah * Math.round(persen * 100) + 5000) / 10000);

export default function Halaman() {
  const t = useT().uang.buat;
  const murid = useData<Murid[]>('/api/murid');
  return <Layar judul={t.judul} ket={t.ket} lebar="sedang" kembali="/uang" kembaliTeks={t.kembali}>
    {murid.data === null && murid.memuat ? <KerangkaDetail /> : <Data hasil={murid} kosong={d => !d.some(m => m.aktif)}
      kosongTampil={<Kosong ikon={UserPlus} judul={t.tanpaMuridJudul} ket={t.tanpaMuridKet} aksi={<Tombol varian="utama" ke="/murid/baru">{t.tambahMurid}</Tombol>} />}>
      {d => <Formulir murid={d.filter(m => m.aktif)} />}
    </Data>}
  </Layar>;
}

function Formulir({ murid }: { murid: Murid[] }) {
  const t = useT().uang.buat;
  const nav = useNavigate();
  const { tampil } = useToast();
  const aksi = useAksi();
  const [muridId, setMuridId] = useState('');
  const [jenis, setJenis] = useState<Jenis>('pendaftaran');
  const [deskripsi, setDeskripsi] = useState('');
  const [jumlah, setJumlah] = useState<number | null>(null);
  const [diskon, setDiskon] = useState<Diskon>('tanpa');
  const [diskonRupiah, setDiskonRupiah] = useState<number | null>(null);
  const [diskonPersen, setDiskonPersen] = useState('');
  const [catatan, setCatatan] = useState('');
  const [jenisDiskon, setJenisDiskon] = useState<JenisDiskon | ''>('');
  const [tempo, setTempo] = useState(hariIni());
  const [coba, setCoba] = useState(false);

  const j = jumlah ?? NaN;
  const nd = diskon === 'rupiah' ? (diskonRupiah ?? 0) : diskonPersen === '' ? 0 : Number(diskonPersen);
  const jumlahSah = jumlah != null && jumlah > 0;
  const diskonRp = !jumlahSah ? 0 : diskon === 'rupiah' ? nd : diskon === 'persen' ? hitungDiskonPersen(j, nd) : 0;
  const diskonSah = diskon === 'tanpa' || (Number.isFinite(nd) && nd > 0 && (diskon === 'persen' ? nd <= 100 : Number.isInteger(nd) && nd <= (jumlahSah ? j : 0)));
  const galat = {
    murid: !muridId ? t.galat.murid : null,
    deskripsi: !deskripsi.trim() ? t.galat.keterangan : null,
    jumlah: !jumlahSah ? t.galat.jumlah : null,
    diskon: !diskonSah ? (diskon === 'persen' ? t.galat.persen : t.galat.rupiah) : null,
    tempo: !tempo ? t.galat.tempo : null,
  };
  const ada = Object.values(galat).some(Boolean);
  const tampilGalat = (k: keyof typeof galat) => (coba ? galat[k] : null);
  const wali = murid.find(m => m.id === muridId)?.waliNama;
  const opsiMurid = useMemo(() => murid.map(m => ({ nilai: m.id, label: m.nama, avatar: m.nama, ket: t.wali(m.waliNama) })), [murid, t]);

  const kirim = async () => {
    setCoba(true);
    if (ada) return;
    const badan: Record<string, unknown> = { muridId, jenis, deskripsi: deskripsi.trim(), jumlah: j, jatuhTempo: tempo };
    if (diskon === 'rupiah') badan.diskon = nd;
    if (diskon === 'persen') badan.diskonPersen = nd;
    if (diskon !== 'tanpa' && catatan.trim()) badan.catatanDiskon = catatan.trim();
    if (diskon !== 'tanpa' && jenisDiskon) badan.jenisDiskon = jenisDiskon;
    const h = await aksi.jalankan(() => post<{ id: string; nomor: string }>('/api/tagihan', badan));
    if (!h) return;
    tampil(t.dibuat(h.nomor));
    nav(`/uang/tagihan/${h.id}`);
  };

  const namaMurid = murid.find(m => m.id === muridId)?.nama;
  const netto = jumlahSah ? j - diskonRp : 0;

  return <form noValidate onSubmit={e => e.preventDefault()} className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
    <div className="grid gap-5 md:gap-6">
      <Bagian judul={t.untukSiapa} isiClassName="grid gap-4">
        <PilihSatu label={t.murid} value={muridId} onChange={setMuridId} placeholder={t.pilihMurid} cari={t.cariMurid} kosong={t.muridKosong} galat={tampilGalat('murid')}
          className="h-11 md:h-9" petunjuk={wali ? t.untukWali(wali) : undefined}
          opsi={opsiMurid} />
        <Segmen label={t.jenis} value={jenis} onChange={setJenis}
          pilihan={[{ nilai: 'pendaftaran', label: t.pendaftaran }, { nilai: 'buku', label: t.buku }, { nilai: 'lain', label: t.lain }]} />
        <Isian label={t.keterangan} value={deskripsi} maxLength={200} onChange={e => setDeskripsi(e.target.value)} galat={tampilGalat('deskripsi')} placeholder={t.contohKeterangan} />
      </Bagian>

      <Bagian judul={t.jumlahDiskon} isiClassName="grid gap-4">
        <IsianRupiah label={t.jumlah} nilai={jumlah} onUbah={setJumlah} galat={tampilGalat('jumlah')} />
        <Segmen label={t.diskon} value={diskon} onChange={v => { setDiskon(v); setDiskonRupiah(null); setDiskonPersen(''); }}
          pilihan={[{ nilai: 'tanpa', label: t.tanpaDiskon }, { nilai: 'rupiah', label: t.rupiah }, { nilai: 'persen', label: t.persen }]} />
        {diskon !== 'tanpa' && <div className="grid gap-4 sm:grid-cols-2">
          {diskon === 'persen'
            ? <Isian label={t.diskonPersen} inputMode="decimal" autoComplete="off" className="tabular" value={diskonPersen} placeholder={t.contohPersen} galat={tampilGalat('diskon')}
              onChange={e => setDiskonPersen(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
            : <IsianRupiah label={t.diskonRupiah} nilai={diskonRupiah} onUbah={setDiskonRupiah} galat={tampilGalat('diskon')} />}
          <Isian label={t.catatanDiskon} value={catatan} maxLength={120} onChange={e => setCatatan(e.target.value)} placeholder={t.contohCatatan} petunjuk={t.boleh} />
          <PilihJenisDiskon nilai={jenisDiskon} onUbah={setJenisDiskon} />
        </div>}
      </Bagian>

      <Bagian judul={t.jatuhTempo}>
        <IsianTanggal label={t.tanggalJatuhTempo} value={tempo} onChange={setTempo} galat={tampilGalat('tempo')} />
      </Bagian>
    </div>

    <aside className="grid gap-4 lg:sticky lg:top-20">
      <Bagian judul={t.ringkasan} isiClassName="grid gap-3">
        <div className="grid gap-0.5">
          <span className="text-sm text-muted-foreground">{t.murid}</span>
          <span className="font-medium">{namaMurid ?? t.belumDipilih}</span>
          {wali && <span className="text-xs text-muted-foreground">{t.wali(wali)}</span>}
        </div>
        <Separator />
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm" aria-live="polite">
          <dt className="text-muted-foreground">{t.subtotal}</dt><dd className="text-right tabular">{rupiah(jumlahSah ? j : 0)}</dd>
          <dt className="text-muted-foreground">{t.diskon}</dt><dd className="text-right tabular">{diskonRp > 0 && diskonSah ? `-${rupiah(diskonRp)}` : rupiah(0)}</dd>
        </dl>
        <Separator />
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium">{t.totalTagihan}</span>
          <span className="text-2xl font-semibold tracking-tight tabular">{rupiah(Math.max(0, netto))}</span>
        </div>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />{t.info}</p>
        <Galat teks={aksi.galat} />
        <Konfirmasi pesan={t.konfirmasi(rupiah(Math.max(0, netto)), namaMurid, wali)}
          yaLabel={t.ya} sibuk={aksi.sibuk} onYa={kirim}>
          {minta => <Tombol varian="utama" besar penuh sibuk={aksi.sibuk} onClick={() => { setCoba(true); if (!ada) minta(); }}>{t.ya}</Tombol>}
        </Konfirmasi>
      </Bagian>
    </aside>
  </form>;
}

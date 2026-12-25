/* Settings tab: title, sections, participants, shuffling, when results show, points. */
import { useEffect, useMemo, useState } from 'react';
import { patch } from '../../api';
import { Bagian, Galat, Isian, Tombol, useAksi, useSaya, useToast } from '../../ui';
import { useT } from '@/i18n';
import { Sakelar } from '../lainnya/umum';
import type { TampilHasil, TryoutDetail } from './bersama';
import { bagianKeApi, bagianSah, EditorBagian, PilihPeserta, type BagianForm } from './FormTryout';

const keForm = (d: TryoutDetail): BagianForm[] => d.bagian.map(b => ({ id: b.id, judul: b.judul, durasiMenit: String(b.durasiMenit) }));
const sama = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function TabPengaturan({ d, muat }: { d: TryoutDetail; muat: () => Promise<void> }) {
  const t = useT();
  const p = t.tryout.pengaturan;
  const f = t.tryout.form;
  const { tampil } = useToast();
  const simpan = useAksi();
  const [judul, setJudul] = useState(d.judul);
  const [mapel, setMapel] = useState(d.mapel ?? '');
  const [petunjuk, setPetunjuk] = useState(d.petunjuk ?? '');
  const [bagian, setBagian] = useState<BagianForm[]>(() => keForm(d));
  const kunciAwal = d.peserta.flatMap(x => x.muridId ? [x.muridId] : []).sort().join(',');
  const muridAwal = useMemo(() => (kunciAwal ? kunciAwal.split(',') : []), [kunciAwal]);
  const [kelasIds, setKelasIds] = useState<string[]>([]);
  const [muridIds, setMuridIds] = useState<string[]>(muridAwal);
  const [acakSoal, setAcakSoal] = useState(d.acakSoal);
  const [acakOpsi, setAcakOpsi] = useState(d.acakOpsi);
  const [tampilHasil, setTampilHasil] = useState<TampilHasil>(d.tampilHasil);
  const [tampilPembahasan, setTampilPembahasan] = useState(d.tampilPembahasan);
  const [poin, setPoin] = useState({ benar: String(d.poinBenar), salah: String(d.poinSalah), kosong: String(d.poinKosong) });
  const [cek, setCek] = useState(false);
  const { pengelola } = useSaya();
  const [terbukaUmum, setTerbukaUmum] = useState(d.terbukaUmum ?? false);

  // Participants may change on the server (e.g. after duplicating); follow it while nothing is being edited here.
  useEffect(() => { setMuridIds(muridAwal); setKelasIds([]); }, [muridAwal]);

  const mulai = d.peserta.flatMap(x => x.mulaiPada && x.muridId ? [x.muridId] : []);
  const poinSah = Number(poin.benar) >= 1 && Number(poin.benar) <= 100 && Number(poin.salah) <= 0 && Number(poin.salah) >= -100 && Number(poin.kosong) <= 0 && Number(poin.kosong) >= -100
    && [poin.benar, poin.salah, poin.kosong].every(v => v.trim() !== '' && Number.isInteger(Number(v)));

  const kirim = async () => {
    setCek(true);
    if (!judul.trim() || !bagianSah(bagian) || !poinSah) return;
    const body: Record<string, unknown> = {
      judul: judul.trim(), mapel: mapel.trim() || null, petunjuk: petunjuk.trim() || null,
      acakSoal, acakOpsi, tampilHasil, tampilPembahasan, poinBenar: Number(poin.benar), poinSalah: Number(poin.salah), poinKosong: Number(poin.kosong),
    };
    if (pengelola && terbukaUmum !== (d.terbukaUmum ?? false)) body.terbukaUmum = terbukaUmum;
    if (!d.sudahDikerjakan && !sama(bagianKeApi(bagian), bagianKeApi(keForm(d)))) body.bagian = bagianKeApi(bagian);
    const muridBaru = [...new Set([...muridIds, ...mulai])].sort();
    if (kelasIds.length || !sama(muridBaru, muridAwal)) { body.jadwalIds = kelasIds; body.muridIds = muridBaru; }
    const r = await simpan.jalankan(() => patch(`/api/tryout/${d.id}`, body));
    if (r !== undefined) { tampil(p.tersimpan); setCek(false); await muat(); }
  };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Bagian judul={p.umum}>
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Isian label={f.judul} value={judul} maxLength={120} onChange={e => setJudul(e.target.value)} galat={cek && !judul.trim() ? f.galatJudul : null} />
          <Isian label={f.mapel} placeholder={f.mapelContoh} value={mapel} maxLength={80} onChange={e => setMapel(e.target.value)} />
        </div>
        <Isian jenis="teks-panjang" label={f.petunjuk} petunjuk={f.petunjukKet} value={petunjuk} maxLength={1000} rows={3} onChange={e => setPetunjuk(e.target.value)} />
        <EditorBagian nilai={bagian} onUbah={setBagian} terkunci={d.sudahDikerjakan} tampilGalat={cek} />
      </div>
    </Bagian>

    <Bagian judul={f.peserta}>
      <PilihPeserta kelasIds={kelasIds} muridIds={muridIds} onUbah={(k, m) => { setKelasIds(k); setMuridIds(m); }} terkunciIds={mulai} />
    </Bagian>

    {pengelola && <Bagian judul={t.calon.pengaturanTryout.judul} isiClassName="py-1 md:py-1">
      <Sakelar label={t.calon.pengaturanTryout.umum} ket={t.calon.pengaturanTryout.umumKet} checked={terbukaUmum} onChange={setTerbukaUmum} />
    </Bagian>}

    <Bagian judul={p.urutan} isiClassName="divide-y py-1 md:py-1">
      <Sakelar label={p.acakSoal} ket={p.acakSoalKet} checked={acakSoal} onChange={setAcakSoal} />
      <Sakelar label={p.acakOpsi} ket={p.acakOpsiKet} checked={acakOpsi} onChange={setAcakOpsi} />
    </Bagian>

    <Bagian judul={p.hasilJudul}>
      <div className="grid gap-4">
        <Isian jenis="pilih" label={p.tampilHasil} value={tampilHasil} onChange={e => setTampilHasil(e.target.value as TampilHasil)}>
          <option value="langsung">{p.langsung}</option>
          <option value="setelah_ditutup">{p.setelahDitutup}</option>
          <option value="tidak">{p.tidak}</option>
        </Isian>
        <Sakelar label={p.tampilPembahasan} ket={p.tampilPembahasanKet} checked={tampilPembahasan} onChange={setTampilPembahasan} disabled={tampilHasil === 'tidak'} className="py-0" />
      </div>
    </Bagian>

    <Bagian judul={p.poin} ket={p.poinKet}>
      <div className="grid grid-cols-3 gap-3">
        <Isian label={p.poinBenar} type="number" inputMode="numeric" min={1} max={100} value={poin.benar} onChange={e => setPoin({ ...poin, benar: e.target.value })} className="tabular" />
        <Isian label={p.poinSalah} type="number" min={-100} max={0} value={poin.salah} onChange={e => setPoin({ ...poin, salah: e.target.value })} className="tabular" />
        <Isian label={p.poinKosong} type="number" min={-100} max={0} value={poin.kosong} onChange={e => setPoin({ ...poin, kosong: e.target.value })} className="tabular" />
      </div>
      {cek && !poinSah && <p className="mt-2 text-sm text-destructive">{p.poinKet}</p>}
    </Bagian>

    <Galat teks={simpan.galat} />
    <div className="flex justify-end"><Tombol varian="utama" besar sibuk={simpan.sibuk} onClick={() => void kirim()} className="w-full sm:w-auto">{p.simpan}</Tombol></div>
  </div>;
}

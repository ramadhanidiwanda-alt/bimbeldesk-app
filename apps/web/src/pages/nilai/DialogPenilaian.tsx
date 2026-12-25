/* One assessment: add (by hand or from a tryout), edit, delete. */
import { useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { hapus, patch, post } from '../../api';
import { Alur, Galat, Isian, Konfirmasi, Tombol, useAksi, useData, useToast } from '../../ui';
import { angka, angkaWajib, type Komponen, type Penilaian } from './bersama';

export type SasaranPenilaian = { komponen: Komponen } | { penilaian: Penilaian };
interface HasilAmbil { penilaianId: string; terisi: number; tanpaHasil: string[] }

export function DialogPenilaian({ sasaran, tutup, selesai }: { sasaran: SasaranPenilaian; tutup: () => void; /** the id of a new or refreshed assessment */ selesai: (id?: string) => void }) {
  const t = useT();
  const x = t.nilai.penilaian;
  const { tampil } = useToast();
  const lama = 'penilaian' in sasaran ? sasaran.penilaian : null;
  const komponen = 'komponen' in sasaran ? sasaran.komponen : null;
  const [cara, setCara] = useState<'sendiri' | 'tryout'>('sendiri');
  const [f, setF] = useState({ nama: lama?.nama ?? '', tanggal: lama?.tanggal ?? '', maks: lama ? angka(lama.maks) : '100' });
  const [tryoutId, setTryoutId] = useState('');
  const [cek, setCek] = useState(false);
  const aksi = useAksi();
  const tryout = useData<{ id: string; judul: string; status: string }[]>(cara === 'tryout' ? '/api/tryout' : null);
  const pilihan = tryout.data?.filter(r => r.status !== 'draf') ?? [];
  const maks = angkaWajib(f.maks, 1, 1000);

  const kabari = (h: HasilAmbil) => { tampil(`${x.diambil(h.terisi)}${h.tanpaHasil.length ? ` ${x.tanpaHasil(h.tanpaHasil.slice(0, 5).join(', ') + (h.tanpaHasil.length > 5 ? ` (+${h.tanpaHasil.length - 5})` : ''))}` : ''}`, h.tanpaHasil.length ? { jenis: 'info', durasi: 10_000 } : {}); selesai(h.penilaianId); };
  const simpan = async () => {
    setCek(true);
    if (cara === 'tryout') {
      if (!tryoutId) return;
      const h = await aksi.jalankan(() => post<HasilAmbil>(`/api/komponen-nilai/${komponen!.id}/tryout`, { tryoutId }));
      if (h) kabari(h);
      return;
    }
    if (!f.nama.trim() || maks === undefined) return;
    const badan = { nama: f.nama.trim(), tanggal: f.tanggal || null, maks };
    const r = await aksi.jalankan(async () => (lama ? (await patch(`/api/penilaian/${lama.id}`, badan), { id: lama.id }) : post<{ id: string }>(`/api/komponen-nilai/${komponen!.id}/penilaian`, badan)));
    if (r) { tampil(x.tersimpan); selesai(r.id); }
  };
  const buang = async () => { if (await aksi.jalankan(async () => { await hapus(`/api/penilaian/${lama!.id}`); return true; })) { tampil(x.dihapus); selesai(); } };
  const ambilLagi = async () => { const h = await aksi.jalankan(() => post<HasilAmbil>(`/api/penilaian/${lama!.id}/tryout`)); if (h) kabari(h); };

  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={lama ? x.judulUbah : x.judulBaru(komponen!.nama)}
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={cara === 'tryout' && !tryoutId} onClick={() => void simpan()}>{cara === 'tryout' ? x.ambil : t.umum.simpan}</Tombol></>}>
    {!lama && <Alur label={x.judulBaru(komponen!.nama)} value={cara} onChange={setCara} pilihan={[{ nilai: 'sendiri', label: t.nilai.mapel.isiNilai }, { nilai: 'tryout', label: x.dariTryout }]} />}
    {cara === 'tryout' ? <>
      {tryout.data && !pilihan.length ? <p className="text-sm text-muted-foreground">{x.tryoutKosong}</p>
        : <Isian jenis="pilih" label={x.tryout} petunjuk={x.tryoutKet} value={tryoutId} onChange={e => setTryoutId(e.target.value)}><option value="" disabled>-</option>{pilihan.map(r => <option key={r.id} value={r.id}>{r.judul}</option>)}</Isian>}
      <Galat teks={tryout.galat} />
    </> : <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void simpan(); }}>
      <Isian label={x.nama} placeholder={x.namaContoh} maxLength={60} autoFocus value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} galat={cek && !f.nama.trim() ? x.namaKosong : null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={x.maks} inputMode="decimal" value={f.maks} onChange={e => setF({ ...f, maks: e.target.value })} petunjuk={x.maksKet} galat={maks === undefined ? x.maksGalat : null} />
        <IsianTanggal label={x.tanggal} value={f.tanggal} onChange={v => setF({ ...f, tanggal: v })} />
      </div>
      <button type="submit" hidden />
    </form>}
    <Galat teks={aksi.galat} />
    {lama && <div className="flex flex-wrap gap-2 border-t pt-4">
      {lama.tryoutId && <Tombol sibuk={aksi.sibuk} onClick={() => void ambilLagi()}><RefreshCw className="size-4" />{x.ambilLagi}</Tombol>}
      <Konfirmasi bahaya pesan={x.hapusPesan(lama.nama)} yaLabel={x.hapus} onYa={buang}>{minta => <Tombol varian="hantu" className="text-destructive" onClick={minta}><Trash2 className="size-4" />{x.hapus}</Tombol>}</Konfirmasi>
    </div>}
  </DialogResponsif>;
}

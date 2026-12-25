/* Class settings: predicate thresholds, the remedial rule, and which tutors may work in the class. */
import { useState } from 'react';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { PilihBanyak } from '@/components/pola/Pilih';
import { useT } from '@/i18n';
import { patch, put } from '../../api';
import { Galat, Isian, Tombol, useAksi, useData, useToast } from '../../ui';
import { angka, angkaWajib, type Kelas } from './bersama';
import { PilihanKartu } from './PilihanKartu';

interface P { k: Kelas; tutup: () => void; selesai: () => void }

export function DialogAturan({ k, tutup, selesai }: P) {
  const t = useT();
  const x = t.nilai.aturan;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [f, setF] = useState({ a: angka(k.ambang.a), b: angka(k.ambang.b), c: angka(k.ambang.c) });
  const [aturan, setAturan] = useState(k.aturanRemedial);
  const n = { a: angkaWajib(f.a, 0, 100), b: angkaWajib(f.b, 0, 100), c: angkaWajib(f.c, 0, 100) };
  const lengkap = n.a !== undefined && n.b !== undefined && n.c !== undefined;
  const sah = lengkap && n.a! > n.b! && n.b! > n.c!;
  const simpan = async () => { if (sah && await aksi.jalankan(async () => { await patch(`/api/kelas-nilai/${k.id}`, { ambang: n, aturanRemedial: aturan }); return true; })) { tampil(x.tersimpan); selesai(); } };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.judul} kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!sah} onClick={() => void simpan()}>{t.umum.simpan}</Tombol></>}>
    <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-semibold">{x.predikat}</legend>
      <div className="grid grid-cols-3 gap-3">{(['a', 'b', 'c'] as const).map(h => <Isian key={h} label={x.huruf(h.toUpperCase())} inputMode="decimal" value={f[h]} onChange={e => setF({ ...f, [h]: e.target.value })} galat={n[h] === undefined ? t.nilai.mapel.kkmGalat : null} />)}</div>
      <p className={lengkap && !sah ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>{lengkap && !sah ? x.urut : x.predikatKet}</p>
    </fieldset>
    <PilihanKartu label={x.remedial} value={aturan} onChange={v => setAturan(v as typeof aturan)} pilihan={[{ nilai: 'maks_kkm', ...x.kkm }, { nilai: 'penuh', ...x.penuh }]} />
    <Galat teks={aksi.galat} />
  </DialogResponsif>;
}

export function DialogTutor({ k, tutup, selesai }: P) {
  const t = useT();
  const x = t.nilai.tutor;
  const { tampil } = useToast();
  const aksi = useAksi();
  const tim = useData<{ id: string; nama: string; peran: string; aktif: boolean }[]>('/api/tim');
  const [pilih, setPilih] = useState(k.tutor.map(q => q.id));
  const tutor = tim.data?.filter(a => a.peran === 'tutor' && (a.aktif || pilih.includes(a.id))) ?? [];
  const simpan = async () => { if (await aksi.jalankan(async () => { await put(`/api/kelas-nilai/${k.id}/tutor`, { tutorIds: pilih }); return true; })) { tampil(x.tersimpan); selesai(); } };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.judul} ket={x.ket} kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!tim.data} onClick={() => void simpan()}>{t.umum.simpan}</Tombol></>}>
    {tim.data && !tutor.length ? <p className="text-sm text-muted-foreground">{x.kosong}</p> : <PilihBanyak label={x.pilih} opsi={tutor.map(a => ({ nilai: a.id, label: a.nama, avatar: a.nama }))} value={pilih} onChange={setPilih} />}
    <Galat teks={tim.galat ?? aksi.galat} />
  </DialogResponsif>;
}

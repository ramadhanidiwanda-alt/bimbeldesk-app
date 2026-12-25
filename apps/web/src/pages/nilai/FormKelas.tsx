/* Class details: a new class (optionally copied from another one) or changing an existing one. */
import { useState } from 'react';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { hariIni, patch, post } from '../../api';
import { Isian, Tombol, useAksi, useSaya, useToast } from '../../ui';
import { GalatPaket } from '../langganan/NaikPaket';
import type { KelasInti, KelasRingkas } from './bersama';

/** The school year runs from July; both the coming and the past one can be chosen. */
export function semesterKini() { const [y, m] = hariIni().split('-').map(Number) as [number, number]; const awal = m >= 7 ? y : y - 1; return { tahunAjaran: `${awal}/${awal + 1}`, semester: m >= 7 ? 1 : 2 } as const; }
const tahunPilihan = (punya?: string) => { const a = Number(semesterKini().tahunAjaran.slice(0, 4)); return [...new Set([a + 1, a, a - 1, a - 2].map(y => `${y}/${y + 1}`).concat(punya ?? []))].sort().reverse(); };

export function FormKelas({ kelas, lain = [], tutup, selesai }: { kelas?: KelasInti; /** classes to copy from */ lain?: KelasRingkas[]; tutup: () => void; selesai: (id: string) => void }) {
  const t = useT();
  const x = t.nilai.formKelas;
  const { saya } = useSaya();
  const { tampil } = useToast();
  const simpan = useAksi();
  const [cek, setCek] = useState(false);
  const [salinDari, setSalinDari] = useState('');
  const [f, setF] = useState({ nama: kelas?.nama ?? '', tahunAjaran: kelas?.tahunAjaran ?? semesterKini().tahunAjaran, semester: String(kelas?.semester ?? semesterKini().semester), tingkat: kelas?.tingkat ?? '', sekolah: kelas?.sekolah ?? '', waliKelas: kelas?.waliKelas ?? (saya.guruSekolah ? saya.namaPengguna : '') });
  const ubah = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const pilihSalin = (id: string) => {
    setSalinDari(id);
    const a = lain.find(l => l.id === id);
    if (a) setF(s => ({ ...s, nama: s.nama || a.nama, tingkat: a.tingkat ?? '', sekolah: a.sekolah ?? '', waliKelas: a.waliKelas ?? '' }));
  };
  const kirim = async () => {
    setCek(true);
    if (!f.nama.trim()) return;
    const badan = { nama: f.nama.trim(), tahunAjaran: f.tahunAjaran, semester: Number(f.semester), tingkat: f.tingkat.trim() || null, sekolah: f.sekolah.trim() || null, waliKelas: f.waliKelas.trim() || null };
    const r = await simpan.jalankan(async () => (kelas ? (await patch(`/api/kelas-nilai/${kelas.id}`, badan), { id: kelas.id }) : post<{ id: string }>('/api/kelas-nilai', { ...badan, ...salinDari ? { salinDari } : {} })));
    if (r) { tampil(kelas ? x.tersimpan : x.dibuat); selesai(r.id); }
  };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={kelas ? x.judulUbah : x.judulBaru} ket={kelas ? undefined : x.ketBaru} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={simpan.sibuk} onClick={() => void kirim()}>{kelas ? t.umum.simpan : x.simpan}</Tombol></>}>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void kirim(); }}>
      {!kelas && lain.length > 0 && <Isian jenis="pilih" label={x.salin} petunjuk={x.salinKet} value={salinDari} onChange={e => pilihSalin(e.target.value)}>
        <option value="">{x.salinTidak}</option>{lain.map(l => <option key={l.id} value={l.id}>{`${l.nama}, ${t.nilai.tahun(l.tahunAjaran, t.nilai.semester[l.semester]!)}`}</option>)}
      </Isian>}
      <Isian label={x.nama} placeholder={x.namaContoh} maxLength={60} autoFocus value={f.nama} onChange={ubah('nama')} galat={cek && !f.nama.trim() ? x.namaKosong : null} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Isian jenis="pilih" label={x.tahunAjaran} value={f.tahunAjaran} onChange={ubah('tahunAjaran')}>{tahunPilihan(kelas?.tahunAjaran).map(y => <option key={y} value={y}>{y}</option>)}</Isian>
        <Isian jenis="pilih" label={x.semester} value={f.semester} onChange={ubah('semester')}>{[1, 2].map(s => <option key={s} value={String(s)}>{t.nilai.semester[s]}</option>)}</Isian>
        <Isian label={x.tingkat} placeholder={x.tingkatContoh} maxLength={40} value={f.tingkat} onChange={ubah('tingkat')} />
        <Isian label={x.wali} petunjuk={x.waliKet} maxLength={120} value={f.waliKelas} onChange={ubah('waliKelas')} />
      </div>
      <Isian label={x.sekolah} petunjuk={x.sekolahKet(saya.nama)} maxLength={120} value={f.sekolah} onChange={ubah('sekolah')} />
      <button type="submit" hidden />
    </form>
    <GalatPaket teks={simpan.galat} kode={simpan.kode} detail={simpan.detail} />
  </DialogResponsif>;
}

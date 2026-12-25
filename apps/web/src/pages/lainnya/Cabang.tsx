// Branches: switch the session to another institution the user belongs to, and the owner's
// "Add branch" dialog. Each branch is its own institution; the server checks membership.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { post } from '../../api';
import { Isian, Tombol, useAksi } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { GalatPaket } from '../langganan/NaikPaket';

/**
 * Move the session to another branch, then reload the whole app on Home: nothing from the previous
 * branch (cached lists, open forms, table state) may stay on screen.
 */
export async function pindahCabang(lembagaId: string) {
  await post('/api/saya/lembaga', { lembagaId });
  window.location.assign('/tugas');
}

/** Owner only. The new branch copies mode, time zone and settings; it starts with no data. */
export default function TambahCabang({ tutup }: { tutup: () => void }) {
  const x = useT().shell.cabang;
  const aksi = useAksi();
  const [nama, setNama] = useState('');
  const [kota, setKota] = useState('');
  const [salah, setSalah] = useState<string | null>(null);
  const nav = useNavigate();

  const kirim = async (e?: FormEvent) => {
    e?.preventDefault();
    if (nama.trim().length < 2) { setSalah(x.namaKosong); return; }
    setSalah(null);
    const dibuat = await aksi.jalankan(() => post<{ id: string }>('/api/cabang', { nama: nama.trim(), ...(kota.trim() ? { kota: kota.trim() } : {}) }));
    if (!dibuat) return;
    // The branch exists now. If opening it fails, reload anyway (it is in the branch menu) instead of
    // leaving the form up, where pressing the button again would create a second branch.
    await pindahCabang(dibuat.id).catch(() => window.location.assign('/tugas'));
  };

  return <DialogResponsif buka setBuka={b => { if (!b && !aksi.sibuk) tutup(); }} judul={x.tambahJudul} ket={x.tambahKet} lebar="sm"
    kaki={<>
      <Tombol onClick={tutup} disabled={aksi.sibuk}>{x.batal}</Tombol>
      <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{x.buat}</Tombol>
    </>}>
    <form onSubmit={e => void kirim(e)} className="grid gap-4">
      <Isian label={x.nama} value={nama} galat={salah} autoComplete="off" maxLength={120} onChange={e => setNama(e.target.value)} />
      <Isian label={x.kota} value={kota} autoComplete="off" maxLength={80} onChange={e => setKota(e.target.value)} />
      {/* Billing on: more institutions than the plan allows get an upgrade prompt (PERLU_PRO). */}
      <GalatPaket teks={aksi.galat} kode={aksi.kode} detail={aksi.detail} onKe={() => { tutup(); nav('/harga'); }} />
      <button type="submit" hidden disabled={aksi.sibuk} />
    </form>
  </DialogResponsif>;
}

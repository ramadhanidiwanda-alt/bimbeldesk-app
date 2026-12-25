import { useState, type FormEvent } from 'react';
import { patch } from '../../api';
import { Galat, Isian, Tombol, useAksi, useSaya, useToast } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '../../i18n';

/** Change your own display name from the account menu (greeting, account menu, team list). Every role can. */
export default function UbahNama({ tutup }: { tutup: () => void }) {
  const t = useT();
  const n = t.shell.ubahNama;
  const { saya, muat } = useSaya();
  const { tampil } = useToast();
  const aksi = useAksi();
  const [nama, setNama] = useState(saya.namaPengguna);
  const [sentuh, setSentuh] = useState(false);
  const bersih = nama.trim();
  // maxLength on the field keeps it at 120; the server checks again.
  const salah = !bersih ? n.kosong : null;
  const kirim = async (e?: FormEvent) => {
    e?.preventDefault();
    setSentuh(true);
    if (salah) return;
    if (bersih === saya.namaPengguna) { tutup(); return; }
    if (await aksi.jalankan(() => patch('/api/saya', { nama: bersih }))) {
      await muat();
      tampil(n.berhasil);
      tutup();
    }
  };
  return <DialogResponsif buka setBuka={b => { if (!b && !aksi.sibuk) tutup(); }} judul={n.judul} ket={n.ket} lebar="sm"
    kaki={<>
      <Tombol onClick={tutup} disabled={aksi.sibuk}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{t.umum.simpan}</Tombol>
    </>}>
    <form onSubmit={e => void kirim(e)} className="grid gap-4">
      <Isian label={n.label} value={nama} autoComplete="name" maxLength={120} autoFocus galat={sentuh ? salah : null} onChange={e => setNama(e.target.value)} />
      <Galat teks={aksi.galat} />
      <button type="submit" hidden disabled={aksi.sibuk} />
    </form>
  </DialogResponsif>;
}

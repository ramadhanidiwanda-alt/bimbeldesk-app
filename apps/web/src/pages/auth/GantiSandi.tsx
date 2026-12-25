import { useEffect, useState, type FormEvent } from 'react';
import { get, post } from '../../api';
import { Galat, Tombol, useAksi, useToast } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '../../i18n';
import { KataSandi, MeterSandi } from './AuthLayout';

/**
 * Change your own password from the account menu. Other devices are signed out automatically.
 * An account made with Google has no password yet (`adaSandi` false) and sets its first one.
 */
export default function GantiSandi({ tutup, adaSandi: diberi, berhasil }: { tutup: () => void; adaSandi?: boolean | undefined; berhasil?: () => void }) {
  // Not known yet (the menu's request is still running): ask, and assume a password until told otherwise.
  const [dimuat, setDimuat] = useState<boolean | undefined>(undefined);
  useEffect(() => { if (diberi === undefined) get<{ sandi: boolean }>('/api/saya/cara-masuk').then(r => setDimuat(r.sandi), () => {}); }, [diberi]);
  const adaSandi = diberi ?? dimuat ?? true;
  const t = useT();
  const a = t.auth.ganti;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [lama, setLama] = useState('');
  const [baru, setBaru] = useState('');
  const [sentuh, setSentuh] = useState(false);
  const salah = baru.length < 8 ? t.auth.kataSandi.terlaluPendek : null;
  const kirim = async (e?: FormEvent) => {
    e?.preventDefault();
    setSentuh(true);
    if (salah || (adaSandi && !lama)) return;
    if (await aksi.jalankan(() => post('/api/auth/ganti-sandi', adaSandi ? { sandiLama: lama, sandiBaru: baru } : { sandiBaru: baru }))) {
      tampil(adaSandi ? a.berhasil : a.buatBerhasil);
      berhasil?.();
      tutup();
    }
  };
  return <DialogResponsif buka setBuka={b => { if (!b && !aksi.sibuk) tutup(); }} judul={adaSandi ? a.judul : a.buatJudul} ket={adaSandi ? a.ket : a.buatKet} lebar="sm"
    kaki={<>
      <Tombol onClick={tutup} disabled={aksi.sibuk}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{t.umum.simpan}</Tombol>
    </>}>
    <form onSubmit={e => void kirim(e)} className="grid gap-4">
      {adaSandi && <KataSandi label={a.lama} value={lama} onChange={setLama} />}
      <KataSandi baru label={a.baru} value={baru} onChange={setBaru} petunjuk={t.auth.kataSandi.minimal} galat={sentuh ? salah : null} bawah={<MeterSandi sandi={baru} />} />
      <Galat teks={aksi.galat} />
      <button type="submit" hidden disabled={aksi.sibuk} />
    </form>
  </DialogResponsif>;
}

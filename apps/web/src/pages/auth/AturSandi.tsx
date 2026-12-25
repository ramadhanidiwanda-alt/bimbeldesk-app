import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { LinkIcon } from 'lucide-react';
import { ApiError, get, pesanGalat, post, tglJam } from '../../api';
import { Galat, Kosong, Memuat, Tombol, useAksi } from '../../ui';
import { useT } from '../../i18n';
import { AuthLayout, KataSandi, MeterSandi } from './AuthLayout';

interface InfoTautan { nama: string; lembagaNama: string; tujuan: 'undangan' | 'atur_ulang'; berlakuSampai: string; }

/** Public page opened from a WhatsApp link: creates a password (invite) or replaces a forgotten one (reset). */
export default function AturSandi() {
  const { token = '' } = useParams();
  const t = useT();
  const a = t.auth.tautan;
  const nav = useNavigate();
  const [info, setInfo] = useState<InfoTautan | null>(null);
  const [tidakBerlaku, setTidakBerlaku] = useState(false);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);
  const [sandi, setSandi] = useState('');
  const [ulang, setUlang] = useState('');
  const [sentuh, setSentuh] = useState(false);
  const simpan = useAksi();

  const muat = () => {
    setGalatMuat(null);
    get<InfoTautan>(`/api/auth/tautan/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch(e => { if (e instanceof ApiError && (e.status === 404 || e.status === 429)) setTidakBerlaku(e.status === 404); setGalatMuat(pesanGalat(e)); });
  };
  useEffect(muat, [token]);
  // Once the link is proven invalid, the token does not need to stay in the browser history.
  useEffect(() => { if (tidakBerlaku) window.history.replaceState(window.history.state, '', '/atur-sandi/tidak-berlaku'); }, [tidakBerlaku]);
  document.title = t.umum.judulHalaman(a.judulHalaman);

  const salah = sandi.length < 8 ? t.auth.kataSandi.terlaluPendek : null;
  const beda = ulang !== sandi ? a.tidakSama : null;
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    setSentuh(true);
    if (salah || beda) return;
    const ok = await simpan.jalankan(async () => {
      try { return await post('/api/auth/tautan/' + encodeURIComponent(token), { sandi }); }
      catch (err) { if (err instanceof ApiError && err.code === 'TAUTAN_TIDAK_BERLAKU') setTidakBerlaku(true); throw err; }
    });
    if (ok) nav('/tugas', { replace: true });
  };

  if (tidakBerlaku) return <AuthLayout judul={a.judul} ket={a.ketTautan}>
    <Kosong ikon={LinkIcon} judul={a.tidakBerlaku} ket={a.tidakBerlakuKet} aksi={<Tombol varian="utama" ke="/masuk">{a.keMasuk}</Tombol>} />
  </AuthLayout>;
  if (!info) return <AuthLayout judul={a.judul} ket={a.memeriksa}>
    {galatMuat ? <Galat teks={galatMuat} onCobaLagi={muat} /> : <Memuat jumlah={1} />}
  </AuthLayout>;

  const undangan = info.tujuan === 'undangan';
  return <AuthLayout judul={a.halo(info.nama)}
    ket={undangan ? a.ketUndangan(info.lembagaNama) : a.ketAturUlang(info.lembagaNama)}>
    <form className="grid gap-4" onSubmit={kirim} noValidate>
      <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
        {undangan ? a.jenis.undangan : a.jenis.aturUlang}{a.berlakuSampai}<span className="font-medium text-foreground tabular">{tglJam(info.berlakuSampai)}</span>{a.sekali}
      </p>
      <KataSandi baru label={a.sandiBaru} value={sandi} onChange={setSandi} petunjuk={t.auth.kataSandi.minimal} galat={sentuh ? salah : null} bawah={<MeterSandi sandi={sandi} />} />
      <KataSandi baru label={a.ulangi} value={ulang} onChange={setUlang} galat={sentuh ? beda : null} />
      <Galat teks={simpan.galat} />
      <Tombol type="submit" varian="utama" besar penuh sibuk={simpan.sibuk} disabled={!sandi || !ulang}>{a.simpan}</Tombol>
    </form>
  </AuthLayout>;
}

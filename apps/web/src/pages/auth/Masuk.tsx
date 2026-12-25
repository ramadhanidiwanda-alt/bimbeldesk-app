import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { FlaskConical } from 'lucide-react';
import { post } from '../../api';
import { Galat, Isian, Tombol, useAksi } from '../../ui';
import { useBahasa, useT } from '../../i18n';
import { useTurnstile } from '@/components/pola/Turnstile';
import { AuthLayout, KataSandi } from './AuthLayout';
import { TombolGoogle, useGalatGoogle, usePendaftaran } from './Google';

export default function Masuk() {
  const nav = useNavigate();
  const t = useT();
  const { bahasa } = useBahasa();
  const a = t.auth.masuk;
  const [email, setEmail] = useState('');
  const [sandi, setSandi] = useState('');
  const masuk = useAksi();
  const demo = useAksi();
  const daftar = usePendaftaran();
  // Only the demo is behind Turnstile here: signing in has its own rate limits.
  const cekDemo = useTurnstile(daftar ? daftar.turnstile : undefined, 'demo');
  const galatGoogle = useGalatGoogle();
  const untukVerifikasi = new URLSearchParams(location.search).get('kembali')?.startsWith('/api/auth/verify-email?') ?? false;
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (!await masuk.jalankan(() => post('/api/auth/masuk', { email: email.trim(), sandi }))) return;
    // Back to an email verification link that needed a signed-in session (only that path is followed).
    const kembali = new URLSearchParams(location.search).get('kembali');
    if (kembali?.startsWith('/api/auth/verify-email?')) location.assign(kembali);
    else nav('/tugas', { replace: true });
  };
  const cobaDemo = async () => {
    if (await demo.jalankan(() => post('/api/auth/demo', { bahasa }, cekDemo.header()))) nav('/tugas', { replace: true });
    else cekDemo.reset();
  };
  document.title = t.umum.judulHalaman(a.judulHalaman);
  return <AuthLayout judul={a.judul} ket={a.ket}
    kaki={<p className="text-center text-sm text-muted-foreground">{a.belumPunya} <Link to="/daftar" className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{a.daftar}</Link></p>}>
    {daftar?.google && <>
      <TombolGoogle />
      <Pemisah teks={a.atau} />
    </>}
    <Galat teks={galatGoogle} />
    {untukVerifikasi && <p className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">{t.auth.verifikasi.perluMasuk}</p>}
    <form className="grid gap-4" onSubmit={kirim} noValidate>
      <Isian label={a.email} type="email" autoComplete="email" inputMode="email" required value={email} onChange={e => setEmail(e.target.value)} />
      <KataSandi value={sandi} onChange={setSandi} bawah={<Link to="/lupa-sandi" className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{a.lupa}</Link>} />
      <Galat teks={masuk.galat} />
      <Tombol type="submit" varian="utama" besar penuh sibuk={masuk.sibuk} disabled={!email || !sandi}>{a.tombol}</Tombol>
    </form>

    <Pemisah teks={a.atau} />

    <div className="grid gap-2">
      <Galat teks={demo.galat} />
      {cekDemo.elemen}
      <Tombol besar penuh sibuk={demo.sibuk} disabled={!cekDemo.siap} onClick={cobaDemo}><FlaskConical />{a.demo}</Tombol>
      <p className="text-center text-sm text-muted-foreground">{a.demoKet}</p>
    </div>
  </AuthLayout>;
}

export function Pemisah({ teks }: { teks: string }) {
  return <div className="flex items-center gap-3 text-sm text-muted-foreground" role="separator" aria-label={teks}>
    <span className="h-px flex-1 bg-border" />{teks}<span className="h-px flex-1 bg-border" />
  </div>;
}

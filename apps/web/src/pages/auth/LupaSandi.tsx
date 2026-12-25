import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Mail, MessageCircle } from 'lucide-react';
import { get, post } from '../../api';
import { Galat, Isian, Tombol, useAksi } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useT } from '../../i18n';
import { useTurnstile } from '@/components/pola/Turnstile';
import { AuthLayout } from './AuthLayout';
import { usePendaftaran } from './Google';

/** The answer is always the same whether or not the account exists, so other people's emails cannot be guessed. */
export default function LupaSandi() {
  const t = useT();
  const a = t.auth.lupa;
  const [email, setEmail] = useState('');
  const [terkirim, setTerkirim] = useState(false);
  // Whether reset links go by email on this instance. Until known, or if the check fails, the copy names no channel.
  const [lewatEmail, setLewatEmail] = useState<boolean | null>(null);
  useEffect(() => { get<{ email: boolean }>('/api/auth/lupa-sandi').then(r => setLewatEmail(r.email === true), () => setLewatEmail(null)); }, []);
  const pilih = <T,>(email: T, wa: T, umum: T) => lewatEmail === null ? umum : lewatEmail ? email : wa;
  const minta = useAksi();
  const pendaftaran = usePendaftaran();
  const cek = useTurnstile(pendaftaran ? pendaftaran.turnstile : undefined, 'lupa-sandi');
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (await minta.jalankan(() => post('/api/auth/lupa-sandi', { email: email.trim() }, cek.header()))) setTerkirim(true);
    else cek.reset();
  };
  document.title = t.umum.judulHalaman(a.judulHalaman);
  return <AuthLayout judul={a.judul} ket={pilih(a.ket, a.ketWa, a.ketUmum)}
    kaki={<p className="text-center text-sm text-muted-foreground"><Link to="/masuk" className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{a.kembali}</Link></p>}>
    {terkirim
      ? <div className="grid gap-4">
          <Alert>
            {lewatEmail ? <Mail /> : <MessageCircle />}
            <AlertTitle>{a.diterima}</AlertTitle>
            <AlertDescription>{pilih(a.diterimaKet, a.diterimaKetWa, a.diterimaKetUmum)}</AlertDescription>
          </Alert>
          <p className="text-sm text-muted-foreground">{pilih(a.tidakTerima, a.tidakTerimaWa, a.tidakTerimaWa)}</p>
        </div>
      : <form className="grid gap-4" onSubmit={kirim} noValidate>
          <Isian label={a.email} type="email" autoComplete="email" inputMode="email" required value={email} onChange={e => setEmail(e.target.value)} />
          <Galat teks={minta.galat} />
          {cek.elemen}
          <Tombol type="submit" varian="utama" besar penuh sibuk={minta.sibuk} disabled={!email.trim() || !cek.siap}>{a.kirim}</Tombol>
        </form>}
  </AuthLayout>;
}

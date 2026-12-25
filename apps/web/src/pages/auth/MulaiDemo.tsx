// /demo starts the demo at once, so the "Try the demo" button on the marketing site needs one tap.
// ?bahasa=id|en picks the language (the website passes the visitor's choice).
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { post } from '../../api';
import { Galat, useAksi } from '../../ui';
import { bahasaSah, useBahasa, useT } from '../../i18n';
import { useTurnstile } from '@/components/pola/Turnstile';
import { AuthLayout } from './AuthLayout';
import { usePendaftaran } from './Google';

export default function MulaiDemo() {
  const nav = useNavigate();
  const t = useT();
  const [q] = useSearchParams();
  const { bahasa, ubah } = useBahasa();
  const demo = useAksi();
  // The language is settled first, so the Turnstile widget (when on) already speaks it.
  const [pilih] = useState(() => { const diminta = q.get('bahasa'); return bahasaSah(diminta) ? diminta : bahasa; });
  useEffect(() => { if (pilih !== bahasa) ubah(pilih); }, [pilih, bahasa, ubah]);
  const pendaftaran = usePendaftaran();
  const cek = useTurnstile(pendaftaran ? pendaftaran.turnstile : undefined, 'demo');
  // Starts once, as soon as a Turnstile token is in (at once when Turnstile is off).
  const mulai = useRef(false);
  useEffect(() => {
    if (mulai.current || !cek.siap) return;
    mulai.current = true;
    void demo.jalankan(() => post('/api/auth/demo', { bahasa: pilih }, cek.header())).then(ok => { if (ok) nav('/tugas', { replace: true }); });
  }, [cek, pilih, demo, nav]);
  return <AuthLayout judul={t.auth.masuk.demo} ket={t.auth.masuk.demoKet}>
    <div className="grid gap-3">
      {!demo.galat && cek.elemen}
      <Galat teks={demo.galat} />
      {demo.galat && <Link to="/masuk" className="text-sm font-medium text-primary underline-offset-4 hover:underline">{t.auth.daftar.masuk}</Link>}
    </div>
  </AuthLayout>;
}

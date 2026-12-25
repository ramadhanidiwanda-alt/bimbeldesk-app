import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { School, User, Users } from 'lucide-react';
import { post } from '../../api';
import { Galat, Isian, Tombol, useAksi } from '../../ui';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useBahasa, useT } from '../../i18n';
import { AuthLayout, KataSandi, MeterSandi } from './AuthLayout';
import { useTurnstile } from '@/components/pola/Turnstile';
import { TombolGoogle, useGalatGoogle, usePendaftaran } from './Google';
import { Pemisah } from './Masuk';

const tautan = 'font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring';

export default function Daftar() {
  const nav = useNavigate();
  const t = useT();
  const a = t.auth.daftar;
  const { bahasa } = useBahasa();
  const [f, setF] = useState({ nama: '', email: '', sandi: '', namaLembaga: '', kota: '', nomorWa: '' });
  const [mode, setMode] = useState<'privat' | 'bimbel' | 'guru'>('privat');
  const daftar = useAksi();
  const demo = useAksi();
  // Sign-up gate: 'terbuka' (open), 'undangan' (invite code) or 'tutup' (closed, demo only).
  const pendaftaran = usePendaftaran();
  const gerbang = pendaftaran?.status ?? null;
  const google = pendaftaran?.google ?? false;
  // Turnstile (bot check): one widget per button, since a token is good for one request only.
  const siteKey = pendaftaran ? pendaftaran.turnstile : undefined;
  const cekForm = useTurnstile(siteKey, 'daftar');
  const cekGoogle = useTurnstile(siteKey, 'daftar-google');
  const cekDemo = useTurnstile(siteKey, 'demo');
  const [kode, setKode] = useState('');
  const galatGoogle = useGalatGoogle();
  const ubah = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const [sentuh, setSentuh] = useState<Record<string, boolean>>({});
  const blur = (k: string) => () => setSentuh(s => ({ ...s, [k]: true }));
  const guru = mode === 'guru';
  const salah = {
    nama: !f.nama.trim() ? a.galat.nama : null,
    email: !/^\S+@\S+\.\S+$/.test(f.email.trim()) ? a.galat.email : null,
    sandi: f.sandi.length < 8 ? t.auth.kataSandi.terlaluPendek : null,
    namaLembaga: f.namaLembaga.trim().length < 2 ? (guru ? a.galatSekolah : a.galat.namaLembaga) : null,
    kode: gerbang === 'undangan' && !kode.trim() ? a.kodeKosong : null,
  };
  const lihat = (k: keyof typeof salah) => (sentuh[k] ? salah[k] : null);
  const waSalah = f.nomorWa !== '' && !nomorWaSah(f.nomorWa);
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (Object.values(salah).some(Boolean) || waSalah) { setSentuh({ nama: true, email: true, sandi: true, namaLembaga: true, kode: true }); return; }
    const badan = {
      nama: f.nama.trim(), email: f.email.trim(), sandi: f.sandi, namaLembaga: f.namaLembaga.trim(), bahasa,
      // A school teacher is a one-person institution that starts at the grades (guru_sekolah).
      ...(guru ? { mode: 'privat', guruSekolah: true } : { mode }),
      ...(f.kota.trim() ? { kota: f.kota.trim() } : {}), ...(f.nomorWa.trim() ? { nomorWa: f.nomorWa.trim() } : {}),
      ...(gerbang === 'undangan' ? { kodeUndangan: kode.trim() } : {}),
    };
    if (await daftar.jalankan(() => post('/api/auth/daftar', badan, cekForm.header()))) nav(guru ? '/nilai' : '/kenalan', { replace: true });
    else cekForm.reset();
  };
  document.title = t.umum.judulHalaman(a.judulHalaman);
  const pilihan = [
    { nilai: 'privat' as const, judul: a.privat.judul, ket: a.privat.ket, ikon: User },
    { nilai: 'bimbel' as const, judul: a.bimbel.judul, ket: a.bimbel.ket, ikon: Users },
    { nilai: 'guru' as const, judul: a.guru.judul, ket: a.guru.ket, ikon: School },
  ];
  if (gerbang === 'tutup') return <AuthLayout judul={a.ditutupJudul} ket={a.ditutupKet}
    kaki={<p className="text-center text-sm text-muted-foreground">{a.sudahPunya} <Link to="/masuk" className={tautan}>{a.masuk}</Link></p>}>
    <div className="grid gap-3">
      <Galat teks={galatGoogle} />
      <Galat teks={demo.galat} />
      {cekDemo.elemen}
      <Tombol varian="utama" besar penuh sibuk={demo.sibuk} disabled={!cekDemo.siap} onClick={async () => { if (await demo.jalankan(() => post('/api/auth/demo', { bahasa }, cekDemo.header()))) nav('/tugas', { replace: true }); else cekDemo.reset(); }}>{a.cobaDemo}</Tombol>
    </div>
  </AuthLayout>;
  return <AuthLayout judul={a.judul} ket={a.ket}
    kaki={<p className="text-center text-sm text-muted-foreground">{a.sudahPunya} <Link to="/masuk" className={tautan}>{a.masuk}</Link></p>}>
    {google && <>
      <div className="grid gap-2">
        <TombolGoogle daftar gerbang={cekGoogle} />
        {gerbang === 'undangan' && <p className="text-center text-sm text-muted-foreground">{t.auth.google.kodeNanti}</p>}
      </div>
      <Pemisah teks={t.auth.masuk.atau} />
    </>}
    <Galat teks={galatGoogle} />
    <form className="grid gap-6" onSubmit={kirim} noValidate>
      {gerbang === 'undangan' && <Isian label={a.kodeUndangan} autoComplete="off" required value={kode} onChange={e => setKode(e.target.value)} onBlur={blur('kode')} galat={lihat('kode')} petunjuk={a.petunjukKode} />}
      <fieldset className="grid gap-4">
        <legend className="mb-3 text-sm font-semibold">{a.akunAnda}</legend>
        <Isian label={a.nama} autoComplete="name" required value={f.nama} onChange={ubah('nama')} onBlur={blur('nama')} galat={lihat('nama')} />
        <Isian label={a.email} type="email" autoComplete="email" inputMode="email" required value={f.email} onChange={ubah('email')} onBlur={blur('email')} galat={lihat('email')} />
        <KataSandi baru value={f.sandi} onChange={v => setF(s => ({ ...s, sandi: v }))} onBlur={blur('sandi')} petunjuk={t.auth.kataSandi.minimal} galat={lihat('sandi')} bawah={<MeterSandi sandi={f.sandi} />} />
      </fieldset>

      <fieldset className="grid gap-4 border-t pt-6">
        <legend className="mb-3 text-sm font-semibold">{a.usahaAnda}</legend>
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">{a.jenisUsaha}</span>
          <ToggleGroup type="single" variant="outline" spacing={2} value={mode} onValueChange={v => { if (v) setMode(v as typeof mode); }} aria-label={a.jenisUsaha} className="grid w-full grid-cols-1 items-stretch gap-2 sm:grid-cols-2">
            {pilihan.map(p => <ToggleGroupItem key={p.nilai} value={p.nilai}
              className="h-auto md:h-auto min-h-16 w-full flex-col items-start justify-start gap-0.5 rounded-lg! border px-3 py-2.5 text-left whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground">
              <span className="flex items-center gap-2 font-semibold"><p.ikon className="size-4 text-primary" />{p.judul}</span>
              <span className="text-xs font-normal text-muted-foreground">{p.ket}</span>
            </ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        <Isian label={guru ? a.namaSekolah : a.namaLembaga} required value={f.namaLembaga} onChange={ubah('namaLembaga')} onBlur={blur('namaLembaga')} galat={lihat('namaLembaga')} petunjuk={guru ? a.petunjukSekolah : a.petunjukLembaga} />
        <Isian label={a.kota} autoComplete="address-level2" value={f.kota} onChange={ubah('kota')} />
        <IsianNomorWa label={a.nomorWa} nilai={f.nomorWa} onUbah={v => setF(s => ({ ...s, nomorWa: v }))} petunjuk={a.petunjukWa} />
      </fieldset>

      <div className="grid gap-3">
        <Galat teks={daftar.galat} />
        {cekForm.elemen}
        <Tombol type="submit" varian="utama" besar penuh sibuk={daftar.sibuk} disabled={gerbang === null || !cekForm.siap || (gerbang === 'undangan' && !kode.trim()) || !f.nama || !f.email || f.sandi.length < 8 || f.namaLembaga.trim().length < 2 || waSalah}>{a.tombol}</Tombol>
        <p className="text-center text-sm text-muted-foreground">{a.setuju.awal}<Link to="/syarat" className={tautan}>{a.setuju.syarat}</Link>{a.setuju.dan}<Link to="/privasi" className={tautan}>{a.setuju.privasi}</Link>{a.setuju.akhir}</p>
      </div>
    </form>
  </AuthLayout>;
}

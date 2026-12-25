import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { School, User, Users } from 'lucide-react';
import { ApiError, get, post } from '../../api';
import { Galat, Isian, Memuat, Tombol, useAksi } from '../../ui';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useBahasa, useT } from '../../i18n';
import { AuthLayout } from './AuthLayout';

const tautan = 'font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Second step of a Google sign-up: Google gave the name and email, the account exists, and the
 * institution is still to be made. Every business page sends such a session here (409 PERLU_LEMBAGA).
 */
export default function Lengkapi() {
  const nav = useNavigate();
  const t = useT();
  const a = t.auth.daftar;
  const l = t.auth.lengkapi;
  const { bahasa } = useBahasa();
  const [akun, setAkun] = useState<{ nama: string; email: string; status: 'terbuka' | 'undangan' | 'tutup' } | null>(null);
  const [f, setF] = useState({ namaLembaga: '', kota: '', nomorWa: '' });
  const [mode, setMode] = useState<'privat' | 'bimbel' | 'guru'>('privat');
  const [kode, setKode] = useState('');
  const [sentuh, setSentuh] = useState<Record<string, boolean>>({});
  const simpan = useAksi();
  useEffect(() => {
    get<NonNullable<typeof akun>>('/api/auth/lengkapi').then(setAkun, e => {
      // Already has an institution: nothing to finish. No session: sign in first.
      nav(e instanceof ApiError && e.code === 'SUDAH_PUNYA_LEMBAGA' ? '/tugas' : '/masuk', { replace: true });
    });
  }, [nav]);
  const ubah = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const guru = mode === 'guru';
  const salah = {
    namaLembaga: f.namaLembaga.trim().length < 2 ? (guru ? a.galatSekolah : a.galat.namaLembaga) : null,
    kode: akun?.status === 'undangan' && !kode.trim() ? a.kodeKosong : null,
  };
  const waSalah = f.nomorWa !== '' && !nomorWaSah(f.nomorWa);
  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (Object.values(salah).some(Boolean) || waSalah) { setSentuh({ namaLembaga: true, kode: true }); return; }
    const badan = {
      namaLembaga: f.namaLembaga.trim(), bahasa,
      // A school teacher is a one-person institution that starts at the grades (guru_sekolah).
      ...(guru ? { mode: 'privat', guruSekolah: true } : { mode }),
      ...(f.kota.trim() ? { kota: f.kota.trim() } : {}), ...(f.nomorWa.trim() ? { nomorWa: f.nomorWa.trim() } : {}),
      ...(akun?.status === 'undangan' ? { kodeUndangan: kode.trim() } : {}),
    };
    if (await simpan.jalankan(() => post('/api/auth/lengkapi', badan))) nav(guru ? '/nilai' : '/kenalan', { replace: true });
  };
  const keluar = async () => { await post('/api/auth/keluar').catch(() => {}); nav('/masuk', { replace: true }); };
  document.title = t.umum.judulHalaman(l.judulHalaman);
  const pilihan = [
    { nilai: 'privat' as const, judul: a.privat.judul, ket: a.privat.ket, ikon: User },
    { nilai: 'bimbel' as const, judul: a.bimbel.judul, ket: a.bimbel.ket, ikon: Users },
    { nilai: 'guru' as const, judul: a.guru.judul, ket: a.guru.ket, ikon: School },
  ];
  const kaki = <p className="text-center text-sm text-muted-foreground">{l.bukanAnda} <button type="button" onClick={() => void keluar()} className={tautan}>{l.keluar}</button></p>;
  if (!akun) return <AuthLayout judul={l.judul} ket={l.ket}><Memuat /></AuthLayout>;
  if (akun.status === 'tutup') return <AuthLayout judul={a.ditutupJudul} ket={a.ditutupKet} kaki={kaki}>
    <Tombol varian="utama" besar penuh onClick={() => void keluar()}>{l.keluar}</Tombol>
  </AuthLayout>;
  return <AuthLayout judul={l.judul} ket={l.ket} kaki={kaki}>
    <form className="grid gap-6" onSubmit={kirim} noValidate>
      <div className="grid gap-0.5 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
        <span className="text-muted-foreground">{l.masukSebagai}</span>
        <span className="font-medium">{akun.nama}</span>
        <span className="truncate text-muted-foreground">{akun.email}</span>
      </div>
      {akun.status === 'undangan' && <Isian label={a.kodeUndangan} autoComplete="off" required value={kode} onChange={e => setKode(e.target.value)}
        onBlur={() => setSentuh(s => ({ ...s, kode: true }))} galat={sentuh.kode ? salah.kode : null} petunjuk={a.petunjukKode} />}
      <fieldset className="grid gap-4">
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
        <Isian label={guru ? a.namaSekolah : a.namaLembaga} required value={f.namaLembaga} onChange={ubah('namaLembaga')} onBlur={() => setSentuh(s => ({ ...s, namaLembaga: true }))}
          galat={sentuh.namaLembaga ? salah.namaLembaga : null} petunjuk={guru ? a.petunjukSekolah : a.petunjukLembaga} />
        <Isian label={a.kota} autoComplete="address-level2" value={f.kota} onChange={ubah('kota')} />
        <IsianNomorWa label={a.nomorWa} nilai={f.nomorWa} onUbah={v => setF(s => ({ ...s, nomorWa: v }))} petunjuk={a.petunjukWa} />
      </fieldset>
      <div className="grid gap-3">
        <Galat teks={simpan.galat} />
        <Tombol type="submit" varian="utama" besar penuh sibuk={simpan.sibuk} disabled={(akun.status === 'undangan' && !kode.trim()) || f.namaLembaga.trim().length < 2 || waSalah}>{l.tombol}</Tombol>
        <p className="text-center text-sm text-muted-foreground">{a.setuju.awal}<Link to="/syarat" className={tautan}>{a.setuju.syarat}</Link>{a.setuju.dan}<Link to="/privasi" className={tautan}>{a.setuju.privasi}</Link>{a.setuju.akhir}</p>
      </div>
    </form>
  </AuthLayout>;
}

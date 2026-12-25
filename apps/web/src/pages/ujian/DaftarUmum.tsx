// Public tryout (/t/:token when the tryout is open to anyone): instead of picking a name from the class list,
// the visitor fills in name, grade and WhatsApp. The server makes them a prospective student and returns the device key.
import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { ApiError, pesanGalat } from '../../api';
import { Galat, Isian, Tombol } from '../../ui';
import { useT } from '../../i18n';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { useTurnstile } from '@/components/pola/Turnstile';
import { bacaKunci, simpanKunci } from './klien';

export function DaftarUmum({ token, turnstile, muat }: { token: string; turnstile: string | null; muat: () => Promise<void> }) {
  const t = useT();
  const u = t.calon.ujian;
  const gerbang = useTurnstile(turnstile, 'tryout-umum');
  const [nama, setNama] = useState('');
  const [jenjang, setJenjang] = useState('');
  const [wa, setWa] = useState('');
  const [namaWali, setNamaWali] = useState('');
  const [cek, setCek] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    setCek(true);
    if (!nama.trim() || !jenjang.trim() || !nomorWaSah(wa)) return;
    setSibuk(true); setGalat(null);
    try {
      const kunci = bacaKunci(token);
      const res = await fetch(`/api/publik/tryout/${encodeURIComponent(token)}/daftar`, {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(kunci ? { 'x-kunci-peserta': kunci } : {}), ...(gerbang.header() ?? {}) },
        body: JSON.stringify({ nama: nama.trim(), jenjang: jenjang.trim(), msisdn: wa, namaWali: namaWali.trim() || null }),
      });
      let data: any = null;
      try { data = await res.json(); } catch { /* empty body */ }
      if (!res.ok) throw new ApiError(res.status, data?.error ?? 'GAGAL_DIPROSES', data?.detail);
      simpanKunci(token, data.kunci);
      await muat();
    } catch (err) {
      setGalat(err instanceof ApiError && err.code === 'NAMA_SUDAH_DIPAKAI' ? u.sudahDipakai : pesanGalat(err));
      gerbang.reset();
    } finally { setSibuk(false); }
  };

  return <section className="grid gap-4 rounded-xl border bg-card p-5 shadow-xs" aria-labelledby="u-daftar">
    <div className="grid gap-1">
      <h2 id="u-daftar" className="text-xl font-semibold">{u.judul}</h2>
      <p className="text-base text-muted-foreground">{u.ket}</p>
    </div>
    <form className="grid gap-4" onSubmit={kirim} noValidate>
      <Isian label={u.nama} value={nama} maxLength={120} autoComplete="off" onChange={e => setNama(e.target.value)} galat={cek && !nama.trim() ? u.galatNama : null} />
      <Isian label={u.jenjang} placeholder={u.jenjangContoh} value={jenjang} maxLength={40} onChange={e => setJenjang(e.target.value)} galat={cek && !jenjang.trim() ? u.galatJenjang : null} />
      <IsianNomorWa label={u.wa} nilai={wa} onUbah={setWa} galat={cek && !nomorWaSah(wa) ? u.galatWa : null} wajib />
      <Isian label={u.namaWali} value={namaWali} maxLength={120} onChange={e => setNamaWali(e.target.value)} />
      <p className="text-sm text-muted-foreground">{u.privasi}</p>
      <Galat teks={galat} />
      {gerbang.elemen}
      <Tombol type="submit" varian="utama" besar penuh className="h-12 text-base" sibuk={sibuk} disabled={!gerbang.siap}>{u.mulai}<ArrowRight /></Tombol>
    </form>
  </section>;
}

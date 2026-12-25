// Parent portal: the guardian writes (or updates) one testimonial; the centre approves it for its public page.
import { useState, type FormEvent } from 'react';
import { MessageSquareQuote } from 'lucide-react';
import { post } from '../../api';
import { Galat, Isian, Tombol, useAksi } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';

export interface TestimoniSaya { nama: string; isi: string; status: 'menunggu' | 'tampil' | 'disembunyikan' }

export function BagianTestimoni({ token, awal, namaWali }: { token: string; awal: TestimoniSaya | null; namaWali: string }) {
  const t = useT().calon.portal;
  const aksi = useAksi();
  const [simpanan, setSimpanan] = useState<TestimoniSaya | null>(awal);
  const [nama, setNama] = useState(awal?.nama ?? namaWali.slice(0, 60));
  const [isi, setIsi] = useState(awal?.isi ?? '');
  const [cek, setCek] = useState(false);
  const [terkirim, setTerkirim] = useState(false);
  const sah = nama.trim().length >= 1 && isi.trim().length >= 10 && isi.trim().length <= 500;

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    setCek(true);
    if (!sah) return;
    const r = await aksi.jalankan(() => post<{ testimoni: TestimoniSaya }>(`/api/publik/wali/${encodeURIComponent(token)}/testimoni`, { nama: nama.trim(), isi: isi.trim() }));
    if (r) { setSimpanan(r.testimoni); setTerkirim(true); setCek(false); }
  };

  return <section aria-labelledby="p-testimoni" className="grid gap-3">
    <div className="flex items-center gap-2"><MessageSquareQuote className="size-5 text-primary" /><h3 id="p-testimoni" className="text-lg font-semibold tracking-tight">{t.judul}</h3></div>
    <form onSubmit={kirim} noValidate className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs">
      <p className="text-base text-muted-foreground">{t.ket}</p>
      {simpanan && <p className={cn('rounded-lg px-3 py-2 text-sm font-medium', simpanan.status === 'tampil' ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground')}>{t.status[simpanan.status]}</p>}
      <Isian label={t.nama} placeholder={t.namaContoh} value={nama} maxLength={60} onChange={e => { setNama(e.target.value); setTerkirim(false); }} />
      <Isian jenis="teks-panjang" label={t.isi} petunjuk={t.isiKet} value={isi} maxLength={500} rows={4} onChange={e => { setIsi(e.target.value); setTerkirim(false); }} galat={cek && !sah ? t.galat : null} />
      <Galat teks={aksi.galat} />
      {terkirim && <p role="status" className="text-sm font-medium text-success">{t.terkirim}</p>}
      <Tombol type="submit" varian="utama" besar penuh className="h-12 text-base" sibuk={aksi.sibuk}>{simpanan ? t.ubah : t.kirim}</Tombol>
    </form>
  </section>;
}

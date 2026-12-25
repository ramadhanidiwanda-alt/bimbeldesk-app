// Public page settings (owner) and testimonial approval (owner and admins).
import { useState } from 'react';
import { Copy, Eye, EyeOff, ExternalLink, Info, MessageSquareQuote, Trash2 } from 'lucide-react';
import { hapus, patch, put, tglJam } from '../../api';
import { Bagian, Data, Galat, Isian, Kosong, Konfirmasi, Layar, NADA, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { Sakelar } from '../lainnya/umum';

interface Halaman { aktif: boolean; slug: string | null; deskripsi: string | null; wa: string | null; tampilHarga: boolean; tampilJadwal: boolean; demo: boolean; tautan: string | null }
interface Testimoni { id: string; nama: string; isi: string; status: 'menunggu' | 'tampil' | 'disembunyikan'; diubahPada: string; waliNama: string }

const SLUG = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
/** "Bimbel Cerdas (Demo)" -> "bimbel-cerdas-demo": a starting suggestion for the address. */
const saranSlug = (nama: string) => nama.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
const NADA_TESTI: Record<Testimoni['status'], keyof typeof NADA> = { menunggu: 'warn', tampil: 'ok', disembunyikan: '' };

function FormHalaman({ awal, onTersimpan }: { awal: Halaman; onTersimpan: (h: Halaman) => void }) {
  const t = useT();
  const h = t.calon.halaman;
  const { saya } = useSaya();
  const owner = saya.peran === 'owner';
  const { tampil } = useToast();
  const simpan = useAksi();
  const [aktif, setAktif] = useState(awal.aktif);
  const [slug, setSlug] = useState(awal.slug ?? saranSlug(saya.nama));
  const [deskripsi, setDeskripsi] = useState(awal.deskripsi ?? '');
  const [wa, setWa] = useState(awal.wa ? `0${awal.wa.slice(2)}` : '');
  const [harga, setHarga] = useState(awal.tampilHarga);
  const [jadwal, setJadwal] = useState(awal.tampilJadwal);
  const [cek, setCek] = useState(false);
  const slugSah = slug === '' ? !aktif : SLUG.test(slug);
  const waSah = wa.trim() === '' || nomorWaSah(wa);

  const kirim = async () => {
    setCek(true);
    if (!slugSah || !waSah) return;
    const r = await simpan.jalankan(() => put<Halaman>('/api/halaman-publik', { aktif, slug: slug || null, deskripsi: deskripsi.trim() || null, wa: wa.trim() || null, tampilHarga: harga, tampilJadwal: jadwal }));
    if (r) { tampil(h.tersimpan); setCek(false); onTersimpan(r); }
  };

  return <Bagian judul={h.pengaturan}>
    <fieldset disabled={!owner} className="grid gap-4">
      {!owner && <p className="text-sm text-muted-foreground">{h.hanyaOwner}</p>}
      {awal.demo && <Alert><Info /><AlertDescription>{h.demo}</AlertDescription></Alert>}
      <Sakelar label={h.aktif} ket={h.aktifKet} checked={aktif} onChange={setAktif} disabled={!owner || awal.demo} className="py-0" />
      <Isian label={h.slug} petunjuk={h.slugKet} value={slug} maxLength={48} autoCapitalize="none" autoComplete="off" spellCheck={false}
        onChange={e => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} galat={cek && !slugSah ? h.slugGalat : null} />
      <Isian jenis="teks-panjang" label={h.deskripsi} petunjuk={h.deskripsiKet} value={deskripsi} maxLength={1000} rows={4} onChange={e => setDeskripsi(e.target.value)} />
      <IsianNomorWa label={h.wa} petunjuk={h.waKet} nilai={wa} onUbah={setWa} galat={cek && !waSah ? t.calon.form.galatWa : null} />
      <div className="divide-y rounded-lg border px-3">
        <Sakelar label={h.harga} ket={h.hargaKet} checked={harga} onChange={setHarga} disabled={!owner} />
        <Sakelar label={h.jadwal} ket={h.jadwalKet} checked={jadwal} onChange={setJadwal} disabled={!owner} />
      </div>
      <p className="text-sm text-muted-foreground">{h.bahasa}</p>
      <Galat teks={simpan.galat} />
      {owner && <div className="flex justify-end"><Tombol varian="utama" besar sibuk={simpan.sibuk} onClick={() => void kirim()} className="w-full sm:w-auto">{h.simpan}</Tombol></div>}
    </fieldset>
  </Bagian>;
}

function KartuTautan({ h }: { h: Halaman }) {
  const t = useT().calon.halaman;
  const { tampil } = useToast();
  const salin = async () => { if (!h.tautan) return; try { await navigator.clipboard.writeText(h.tautan); tampil(t.disalin); } catch { /* clipboard blocked: the link stays visible to copy by hand */ } };
  return <Bagian judul={t.tautan}>
    <div className="grid gap-3">
      {h.tautan && h.aktif
        ? <p className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-sm">{h.tautan}</p>
        : <p className="text-sm text-muted-foreground">{t.belumAktif}</p>}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {h.tautan && h.aktif && <Tombol onClick={() => void salin()}><Copy />{t.salin}</Tombol>}
        {h.tautan && h.aktif && <Tombol onClick={() => window.open(h.tautan!, '_blank', 'noopener')}><ExternalLink />{t.buka}</Tombol>}
        <Tombol ke="/halaman-lembaga/pratinjau"><Eye />{t.pratinjau}</Tombol>
      </div>
      <p className="text-sm text-muted-foreground">{t.pakaiTryout}</p>
    </div>
  </Bagian>;
}

function KartuTestimoni({ x, onSelesai }: { x: Testimoni; onSelesai: () => void }) {
  const t = useT().calon.testimoni;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const atur = async (status: 'tampil' | 'disembunyikan') => {
    const lama = x.status;
    if (await jalankan(() => patch(`/api/testimoni/${x.id}`, { status })) === undefined) return;
    onSelesai();
    tampil(t.diubah, lama === 'menunggu' ? {} : { urungkan: async () => { await patch(`/api/testimoni/${x.id}`, { status: lama }); onSelesai(); } });
  };
  const buang = async () => { if (await jalankan(() => hapus(`/api/testimoni/${x.id}`)) !== undefined) { tampil(t.dihapus); onSelesai(); } };
  return <li className="grid gap-3 py-4 first:pt-0 last:pb-0">
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm font-semibold">{x.nama}</p>
      <Badge variant="outline" className={cn('font-medium', NADA[NADA_TESTI[x.status]])}>{t.status[x.status] ?? x.status}</Badge>
    </div>
    <blockquote className="border-l-2 pl-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{x.isi}</blockquote>
    <p className="text-xs text-muted-foreground">{t.dari(x.waliNama)}, <span className="tabular">{tglJam(x.diubahPada)}</span></p>
    <Galat teks={galat} />
    <div className="flex flex-wrap gap-2">
      {x.status !== 'tampil' && <Tombol kecil varian="utama" sibuk={sibuk} onClick={() => void atur('tampil')} className="h-11 md:h-8"><Eye />{t.tampilkan}</Tombol>}
      {x.status !== 'disembunyikan' && <Tombol kecil sibuk={sibuk} onClick={() => void atur('disembunyikan')} className="h-11 md:h-8"><EyeOff />{t.sembunyikan}</Tombol>}
      <Konfirmasi bahaya pesan={t.hapusPesan} yaLabel={t.hapus} onYa={buang}>
        {minta => <Tombol kecil varian="hantu" onClick={minta} className="h-11 text-destructive md:h-8"><Trash2 />{t.hapus}</Tombol>}
      </Konfirmasi>
    </div>
  </li>;
}

export default function HalamanLembaga() {
  const t = useT();
  const h = t.calon.halaman;
  const halaman = useData<Halaman>('/api/halaman-publik');
  const data = halaman.data;
  const testimoni = useData<Testimoni[]>('/api/testimoni');

  return <Layar judul={h.judul} ket={h.ket} kembali="/lainnya" kembaliTeks={t.shell.menu.lainnya}>
    <div className="grid items-start gap-5 md:gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 gap-5 md:gap-6">
        <Data hasil={halaman}>{d => <FormHalaman key={`${d.slug}-${d.aktif}`} awal={d} onTersimpan={halaman.setData} />}</Data>
        <Bagian judul={t.calon.testimoni.judul} ket={t.calon.testimoni.ket}>
          <Data hasil={testimoni} kosong={d => d.length === 0} kosongTampil={<Kosong ikon={MessageSquareQuote} judul={t.calon.testimoni.judul} ket={t.calon.testimoni.kosong} />}>
            {d => <ul className="divide-y">{d.map(x => <KartuTestimoni key={x.id} x={x} onSelesai={() => void testimoni.muat()} />)}</ul>}
          </Data>
        </Bagian>
      </div>
      {data && <aside className="grid gap-4 lg:sticky lg:top-20"><KartuTautan h={data} /></aside>}
    </div>
  </Layar>;
}

// Public institution page (/b/:slug): what the centre teaches, a WhatsApp button, approved testimonials,
// open public tryouts and a sign-up form. No session. Also rendered as a preview for staff
// (/halaman-lembaga/pratinjau), where the form does not send.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { CalendarDays, ChevronLeft, CircleCheck, ClipboardCheck, Eye, GraduationCap, MapPin, MessageCircle, Quote, SearchX, Send } from 'lucide-react';
import { ApiError, HARI, get, post, rupiah } from '../../api';
import { Galat, InisialAvatar, Isian, Memuat, Tombol, useAksi } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { useTurnstile } from '@/components/pola/Turnstile';
import { BahasaPortal, KeadaanGalat, PilihBahasaWali, type GalatPortal } from '../portal/portal-umum';
import { tautanWa } from './CalonMurid';

interface DataHalaman {
  nama: string; kota: string | null; bahasa: 'en' | 'id'; deskripsi: string | null; wa: string | null; turnstile: string | null; pratinjau?: boolean;
  program: { id: string; nama: string; tipe: 'paket' | 'spp'; jumlahPertemuan: number | null; harga: number | null }[];
  jadwal: { judul: string; hari: number; jamMulai: string; durasiMenit: number }[];
  testimoni: { nama: string; isi: string }[];
  tryout: { judul: string; mapel: string | null; tautan: string }[];
}

const kartu = 'rounded-xl border bg-card shadow-xs';
const BIMBELDESK = 'https://bimbeldesk.com';

function galatDari(e: unknown): GalatPortal | 'tidak-ada' {
  if (e instanceof ApiError) return e.status === 404 ? 'tidak-ada' : { jenis: e.status === 429 ? 'terlalu-sering' : 'lain' };
  return { jenis: 'offline' };
}

export default function Publik({ pratinjau }: { pratinjau?: boolean }) {
  const { slug = '' } = useParams();
  const url = pratinjau ? '/api/halaman-publik/pratinjau' : `/api/publik/lembaga/${encodeURIComponent(slug)}`;
  const [data, setData] = useState<DataHalaman | null>(null);
  const [galat, setGalat] = useState<GalatPortal | 'tidak-ada' | null>(null);
  const muat = async () => { try { setData(await get<DataHalaman>(url)); setGalat(null); } catch (e) { setGalat(galatDari(e)); } };
  useEffect(() => { setData(null); void muat(); }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  return <BahasaPortal data={data}><Isi data={data} galat={galat} muat={muat} pratinjau={!!pratinjau} slug={slug} /></BahasaPortal>;
}

function Isi({ data, galat, muat, pratinjau, slug }: { data: DataHalaman | null; galat: GalatPortal | 'tidak-ada' | null; muat: () => Promise<void>; pratinjau: boolean; slug: string }) {
  const t = useT();
  const p = t.calon.publik;
  useEffect(() => { document.title = data ? p.judulHalaman(data.nama) : 'BimbelDesk'; }, [data, p]);

  return <div className="min-h-dvh bg-muted/40">
    <div className="mx-auto grid w-full max-w-3xl content-start gap-5 px-4 py-5 text-base sm:py-8">
      <div className="flex items-center gap-2">
        {pratinjau && <Link to="/halaman-lembaga" className="inline-flex min-h-11 items-center gap-1 rounded-lg pr-3 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring"><ChevronLeft className="size-5" />{p.kembali}</Link>}
        <PilihBahasaWali />
      </div>
      {pratinjau && <p role="status" className="flex items-start gap-2 rounded-lg bg-secondary px-3 py-2.5 text-sm text-secondary-foreground"><Eye className="mt-0.5 size-4 shrink-0" />{p.pratinjau}</p>}
      {!data
        ? galat === 'tidak-ada' ? <TidakAda />
          : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => void muat()} />
          : <div role="status" aria-label={t.umum.memuat}><Memuat jumlah={3} /></div>
        : <Halaman d={data} pratinjau={pratinjau} slug={slug} />}
      <footer className="grid justify-items-center gap-1 pb-4 pt-2 text-sm text-muted-foreground">
        <a href={BIMBELDESK} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded-md px-2 font-medium hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">{p.dibuatDengan}</a>
      </footer>
    </div>
  </div>;
}

function TidakAda() {
  const p = useT().calon.publik;
  return <div className={cn(kartu, 'grid justify-items-center gap-3 p-8 text-center')} role="alert">
    <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground"><SearchX className="size-7" /></span>
    <h1 className="text-xl font-semibold">{p.tidakAda}</h1>
    <p className="text-base text-muted-foreground">{p.tidakAdaKet}</p>
  </div>;
}

function Seksi({ judul, ikon: Ikon, children, id }: { judul: string; ikon: typeof Quote; children: ReactNode; id: string }) {
  return <section aria-labelledby={id} className="grid gap-3">
    <h2 id={id} className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Ikon aria-hidden className="size-5 text-primary" />{judul}</h2>
    {children}
  </section>;
}

function Halaman({ d, pratinjau, slug }: { d: DataHalaman; pratinjau: boolean; slug: string }) {
  const t = useT();
  const p = t.calon.publik;
  return <>
    <header className={cn(kartu, 'grid gap-4 p-5')}>
      <div className="flex items-center gap-3">
        <InisialAvatar nama={d.nama} ukuran="lg" />
        <div className="grid min-w-0 gap-0.5">
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:break-word]">{d.nama}</h1>
          {d.kota && <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin aria-hidden className="size-4" />{d.kota}</p>}
        </div>
      </div>
      {d.deskripsi && <p className="whitespace-pre-line text-base leading-relaxed [overflow-wrap:break-word]">{d.deskripsi}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Tombol varian="utama" besar className="h-12 text-base" onClick={() => document.getElementById('daftar')?.scrollIntoView({ behavior: 'smooth' })}><Send />{p.daftar}</Tombol>
        {d.wa && <a href={tautanWa(d.wa, p.waPesan(d.nama))} target="_blank" rel="noopener noreferrer"
          className="inline-flex h-12 items-center justify-center gap-2 rounded-md border bg-card px-4 text-base font-medium hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
          <MessageCircle className="size-5 text-success" />{p.hubungi}</a>}
      </div>
    </header>

    {d.program.length > 0 && <Seksi judul={p.program} ikon={GraduationCap} id="b-program">
      <ul className="grid gap-3 sm:grid-cols-2">{d.program.map(x => <li key={x.id} className={cn(kartu, 'grid gap-1 p-4')}>
        <p className="text-base font-semibold leading-snug">{x.nama}</p>
        {x.tipe === 'paket' && x.jumlahPertemuan && <p className="text-sm text-muted-foreground tabular">{p.pertemuan(x.jumlahPertemuan)}</p>}
        {x.harga !== null && <p className="text-xl font-semibold tabular">{rupiah(x.harga)}{x.tipe === 'spp' && <span className="text-sm font-normal text-muted-foreground"> {p.perBulan}</span>}</p>}
      </li>)}</ul>
    </Seksi>}

    {d.jadwal.length > 0 && <Seksi judul={p.jadwal} ikon={CalendarDays} id="b-jadwal">
      <ul className={cn(kartu, 'divide-y')}>{d.jadwal.map((j, i) => <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-base font-medium">{j.judul}</span>
        <span className="shrink-0 text-sm text-muted-foreground tabular">{p.pukul(HARI[(j.hari + 6) % 7] ?? '', j.jamMulai)}</span>
      </li>)}</ul>
    </Seksi>}

    {d.tryout.length > 0 && <Seksi judul={p.tryout} ikon={ClipboardCheck} id="b-tryout">
      <p className="text-base text-muted-foreground">{p.tryoutKet}</p>
      <ul className="grid gap-3 sm:grid-cols-2">{d.tryout.map(x => <li key={x.tautan} className={cn(kartu, 'grid gap-3 p-4')}>
        <div className="grid gap-0.5"><p className="text-base font-semibold">{x.judul}</p>{x.mapel && <p className="text-sm text-muted-foreground">{x.mapel}</p>}</div>
        <a href={x.tautan} className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring">{p.ikutTryout}</a>
      </li>)}</ul>
    </Seksi>}

    {d.testimoni.length > 0 && <Seksi judul={p.testimoni} ikon={Quote} id="b-testimoni">
      <ul className="grid gap-3 sm:grid-cols-2">{d.testimoni.map((x, i) => <li key={i}>
        <figure className={cn(kartu, 'grid h-full content-between gap-3 p-4')}>
          <blockquote className="text-base leading-relaxed [overflow-wrap:break-word]">{x.isi}</blockquote>
          <figcaption className="text-sm font-medium text-muted-foreground">{x.nama}</figcaption>
        </figure>
      </li>)}</ul>
    </Seksi>}

    <FormDaftar d={d} pratinjau={pratinjau} slug={slug} />
  </>;
}

function FormDaftar({ d, pratinjau, slug }: { d: DataHalaman; pratinjau: boolean; slug: string }) {
  const p = useT().calon.publik;
  const aksi = useAksi();
  const gerbang = useTurnstile(pratinjau ? null : d.turnstile, 'daftar-calon');
  const [namaAnak, setNamaAnak] = useState('');
  const [jenjang, setJenjang] = useState('');
  const [namaWali, setNamaWali] = useState('');
  const [wa, setWa] = useState('');
  const [programId, setProgramId] = useState('');
  const [catatan, setCatatan] = useState('');
  const [cek, setCek] = useState(false);
  const [terkirim, setTerkirim] = useState(false);

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    setCek(true);
    if (pratinjau || !namaAnak.trim() || !namaWali.trim() || !nomorWaSah(wa)) return;
    const r = await aksi.jalankan(() => post(`/api/publik/lembaga/${encodeURIComponent(slug)}/daftar`,
      { namaAnak: namaAnak.trim(), jenjang: jenjang.trim() || null, namaWali: namaWali.trim(), msisdn: wa, programId: programId || null, catatan: catatan.trim() || null }, gerbang.header()));
    if (r === undefined) { gerbang.reset(); return; }
    setTerkirim(true);
  };
  const ulang = () => { setNamaAnak(''); setJenjang(''); setProgramId(''); setCatatan(''); setCek(false); setTerkirim(false); gerbang.reset(); };

  return <section id="daftar" aria-labelledby="b-daftar" className={cn(kartu, 'grid scroll-mt-4 gap-4 p-5')}>
    <div className="grid gap-1">
      <h2 id="b-daftar" className="text-xl font-semibold tracking-tight">{p.daftar}</h2>
      <p className="text-base text-muted-foreground">{p.daftarKet}</p>
    </div>
    {terkirim
      ? <div role="status" className="grid justify-items-center gap-3 rounded-lg bg-success-soft p-6 text-center">
          <CircleCheck className="size-8 text-success" />
          <p className="text-lg font-semibold">{p.terkirimJudul}</p>
          <p className="text-base">{p.terkirimKet}</p>
          <Tombol onClick={ulang}>{p.lagi}</Tombol>
        </div>
      : <form className="grid gap-4" onSubmit={kirim} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Isian label={p.namaAnak} value={namaAnak} maxLength={120} autoComplete="off" onChange={e => setNamaAnak(e.target.value)} galat={cek && !namaAnak.trim() ? p.galatNama : null} />
            <Isian label={p.jenjang} placeholder={p.jenjangContoh} value={jenjang} maxLength={40} onChange={e => setJenjang(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Isian label={p.namaWali} value={namaWali} maxLength={120} autoComplete="name" onChange={e => setNamaWali(e.target.value)} galat={cek && !namaWali.trim() ? p.galatWali : null} />
            <IsianNomorWa label={p.wa} nilai={wa} onUbah={setWa} galat={cek && !nomorWaSah(wa) ? p.galatWa : null} wajib />
          </div>
          {d.program.length > 0 && <Isian jenis="pilih" label={p.programMinat} value={programId} onChange={e => setProgramId(e.target.value)}>
            <option value="">{p.tanpaProgram}</option>
            {d.program.map(x => <option key={x.id} value={x.id}>{x.nama}</option>)}
          </Isian>}
          <Isian jenis="teks-panjang" label={p.catatan} placeholder={p.catatanContoh} value={catatan} maxLength={1000} rows={3} onChange={e => setCatatan(e.target.value)} />
          <p className="text-sm text-muted-foreground">{p.privasi}</p>
          <Galat teks={aksi.galat} />
          {gerbang.elemen}
          <Tombol type="submit" varian="utama" besar penuh className="h-12 text-base" sibuk={aksi.sibuk} disabled={pratinjau || !gerbang.siap}><Send />{p.kirim}</Tombol>
        </form>}
  </section>;
}

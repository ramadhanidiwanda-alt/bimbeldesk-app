// Student tryout page (/t/:token). No session: the class shares one link, each student picks their name,
// and the server binds that name to this browser with a key. Everything resumes from the server after a reload.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, CloudOff, Clock, Lock, RefreshCw, Search, X } from 'lucide-react';
import { ApiError, hariIni, pesanGalat } from '../../api';
import { Galat, Konfirmasi, Memuat, Tombol } from '../../ui';
import { useT } from '../../i18n';
import { BahasaPortal, KeadaanGalat, PilihBahasaWali, useHalamanPortal, type GalatPortal } from '../portal/portal-umum';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { bacaKunci, hapusKunci, HURUF, panggil, simpanKunci, type HasilSaya, type HasilSoal, type Info, type SoalUjian } from './klien';
import { TeksSoal, gambarSiswa } from '@/components/soal/TeksSoal';
import { TombolKartuHasil } from '@/components/hasil/KartuHasil';
import { DaftarUmum } from './DaftarUmum';

const kartu = 'rounded-xl border bg-card shadow-xs';

function galatDari(e: unknown): GalatPortal {
  if (e instanceof ApiError) return { jenis: e.status === 404 ? 'tidak-berlaku' : e.status === 429 ? 'terlalu-sering' : 'lain' };
  return { jenis: 'offline' };
}

/** "mm:ss", or "h:mm:ss" from one hour. */
function formatWaktu(detik: number) {
  const d = Math.max(0, Math.floor(detik));
  const j = Math.floor(d / 3600), m = Math.floor((d % 3600) / 60), s = d % 60;
  const dua = (n: number) => String(n).padStart(2, '0');
  return j > 0 ? `${j}:${dua(m)}:${dua(s)}` : `${dua(m)}:${dua(s)}`;
}

export default function Kerjakan() {
  const { token = '' } = useParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [galat, setGalat] = useState<GalatPortal | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [pesan, setPesan] = useState<string | null>(null);

  const muat = useCallback(async () => {
    try {
      const d = await panggil<Info>(token, 'GET');
      // A key the server no longer recognises (reset by the teacher, or a new link): forget it.
      if (!d.saya && bacaKunci(token)) hapusKunci(token);
      setInfo(d); setGalat(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { hapusKunci(token); return muat(); }
      setGalat(galatDari(e));
    } finally { setMemuat(false); }
  }, [token]);
  useEffect(() => { void muat(); }, [muat]);

  /** The key was rejected mid-exam: drop it and go back to picking a name. */
  const kunciHilang = useCallback((teks: string) => { hapusKunci(token); setPesan(teks); void muat(); }, [token, muat]);

  return <BahasaPortal data={info}>
    <Isi token={token} info={info} galat={galat} memuat={memuat} muat={muat} pesan={pesan} setPesan={setPesan} kunciHilang={kunciHilang} />
  </BahasaPortal>;
}

function Isi({ token, info, galat, memuat, muat, pesan, setPesan, kunciHilang }: {
  token: string; info: Info | null; galat: GalatPortal | null; memuat: boolean; muat: () => Promise<void>;
  pesan: string | null; setPesan: (s: string | null) => void; kunciHilang: (teks: string) => void;
}) {
  const t = useT();
  useHalamanPortal(info ? `${info.judul} · ${t.ujian.judulHalaman}` : t.ujian.judulHalaman);

  if (!info) return <Bingkai>
    {memuat ? <div role="status" aria-label={t.ujian.memuat}><Memuat jumlah={2} /></div> : galat ? <KeadaanGalat galat={galat} onCobaLagi={() => { void muat(); }} /> : null}
  </Bingkai>;

  const saya = info.saya;
  if (saya?.status === 'mengerjakan') return <Ujian token={token} info={info} selesaiMuat={muat} kunciHilang={kunciHilang} />;

  return <Bingkai info={info}>
    {pesan && <div role="alert" className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-base text-warning">
      <CircleAlert className="mt-0.5 size-5 shrink-0" /><span className="flex-1">{pesan}</span>
      <button type="button" aria-label={t.umum.tutup} onClick={() => setPesan(null)} className="grid size-8 place-items-center rounded-md hover:bg-warning/10 focus-visible:outline-2 focus-visible:outline-ring"><X className="size-4" /></button>
    </div>}
    {saya?.status === 'selesai' ? <Hasil token={token} info={info} kunciHilang={kunciHilang} />
      : saya?.status === 'belum' ? <Petunjuk token={token} info={info} nama={saya.nama} muat={muat} kunciHilang={kunciHilang} />
      : info.status !== 'dibuka' ? <Tertutup status={info.status} muat={muat} />
      : info.terbukaUmum ? <DaftarUmum token={token} turnstile={info.turnstile ?? null} muat={muat} />
      : <PilihNama token={token} info={info} muat={muat} />}
  </Bingkai>;
}

/** Single-column frame for everything except the exam itself. */
function Bingkai({ info, children }: { info?: Info; children: ReactNode }) {
  const t = useT();
  return <div className="min-h-dvh bg-muted/40">
    <div className="mx-auto grid w-full max-w-lg content-start gap-5 px-4 py-5 text-base sm:py-8">
      <div className="flex"><PilihBahasaWali /></div>
      {info && <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{info.lembaga.nama}</p>
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:break-word]">{info.judul}</h1>
        {info.mapel && <p className="text-base text-muted-foreground">{info.mapel}</p>}
      </header>}
      {!info && <h1 className="sr-only">{t.ujian.judulHalaman}</h1>}
      {children}
    </div>
  </div>;
}

function Tertutup({ status, muat }: { status: Info['status']; muat: () => Promise<void> }) {
  const t = useT().ujian.tutup;
  const [sibuk, setSibuk] = useState(false);
  const belum = status === 'draf';
  return <div className={cn(kartu, 'grid justify-items-center gap-3 p-8 text-center')}>
    <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">{belum ? <Clock className="size-7" /> : <Lock className="size-7" />}</span>
    <h2 className="text-xl font-semibold">{belum ? t.belumJudul : t.sudahJudul}</h2>
    <p className="text-base text-muted-foreground">{belum ? t.belumKet : t.sudahKet}</p>
    {belum && <Tombol besar sibuk={sibuk} onClick={async () => { setSibuk(true); await muat(); setSibuk(false); }}><RefreshCw />{t.muatUlang}</Tombol>}
  </div>;
}

// ---------- Pick a name ----------
function PilihNama({ token, info, muat }: { token: string; info: Info; muat: () => Promise<void> }) {
  const t = useT().ujian;
  const [cari, setCari] = useState('');
  const [dipilih, setDipilih] = useState<Info['peserta'][number] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const daftar = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return [...info.peserta].sort((a, b) => a.nama.localeCompare(b.nama)).filter(p => !q || p.nama.toLowerCase().includes(q));
  }, [cari, info.peserta]);

  const masuk = async () => {
    if (!dipilih) return;
    setSibuk(true); setGalat(null);
    try {
      const r = await panggil<{ kunci: string }>(token, 'POST', '/masuk', { pesertaId: dipilih.id });
      simpanKunci(token, r.kunci);
      await muat();
    } catch (e) {
      setGalat(e instanceof ApiError && e.code === 'NAMA_SUDAH_DIPAKAI' ? t.konfirmasi.namaDipakai : pesanGalat(e));
      if (e instanceof ApiError && e.status === 409) void muat();
    } finally { setSibuk(false); }
  };

  if (dipilih) return <section className={cn(kartu, 'grid gap-4 p-5')} aria-labelledby="u-konfirmasi">
    <h2 id="u-konfirmasi" className="text-xl font-semibold [overflow-wrap:break-word]">{t.konfirmasi.judul(dipilih.nama)}</h2>
    <p className="text-base text-muted-foreground">{t.konfirmasi.ket}</p>
    <Galat teks={galat} />
    <div className="grid gap-2 sm:grid-cols-2">
      <Tombol varian="utama" besar className="h-12 text-base sm:order-2" sibuk={sibuk} onClick={() => void masuk()}><Check />{t.konfirmasi.ya}</Tombol>
      <Tombol besar className="h-12 text-base" disabled={sibuk} onClick={() => { setDipilih(null); setGalat(null); }}>{t.konfirmasi.bukan}</Tombol>
    </div>
  </section>;

  return <section className="grid gap-3" aria-labelledby="u-pilih">
    <div className="grid gap-1">
      <h2 id="u-pilih" className="text-xl font-semibold">{t.pilih.judul}</h2>
      <p className="text-base text-muted-foreground">{t.pilih.ket}</p>
    </div>
    <label className="relative block">
      <span className="sr-only">{t.pilih.cari}</span>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" value={cari} onChange={e => setCari(e.target.value)} placeholder={t.pilih.cariPlaceholder} autoComplete="off" className="h-12 bg-card pl-10 text-base" />
    </label>
    {daftar.length === 0 ? <p className="rounded-lg bg-muted px-4 py-3 text-base text-muted-foreground">{t.pilih.tidakAda}</p> :
      <ul className={cn(kartu, 'divide-y')} aria-label={t.pilih.daftarLabel}>{daftar.map(p => <li key={p.id}>
        <button type="button" disabled={p.terkunci} onClick={() => setDipilih(p)}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left text-base font-medium hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent">
          <span className="flex-1 [overflow-wrap:break-word]">{p.nama}</span>
          {p.terkunci ? <span className="inline-flex shrink-0 items-center gap-1 text-sm"><Lock className="size-4" />{t.pilih.terkunci}</span> : <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        </button>
      </li>)}</ul>}
  </section>;
}

// ---------- Instructions ----------
function Petunjuk({ token, info, nama, muat, kunciHilang }: { token: string; info: Info; nama: string; muat: () => Promise<void>; kunciHilang: (teks: string) => void }) {
  const t = useT().ujian;
  const [galat, setGalat] = useState<string | null>(null);
  const totalMenit = info.bagian.reduce((s, b) => s + b.durasiMenit, 0);
  const mulai = async () => {
    setGalat(null);
    try { await panggil(token, 'POST', '/mulai'); await muat(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) { kunciHilang(t.galat.kunciHilang); return; }
      setGalat(pesanGalat(e)); void muat();
    }
  };
  return <section className="grid gap-4" aria-labelledby="u-petunjuk">
    <div className={cn(kartu, 'grid gap-4 p-5')}>
      <div className="grid gap-1">
        <h2 id="u-petunjuk" className="text-xl font-semibold [overflow-wrap:break-word]">{t.petunjuk.halo(nama)}</h2>
        <p className="text-base tabular">{t.petunjuk.ringkas(info.jumlahSoal, totalMenit)}</p>
      </div>
      {info.bagian.length > 1 && <div className="grid gap-2">
        <h3 className="text-base font-semibold">{t.petunjuk.bagian}</h3>
        <ol className="grid gap-1.5">{info.bagian.map((b, i) => <li key={i} className="flex gap-3 rounded-lg bg-muted/60 px-3 py-2 text-base">
          <span className="font-semibold tabular text-muted-foreground">{i + 1}</span><span className="tabular">{t.petunjuk.bagianBaris(b.judul, b.jumlahSoal, b.durasiMenit)}</span>
        </li>)}</ol>
      </div>}
      {info.petunjuk && <div className="grid gap-1 rounded-lg border-l-4 border-primary bg-secondary px-3 py-2">
        <h3 className="text-sm font-semibold">{t.petunjuk.catatanGuru}</h3>
        <p className="text-base whitespace-pre-wrap [overflow-wrap:break-word]">{info.petunjuk}</p>
      </div>}
      <div className="grid gap-2">
        <h3 className="text-base font-semibold">{t.petunjuk.aturanJudul}</h3>
        <ul className="grid list-disc gap-1.5 pl-5 text-base text-foreground/85">{t.petunjuk.aturan.map(a => <li key={a}>{a}</li>)}</ul>
      </div>
      <Galat teks={galat} />
      {info.status === 'dibuka'
        ? <Konfirmasi judul={t.petunjuk.mulaiTanya} pesan={t.petunjuk.mulaiKet} yaLabel={t.petunjuk.mulaiYa} tidakLabel={t.petunjuk.nanti} onYa={mulai}>
            {minta => <Tombol varian="utama" besar penuh className="h-12 text-base" onClick={minta}>{t.petunjuk.mulai}</Tombol>}
          </Konfirmasi>
        : <Tertutup status={info.status} muat={muat} />}
    </div>
    <p className="text-center text-sm text-muted-foreground">{t.petunjuk.bukanSaya}</p>
  </section>;
}

// ---------- Exam ----------
type StatusSimpan = 'tersimpan' | 'menyimpan' | 'gagal';

/** Answers are saved one at a time, newest value per question wins, and failed sends are retried with backoff. */
function useAntreanJawaban(token: string, onDitolak: (e: ApiError) => void) {
  const antre = useRef(new Map<string, number | null>());
  const jalan = useRef(false);
  const [status, setStatus] = useState<StatusSimpan>('tersimpan');
  const tunggu = useRef<(() => void)[]>([]);
  const jeda = useRef(0);
  const ditolak = useRef(onDitolak);
  ditolak.current = onDitolak;

  const proses = useCallback(async () => {
    if (jalan.current) return;
    jalan.current = true;
    try {
      while (antre.current.size > 0) {
        const [soalId, pilihan] = antre.current.entries().next().value as [string, number | null];
        setStatus(jeda.current > 0 ? 'gagal' : 'menyimpan');
        try {
          await panggil(token, 'PUT', '/jawaban', { soalId, pilihan });
          if (antre.current.get(soalId) === pilihan) antre.current.delete(soalId);
          jeda.current = 0;
        } catch (e) {
          if (e instanceof ApiError && e.status < 500 && e.status !== 429) {
            // Rejected for good (time up, wrong section, key gone): drop it; the caller resyncs.
            antre.current.delete(soalId);
            ditolak.current(e);
            continue;
          }
          jeda.current = Math.min(jeda.current ? jeda.current * 2 : 2000, 15000);
          setStatus('gagal');
          await new Promise(r => setTimeout(r, jeda.current));
        }
      }
      setStatus('tersimpan');
    } finally {
      jalan.current = false;
      const w = tunggu.current; tunggu.current = [];
      w.forEach(f => f());
    }
  }, [token]);

  const simpan = useCallback((soalId: string, pilihan: number | null) => { antre.current.set(soalId, pilihan); setStatus('menyimpan'); void proses(); }, [proses]);
  /** Resolves when the queue is empty (or immediately). */
  const kosongkan = useCallback(() => new Promise<void>(r => { if (!jalan.current && antre.current.size === 0) r(); else { tunggu.current.push(r); void proses(); } }), [proses]);
  /** Answers chosen locally that the server has not confirmed yet. */
  const tertunda = useCallback(() => new Map(antre.current), []);
  return useMemo(() => ({ status, simpan, kosongkan, tertunda }), [status, simpan, kosongkan, tertunda]);
}

function Ujian({ token, info, selesaiMuat, kunciHilang }: { token: string; info: Info; selesaiMuat: () => Promise<void>; kunciHilang: (teks: string) => void }) {
  const t = useT();
  const u = t.ujian.ujian;
  const [data, setData] = useState<Extract<HasilSoal, { selesai: false }> | null>(null);
  const [jawaban, setJawaban] = useState<Record<string, number>>({});
  const [indeks, setIndeks] = useState(0);
  const [batas, setBatas] = useState(0);
  const [sisa, setSisa] = useState<number | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [pindah, setPindah] = useState<string | null>(null);
  const [umumkan, setUmumkan] = useState('');
  const [navBuka, setNavBuka] = useState(false);
  const bagianKe = useRef<number | null>(null);
  const diumumkan = useRef(new Set<string>());
  const memuatSoal = useRef(false);
  const judulSoal = useRef<HTMLHeadingElement>(null);
  const posisiKunci = `bimbeldesk:tryout:${token}:posisi`;
  const ambilRef = useRef<() => void>(() => {});

  const antrean = useAntreanJawaban(token, useCallback((e: ApiError) => {
    if (e.status === 401) { kunciHilang(t.ujian.galat.kunciHilang); return; }
    ambilRef.current();
  }, [kunciHilang, t]));
  const tertunda = antrean.tertunda;

  const cobaUlang = useRef(0);
  const batasRef = useRef(Infinity);
  useEffect(() => { batasRef.current = batas; }, [batas]);
  const ambil = useCallback(async () => {
    if (memuatSoal.current) return;
    memuatSoal.current = true;
    try {
      const d = await panggil<HasilSoal>(token, 'GET', '/soal');
      if (d.selesai) { await selesaiMuat(); return; }
      const ganti = bagianKe.current !== null && bagianKe.current !== d.bagian.ke;
      if (ganti) { setPindah(d.bagian.judul); setIndeks(0); diumumkan.current.clear(); }
      else if (bagianKe.current === null) {
        // Resume at the question this student had open before a reload, within the same section.
        try { const p = JSON.parse(sessionStorage.getItem(posisiKunci) ?? 'null'); if (p?.ke === d.bagian.ke && p.i < d.soal.length) setIndeks(p.i); } catch { /* ignore */ }
      }
      bagianKe.current = d.bagian.ke;
      // Answers still waiting in the save queue keep the student's latest choice over the server's older copy.
      const lokal: Record<string, number> = { ...d.jawaban };
      if (!ganti) for (const [id, i] of tertunda()) { if (i === null) delete lokal[id]; else lokal[id] = i; }
      setData(d); setJawaban(lokal);
      setBatas(Date.now() + d.bagian.sisaDetik * 1000); setSisa(d.bagian.sisaDetik); setGalat(null);
      cobaUlang.current = 0;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { kunciHilang(t.ujian.galat.kunciHilang); return; }
      setGalat(pesanGalat(e));
      // Offline at the deadline: keep asking (1 s, 2 s, 4 s ... up to 30 s) so the next section still starts.
      if (Date.now() >= batasRef.current) {
        const jeda = Math.min(30_000, 1000 * 2 ** cobaUlang.current++);
        window.setTimeout(() => ambilRef.current(), jeda);
      }
    } finally { memuatSoal.current = false; }
  }, [token, selesaiMuat, kunciHilang, t, posisiKunci, tertunda]);
  ambilRef.current = () => { void ambil(); };

  useEffect(() => { void ambil(); }, [ambil]);

  // Countdown from the server's remaining seconds; at zero, save what is pending and ask the server what comes next.
  useEffect(() => {
    if (!data) return;
    const id = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((batas - Date.now()) / 1000));
      setSisa(s);
      const kunciUmum = `${data.bagian.ke}:${s <= 60 ? 1 : s <= 300 ? 5 : 0}`;
      if (s > 0 && s <= 300 && !diumumkan.current.has(kunciUmum)) { diumumkan.current.add(kunciUmum); setUmumkan(s <= 60 ? u.sisaSatu : u.sisaLima); }
      if (s === 0) { window.clearInterval(id); setUmumkan(u.waktuHabis); void antrean.kosongkan().then(() => setTimeout(() => void ambil(), 1500)); }
    }, 500);
    return () => window.clearInterval(id);
  }, [data, batas, ambil, antrean, u]);

  useEffect(() => { if (data) sessionStorage.setItem(posisiKunci, JSON.stringify({ ke: data.bagian.ke, i: indeks })); }, [data, indeks, posisiKunci]);

  // Warn before leaving while answers are not saved yet.
  useEffect(() => {
    if (antrean.status === 'tersimpan') return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [antrean.status]);

  const pergi = (i: number) => { setIndeks(i); setNavBuka(false); requestAnimationFrame(() => judulSoal.current?.focus()); };

  if (!data) return <div className="min-h-dvh bg-muted/40"><div className="mx-auto grid max-w-lg gap-4 px-4 py-8">
    {galat ? <Galat teks={galat} onCobaLagi={() => void ambil()} /> : <div role="status" aria-label={t.ujian.memuat}><Memuat jumlah={2} /></div>}
  </div></div>;

  const soal = data.soal[indeks] ?? data.soal[0];
  // A section without questions (the server refuses to start one, but be safe): nothing to show but the way on.
  if (!soal) return <div className="min-h-dvh bg-muted/40"><div className="mx-auto grid max-w-lg gap-4 px-4 py-8">
    <Galat teks={galat ?? pesanGalat(new ApiError(409, 'TRYOUT_KOSONG'))} onCobaLagi={() => void ambil()} />
  </div></div>;
  const dijawab = data.soal.filter(s => jawaban[s.id] !== undefined).length;
  const belum = data.soal.length - dijawab;
  const terakhir = data.bagian.ke >= data.bagian.jumlah - 1;
  const pilih = (i: number | null) => {
    setJawaban(j => { const n = { ...j }; if (i === null) delete n[soal.id]; else n[soal.id] = i; return n; });
    antrean.simpan(soal.id, i);
  };
  const lanjut = async () => {
    setGalat(null);
    await antrean.kosongkan();
    try {
      // Name the section being ended: if its time ran out meanwhile, the server ignores this instead of skipping the next one.
      const r = await panggil<{ selesai: boolean }>(token, 'POST', '/lanjut', { ke: data.bagian.ke });
      if (r.selesai) { sessionStorage.removeItem(posisiKunci); await selesaiMuat(); } else await ambil();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { kunciHilang(t.ujian.galat.kunciHilang); return; }
      setGalat(pesanGalat(e)); void ambil();
    }
  };
  const genting = sisa !== null && sisa <= 60, hampir = sisa !== null && sisa <= 300;

  const navigasi = <nav aria-label={u.daftarSoal} className="grid gap-3">
    <div className="flex items-baseline justify-between gap-2">
      <h2 className="text-base font-semibold">{u.daftarSoal}</h2>
      <span className="text-sm text-muted-foreground tabular">{u.daftarSoalKet(dijawab, data.soal.length)}</span>
    </div>
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">{data.soal.map((s, i) => {
      const sudah = jawaban[s.id] !== undefined, kini = i === indeks;
      return <li key={s.id}><button type="button" onClick={() => pergi(i)} aria-label={u.navLabel(s.nomor, sudah, kini)} aria-current={kini ? 'step' : undefined}
        className={cn('grid h-11 w-full place-items-center rounded-lg border text-base font-semibold tabular focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          sudah ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-foreground hover:bg-accent/60', kini && 'ring-2 ring-foreground ring-offset-2 ring-offset-background')}>{s.nomor}</button></li>;
    })}</ol>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3.5 rounded bg-primary" />{u.keteranganDijawab}</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-3.5 rounded border bg-card" />{u.keteranganBelum}</span>
    </div>
  </nav>;

  return <div className="min-h-dvh bg-muted/40">
    <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
        <div className="grid min-w-0 flex-1">
          <p className="truncate text-sm text-muted-foreground">{info.judul}</p>
          <p className="truncate text-base font-semibold">{u.bagianKe(data.bagian.ke + 1, data.bagian.jumlah, data.bagian.judul)}</p>
        </div>
        <div role="timer" aria-label={u.sisaWaktu} className={cn('flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-lg font-semibold tabular',
          genting ? 'bg-danger-soft text-destructive' : hampir ? 'bg-warning-soft text-warning' : 'bg-muted text-foreground')}>
          <Clock aria-hidden className="size-4" />{formatWaktu(sisa ?? 0)}
        </div>
      </div>
      <div className="sr-only" aria-live="assertive">{umumkan}</div>
    </header>

    <main className="mx-auto grid max-w-5xl gap-5 px-4 py-4 md:grid-cols-[minmax(0,1fr)_17rem] md:py-6">
      <div className="grid content-start gap-4">
        <StatusSimpanan status={antrean.status} />
        <Galat teks={galat} />
        <article className={cn(kartu, 'grid gap-4 p-4 sm:p-5')} aria-labelledby="u-soal">
          <h2 id="u-soal" ref={judulSoal} tabIndex={-1} className="text-sm font-medium text-muted-foreground tabular focus:outline-none">{u.soalKe(soal.nomor, data.soal.length)}</h2>
          <TeksSoal teks={soal.teks} gambarUrl={gambarSiswa(token)} perbesar className="text-lg leading-relaxed" />
          <Opsi soal={soal} nilai={jawaban[soal.id]} onPilih={pilih} gambarUrl={gambarSiswa(token)} />
          {jawaban[soal.id] !== undefined && <button type="button" onClick={() => pilih(null)} className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg px-2 text-base text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
            <X className="size-4" />{u.hapus}</button>}
        </article>
        <div className="grid grid-cols-2 gap-2">
          <Tombol besar className="h-12 text-base" disabled={indeks === 0} onClick={() => pergi(indeks - 1)}><ChevronLeft />{u.sebelumnya}</Tombol>
          {indeks < data.soal.length - 1
            ? <Tombol varian="utama" besar className="h-12 text-base" onClick={() => pergi(indeks + 1)}>{u.berikutnya}<ChevronRight /></Tombol>
            : <TombolAkhir terakhir={terakhir} belum={belum} onYa={lanjut} />}
        </div>
        <details open={navBuka} onToggle={e => setNavBuka((e.target as HTMLDetailsElement).open)} className={cn(kartu, 'md:hidden')}>
          <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 text-base font-medium focus-visible:outline-2 focus-visible:outline-ring">
            {u.daftarSoal}<span className="text-sm font-normal text-muted-foreground tabular">{u.daftarSoalKet(dijawab, data.soal.length)}</span>
          </summary>
          <div className="border-t p-4">{navigasi}</div>
        </details>
        {indeks < data.soal.length - 1 && <div className="flex justify-end"><TombolAkhir terakhir={terakhir} belum={belum} onYa={lanjut} sekunder /></div>}
      </div>
      <aside className={cn(kartu, 'hidden content-start p-4 md:grid md:sticky md:top-20 md:self-start')}>{navigasi}</aside>
    </main>

    {pindah && <Pindah judul={pindah} onOke={() => { setPindah(null); requestAnimationFrame(() => judulSoal.current?.focus()); }} />}
  </div>;
}

function Opsi({ soal, nilai, onPilih, gambarUrl }: { soal: SoalUjian; nilai: number | undefined; onPilih: (i: number | null) => void; gambarUrl: (id: string) => string }) {
  const u = useT().ujian.ujian;
  return <div role="radiogroup" aria-label={u.pilihanLabel} className="grid gap-2">
    {soal.opsi.map((o, posisi) => {
      const dipilih = nilai === o.i;
      return <button key={o.i} type="button" role="radio" aria-checked={dipilih} onClick={() => onPilih(dipilih ? null : o.i)}
        className={cn('flex min-h-14 w-full items-start gap-3 rounded-xl border-2 px-3 py-3 text-left text-base transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          dipilih ? 'border-primary bg-secondary' : 'border-border bg-card hover:bg-accent/60')}>
        <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold', dipilih ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground')}>{HURUF[posisi]}</span>
        <span className="min-w-0 flex-1 self-center"><span className="sr-only">{HURUF[posisi]}. </span><TeksSoal inline teks={o.teks} gambarUrl={gambarUrl} className="[&_img]:max-h-48" /></span>
      </button>;
    })}
  </div>;
}

function TombolAkhir({ terakhir, belum, onYa, sekunder }: { terakhir: boolean; belum: number; onYa: () => Promise<void>; sekunder?: boolean }) {
  const u = useT().ujian.ujian;
  return <Konfirmasi judul={terakhir ? u.selesaiTanya : u.lanjutTanya} pesan={`${u.belumDijawab(belum)} ${terakhir ? u.selesaiKet : u.lanjutKet}`}
    yaLabel={terakhir ? u.selesaiYa : u.lanjutYa} tidakLabel={u.kembali} onYa={onYa}>
    {minta => <Tombol varian={sekunder ? 'biasa' : 'utama'} besar={!sekunder} className={sekunder ? undefined : 'h-12 text-base'} onClick={minta}>
      {terakhir ? u.selesai : u.lanjutBagian}{!sekunder && <ChevronRight />}</Tombol>}
  </Konfirmasi>;
}

function StatusSimpanan({ status }: { status: StatusSimpan }) {
  const u = useT().ujian.ujian;
  return <p aria-live="polite" className={cn('flex min-h-6 items-center gap-1.5 text-sm', status === 'gagal' ? 'font-medium text-warning' : 'text-muted-foreground')}>
    {status === 'tersimpan' ? <><CircleCheck aria-hidden className="size-4 text-success" />{u.tersimpan}</>
      : status === 'menyimpan' ? <><RefreshCw aria-hidden className="size-4 motion-safe:animate-spin" />{u.menyimpan}</>
      : <><CloudOff aria-hidden className="size-4" />{u.gagalSimpan}</>}
  </p>;
}

/** Shown once when the server has moved the student to the next section. */
function Pindah({ judul, onOke }: { judul: string; onOke: () => void }) {
  const u = useT().ujian.ujian;
  const tombol = useRef<HTMLButtonElement>(null);
  useEffect(() => { tombol.current?.focus(); }, []);
  return <div className="fixed inset-0 z-20 grid place-items-center bg-foreground/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="u-pindah" aria-describedby="u-pindah-ket">
    <div className={cn(kartu, 'grid w-full max-w-sm gap-3 p-5')}>
      <h2 id="u-pindah" className="text-xl font-semibold [overflow-wrap:break-word]">{u.pindahJudul(judul)}</h2>
      <p id="u-pindah-ket" className="text-base text-muted-foreground">{u.pindahKet}</p>
      <button ref={tombol} type="button" onClick={onOke}
        className="h-12 rounded-lg bg-primary text-base font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{u.pindahOke}</button>
    </div>
  </div>;
}

// ---------- Result ----------
function Hasil({ token, info, kunciHilang }: { token: string; info: Info; kunciHilang: (teks: string) => void }) {
  const t = useT();
  const s = t.ujian.selesai;
  const [h, setH] = useState<HasilSaya | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const muat = useCallback(async () => {
    setSibuk(true);
    try { setH(await panggil<HasilSaya>(token, 'GET', '/hasil')); setGalat(null); }
    catch (e) { if (e instanceof ApiError && e.status === 401) kunciHilang(t.ujian.galat.kunciHilang); else setGalat(pesanGalat(e)); }
    finally { setSibuk(false); }
  }, [token, kunciHilang, t]);
  useEffect(() => { void muat(); }, [muat]);
  // Answers stay open for a short grace after the last deadline, so the score can lag by a few seconds: ask again.
  const ulang = useRef(0);
  useEffect(() => {
    if (!h || h.tampil || h.alasan !== 'belum_selesai' || ulang.current >= 12) return;
    const id = window.setTimeout(() => { ulang.current++; void muat(); }, 5000);
    return () => window.clearTimeout(id);
  }, [h, muat]);

  const kepala = <div className={cn(kartu, 'grid justify-items-center gap-2 p-6 text-center')}>
    <span className="grid size-14 place-items-center rounded-full bg-success-soft text-success"><CircleCheck className="size-7" /></span>
    <h2 className="text-xl font-semibold">{s.judul}</h2>
    <p className="text-base text-muted-foreground">{s.ket}</p>
  </div>;

  if (!h) return <>{kepala}{galat ? <Galat teks={galat} onCobaLagi={() => void muat()} /> : <Memuat jumlah={1} />}</>;
  if (!h.tampil) return <>{kepala}
    <div className={cn(kartu, 'grid gap-3 p-5')}>
      {h.alasan === 'disembunyikan' ? <p className="text-base">{s.disembunyikan}</p> : <>
        <h3 className="text-lg font-semibold">{s.menungguJudul}</h3>
        <p className="text-base text-muted-foreground">{s.menungguKet}</p>
        <Tombol besar sibuk={sibuk} onClick={() => void muat()}><RefreshCw />{s.muatUlang}</Tombol>
      </>}
    </div>
  </>;

  return <>
    <section className={cn(kartu, 'grid gap-4 p-5')} aria-labelledby="u-hasil">
      <h2 id="u-hasil" className="sr-only">{s.judul}</h2>
      <div className="flex items-end justify-between gap-4">
        <div className="grid">
          <span className="text-sm text-muted-foreground">{s.nilai}</span>
          <span className="text-6xl leading-none font-semibold tracking-tight text-primary tabular">{h.nilai}</span>
          <span className="text-sm text-muted-foreground">{s.dari100}</span>
        </div>
        <div className="grid justify-items-end text-right">
          <span className="text-lg font-semibold tabular">{s.peringkat(h.peringkat, h.jumlahPeserta)}</span>
          <span className="text-sm text-muted-foreground tabular">{s.skor(h.skor, h.skorMaks)}</span>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {([[s.benar, h.benar, 'bg-success-soft text-success'], [s.salah, h.salah, 'bg-danger-soft text-destructive'], [s.kosong, h.kosong, 'bg-muted text-muted-foreground']] as const).map(([l, n, k]) =>
          <div key={l} className={cn('grid rounded-lg px-2 py-2.5', k)}><dt className="order-2 text-sm">{l}</dt><dd className="text-2xl font-semibold tabular">{n}</dd></div>)}
      </dl>
      {h.sementara && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{s.sementara}</p>}
      {info.saya && <TombolKartuHasil isi={{ nama: info.saya.nama, judul: info.judul, lembaga: info.lembaga.nama, nilai: h.nilai, benar: h.benar, jumlahSoal: h.benar + h.salah + h.kosong,
        peringkat: h.sementara ? null : h.peringkat, jumlahPeserta: h.jumlahPeserta, tanggal: hariIni() }} />}
    </section>

    {h.pembahasan && h.pembahasan.length > 0 && <section className="grid gap-3" aria-labelledby="u-pembahasan">
      <div className="grid gap-0.5">
        <h2 id="u-pembahasan" className="text-lg font-semibold">{s.pembahasan}</h2>
        <p className="text-sm text-muted-foreground">{s.pembahasanKet}</p>
      </div>
      <ol className="grid gap-3">{h.pembahasan.map(p => {
        const benar = p.pilihan !== null && p.pilihan === p.kunci;
        return <li key={p.nomor} className={cn(kartu, 'grid gap-3 p-4')}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-muted-foreground tabular">{s.soalKe(p.nomor)}</h3>
            <Badge variant="outline" className={benar ? 'border-success/30 bg-success-soft text-success' : p.pilihan === null ? 'bg-muted text-muted-foreground' : 'border-destructive/30 bg-danger-soft text-destructive'}>
              {benar ? s.benarLabel : p.pilihan === null ? s.tidakDijawab : s.salahLabel}</Badge>
          </div>
          <TeksSoal teks={p.teks} gambarUrl={gambarSiswa(token)} perbesar className="text-base leading-relaxed" />
          <ul className="grid gap-1.5">{p.opsi.map((o, i) => {
            const kunci = i === p.kunci, punyaku = i === p.pilihan;
            return <li key={i} className={cn('flex items-start gap-2.5 rounded-lg border px-3 py-2 text-base', kunci ? 'border-success/40 bg-success-soft' : punyaku ? 'border-destructive/40 bg-danger-soft' : 'bg-card')}>
              <span aria-hidden className="font-semibold tabular">{HURUF[i]}</span>
              <TeksSoal inline teks={o} gambarUrl={gambarSiswa(token)} className="min-w-0 flex-1 [&_img]:max-h-48" />
              {(kunci || punyaku) && <span className="shrink-0 text-sm font-medium">{[kunci && s.kunci, punyaku && s.jawabanmu].filter(Boolean).join(', ')}</span>}
            </li>;
          })}</ul>
          {p.pembahasan && <div className="grid gap-1 rounded-lg bg-muted/60 px-3 py-2">
            <h4 className="text-sm font-semibold">{s.penjelasan}</h4>
            <TeksSoal teks={p.pembahasan} gambarUrl={gambarSiswa(token)} perbesar className="text-base" />
          </div>}
        </li>;
      })}</ol>
    </section>}
  </>;
}

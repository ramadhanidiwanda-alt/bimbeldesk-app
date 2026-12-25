import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { ArrowLeft, ArrowRight, GraduationCap } from 'lucide-react';
import { post, put } from '../../api';
import { Galat, Isian, Memuat, Tombol, useAksi, useData, useSaya } from '../../ui';
import { useT } from '../../i18n';
import { IsianNomorWa, nomorWaSah } from '@/components/pola/IsianAngka';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const JENJANG = ['tk', 'sd', 'smp', 'sma', 'utbk', 'bahasa', 'lainnya'] as const;
const JUMLAH = ['lt10', '10-30', '31-100', 'gt100'] as const;
const ALAT = ['buku', 'excel', 'grup_wa', 'aplikasi_lain', 'belum_ada'] as const;
const KEBUTUHAN = ['tagihan', 'jadwal', 'absen', 'tryout', 'laporan_wali', 'honor'] as const;
const SUMBER = ['teman', 'instagram', 'tiktok', 'facebook', 'google', 'grup_guru', 'lainnya'] as const;
const TOTAL = 3;

const kelasChip = 'h-auto min-h-11 rounded-full! border px-4 py-2 text-sm whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground md:min-h-10 md:px-5 md:text-base';

/** A group of choice chips inside a fieldset: multi-select (array) or single-select (string). */
function Pilihan<V extends string>(p: {
  id: string; legend: string; petunjuk?: string; galat?: string | null; opsi: readonly V[]; label: Record<V, string>;
} & ({ banyak: true; nilai: V[]; onUbah: (v: V[]) => void } | { banyak?: false; nilai: V | ''; onUbah: (v: V | '') => void })) {
  const item = p.opsi.map(o => <ToggleGroupItem key={o} value={o} className={kelasChip}>{p.label[o]}</ToggleGroupItem>);
  // The fieldset's legend names the group; the error is tied to it so it is read with the options.
  const umum = { variant: 'outline' as const, spacing: 2, 'aria-describedby': p.galat ? `${p.id}-galat` : undefined, className: 'flex w-full flex-wrap justify-start gap-2' };
  return <fieldset className="grid gap-2" data-galat={p.galat ? '' : undefined}>
    <legend className="mb-1 text-base font-semibold">{p.legend}</legend>
    {p.petunjuk && !p.galat && <p className="text-sm text-muted-foreground">{p.petunjuk}</p>}
    {p.banyak
      ? <ToggleGroup type="multiple" value={p.nilai} onValueChange={v => p.onUbah(v as V[])} {...umum}>{item}</ToggleGroup>
      : <ToggleGroup type="single" value={p.nilai} onValueChange={v => p.onUbah(v as V | '')} {...umum}>{item}</ToggleGroup>}
    {p.galat && <p id={`${p.id}-galat`} className="text-sm font-medium text-destructive">{p.galat}</p>}
  </fieldset>;
}

export default function Kenalan() {
  const t = useT().kenalan;
  const nav = useNavigate();
  const { saya, pengelola, muat } = useSaya();
  const owner = saya.peran === 'owner';
  const status = useData<{ perlu: boolean }>(owner ? '/api/profil-lembaga' : null);
  const kirim = useAksi();
  const lewati = useAksi();

  const [langkah, setLangkah] = useState(1);
  const [coba, setCoba] = useState(false); // validation errors show after the first Next attempt on a step
  const [jenjang, setJenjang] = useState<(typeof JENJANG)[number][]>([]);
  const [jumlah, setJumlah] = useState<(typeof JUMLAH)[number] | ''>('');
  const [kota, setKota] = useState('');
  const [alat, setAlat] = useState<(typeof ALAT)[number][]>([]);
  const [butuh, setButuh] = useState<(typeof KEBUTUHAN)[number][]>([]);
  const [sumber, setSumber] = useState<(typeof SUMBER)[number] | ''>('');
  const [sumberLain, setSumberLain] = useState('');
  const [izin, setIzin] = useState(false);
  const [nomorWa, setNomorWa] = useState('');

  // Move focus to the step heading when the step changes, so screen readers announce it.
  const judulRef = useRef<HTMLHeadingElement>(null);
  const awal = useRef(true);
  useEffect(() => { if (awal.current) { awal.current = false; return; } judulRef.current?.focus(); }, [langkah]);

  document.title = useT().umum.judulHalaman(t.judulHalaman);

  if (!pengelola || !owner) return <Navigate to="/mulai" replace />;
  if (status.memuat) return <div className="mx-auto grid min-h-dvh max-w-2xl content-center p-6"><Memuat jumlah={1} /></div>;
  if (status.data && !status.data.perlu) return <Navigate to="/mulai" replace />;

  const butuhKota = !saya.kota;
  const waSalah = nomorWa !== '' && !nomorWaSah(nomorWa);
  const salah = {
    jenjang: jenjang.length === 0 ? t.jenjang.galat : null,
    jumlah: !jumlah ? t.jumlahMurid.galat : null,
    sumberLain: sumber === 'lainnya' && !sumberLain.trim() ? t.sumber.lainnyaGalat : null,
  };
  const adaSalah = (k: (keyof typeof salah)[]) => k.some(x => salah[x]);
  const lihat = (k: keyof typeof salah) => (coba ? salah[k] : null);

  // After a failed Next, move focus to the first option of the first group with an error.
  const fokusGalat = () => requestAnimationFrame(() =>
    document.querySelector<HTMLElement>('#form-kenalan fieldset[data-galat] button, #form-kenalan [aria-invalid="true"]')?.focus());
  const lanjut = () => {
    const bad = langkah === 1 ? adaSalah(['jenjang', 'jumlah']) : adaSalah(['sumberLain']);
    if (bad) { setCoba(true); fokusGalat(); return; }
    setCoba(false); setLangkah(l => l + 1);
  };
  const selesai = async () => {
    if (adaSalah(['jenjang', 'jumlah', 'sumberLain']) || waSalah) return;
    const badan = {
      jenjang, jumlahMurid: jumlah, alatSekarang: alat, kebutuhan: butuh,
      ...(sumber ? { sumber } : {}),
      ...(sumber === 'lainnya' ? { sumberLain: sumberLain.trim() } : {}),
      izinMarketing: izin,
      ...(butuhKota && kota.trim() ? { kota: kota.trim() } : {}),
      ...(!saya.kontakMsisdn && nomorWa ? { nomorWa } : {}),
    };
    // Reload the signed-in profile: the wizard may have filled in the city and contact number.
    if (await kirim.jalankan(() => put('/api/profil-lembaga', badan)) !== undefined) { await muat(); nav('/mulai', { replace: true }); }
  };
  const lewatiSaja = async () => {
    if (await lewati.jalankan(() => post('/api/profil-lembaga/lewati')) !== undefined) { await muat(); nav('/mulai', { replace: true }); }
  };

  const info = t.langkah[langkah - 1]!;
  const kembali = () => { setCoba(false); setLangkah(l => l - 1); };
  // Full-screen frame (the Shell leaves this route bare): brand and skip on top, the question in the
  // middle, and the step buttons in a bar pinned to the bottom so they stay reachable on phones.
  return <div className="flex min-h-dvh flex-col bg-background">
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-2xl items-center justify-between gap-3 px-4 md:px-8">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs"><GraduationCap className="size-5" /></span>
          <span className="truncate font-semibold">{saya.nama}</span>
        </span>
        <Tombol varian="hantu" sibuk={lewati.sibuk} disabled={kirim.sibuk} onClick={() => void lewatiSaja()}>{t.lewati}</Tombol>
      </div>
      <Progress value={(langkah / TOTAL) * 100} aria-label={t.langkahN(langkah, TOTAL)} className="h-1 rounded-none" />
    </header>

    <form id="form-kenalan" noValidate className="flex flex-1 flex-col"
      onSubmit={e => { e.preventDefault(); if (langkah < TOTAL) lanjut(); else void selesai(); }}>
      <main className="mx-auto grid w-full max-w-2xl flex-1 content-start gap-8 px-4 pt-8 pb-32 md:content-center md:px-8 md:py-16">
        <div className="grid gap-2">
          <p className="text-sm font-semibold text-primary tabular">{t.langkahN(langkah, TOTAL)}</p>
          {langkah === 1 && <p className="text-sm text-muted-foreground">{t.ket}</p>}
          <h1 ref={judulRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance outline-none md:text-4xl">{info.judul}</h1>
          <p className="text-base text-muted-foreground md:text-lg">{info.ket}</p>
        </div>

        {langkah === 1 && <>
          <Pilihan banyak id="kenalan-jenjang" legend={t.jenjang.label} petunjuk={t.jenjang.petunjuk} galat={lihat('jenjang')} opsi={JENJANG} label={t.jenjang.pilihan} nilai={jenjang} onUbah={setJenjang} />
          <Pilihan id="kenalan-jumlah" legend={t.jumlahMurid.label} galat={lihat('jumlah')} opsi={JUMLAH} label={t.jumlahMurid.pilihan} nilai={jumlah} onUbah={setJumlah} />
          {butuhKota && <Isian label={t.kota.label} petunjuk={t.kota.petunjuk} autoComplete="address-level2" maxLength={80} value={kota} onChange={e => setKota(e.target.value)} />}
        </>}

        {langkah === 2 && <>
          <Pilihan banyak id="kenalan-alat" legend={t.alat.label} petunjuk={t.alat.petunjuk} opsi={ALAT} label={t.alat.pilihan} nilai={alat} onUbah={setAlat} />
          <Pilihan banyak id="kenalan-kebutuhan" legend={t.kebutuhan.label} petunjuk={t.kebutuhan.petunjuk} opsi={KEBUTUHAN} label={t.kebutuhan.pilihan} nilai={butuh} onUbah={setButuh} />
          <Pilihan id="kenalan-sumber" legend={t.sumber.label} opsi={SUMBER} label={t.sumber.pilihan} nilai={sumber} onUbah={setSumber} />
          {sumber === 'lainnya' && <Isian label={t.sumber.lainnya} maxLength={80} value={sumberLain} onChange={e => setSumberLain(e.target.value)} galat={lihat('sumberLain')} />}
        </>}

        {langkah === 3 && <>
          <fieldset className="grid gap-3 rounded-xl border bg-card p-4 md:p-5">
            <legend className="sr-only">{info.judul}</legend>
            <label className="flex cursor-pointer items-start gap-3 text-base font-medium leading-snug">
              <Checkbox checked={izin} onCheckedChange={v => setIzin(v === true)} className="mt-0.5" aria-describedby="kenalan-izin-rinci" />
              <span>{t.kontak.izin}</span>
            </label>
            <p id="kenalan-izin-rinci" className="pl-7 text-sm text-muted-foreground">{t.kontak.rincian}</p>
          </fieldset>
          {!saya.kontakMsisdn && <IsianNomorWa label={`${t.kontak.nomorWa} (${t.opsional.toLowerCase()})`} nilai={nomorWa} onUbah={setNomorWa} petunjuk={t.kontak.petunjukWa} />}
        </>}

        <Galat teks={kirim.galat ?? lewati.galat} />
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex h-18 w-full max-w-2xl items-center justify-between gap-3 px-4 md:px-8">
          {langkah > 1 ? <Tombol varian="biasa" besar onClick={kembali}><ArrowLeft />{t.kembali}</Tombol> : <span />}
          {langkah < TOTAL
            ? <Tombol type="submit" varian="utama" besar>{t.lanjut}<ArrowRight /></Tombol>
            : <Tombol type="submit" varian="utama" besar sibuk={kirim.sibuk} disabled={waSalah || lewati.sibuk}>{t.selesai}</Tombol>}
        </div>
      </footer>
    </form>
  </div>;
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarClock, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Pencil, Plus, Power, PowerOff, UserRound, Users } from 'lucide-react';
import { Data, Galat, Isian, Konfirmasi, Kosong, InisialAvatar, Layar, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import { hariIni, patch, post, tgl } from '../../api';
import { kamusAktif, useT } from '../../i18n';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { PilihBanyak, PilihSatu } from '@/components/pola/Pilih';
import { IsianJam, IsianTanggal, geserHari } from '@/components/pola/Tanggal';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { KepalaUrut, TabelData, type ColumnDef, type Saring } from '@/components/pola/TabelData';
import { useSearchParams } from 'react-router';
import { KalenderBulan, bulanIni, bulanSah } from './KalenderBulan';
import { DaftarTungguKelas } from './Tunggu';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface MuridRef { id: string; nama: string }
interface Jadwal { id: string; judul: string; hari: number; jamMulai: string; durasiMenit: number; berlakuMulai: string; berlakuSampai: string | null; aktif: boolean; tutorId: string; tutorNama: string; murid: MuridRef[]; kapasitas?: number | null; jumlahTunggu?: number }
interface Anggota { id: string; nama: string; email?: string; peran: string; aktif: boolean }
interface MuridDaftar { id: string; nama: string; aktif: boolean }

const jamPendek = (jam: string) => jam.slice(0, 5);
/** "9 to 15 Dec 2026" or "28 Dec 2026 to 3 Jan 2027" (words follow the active language). */
function labelMinggu(awal: string, akhir: string) {
  const { umum, jadwal } = kamusAktif();
  const BULAN_SINGKAT = umum.bulanPendek, sampai = jadwal.sampai;
  const a = { h: Number(awal.slice(8, 10)), b: Number(awal.slice(5, 7)) - 1, t: awal.slice(0, 4) };
  const z = { h: Number(akhir.slice(8, 10)), b: Number(akhir.slice(5, 7)) - 1, t: akhir.slice(0, 4) };
  if (a.t !== z.t) return `${a.h} ${BULAN_SINGKAT[a.b]} ${a.t} ${sampai} ${z.h} ${BULAN_SINGKAT[z.b]} ${z.t}`;
  if (a.b !== z.b) return `${a.h} ${BULAN_SINGKAT[a.b]} ${sampai} ${z.h} ${BULAN_SINGKAT[z.b]} ${z.t}`;
  return `${a.h} ${sampai} ${z.h} ${BULAN_SINGKAT[z.b]} ${z.t}`;
}
const hariIniNomor = () => { const [y, m, d] = hariIni().split('-').map(Number); return ((new Date(y!, m! - 1, d).getDay() + 6) % 7) + 1; };
const jamSelesai = (jam: string, menit: number) => {
  const [h, m] = jamPendek(jam).split(':').map(Number);
  const t = ((h ?? 0) * 60 + (m ?? 0) + menit) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const rentang = (j: Jadwal) => `${jamPendek(j.jamMulai)} ${kamusAktif().jadwal.sampai} ${jamSelesai(j.jamMulai, j.durasiMenit)}`;
const PRESET = ['60', '90', '120'];
type Tampilan = 'minggu' | 'bulan' | 'daftar';
const TAMPILAN: Tampilan[] = ['minggu', 'bulan', 'daftar'];
const KUNCI_TAMPILAN = 'bimbeldesk:jadwal:tampilan';
const bacaTampilan = (): Tampilan => { try { const v = localStorage.getItem(KUNCI_TAMPILAN); return TAMPILAN.includes(v as Tampilan) ? v as Tampilan : 'minggu'; } catch { return 'minggu'; } };

// ---------- Custom inputs ----------
function PilihDurasi({ nilai, onChange, galat }: { nilai: string; onChange: (v: string) => void; galat?: string | null }) {
  const t = useT().jadwal;
  const id = useId();
  return <Field data-invalid={galat ? true : undefined} className="gap-1.5">
    <FieldLabel htmlFor={id}>{t.durasi}</FieldLabel>
    <ToggleGroup type="single" variant="outline" spacing={2} value={PRESET.includes(nilai) ? nilai : ''} onValueChange={v => { if (v) onChange(v); }} aria-label={t.durasiAria} className="grid w-full grid-cols-3 gap-2">
      {PRESET.map(p => <ToggleGroupItem key={p} value={p} className="min-h-11 rounded-lg! border tabular data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground md:min-h-9">{t.menitPendek(Number(p))}</ToggleGroupItem>)}
    </ToggleGroup>
    <div className="flex items-center gap-2">
      <Input id={id} inputMode="numeric" value={nilai} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-invalid={galat ? true : undefined} className="w-24 tabular" />
      <span className="text-sm text-muted-foreground">{t.menitAtau}</span>
    </div>
    {galat && <FieldError>{galat}</FieldError>}
  </Field>;
}

function PilihHari({ nilai, onChange }: { nilai: number; onChange: (n: number) => void }) {
  const { jadwal: t, umum } = useT();
  return <div className="grid gap-1.5">
    <span className="text-sm font-medium">{t.hari}</span>
    <ToggleGroup type="single" variant="outline" spacing={1} value={String(nilai)} onValueChange={v => { if (v) onChange(Number(v)); }} aria-label={t.hari} className="grid w-full grid-cols-7 gap-1">
      {umum.hariPendek.map((s, i) => <ToggleGroupItem key={s} value={String(i + 1)} aria-label={umum.hari[i]} className="min-h-11 min-w-0 rounded-lg! border px-0 data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-foreground md:min-h-9">{s}</ToggleGroupItem>)}
    </ToggleGroup>
  </div>;
}

function PilihanMurid({ murid, ids, onChange, galat }: { murid: MuridRef[]; ids: string[]; onChange: (v: string[]) => void; galat?: string | null }) {
  const t = useT().jadwal;
  if (murid.length === 0) return <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">{t.tidakAdaMurid}</p>;
  return <PilihBanyak label={t.murid} opsi={murid.map(m => ({ nilai: m.id, label: m.nama, avatar: m.nama }))} value={ids} onChange={onChange} placeholder={t.pilihMurid} cari={t.cariMurid} kosong={t.muridKosong} galat={galat} />;
}

/** Id of the signed-in user, looked up in the team list by email. */
function useIdSaya(tim: Anggota[]) { const { saya } = useSaya(); return tim.find(a => a.email === saya.email)?.id ?? ''; }

function PilihanTutor({ tim, nilai, onChange }: { tim: Anggota[]; nilai: string; onChange: (v: string) => void }) {
  const t = useT().jadwal;
  const idSaya = useIdSaya(tim);
  const opsi = tim.filter(a => a.aktif).map(a => ({ nilai: a.id, label: a.id === idSaya ? t.saya(a.nama) : a.nama, avatar: a.nama }));
  return <PilihSatu label={t.tutor} opsi={opsi} value={nilai || idSaya} onChange={onChange} cari={t.cariTutor} />;
}

const durasiSah = (d: number) => Number.isInteger(d) && d >= 15 && d <= 480;

// ---------- Form ----------
function FormJadwal({ awal, murid, tim, bimbel, onSelesai, onBatal }: { awal?: Jadwal; murid: MuridRef[]; tim: Anggota[]; bimbel: boolean; onSelesai: () => void; onBatal: () => void }) {
  const t = useT();
  const tj = t.jadwal;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const fid = useId();
  const [judul, setJudul] = useState(awal?.judul ?? '');
  const [hari, setHari] = useState(awal?.hari ?? hariIniNomor());
  const [jam, setJam] = useState(awal ? jamPendek(awal.jamMulai) : '16:00');
  const [durasi, setDurasi] = useState(String(awal?.durasiMenit ?? 90));
  const [tutor, setTutor] = useState(awal?.tutorId ?? '');
  const idSaya = useIdSaya(tim);
  const [ids, setIds] = useState<string[]>(awal?.murid.map(m => m.id) ?? []);
  const [mulai, setMulai] = useState(awal?.berlakuMulai?.slice(0, 10) ?? hariIni());
  // Seats: empty = no limit beyond the usual 40.
  const [kapasitas, setKapasitas] = useState(awal?.kapasitas ? String(awal.kapasitas) : '');
  const [salah, setSalah] = useState<Record<string, string>>({});

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    const s: Record<string, string> = {};
    const d = Number(durasi);
    if (!judul.trim()) s.judul = tj.galat.judul;
    if (!jam) s.jam = tj.galat.jam;
    if (!durasiSah(d)) s.durasi = tj.galat.durasi;
    if (ids.length === 0) s.murid = tj.galat.murid;
    const kap = kapasitas.trim() ? Number(kapasitas) : null;
    if (kap !== null && !(Number.isInteger(kap) && kap >= 1 && kap <= 40)) s.kapasitas = t.kendali.kapasitas.petunjuk;
    setSalah(s);
    if (Object.keys(s).length) return;
    const badan: Record<string, unknown> = { judul: judul.trim(), hari, jamMulai: jam, durasiMenit: d, muridIds: ids, berlakuMulai: mulai || undefined, kapasitas: kap };
    // When editing, the tutor is always sent so it can be set back to yourself.
    const pilihTutor = tutor || idSaya;
    if (bimbel && pilihTutor) badan.tutorId = pilihTutor;
    const h = await jalankan(() => awal ? patch(`/api/jadwal/${awal.id}`, badan) : post('/api/jadwal', badan));
    if (h !== undefined) { tampil(awal ? tj.form.diperbarui : tj.form.ditambahkan); onSelesai(); }
  }

  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={awal ? tj.form.ubah : tj.form.tambah} ket={tj.form.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}>{tj.form.simpan}</Tombol></>}>
    <form id={fid} className="grid gap-4" onSubmit={kirim} noValidate aria-label={awal ? tj.form.ubah : tj.form.tambah}>
      <Isian label={tj.form.judul} value={judul} onChange={e => setJudul(e.target.value)} galat={salah.judul} petunjuk={tj.form.petunjukJudul} maxLength={120} />
      <PilihHari nilai={hari} onChange={setHari} />
      <div className="grid gap-4 sm:grid-cols-2">
        <IsianJam label={tj.form.jamMulai} value={jam} onChange={setJam} galat={salah.jam} />
        <IsianTanggal label={tj.form.berlakuMulai} value={mulai} onChange={setMulai} />
      </div>
      <PilihDurasi nilai={durasi} onChange={setDurasi} galat={salah.durasi} />
      {bimbel && <PilihanTutor tim={tim} nilai={tutor} onChange={setTutor} />}
      <Isian label={t.kendali.kapasitas.label} type="number" inputMode="numeric" min={1} max={40} value={kapasitas} onChange={e => setKapasitas(e.target.value)}
        galat={salah.kapasitas} petunjuk={t.kendali.kapasitas.petunjuk} className="max-w-40" />
      <PilihanMurid murid={murid} ids={ids} onChange={setIds} galat={salah.murid} />
      {awal && <p className="text-sm text-muted-foreground">{tj.form.infoUbah}</p>}
      <Galat teks={galat} />
    </form>
  </DialogResponsif>;
}

function FormSesi({ murid, tim, bimbel, pengelola, tanggalAwal, isianAwal, onSelesai, onBatal }: { murid: MuridRef[]; tim: Anggota[]; bimbel: boolean; pengelola: boolean; tanggalAwal?: string; isianAwal?: { murid?: string; judul?: string }; onSelesai: () => void; onBatal: () => void }) {
  const t = useT();
  const tj = t.jadwal;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const fid = useId();
  // A make-up session offered from a guardian's absence request (Home) arrives with the student and title filled in.
  const [judul, setJudul] = useState(isianAwal?.judul ?? '');
  const [tanggal, setTanggal] = useState(tanggalAwal ?? hariIni());
  const [jam, setJam] = useState('16:00');
  const [durasi, setDurasi] = useState('90');
  const [tutor, setTutor] = useState('');
  const [pengganti, setPengganti] = useState(true);
  const [ids, setIds] = useState<string[]>(isianAwal?.murid ? [isianAwal.murid] : []);
  const [salah, setSalah] = useState<Record<string, string>>({});

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    const s: Record<string, string> = {};
    const d = Number(durasi);
    if (!judul.trim()) s.judul = tj.galat.judul;
    if (!tanggal) s.tanggal = tj.galat.tanggal;
    if (!jam) s.jam = tj.galat.jam;
    if (!durasiSah(d)) s.durasi = tj.galat.durasi;
    if (ids.length === 0) s.murid = tj.galat.murid;
    setSalah(s);
    if (Object.keys(s).length) return;
    const badan: Record<string, unknown> = { judul: judul.trim(), tanggal, jamMulai: jam, durasiMenit: d, pengganti, muridIds: ids };
    if (pengelola && bimbel && tutor) badan.tutorId = tutor;
    const h = await jalankan(() => post('/api/sesi', badan));
    if (h !== undefined) { tampil(tj.sesi.dibuat(tgl(tanggal))); onSelesai(); }
  }

  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={tj.sesi.judulDialog} ket={tj.sesi.ket}
    kaki={<><Tombol onClick={onBatal}>{t.umum.batal}</Tombol><Tombol varian="utama" type="submit" form={fid} sibuk={sibuk}>{tj.sesi.buat}</Tombol></>}>
    <form id={fid} className="grid gap-4" onSubmit={kirim} noValidate aria-label={tj.sesi.judulDialog}>
      <Isian label={tj.form.judul} value={judul} onChange={e => setJudul(e.target.value)} galat={salah.judul} maxLength={120} />
      <div className="grid gap-4 sm:grid-cols-2">
        <IsianTanggal label={tj.sesi.tanggal} value={tanggal} onChange={setTanggal} galat={salah.tanggal} />
        <IsianJam label={tj.form.jamMulai} value={jam} onChange={setJam} galat={salah.jam} />
      </div>
      <PilihDurasi nilai={durasi} onChange={setDurasi} galat={salah.durasi} />
      {pengelola && bimbel && <PilihanTutor tim={tim} nilai={tutor} onChange={setTutor} />}
      <PilihanMurid murid={murid} ids={ids} onChange={setIds} galat={salah.murid} />
      <label className="flex min-h-11 items-center justify-between gap-3 rounded-lg border bg-card px-3 text-sm font-medium">
        <span>{tj.sesi.pengganti}</span>
        <Switch checked={pengganti} onCheckedChange={setPengganti} />
      </label>
      <Galat teks={galat} />
    </form>
  </DialogResponsif>;
}

// ---------- Session views ----------
function Inisial3({ murid }: { murid: MuridRef[] }) {
  const t = useT().jadwal;
  if (murid.length === 0) return null;
  return <div className="flex items-center" aria-label={t.muridAria(murid.length)}>
    <div className="flex -space-x-1.5">
      {murid.slice(0, 3).map(m => <InisialAvatar key={m.id} nama={m.nama} ukuran="sm" className="ring-2 ring-card" />)}
    </div>
    {murid.length > 3 && <span className="ml-1.5 text-xs text-muted-foreground tabular">+{murid.length - 3}</span>}
  </div>;
}

const kelasBlok = (aktif: boolean) => aktif
  ? 'border-l-primary bg-secondary text-secondary-foreground hover:bg-secondary/70'
  : 'border-l-muted-foreground/40 bg-muted text-muted-foreground';

/** Session block in the week calendar (desktop). */
function BlokSesi({ j, onBuka }: { j: Jadwal; onBuka: () => void }) {
  return <li>
    <button type="button" onClick={onBuka} aria-label={`${j.judul}, ${rentang(j)}`}
      className={cn('grid w-full min-w-0 gap-1 rounded-lg border-l-4 px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', kelasBlok(j.aktif))}>
      <span className={cn('whitespace-nowrap text-[0.7rem] font-semibold tabular', !j.aktif && 'line-through')}>{rentang(j)}</span>
      <Tooltip>
        <TooltipTrigger asChild><span className={cn('line-clamp-2 text-sm font-medium leading-snug', !j.aktif && 'line-through')}>{j.judul}</span></TooltipTrigger>
        <TooltipContent side="top">{j.judul}</TooltipContent>
      </Tooltip>
      <Inisial3 murid={j.murid} />
    </button>
  </li>;
}

/** Session card on phones and tablets. */
function KartuJadwal({ j, onBuka }: { j: Jadwal; onBuka: () => void }) {
  const t = useT().jadwal;
  return <li>
    <button type="button" onClick={onBuka} className={cn('grid w-full gap-2 rounded-xl border border-l-4 p-3 text-left shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', kelasBlok(j.aktif))}>
      <span className={cn('flex items-center gap-1.5 text-sm font-semibold tabular', !j.aktif && 'line-through')}><Clock className="size-4 shrink-0" />{rentang(j)}</span>
      <span className={cn('text-base font-semibold leading-snug', !j.aktif && 'line-through')}>{j.judul}</span>
      <span className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <Inisial3 murid={j.murid} />
        <span className="flex items-center gap-1.5">
          {j.tutorNama && <><UserRound className="size-4" /><span className="max-w-40 truncate">{j.tutorNama}</span></>}
          {!j.tutorNama && <><Users className="size-4" /><span className="tabular">{t.muridN(j.murid.length)}</span></>}
        </span>
      </span>
      {!j.aktif && <Badge variant="outline" className="w-fit bg-muted text-muted-foreground">{t.nonaktif}</Badge>}
    </button>
  </li>;
}

// ---------- Detail sheet ----------
function LembarJadwal({ j, pengelola, onTutup, onUbah, onSelesai }: { j: Jadwal | null; pengelola: boolean; onTutup: () => void; onUbah: (j: Jadwal) => void; onSelesai: () => void }) {
  const { jadwal: t, umum } = useT();
  const { tampil } = useToast();
  const { sibuk, jalankan } = useAksi();
  async function atur(aktif: boolean) {
    if (!j) return;
    const h = await jalankan(() => patch(`/api/jadwal/${j.id}`, { aktif }));
    if (h !== undefined) { tampil(aktif ? t.lembar.diaktifkan : t.lembar.dinonaktifkan); onSelesai(); }
    else tampil(t.lembar.gagal, { jenis: 'galat' });
  }
  const baris = j ? [
    { ikon: CalendarDays, k: t.lembar.hari, v: <span>{t.lembar.setiap(umum.hari[j.hari - 1]!)}</span> },
    { ikon: Clock, k: t.lembar.waktu, v: <span className="tabular">{rentang(j)} ({t.menitPendek(j.durasiMenit)})</span> },
    { ikon: UserRound, k: t.lembar.tutor, v: <span>{j.tutorNama || t.lembar.sendiri}</span> },
    { ikon: CalendarClock, k: t.lembar.berlakuMulai, v: <span className="tabular">{tgl(j.berlakuMulai)}{j.berlakuSampai ? t.lembar.sampaiTgl(tgl(j.berlakuSampai)) : ''}</span> },
  ] : [];
  return <Sheet open={j !== null} onOpenChange={b => { if (!b) onTutup(); }}>
    <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
      {j && <>
        <SheetHeader className="border-b pr-14">
          <SheetTitle className="text-base leading-snug">{j.judul}</SheetTitle>
          <SheetDescription className="flex items-center gap-2">{j.aktif ? <Badge variant="secondary">{t.aktif}</Badge> : <Badge variant="outline" className="bg-muted text-muted-foreground">{t.nonaktif}</Badge>}</SheetDescription>
        </SheetHeader>
        <div className="grid flex-1 content-start gap-5 overflow-y-auto p-4">
          <dl className="grid gap-3">
            {baris.map(b => <div key={b.k} className="flex items-start gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><b.ikon className="size-4" /></span>
              <div className="grid"><dt className="text-xs text-muted-foreground">{b.k}</dt><dd className="text-sm font-medium">{b.v}</dd></div>
            </div>)}
          </dl>
          <section className="grid gap-2" aria-label={t.lembar.murid}>
            <h3 className="text-sm font-semibold">{t.lembar.murid} (<span className="tabular">{j.murid.length}</span>)</h3>
            <ul className="divide-y rounded-xl border bg-card">
              {j.murid.map(m => <li key={m.id} className="flex min-h-12 items-center gap-3 px-3 py-2"><InisialAvatar nama={m.nama} ukuran="sm" /><span className="text-sm font-medium">{m.nama}</span></li>)}
            </ul>
          </section>
          <DaftarTungguKelas key={j.id} jadwalId={j.id} pengelola={pengelola} onBerubah={onSelesai} />
        </div>
        {pengelola && <SheetFooter className="grid grid-cols-2 gap-2 border-t">
          <Tombol onClick={() => onUbah(j)}><Pencil />{t.lembar.ubah}</Tombol>
          {j.aktif
            ? <Konfirmasi judul={t.lembar.nonaktifJudul} pesan={t.lembar.nonaktifPesan} yaLabel={t.lembar.yaNonaktif} bahaya sibuk={sibuk} onYa={() => atur(false)}>
              {minta => <Tombol varian="bahaya" onClick={minta}><PowerOff />{t.lembar.nonaktifkan}</Tombol>}
            </Konfirmasi>
            : <Tombol varian="utama" sibuk={sibuk} onClick={() => void atur(true)}><Power />{t.lembar.aktifkan}</Tombol>}
        </SheetFooter>}
      </>}
    </SheetContent>
  </Sheet>;
}

// ---------- Table view ----------
function TabelJadwal({ data, onBuka }: { data: Jadwal[]; onBuka: (j: Jadwal) => void }) {
  const { jadwal: t, umum } = useT();
  const k = t.kalender.kolom, f = t.kalender.filter;
  const kolom = useMemo<ColumnDef<Jadwal, any>[]>(() => [
    { id: 'hari', accessorFn: j => j.hari * 10000 + Number(jamPendek(j.jamMulai).replace(':', '')), meta: { judul: k.hari },
      header: ({ column }) => <KepalaUrut column={column} judul={k.hari} />, cell: ({ row: { original: j } }) => <span className="font-medium">{umum.hari[j.hari - 1]}</span> },
    { id: 'waktu', accessorFn: j => jamPendek(j.jamMulai), meta: { judul: k.waktu },
      header: ({ column }) => <KepalaUrut column={column} judul={k.waktu} />, cell: ({ row: { original: j } }) => <span className="whitespace-nowrap tabular">{rentang(j)}</span> },
    { id: 'durasi', accessorFn: j => j.durasiMenit, meta: { judul: k.durasi, kanan: true },
      header: ({ column }) => <KepalaUrut column={column} judul={k.durasi} kanan />, cell: ({ row: { original: j } }) => t.menitPendek(j.durasiMenit) },
    { id: 'judul', accessorFn: j => j.judul, enableHiding: false,
      header: ({ column }) => <KepalaUrut column={column} judul={k.judul} />, cell: ({ row: { original: j } }) => <span className="line-clamp-2 max-w-64">{j.judul}</span> },
    { id: 'murid', accessorFn: j => j.murid.length, meta: { judul: k.murid },
      header: ({ column }) => <KepalaUrut column={column} judul={k.murid} />, cell: ({ row: { original: j } }) => <span className="flex items-center gap-2"><Inisial3 murid={j.murid} /><span className="text-xs text-muted-foreground tabular">{j.murid.length}</span></span> },
    { id: 'tutor', accessorFn: j => j.tutorNama ?? '', meta: { judul: k.tutor },
      header: ({ column }) => <KepalaUrut column={column} judul={k.tutor} />, cell: ({ row: { original: j } }) => <span className="text-muted-foreground">{j.tutorNama || '-'}</span> },
    { id: 'berlaku', accessorFn: j => j.berlakuMulai, meta: { judul: k.berlaku },
      header: ({ column }) => <KepalaUrut column={column} judul={k.berlaku} />, cell: ({ row: { original: j } }) => <span className="whitespace-nowrap text-sm tabular">{tgl(j.berlakuMulai)}{j.berlakuSampai ? ` – ${tgl(j.berlakuSampai)}` : ''}</span> },
    { id: 'status', accessorFn: j => (j.aktif ? 0 : 1), meta: { judul: k.status },
      header: ({ column }) => <KepalaUrut column={column} judul={k.status} />,
      cell: ({ row: { original: j } }) => j.aktif ? <Badge variant="secondary">{t.aktif}</Badge> : <Badge variant="outline" className="bg-muted text-muted-foreground">{t.nonaktif}</Badge> },
  ], [t, umum, k]);
  const saring = useMemo<Saring<Jadwal>[]>(() => [
    { id: 'hari', judul: f.hari, nilai: j => String(j.hari), opsi: umum.hari.map((h, i) => ({ nilai: String(i + 1), label: h })) },
    { id: 'tutor', judul: f.tutor, nilai: j => j.tutorNama },
    { id: 'status', judul: f.status, nilai: j => (j.aktif ? 'aktif' : 'nonaktif'), opsi: [{ nilai: 'aktif', label: t.aktif }, { nilai: 'nonaktif', label: t.nonaktif }] },
    { id: 'murid', judul: f.murid, jenis: 'rentang', nilai: j => j.murid.length },
    { id: 'durasi', judul: f.durasi, jenis: 'rentang', nilai: j => j.durasiMenit, satuan: f.menit },
  ], [f, umum, t]);
  return <TabelData<Jadwal> data={data} kolom={kolom} saring={saring} idBaris={j => j.id} onBaris={onBuka} simpanKe="jadwal" sembunyiAwal={['durasi', 'berlaku']}
    urutAwal={[{ id: 'hari', desc: false }]} cari={{ placeholder: f.cari, kolom: ['judul', 'tutorNama'] }}
    ekspor={{ nama: f.berkas, kolom: [
      { judul: k.hari, nilai: j => umum.hari[j.hari - 1] }, { judul: k.waktu, nilai: j => rentang(j) }, { judul: k.durasi, nilai: j => j.durasiMenit },
      { judul: k.judul, nilai: j => j.judul }, { judul: k.murid, nilai: j => j.murid.map(m => m.nama).join('; ') }, { judul: k.tutor, nilai: j => j.tutorNama ?? '' },
      { judul: k.berlaku, nilai: j => `${j.berlakuMulai}${j.berlakuSampai ? ` – ${j.berlakuSampai}` : ''}` }, { judul: k.status, nilai: j => (j.aktif ? t.aktif : t.nonaktif) },
    ] }}
    kaki={b => {
      const aktif = b.filter(j => j.aktif);
      const murid = new Set(aktif.flatMap(j => j.murid.map(m => m.id))).size;
      const jam = aktif.reduce((s, j) => s + j.durasiMenit, 0) / 60;
      return <span className="text-muted-foreground tabular">{f.ringkas(aktif.length, murid, Math.round(jam * 10) / 10)}</span>;
    }} />;
}

// ---------- Page ----------
export default function JadwalHalaman() {
  const { jadwal: t, umum } = useT();
  const { saya, pengelola } = useSaya();
  const bimbel = saya.mode === 'bimbel';
  const hasil = useData<Jadwal[]>('/api/jadwal');
  const muridApi = useData<MuridDaftar[]>(pengelola ? '/api/murid' : null);
  const tim = useData<Anggota[]>(pengelola && bimbel ? '/api/tim' : null);
  const [hari, setHari] = useState(hariIniNomor());
  // View: week (the weekly template), month (dated sessions) or list (table, wide screens).
  // Shared through the URL (?v=bulan&bulan=2026-12) and remembered on this device.
  const [sp, setSp] = useSearchParams();
  const vUrl = sp.get('v');
  const dipilih: Tampilan = TAMPILAN.includes(vUrl as Tampilan) ? vUrl as Tampilan : bacaTampilan();
  // The list (table) only exists on wide screens; a saved or shared "list" opens the week view elsewhere.
  const [layarLebar, setLayarLebar] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches);
  useEffect(() => {
    const mql = window.matchMedia('(min-width: 1280px)');
    const h = () => setLayarLebar(mql.matches);
    mql.addEventListener('change', h);
    return () => mql.removeEventListener('change', h);
  }, []);
  const tampilan: Tampilan = dipilih === 'daftar' && !layarLebar ? 'minggu' : dipilih;
  const bulan = bulanSah(sp.get('bulan')) ? sp.get('bulan')! : bulanIni();
  const ubahTampilan = (v: Tampilan) => {
    try { localStorage.setItem(KUNCI_TAMPILAN, v); } catch { /* storage blocked */ }
    setSp(p => { const n = new URLSearchParams(p); n.set('v', v); if (v !== 'bulan') n.delete('bulan'); return n; }, { replace: true });
  };
  const setBulan = (b: string) => setSp(p => { const n = new URLSearchParams(p); n.set('v', 'bulan'); n.set('bulan', b); return n; }, { replace: true });
  const [tanggalSesi, setTanggalSesi] = useState<string | undefined>();
  const [segar, setSegar] = useState(0);
  const [mode, setMode] = useState<null | 'baru' | 'sesi' | Jadwal>(null);
  const [isianSesi, setIsianSesi] = useState<{ murid?: string; judul?: string } | undefined>();
  // ?sesi=1 (quick actions, the empty attendance screen) opens the extra-session form once. An effect, not the
  // initial state, so it also works when the link is followed while this page is already open.
  useEffect(() => {
    if (!sp.has('sesi')) return;
    if (sp.get('sesi') === '1') { setTanggalSesi(undefined); setIsianSesi({ murid: sp.get('murid') ?? undefined, judul: sp.get('judul')?.slice(0, 120) ?? undefined }); setMode('sesi'); }
    setSp(p => { const n = new URLSearchParams(p); n.delete('sesi'); n.delete('murid'); n.delete('judul'); return n; }, { replace: true });
  }, [sp, setSp]);
  const [terpilihId, setTerpilihId] = useState<string | null>(null);
  const [geser, setGeser] = useState(0);
  const nomorHariIni = hariIniNomor();
  const seninIni = geserHari(hariIni(), -(nomorHariIni - 1));
  const senin = geserHari(seninIni, geser * 7);
  const minggu = geserHari(senin, 6);
  const barisHari = useRef<HTMLDivElement>(null);
  useEffect(() => {
    barisHari.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [hari, hasil.data]);

  const muridPilihan = useMemo<MuridRef[]>(() => {
    if (pengelola) return (muridApi.data ?? []).filter(m => m.aktif).map(m => ({ id: m.id, nama: m.nama }));
    const peta = new Map<string, MuridRef>();
    for (const j of hasil.data ?? []) for (const m of j.murid) peta.set(m.id, m);
    return [...peta.values()].sort((a, b) => a.nama.localeCompare(b.nama));
  }, [pengelola, muridApi.data, hasil.data]);
  const anggota = tim.data ?? [];
  const selesai = () => { setMode(null); void hasil.muat(); setSegar(n => n + 1); };
  const tutup = () => setMode(null);
  const terpilih = hasil.data?.find(j => j.id === terpilihId) ?? null;

  const aksi = <>
    <Tombol onClick={() => { setTanggalSesi(undefined); setIsianSesi(undefined); setMode('sesi'); }}><CalendarPlus />{t.sesiTambahan}</Tombol>
    {pengelola && <Tombol varian="utama" onClick={() => setMode('baru')}><Plus />{t.tambah}</Tombol>}
  </>;

  return <Layar judul={pengelola ? t.judul : t.judulSaya} ket={t.ket} aksi={aksi}>
    {pengelola && muridApi.galat && <Galat teks={muridApi.galat} onCobaLagi={() => void muridApi.muat()} />}

    <ToggleGroup type="single" variant="outline" value={tampilan} onValueChange={v => { if (v) ubahTampilan(v as Tampilan); }} aria-label={t.bulan.tampilan} className="w-full sm:w-auto">
      <ToggleGroupItem value="minggu" className="h-11 flex-1 px-4 md:h-9 sm:flex-none">{t.bulan.minggu}</ToggleGroupItem>
      <ToggleGroupItem value="bulan" className="h-11 flex-1 px-4 md:h-9 sm:flex-none">{t.bulan.bulan}</ToggleGroupItem>
      <ToggleGroupItem value="daftar" className="hidden h-9 px-4 xl:inline-flex">{t.bulan.daftar}{hasil.data && <Badge variant="secondary" className="ml-1 tabular">{hasil.data.length}</Badge>}</ToggleGroupItem>
    </ToggleGroup>

    {tampilan === 'bulan' ? <KalenderBulan bulan={bulan} setBulan={setBulan} bimbel={bimbel} pengelola={pengelola} segar={segar}
      onTambah={d => { setTanggalSesi(d); setIsianSesi(undefined); setMode('sesi'); }} />
    : <Data hasil={hasil} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={CalendarClock} judul={t.kosongJudul} ket={pengelola ? t.kosongKetPengelola : t.kosongKetTutor}
        aksi={pengelola ? <Tombol varian="utama" onClick={() => setMode('baru')}><Plus />{t.tambah}</Tombol> : undefined} />}>
      {d => {
        const urut = [...d].sort((a, b) => a.jamMulai.localeCompare(b.jamMulai));
        const dihari = (n: number) => urut.filter(j => j.hari === n);
        const jumlah = (n: number) => dihari(n).filter(j => j.aktif).length;
        const baris = dihari(hari);
        const aktifSemua = d.filter(j => j.aktif).length;
        const buka = (j: Jadwal) => setTerpilihId(j.id);
        const aktifList = d.filter(j => j.aktif);
        const muridTerjadwal = new Set(aktifList.flatMap(j => j.murid.map(m => m.id))).size;
        const peta = new Map<string, number>();
        for (const j of aktifList) if (j.tutorNama) peta.set(j.tutorNama, (peta.get(j.tutorNama) ?? 0) + 1);
        const perTutor = [...peta.entries()].sort((a, b) => b[1] - a[1]);
        return <>
          {/* Wide screens: the weekly calendar or the list */}
          <div className="hidden gap-4 xl:grid">
            {tampilan !== 'daftar' && <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Tombol onClick={() => setGeser(g => g - 1)} aria-label={t.kalender.mingguLalu}><ChevronLeft />{t.kalender.mingguLalu}</Tombol>
                <Tombol onClick={() => setGeser(0)} disabled={geser === 0}>{t.kalender.mingguIni}</Tombol>
                <Tombol onClick={() => setGeser(g => g + 1)} aria-label={t.kalender.mingguDepan}>{t.kalender.mingguDepan}<ChevronRight /></Tombol>
                <span className="ml-1 text-sm font-medium tabular" aria-live="polite">{labelMinggu(senin, minggu)}</span>
              </div>
              <section aria-label={t.kalender.mingguan} className="grid grid-cols-7 gap-2">
                {umum.hari.map((nama, i) => {
                  const n = i + 1, ada = dihari(n), tanggal = geserHari(senin, i), ini = tanggal === hariIni();
                  return <div key={nama} className="grid min-h-48 min-w-0 content-start gap-2">
                    <div className={cn('grid justify-items-center gap-0.5 rounded-xl border bg-card py-2', ini && 'border-primary ring-2 ring-primary/30')}>
                      <span className={cn('text-xs font-medium', ini ? 'text-primary' : 'text-muted-foreground')}>{nama}</span>
                      <span className={cn('text-lg font-semibold leading-none tabular', ini && 'text-primary')}>{Number(tanggal.slice(8, 10))}</span>
                    </div>
                    {ada.length === 0
                      ? <p className="px-1 py-2 text-center text-xs text-muted-foreground">{t.kalender.tidakAdaSesi}</p>
                      : <ul className="grid gap-2">{ada.map(j => <BlokSesi key={j.id} j={j} onBuka={() => buka(j)} />)}</ul>}
                  </div>;
                })}
              </section>
              <section aria-label={t.kalender.ringkasan} className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
                <h2 className="font-semibold">{t.kalender.ringkasan}</h2>
                <span><span className="font-semibold tabular">{aktifList.length}</span> <span className="text-muted-foreground">{t.kalender.sesiKata(aktifList.length)}</span></span>
                <span><span className="font-semibold tabular">{muridTerjadwal}</span> <span className="text-muted-foreground">{t.kalender.muridTerjadwal(muridTerjadwal)}</span></span>
                {perTutor.map(([nama, jml]) => <span key={nama} className="flex items-center gap-1.5"><InisialAvatar nama={nama} ukuran="sm" className="size-6 text-[0.65rem]" /><span>{nama}</span><span className="text-muted-foreground tabular">{jml} {t.kalender.sesiKata(jml)}</span></span>)}
              </section>
            </div>}

            {tampilan === 'daftar' && <section aria-label={t.kalender.daftarAria}><TabelJadwal data={d} onBuka={buka} /></section>}
          </div>

          {/* Phones and tablets: pick a day */}
          <section aria-label={t.kalender.mingguan} className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:hidden">
            <div className="relative">
            <div ref={barisHari} role="group" aria-label={t.kalender.pilihHari} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0">
              {umum.hariPendek.map((s, i) => {
                const n = i + 1, pilih = hari === n;
                return <button key={s} type="button" aria-pressed={pilih} aria-label={t.kalender.hariLabel(umum.hari[i]!, jumlah(n))} onClick={() => setHari(n)}
                  className={cn('relative grid min-h-14 min-w-16 flex-1 shrink-0 place-items-center content-center gap-0.5 rounded-xl border px-3 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98]',
                    pilih ? 'border-primary bg-primary text-primary-foreground shadow-xs' : 'bg-card hover:bg-accent')}>
                  <span className="text-sm font-semibold">{s}</span>
                  <span className={cn('text-xs tabular', pilih ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{jumlah(n)} {t.kalender.sesiKata(jumlah(n))}</span>
                  {n === nomorHariIni && <span aria-hidden className={cn('absolute right-2 top-2 size-1.5 rounded-full', pilih ? 'bg-primary-foreground' : 'bg-primary')} />}
                </button>;
              })}
            </div>
            <div aria-hidden className="pointer-events-none absolute inset-y-0 -right-4 w-10 bg-gradient-to-l from-background to-transparent md:hidden" />
            </div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">{umum.hari[hari - 1]}</h2>
              {hari === nomorHariIni && <Badge>{umum.hariIni}</Badge>}
            </div>
            {baris.length === 0
              ? <p className="rounded-xl border border-dashed bg-card/60 px-4 py-8 text-center text-sm text-muted-foreground">{t.kalender.tidakAdaHari(umum.hari[hari - 1]!)}</p>
              : <ul className="grid gap-3 md:grid-cols-2">{baris.map(j => <KartuJadwal key={j.id} j={j} onBuka={() => buka(j)} />)}</ul>}
          </section>
        </>;
      }}
    </Data>}

    <LembarJadwal j={terpilih} pengelola={pengelola} onTutup={() => setTerpilihId(null)} onUbah={j => { setTerpilihId(null); setMode(j); }} onSelesai={() => { setTerpilihId(null); void hasil.muat(); }} />

    {mode === 'sesi' && <FormSesi murid={muridPilihan} tim={anggota} bimbel={bimbel} pengelola={pengelola} tanggalAwal={tanggalSesi} isianAwal={isianSesi} onSelesai={selesai} onBatal={tutup} />}
    {mode !== null && mode !== 'sesi' && <FormJadwal key={typeof mode === 'object' ? mode.id : 'baru'} awal={typeof mode === 'object' ? mode : undefined} murid={muridPilihan} tim={anggota} bimbel={bimbel} onSelesai={selesai} onBatal={tutup} />}
  </Layar>;
}

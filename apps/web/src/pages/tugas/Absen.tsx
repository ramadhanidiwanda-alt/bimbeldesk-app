import { useState } from 'react';
import { useParams } from 'react-router';
import { Ban, Check, ChevronDown, Clock, NotebookPen, QrCode, Stethoscope, UserX, MailQuestion, Zap } from 'lucide-react';
import { Alur, BarSisa, Bagian, Data, Galat, InisialAvatar, Isian, Konfirmasi, Layar, Status, Tombol, namaStatus, useAksi, useData, useSaya, useToast } from '../../ui';
import { hariIni, namaHari, pesanGalat, post, put, tgl } from '../../api';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { DialogQr } from './DialogQr';
import { KegiatanSesi } from './KegiatanSesi';

type StatusHadir = 'hadir' | 'izin' | 'izin_mendadak' | 'sakit' | 'alpa';
interface Catatan { materi: string | null; capaian: string | null; nilai: number | null; pr: string | null; catatan: string | null }
interface MuridSesi {
  muridId: string; nama: string; status: StatusHadir | null; catatan: Catatan | null; paketAktif: { sisa: number | null; totalPertemuan?: number | null; status: string; nama: string } | null;
  /** The guardian asked from the parent page to excuse this session: "excused" is suggested, staff still record it. */
  izinWali?: { alasan: string; dibuatPada: string } | null;
}
interface Sesi { id: string; judul: string; tanggal: string; jamMulai: string; durasiMenit: number; pengganti: boolean; batal: boolean; tutorNama: string; murid: MuridSesi[] }
interface HasilKehadiran { kehadiranId: string; tanpaPaket: boolean; paket: { id: string; nama: string; sisa: number | null; totalPertemuan?: number | null; status: string } | null }

const KUNCI: { nilai: 'hadir' | 'izin' | 'sakit' | 'alpa'; ikon: typeof Check; aktif: string }[] = [
  { nilai: 'hadir', ikon: Check, aktif: 'bg-success text-white border-success' },
  { nilai: 'izin', ikon: MailQuestion, aktif: 'bg-warning text-white border-warning' },
  { nilai: 'sakit', ikon: Stethoscope, aktif: 'bg-warning text-white border-warning' },
  { nilai: 'alpa', ikon: UserX, aktif: 'bg-destructive text-white border-destructive' },
];
const CAPAIAN = ['paham', 'perlu_latihan', 'belum'] as const;

function CatatanMurid({ sesiId, murid }: { sesiId: string; murid: MuridSesi }) {
  const t = useT().tugas.absen;
  const c = murid.catatan;
  const { tampil } = useToast();
  const { sibuk, galat, jalankan } = useAksi();
  const [materi, setMateri] = useState(c?.materi ?? '');
  const [capaian, setCapaian] = useState(c?.capaian ?? '');
  const [nilai, setNilai] = useState(c?.nilai != null ? String(c.nilai) : '');
  const [pr, setPr] = useState(c?.pr ?? '');
  const [salahNilai, setSalahNilai] = useState<string | null>(null);

  async function simpan() {
    const n = nilai.trim() === '' ? null : Number(nilai);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 100)) { setSalahNilai(t.catatan.salahNilai); return; }
    setSalahNilai(null);
    const h = await jalankan(() => put(`/api/sesi/${sesiId}/catatan`, {
      muridId: murid.muridId, materi: materi.trim() || null, capaian: capaian || null, nilai: n, pr: pr.trim() || null, catatan: c?.catatan ?? null,
    }));
    if (h !== undefined) tampil(t.catatan.tersimpan(murid.nama));
  }

  const ada = !!(c?.materi || c?.capaian || c?.nilai != null || c?.pr);
  return <details className="group border-t" open={false}>
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-primary hover:bg-accent/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      <NotebookPen className="size-4" />{ada ? t.catatan.ada : t.catatan.tambah}<span className="font-normal text-muted-foreground">{t.catatan.opsional}</span>
      {ada && <Badge variant="secondary" className="ml-1">{t.catatan.badge}</Badge>}
      <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-180" />
    </summary>
    <div className="grid gap-4 px-4 pb-4 pt-1">
      <Isian label={t.catatan.materi} value={materi} onChange={e => setMateri(e.target.value)} maxLength={500} />
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">{t.catatan.capaian}</span>
        <Alur label={t.catatan.capaianLabel(murid.nama)} pilihan={CAPAIAN.map(nilai => ({ nilai, label: t.capaian[nilai] }))} value={capaian} onChange={v => setCapaian(capaian === v ? '' : v)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Isian label={t.catatan.nilai} inputMode="numeric" value={nilai} onChange={e => setNilai(e.target.value)} galat={salahNilai} />
        <Isian label={t.catatan.pr} value={pr} onChange={e => setPr(e.target.value)} maxLength={500} />
      </div>
      <Galat teks={galat} />
      <Tombol sibuk={sibuk} onClick={simpan} className="justify-self-start">{t.catatan.simpan}</Tombol>
    </div>
  </details>;
}

export default function Absen() {
  const t = useT();
  const ta = t.tugas.absen;
  const ti = t.orangtua.izin;
  const { id = '' } = useParams();
  const { pengelola, saya } = useSaya();
  const potong = (st: string) => (saya.aturanKuota[st] ?? (st === 'izin' || st === 'sakit' ? 0 : 1)) > 0;
  const { tampil } = useToast();
  const hasil = useData<Sesi>(`/api/sesi/${id}`);
  const [balasan, setBalasan] = useState<Record<string, HasilKehadiran>>({});
  const [lokal, setLokal] = useState<Record<string, StatusHadir>>({});
  const [sibukId, setSibukId] = useState<string | null>(null);
  const [galatId, setGalatId] = useState<Record<string, string>>({});
  const batal = useAksi();
  const [qr, setQr] = useState(false);

  async function catat(s: Sesi, m: MuridSesi, status: StatusHadir) {
    setSibukId(m.muridId);
    setGalatId(g => { const n = { ...g }; delete n[m.muridId]; return n; });
    try {
      const h = await post<HasilKehadiran>(`/api/sesi/${s.id}/kehadiran`, { muridId: m.muridId, status });
      setBalasan(b => ({ ...b, [m.muridId]: h }));
      setLokal(l => ({ ...l, [m.muridId]: status }));
      void hasil.muat();
    } catch (e) {
      setGalatId(g => ({ ...g, [m.muridId]: pesanGalat(e) }));
    } finally { setSibukId(null); }
  }

  async function batalkan() {
    const h = await batal.jalankan(() => post(`/api/sesi/${id}/batal`));
    if (h !== undefined) { tampil(ta.sesiDibatalkan); void hasil.muat(); }
  }

  return <Layar judul={ta.judul} kembali="/tugas" kembaliTeks={t.shell.menu.tugas} lebar="sedang">
    <Data hasil={hasil}>
      {s => {
        const belum = s.tanggal > hariIni();
        const status = (m: MuridSesi) => lokal[m.muridId] ?? m.status;
        const tercatat = s.murid.filter(m => status(m)).length;
        const adaAbsen = tercatat > 0;
        const kunci = s.batal || belum;
        return <div className="grid gap-5">
          <section aria-label={ta.sesi} className="rounded-xl border bg-card p-4 md:p-5 shadow-xs grid gap-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="grid gap-1">
                <h2 className="text-xl font-semibold tracking-tight">{s.judul}</h2>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><Clock className="size-4" />{namaHari(s.tanggal)}, {tgl(s.tanggal)}{ta.pukul}<span className="tabular">{s.jamMulai}</span> ({ta.menit(s.durasiMenit)})</span>
                  {s.tutorNama && <span>{ta.tutor(s.tutorNama)}</span>}
                </p>
              </div>
              <div className="flex gap-1.5">{s.pengganti && <Badge variant="secondary">{ta.pengganti}</Badge>}{s.batal && <Status s="batal" />}</div>
            </div>
            {!kunci && s.murid.length > 0 && s.tanggal === hariIni() && <Tombol onClick={() => setQr(true)} className="justify-self-start"><QrCode />{t.hadir.qr.tombol}</Tombol>}
            {!s.batal && s.murid.length > 0 && <div className="grid gap-1.5">
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">{ta.sudahDiabsen}</span><span className="font-medium tabular">{ta.muridN(tercatat, s.murid.length)}</span></div>
              <Progress value={(tercatat / s.murid.length) * 100} aria-label={ta.kemajuan} />
            </div>}
            {s.batal && <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">{ta.dibatalkanInfo}</p>}
            {belum && !s.batal && <p className="rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">{ta.belumBerlangsung(tgl(s.tanggal))}</p>}
          </section>

          {s.murid.length === 0 ? <Bagian><p className="text-sm text-muted-foreground">{ta.kosong}</p></Bagian>
            : <ul className="grid gap-3">
              {s.murid.map(m => {
                const saatIni = status(m);
                const b = balasan[m.muridId];
                const pk = b?.paket ?? m.paketAktif;
                const sisa = pk?.sisa;
                const total = pk?.totalPertemuan ?? null;
                const sibuk = sibukId === m.muridId;
                return <li key={m.muridId} className={cn('rounded-xl border bg-card shadow-xs transition-colors', saatIni && 'border-success/30')}>
                  <div className="grid gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <InisialAvatar nama={m.nama} />
                      <div className="grid min-w-0 flex-1 gap-1">
                        <div className="flex items-center gap-2"><span className="truncate font-semibold">{m.nama}</span>{saatIni && <Status s={saatIni} />}</div>
                        {sisa != null ? <div className="grid gap-1">
                          <span className="text-xs text-muted-foreground">{pk?.nama}, {ta.sisaAwal}<span className={cn('font-medium tabular', sisa <= 2 ? 'text-warning' : 'text-foreground')}>{sisa}</span>{ta.sisaAkhir(total)}</span>
                          {total ? <BarSisa sisa={sisa} total={total} className="max-w-56" /> : null}
                        </div> : <span className="text-xs text-muted-foreground">{m.paketAktif ? ta.spp : ta.tanpaPaket}</span>}
                      </div>
                    </div>
                    {m.izinWali && !saatIni && <div role="note" className="grid gap-0.5 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
                      <p className="font-medium">{ti.absenJudul}</p>
                      <p className="text-foreground">{ti.absenAlasan(m.izinWali.alasan)}</p>
                      <p className="text-xs">{ti.absenSaran}</p>
                    </div>}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={ta.kehadiranLabel(m.nama)}>
                      {KUNCI.map(k => {
                        const on = saatIni === k.nilai;
                        const saran = !saatIni && k.nilai === 'izin' && !!m.izinWali;
                        return <button key={k.nilai} type="button" aria-pressed={on} disabled={kunci || sibuk} onClick={() => void catat(s, m, k.nilai)}
                          className={cn('inline-flex h-12 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]',
                            on ? k.aktif : saran ? 'border-2 border-warning bg-warning-soft text-warning hover:bg-warning-soft/80' : 'bg-card hover:bg-accent text-foreground border-input')}>
                          <k.ikon className="size-4" />{ta.kunci[k.nilai]}{saran && <span className="sr-only">, {ti.disarankan}</span>}
                        </button>;
                      })}
                    </div>
                    <button type="button" disabled={kunci || sibuk} onClick={() => void catat(s, m, 'izin_mendadak')} aria-pressed={saatIni === 'izin_mendadak'}
                      className={cn('flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed px-3 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
                        saatIni === 'izin_mendadak' ? 'border-destructive border-solid bg-destructive text-white' : 'border-input bg-card text-foreground hover:bg-accent')}>
                      <Zap className="size-4 shrink-0" /><span className="flex-1">{ta.izinMendadak}</span>
                      <span className={cn('text-xs font-normal', saatIni === 'izin_mendadak' ? 'text-white/85' : 'text-muted-foreground')}>{ta.ketIzinMendadak(potong('izin_mendadak'))}</span>
                    </button>
                    {galatId[m.muridId] && <Galat teks={galatId[m.muridId]} />}
                    {b && !galatId[m.muridId] && saatIni && !potong(saatIni) && <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">{ta.tidakMemotong(namaStatus(saatIni))}</p>}
                    {b && !galatId[m.muridId] && saatIni && potong(saatIni) && b.tanpaPaket && <p role="status" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{ta.tanpaPaketInfo}</p>}
                  </div>
                  <CatatanMurid sesiId={s.id} murid={m} />
                </li>;
              })}
            </ul>}

          <DialogQr sesiId={s.id} murid={s.murid} buka={qr} setBuka={setQr} onBerubah={() => void hasil.muat()} />
          {!s.batal && s.murid.length > 0 && <KegiatanSesi sesiId={s.id} bisa={!belum} />}

          {pengelola && !s.batal && !adaAbsen && <Bagian judul={ta.batalJudul} ket={ta.batalKet}>
            <Galat teks={batal.galat} />
            <Konfirmasi judul={ta.batalKonfirmasi} pesan={ta.batalPesan} yaLabel={ta.yaBatal} bahaya sibuk={batal.sibuk} onYa={batalkan}>
              {minta => <Tombol varian="bahaya" onClick={minta}><Ban />{ta.batalTombol}</Tombol>}
            </Konfirmasi>
          </Bagian>}
        </div>;
      }}
    </Data>
  </Layar>;
}

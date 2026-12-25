// The tutor's whiteboard (/papan/:id): full screen, outside the Shell, so the page gets every pixel.
// Writing shows at once; Pengirim sends it to the server, and students follow over the live stream.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ChevronLeft, ChevronRight, Copy, Eraser, Expand, FilePlus2, Highlighter, PenLine, Share2, Trash2, Undo2, Users } from 'lucide-react';
import { get, pesanGalat, type ApiError } from '../../api';
import { Galat, Konfirmasi, Memuat, Tombol, useToast } from '../../ui';
import { useBahasa, useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { gambarStaf } from '@/components/soal/TeksSoal';
import { Lembar, type Titik } from '@/components/papan/Lembar';
import { Pengirim } from '@/components/papan/pengirim';
import { garisDi, idAcak, ikutiPapan, Papan, TEBAL, TEBAL_STABILO, TINTA, WARNA, type Aksi, type Garis, type StatusAlir, type Warna } from '@/components/papan/papan';

type Alat = 'pena' | 'stabilo' | 'penghapus';
/** Numbers per stroke before it is continued as a new one (server limit: 5000 points). */
const MAKS_ANGKA_GARIS = 4900 * 3;
interface Meta { id: string; judul: string; tautan: string }

function TombolAlat({ label, aktif, onClick, children, disabled }: { label: string; aktif?: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" aria-label={label} aria-pressed={aktif} onClick={onClick} disabled={disabled}
        className={cn('grid size-11 shrink-0 place-items-center rounded-lg text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 [&_svg]:size-5',
          aktif ? 'bg-primary text-primary-foreground' : 'hover:bg-accent')}>{children}</button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

export default function PapanTutor() {
  const { id = '' } = useParams();
  const t = useT();
  const x = t.papan.alat;
  const { tampil } = useToast();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const papan = useMemo(() => new Papan(), []);
  const [siap, setSiap] = useState(false);
  const [versi, setVersi] = useState(0);
  const [status, setStatus] = useState<StatusAlir>('menyambung');
  const [penonton, setPenonton] = useState(0);
  const [menyimpan, setMenyimpan] = useState(false);
  const [alat, setAlat] = useState<Alat>('pena');
  const [warna, setWarna] = useState<Warna>('merah');
  const [tebal, setTebal] = useState<keyof typeof TEBAL>('sedang');
  const [bagikan, setBagikan] = useState(false);
  const klien = useMemo(() => idAcak(), []);
  // Own strokes, newest last, for Undo.
  const riwayat = useRef<Array<{ halaman: number; id: string }>>([]);
  const garisIni = useRef<{ halaman: number; g: Garis } | null>(null);
  const terhapus = useRef(new Set<string>());

  // One repaint per frame, however many points arrive.
  const bingkai = useRef<number | null>(null);
  const segarkan = useCallback(() => {
    if (bingkai.current !== null) return;
    bingkai.current = requestAnimationFrame(() => { bingkai.current = null; setVersi(papan.versi); });
  }, [papan]);

  const muatUlang = useRef<() => void>(() => {});
  const pengirim = useMemo(() => new Pengirim(`/api/papan/${id}/aksi`, klien, {
    status: setMenyimpan,
    ditolak: (e: ApiError) => { tampil(pesanGalat(e), { jenis: 'galat' }); muatUlang.current(); },
  }), [id, klien, tampil]);
  useEffect(() => {
    // Warn before closing the tab while writing is still on its way to the server.
    const tahan = (e: BeforeUnloadEvent) => { if (pengirim.sibuk()) e.preventDefault(); };
    const tutup = () => pengirim.lepas();
    window.addEventListener('beforeunload', tahan);
    window.addEventListener('pagehide', tutup);
    return () => { window.removeEventListener('beforeunload', tahan); window.removeEventListener('pagehide', tutup); pengirim.lepas(); };
  }, [pengirim]);

  const terapkan = useCallback((a: Aksi) => { papan.terapkan(a); pengirim.kirim(a); segarkan(); }, [papan, pengirim, segarkan]);

  // Outside the Shell nobody else applies the user's language: take it from their account.
  const { selaraskan } = useBahasa();
  useEffect(() => { get<{ bahasa?: string }>('/api/saya').then(s => selaraskan(s.bahasa), () => {}); }, [selaraskan]);

  useEffect(() => {
    let hidup = true;
    get<Meta & { penonton: number }>(`/api/papan/${id}`).then(m => { if (hidup) { setMeta(m); setPenonton(m.penonton); document.title = t.umum.judulHalaman(m.judul); } }).catch(e => { if (hidup) setGalat(pesanGalat(e)); });
    return () => { hidup = false; };
  }, [id, t]);

  useEffect(() => {
    const awal = (k: Parameters<Papan['ganti']>[0]) => {
      papan.ganti(k);
      // Changes not yet confirmed by the server stay on screen.
      for (const a of pengirim.antre) papan.terapkan(a);
      const s = pengirim.garisAktif();
      // The stroke being written: the server's copy may lag behind, and new points go into the live
      // object, so that object must be the one on screen.
      if (s) {
        const d = papan.garis[s.halaman];
        if (d) { const i = d.findIndex(g => g.id === s.g.id); if (i >= 0) d[i] = s.g; else d.push(s.g); }
      }
      setSiap(true);
      segarkan();
    };
    const tutup = ikutiPapan(`/api/papan/${id}/alir`, {
      awal,
      aksi: (dari, aksi) => { if (dari === klien) return; for (const a of aksi) papan.terapkan(a); segarkan(); },
      penonton: setPenonton,
      judul: j => setMeta(m => m && { ...m, judul: j }),
      status: setStatus,
    });
    muatUlang.current = () => { void get(`/api/papan/${id}`).then(k => awal(k)).catch(() => {}); };
    return tutup;
  }, [id, klien, papan, pengirim, segarkan]);

  const ke = papan.aktif;
  const jumlah = papan.halaman.length;
  const pindah = useCallback((h: number) => { if (h >= 0 && h < papan.halaman.length) terapkan({ jenis: 'pindah', halaman: h }); }, [papan, terapkan]);

  const urungkan = useCallback(() => {
    for (let i = riwayat.current.length - 1; i >= 0; i--) {
      const r = riwayat.current[i]!;
      riwayat.current.splice(i, 1);
      if (papan.garis[r.halaman]?.some(g => g.id === r.id)) {
        if (r.halaman !== papan.aktif) pindah(r.halaman);
        terapkan({ jenis: 'hapus', halaman: r.halaman, id: r.id });
        return;
      }
    }
  }, [papan, pindah, terapkan]);

  // Keyboard on a laptop: Ctrl/Cmd+Z undo, arrows turn pages, P / H / E pick a tool.
  useEffect(() => {
    const tekan = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || bagikan) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); urungkan(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') pindah(papan.aktif + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') pindah(papan.aktif - 1);
      else if (e.key === 'p') setAlat('pena');
      else if (e.key === 'h') setAlat('stabilo');
      else if (e.key === 'e') setAlat('penghapus');
    };
    window.addEventListener('keydown', tekan);
    return () => window.removeEventListener('keydown', tekan);
  }, [bagikan, papan, pindah, urungkan]);

  const penggambar = useMemo(() => ({
    alat,
    onMulai: (p: Titik) => {
      const g: Garis = { id: idAcak(), alat: alat === 'stabilo' ? 'stabilo' : 'pena', warna, tebal: alat === 'stabilo' ? TEBAL_STABILO : TEBAL[tebal], titik: [p.x, p.y, p.p], selesai: false };
      const h = papan.aktif;
      papan.garis[h]!.push(g);
      papan.versi++;
      garisIni.current = { halaman: h, g };
      riwayat.current.push({ halaman: h, id: g.id });
      if (riwayat.current.length > 500) riwayat.current.shift();
      pengirim.mulaiGaris(h, g);
      segarkan();
    },
    onTitik: (ps: Titik[]) => {
      let s = garisIni.current;
      if (!s) return;
      for (const p of ps) {
        // The server keeps at most 5000 points per stroke: a very long scribble continues as a new stroke.
        if (s.g.titik.length >= MAKS_ANGKA_GARIS) {
          const t = s.g.titik.slice(-3);
          s.g.selesai = true;
          pengirim.selesaiGaris();
          const g: Garis = { ...s.g, id: idAcak(), titik: t, selesai: false };
          papan.garis[s.halaman]!.push(g);
          s = garisIni.current = { halaman: s.halaman, g };
          riwayat.current.push({ halaman: s.halaman, id: g.id });
          pengirim.mulaiGaris(s.halaman, g);
        }
        s.g.titik.push(Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.p * 100) / 100);
      }
      papan.versi++;
      segarkan();
    },
    onSelesai: () => {
      const s = garisIni.current;
      if (!s) return;
      s.g.selesai = true;
      garisIni.current = null;
      papan.versi++;
      pengirim.selesaiGaris();
      segarkan();
    },
    onBatal: () => {
      // A palm started a stroke just before the pen touched: take it away again.
      const s = garisIni.current;
      if (!s) return;
      s.g.selesai = true;
      garisIni.current = null;
      pengirim.selesaiGaris();
      riwayat.current = riwayat.current.filter(r => r.id !== s.g.id);
      terapkan({ jenis: 'hapus', halaman: s.halaman, id: s.g.id });
    },
    onHapusDi: (p: Titik) => {
      const h = papan.aktif;
      const g = garisDi(papan.garis[h] ?? [], p.x, p.y, 8);
      if (!g || terhapus.current.has(g.id)) return;
      terhapus.current.add(g.id);
      terapkan({ jenis: 'hapus', halaman: h, id: g.id });
    },
    onPena: () => tampil(x.jariTerkunci, { jenis: 'info' }),
  }), [alat, warna, tebal, papan, pengirim, segarkan, terapkan, tampil, x.jariTerkunci]);

  if (galat) return <div className="mx-auto grid max-w-xl gap-4 p-6"><Galat teks={galat} /><Tombol ke="/papan">{x.kembali}</Tombol></div>;
  if (!meta || !siap) return <div className="mx-auto grid max-w-3xl gap-4 p-6"><Memuat jumlah={2} /></div>;

  const salin = async () => { try { await navigator.clipboard.writeText(meta.tautan); tampil(x.tersalin); } catch { /* the field below can still be copied by hand */ } };
  const wa = `https://wa.me/?text=${encodeURIComponent(x.pesanWa(meta.judul, meta.tautan))}`;
  const layarPenuh = () => { const el = document.documentElement; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.().catch(() => {}); };

  return <div className="flex h-dvh flex-col bg-muted/60" data-versi={versi}>
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-card px-2 py-1.5 sm:px-3">
      <Link to="/papan" className="inline-flex min-h-11 items-center gap-1 rounded-md pr-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <ChevronLeft className="size-4" /><span className="hidden sm:inline">{x.kembali}</span>
      </Link>
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{meta.judul}</h1>
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
        <span className={cn('size-2 rounded-full', status === 'tersambung' ? 'bg-success' : 'bg-warning')} />
        <span className="hidden md:inline">{menyimpan ? x.belumTerkirim : status === 'tersambung' ? x.tersambung : x.terputus}</span>
        <Users className="ml-2 size-4" /><span className="tabular">{x.penonton(penonton)}</span>
      </span>
      <div className="flex items-center gap-1">
        <TombolAlat label={x.sebelumnya} onClick={() => pindah(ke - 1)} disabled={ke <= 0}><ChevronLeft /></TombolAlat>
        <span className="min-w-14 text-center text-sm font-medium tabular">{x.halamanKe(ke + 1, jumlah)}</span>
        <TombolAlat label={x.berikutnya} onClick={() => pindah(ke + 1)} disabled={ke >= jumlah - 1}><ChevronRight /></TombolAlat>
        <TombolAlat label={x.tambahHalaman} onClick={() => terapkan({ jenis: 'tambah', ke: papan.halaman.length })} disabled={jumlah >= 200}><FilePlus2 /></TombolAlat>
      </div>
      <div className="flex items-center gap-1">
        <Tombol varian="utama" onClick={() => setBagikan(true)}><Share2 className="size-4" /><span className="hidden sm:inline">{x.bagikan}</span></Tombol>
        <span className="hidden sm:block"><TombolAlat label={x.layarPenuh} onClick={layarPenuh}><Expand /></TombolAlat></span>
      </div>
    </header>

    <main className="min-h-0 flex-1 p-2 sm:p-3">
      <Lembar papan={papan} versi={versi} ke={ke} gambarUrl={gambarStaf} penggambar={penggambar} />
    </main>

    <nav aria-label={x.pena} className="flex justify-center border-t bg-card px-2 py-1.5">
      <div className="flex max-w-full items-center gap-1 overflow-x-auto">
        <TombolAlat label={x.pena} aktif={alat === 'pena'} onClick={() => setAlat('pena')}><PenLine /></TombolAlat>
        <TombolAlat label={x.stabilo} aktif={alat === 'stabilo'} onClick={() => setAlat('stabilo')}><Highlighter /></TombolAlat>
        <TombolAlat label={x.penghapus} aktif={alat === 'penghapus'} onClick={() => setAlat('penghapus')}><Eraser /></TombolAlat>
        <span className="mx-1 h-7 w-px shrink-0 bg-border" />
        <div role="radiogroup" aria-label={x.warna} className="flex items-center gap-1">
          {WARNA.map(w => <button key={w} type="button" role="radio" aria-checked={warna === w} aria-label={x.warnaNama[w]}
            onClick={() => { setWarna(w); if (alat === 'penghapus') setAlat('pena'); }}
            className={cn('grid size-11 shrink-0 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring', warna === w && 'bg-accent')}>
            <span className={cn('size-6 rounded-full ring-offset-2 ring-offset-card', warna === w && 'ring-2 ring-foreground')} style={{ backgroundColor: TINTA[w] }} />
          </button>)}
        </div>
        <span className="mx-1 h-7 w-px shrink-0 bg-border" />
        <div role="radiogroup" aria-label={x.tebal} className="flex items-center gap-1">
          {(Object.keys(TEBAL) as Array<keyof typeof TEBAL>).map(k => <button key={k} type="button" role="radio" aria-checked={tebal === k} aria-label={x[k]}
            onClick={() => { setTebal(k); if (alat === 'penghapus') setAlat('pena'); }}
            className={cn('grid size-11 shrink-0 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring', tebal === k ? 'bg-accent' : 'hover:bg-accent/60')}>
            <span className="rounded-full bg-foreground" style={{ width: 4 + TEBAL[k] * 1.4, height: 4 + TEBAL[k] * 1.4 }} />
          </button>)}
        </div>
        <span className="mx-1 h-7 w-px shrink-0 bg-border" />
        <TombolAlat label={x.urungkan} onClick={urungkan}><Undo2 /></TombolAlat>
        <Konfirmasi pesan={x.bersihkanTanya} yaLabel={x.bersihkan} bahaya onYa={() => terapkan({ jenis: 'bersihkan', halaman: papan.aktif })}>
          {minta => <TombolAlat label={x.bersihkan} onClick={minta} disabled={!(papan.garis[ke]?.length)}><Trash2 /></TombolAlat>}
        </Konfirmasi>
      </div>
    </nav>

    <DialogResponsif buka={bagikan} setBuka={setBagikan} judul={x.bagikan} ket={x.bagikanKet}
      kaki={<><Tombol onClick={() => void salin()}><Copy className="size-4" />{x.salinTautan}</Tombol>
        <Tombol varian="utama" onClick={() => window.open(wa, '_blank', 'noopener,noreferrer')}><Share2 className="size-4" />{x.bagikanWa}</Tombol></>}>
      <Input readOnly value={meta.tautan} aria-label={x.salinTautan} onFocus={e => e.currentTarget.select()} className="bg-muted/40 font-mono text-sm" />
    </DialogResponsif>
  </div>;
}

/*
 * One whiteboard page: the question (or a blank sheet) with two canvases on top. The lower canvas holds
 * finished strokes and is only redrawn from scratch when strokes are removed; the upper one holds the
 * strokes still being written, redrawn every frame.
 *
 * The page keeps A4 proportions and is scaled to fit the space it gets, so it never needs scrolling:
 * the same layout on a tablet, a laptop and a phone.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as PE } from 'react';
import { TeksSoal } from '@/components/soal/TeksSoal';
import { useT } from '@/i18n';
import { gambarGaris, LEBAR, TINGGI, type Halaman, type Papan } from './papan';

export interface Titik { x: number; y: number; p: number }
export interface PenggambarProps {
  /** 'penghapus' erases whole strokes under the pointer. */
  alat: 'pena' | 'stabilo' | 'penghapus';
  onMulai: (t: Titik) => void;
  onTitik: (t: Titik[]) => void;
  onSelesai: () => void;
  onHapusDi: (t: Titik) => void;
  /** Drops the stroke being written (a palm that touched just before the pen). */
  onBatal: () => void;
  /** Called once when a pen (stylus) is first used; from then on fingers no longer draw. */
  onPena?: () => void;
}

const LapisanSoal = memo(function LapisanSoal({ halaman, gambarUrl }: { halaman: Halaman; gambarUrl: (id: string) => string }) {
  const t = useT();
  if (halaman.jenis === 'kosong') return null;
  const huruf = t.tryout.huruf;
  return <div className="grid content-start gap-8 p-[70px] text-[30px] leading-[1.45]">
    <p className="text-[24px] font-semibold uppercase tracking-wide opacity-60">{t.papan.halaman.soal(halaman.nomor)}</p>
    <TeksSoal teks={halaman.teks} gambarUrl={gambarUrl} className="[&_img]:max-h-[520px]" />
    <ol className="grid gap-5">
      {halaman.opsi.map((o, i) => <li key={i} className="flex items-start gap-4">
        <span className="grid size-[46px] shrink-0 place-items-center rounded-full border-2 border-current text-[24px] font-semibold opacity-80">{huruf[i]}</span>
        <TeksSoal teks={o} gambarUrl={gambarUrl} inline className="pt-1" />
      </li>)}
    </ol>
  </div>;
});

export function Lembar({ papan, versi, ke, gambarUrl, penggambar }: {
  papan: Papan; versi: number; ke: number; gambarUrl: (id: string) => string; penggambar?: PenggambarProps;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const dasar = useRef<HTMLCanvasElement>(null);
  const atas = useRef<HTMLCanvasElement>(null);
  const [ukuran, setUkuran] = useState({ w: 0, h: 0 });
  // What the lower canvas already shows: its page, size, structure version and stroke ids.
  const tergambar = useRef({ kunci: '', ids: new Set<string>() });
  const pena = useRef(false);
  const aktif = useRef<number | null>(null);
  const jenisAktif = useRef<string>('');
  const penghapusPena = useRef(false);

  useLayoutEffect(() => {
    const el = wadah.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { const r = e!.contentRect; setUkuran({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const skala = ukuran.w && ukuran.h ? Math.min(ukuran.w / LEBAR, ukuran.h / TINGGI) : 0;
  const lebar = LEBAR * skala, tinggi = TINGGI * skala;
  const halaman = papan.halaman[ke];

  // Canvas backing size follows the device pixel ratio, so lines stay sharp on retina screens.
  useLayoutEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    for (const c of [dasar.current, atas.current]) {
      if (!c) continue;
      c.width = Math.max(1, Math.round(lebar * dpr));
      c.height = Math.max(1, Math.round(tinggi * dpr));
      c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    tergambar.current.kunci = '';
  }, [lebar, tinggi]);

  useEffect(() => {
    const cd = dasar.current?.getContext('2d'), ca = atas.current?.getContext('2d');
    if (!cd || !ca || !skala) return;
    const daftar = papan.garis[ke] ?? [];
    const kunci = `${ke}:${papan.struktur[ke]}:${lebar}`;
    const sudah = tergambar.current;
    if (sudah.kunci !== kunci) {
      cd.clearRect(0, 0, lebar, tinggi);
      sudah.kunci = kunci;
      sudah.ids = new Set();
    }
    const baru = daftar.filter(g => g.selesai && !sudah.ids.has(g.id));
    gambarGaris(cd, baru, skala);
    for (const g of baru) sudah.ids.add(g.id);
    ca.clearRect(0, 0, lebar, tinggi);
    gambarGaris(ca, daftar.filter(g => !g.selesai), skala);
  }, [papan, versi, ke, skala, lebar, tinggi]);

  const keTitik = (e: { clientX: number; clientY: number; pressure: number; pointerType: string }): Titik => {
    const r = atas.current!.getBoundingClientRect();
    const s = r.width / LEBAR;
    // A pen reports 0 on its very first contact on some tablets: never let a line vanish.
    const p = e.pointerType === 'pen' ? Math.max(0.05, Math.min(1, e.pressure || 0.5)) : 0.5;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s, p };
  };

  const turun = (e: PE<HTMLCanvasElement>) => {
    if (!penggambar) return;
    if (e.pointerType === 'pen' && !pena.current) { pena.current = true; penggambar.onPena?.(); }
    // A pen always wins over a touch that is already drawing: that touch was a resting palm.
    if (aktif.current !== null && e.pointerType === 'pen' && jenisAktif.current === 'touch') {
      aktif.current = null;
      penggambar.onBatal();
    }
    if (aktif.current !== null) return;
    // Palm rejection: once a pen is in use, a resting hand (touch) never draws.
    if (e.pointerType === 'touch' && pena.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    aktif.current = e.pointerId;
    jenisAktif.current = e.pointerType;
    // The eraser end of a stylus (or its side button held) erases, whatever tool is picked.
    penghapusPena.current = e.button === 5 || (e.buttons & 32) !== 0;
    const t = keTitik(e);
    if (penghapusPena.current || penggambar.alat === 'penghapus') penggambar.onHapusDi(t);
    else penggambar.onMulai(t);
  };
  const gerak = (e: PE<HTMLCanvasElement>) => {
    if (!penggambar || aktif.current !== e.pointerId) return;
    const semua = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
    const titik = (semua.length ? semua : [e.nativeEvent]).map(keTitik);
    if (penghapusPena.current || penggambar.alat === 'penghapus') titik.forEach(penggambar.onHapusDi);
    else penggambar.onTitik(titik);
  };
  const naik = (e: PE<HTMLCanvasElement>) => {
    if (!penggambar || aktif.current !== e.pointerId) return;
    aktif.current = null;
    if (!(penghapusPena.current || penggambar.alat === 'penghapus')) penggambar.onSelesai();
    penghapusPena.current = false;
  };

  return <div ref={wadah} className="relative grid h-full min-h-0 w-full min-w-0 place-items-center overflow-hidden">
    {halaman && skala > 0 && <div className="relative overflow-hidden rounded-md bg-white text-neutral-900 shadow-md ring-1 ring-black/10"
      style={{ width: lebar, height: tinggi }}>
      <div className="pointer-events-none absolute left-0 top-0 origin-top-left select-none" style={{ width: LEBAR, height: TINGGI, transform: `scale(${skala})` }}>
        <LapisanSoal halaman={halaman} gambarUrl={gambarUrl} />
      </div>
      {/* Paper is white in light and dark mode alike: the ink colours are chosen for it. */}
      <canvas ref={dasar} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      <canvas ref={atas} aria-hidden onPointerDown={turun} onPointerMove={gerak} onPointerUp={naik} onPointerCancel={naik} onContextMenu={e => e.preventDefault()}
        className="absolute inset-0 size-full touch-none" style={{ cursor: penggambar ? (penggambar.alat === 'penghapus' ? 'cell' : 'crosshair') : 'default' }} />
    </div>}
  </div>;
}

// Student view of a whiteboard (/p/:token): no account, read only, follows the page the tutor shows.
// The whole board arrives first over the live stream, then every change as the tutor writes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { LinkIcon, WifiOff } from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Lembar } from '@/components/papan/Lembar';
import { ikutiPapan, Papan, type StatusAlir } from '@/components/papan/papan';
import { BahasaPortal, PilihBahasaWali, useHalamanPortal } from '../portal/portal-umum';
import { Memuat } from '../../ui';

export default function PapanMurid() {
  return <BahasaPortal data={null}><Isi /></BahasaPortal>;
}

function Isi() {
  const { token = '' } = useParams();
  const t = useT().papan.murid;
  const papan = useMemo(() => new Papan(), []);
  const [versi, setVersi] = useState(0);
  const [siap, setSiap] = useState(false);
  const [status, setStatus] = useState<StatusAlir>('menyambung');
  const [judul, setJudul] = useState('');
  useHalamanPortal(judul ? `${judul} | ${t.judulHalaman}` : t.judulHalaman);

  const bingkai = useRef<number | null>(null);
  const segarkan = useCallback(() => {
    if (bingkai.current !== null) return;
    bingkai.current = requestAnimationFrame(() => { bingkai.current = null; setVersi(papan.versi); });
  }, [papan]);

  useEffect(() => ikutiPapan(`/api/publik/papan/${encodeURIComponent(token)}`, {
    awal: k => { papan.ganti(k); setJudul(k.judul); setSiap(true); segarkan(); },
    aksi: (_klien, aksi) => { for (const a of aksi) papan.terapkan(a); segarkan(); },
    judul: setJudul,
    status: setStatus,
  }), [token, papan, segarkan]);

  const gambarUrl = useCallback((id: string) => `/api/publik/papan/${encodeURIComponent(token)}/gambar?id=${id}`, [token]);

  if (status === 'ditutup' || (!siap && status === 'terputus')) {
    const tutup = status === 'ditutup';
    return <div className="grid min-h-dvh place-items-center bg-muted/40 p-6">
      <div className="grid max-w-md justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-xs" role="alert">
        <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">{tutup ? <LinkIcon className="size-7" /> : <WifiOff className="size-7" />}</span>
        <h1 className="text-xl font-semibold">{tutup ? t.ditutup : t.terputus}</h1>
        {tutup && <p className="text-base text-muted-foreground">{t.ditutupKet}</p>}
      </div>
    </div>;
  }
  if (!siap) return <div className="mx-auto grid max-w-xl gap-4 p-6"><Memuat jumlah={1} /></div>;

  return <div className="flex h-dvh flex-col bg-muted/60" data-versi={versi}>
    <header className="flex items-center gap-3 border-b bg-card px-3 py-1.5">
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{judul}</h1>
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
        <span className={cn('size-2 rounded-full', status === 'tersambung' ? 'bg-success' : 'bg-warning')} />
        {status === 'tersambung' ? t.tersambung : t.terputus}
      </span>
      <span className="hidden text-sm text-muted-foreground tabular sm:inline">{t.halamanKe(papan.aktif + 1, papan.halaman.length)}</span>
      <div className="[&>div]:ml-0"><PilihBahasaWali /></div>
    </header>
    <main className="min-h-0 flex-1 p-1 sm:p-3">
      <Lembar papan={papan} versi={versi} ke={papan.aktif} gambarUrl={gambarUrl} />
    </main>
  </div>;
}

// Student check-in from a QR code (/h/:token): no account. The student taps their own name from
// that session's roster and confirms; the server marks them present (never over a status staff set).
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { CheckCircle2, Clock, LinkIcon, RefreshCw, TimerOff, WifiOff } from 'lucide-react';
import { ApiError, get, post } from '../../api';
import { InisialAvatar, Memuat, Tombol } from '../../ui';
import { useT } from '../../i18n';
import { Badge } from '@/components/ui/badge';
import { BahasaPortal, Kerangka, useHalamanPortal } from '../portal/portal-umum';

interface Halaman { lembaga: string; judul: string; tanggal: string; jamMulai: string; durasiMenit: number; murid: { id: string; nama: string; sudah: boolean }[] }
type Galat = 'tidak-ada' | 'kedaluwarsa' | 'sering' | 'lain';
const jenisGalat = (e: unknown): Galat => e instanceof ApiError ? (e.status === 404 ? 'tidak-ada' : e.status === 410 ? 'kedaluwarsa' : e.status === 429 ? 'sering' : 'lain') : 'lain';

export default function HadirMurid() {
  return <BahasaPortal data={null}><Isi /></BahasaPortal>;
}

function Isi() {
  const { token = '' } = useParams();
  const t = useT().hadir.murid;
  const url = `/api/publik/absen/${encodeURIComponent(token)}`;
  const [data, setData] = useState<Halaman | null>(null);
  const [galat, setGalat] = useState<Galat | null>(null);
  const [pilih, setPilih] = useState<{ id: string; nama: string } | null>(null);
  const [hasil, setHasil] = useState<'tercatat' | 'sudah' | null>(null);
  const [sibuk, setSibuk] = useState(false);
  useHalamanPortal(data ? `${data.judul} | ${t.judulHalaman}` : t.judulHalaman);

  const muat = useCallback(async () => {
    try { setData(await get<Halaman>(url)); setGalat(null); } catch (e) { setGalat(jenisGalat(e)); }
  }, [url]);
  useEffect(() => { void muat(); }, [muat]);

  async function kirim() {
    if (!pilih) return;
    setSibuk(true);
    try { const r = await post<{ status: 'tercatat' | 'sudah' }>(url, { muridId: pilih.id }); setHasil(r.status); }
    catch (e) { setGalat(jenisGalat(e)); }
    finally { setSibuk(false); }
  }

  function ulang() { setPilih(null); setHasil(null); void muat(); }

  if (galat && galat !== 'lain') {
    const Ikon = galat === 'kedaluwarsa' ? TimerOff : galat === 'sering' ? Clock : LinkIcon;
    const [judul, ket] = galat === 'kedaluwarsa' ? [t.kedaluwarsaJudul, t.kedaluwarsaKet] : galat === 'sering' ? [t.seringJudul, t.seringKet] : [t.tidakAdaJudul, t.tidakAdaKet];
    return <Kerangka><div className="grid justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-xs" role="alert">
      <span className="grid size-14 place-items-center rounded-full bg-muted text-muted-foreground"><Ikon className="size-7" /></span>
      <h1 className="text-xl font-semibold">{judul}</h1>
      <p className="text-base text-muted-foreground">{ket}</p>
    </div></Kerangka>;
  }
  if (galat === 'lain') return <Kerangka><div className="grid justify-items-center gap-3 rounded-xl border border-destructive/30 bg-danger-soft p-6 text-center" role="alert">
    <WifiOff className="size-7 text-destructive" />
    <p className="text-base font-medium">{t.galatJudul}</p>
    <Tombol besar onClick={() => { setGalat(null); void muat(); }}><RefreshCw />{t.cobaLagi}</Tombol>
  </div></Kerangka>;
  if (!data) return <Kerangka><Memuat jumlah={3} /></Kerangka>;

  const kepala = <header className="grid gap-1">
    <p className="text-sm text-muted-foreground">{data.lembaga}</p>
    <h1 className="text-2xl font-semibold tracking-tight">{data.judul}</h1>
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground tabular"><Clock className="size-4" />{t.jam(data.jamMulai, data.durasiMenit)}</p>
  </header>;

  if (hasil) return <Kerangka>{kepala}
    <div className="grid justify-items-center gap-3 rounded-xl border bg-card p-8 text-center shadow-xs" role="status">
      <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success"><CheckCircle2 className="size-9" /></span>
      <h2 className="text-xl font-semibold">{hasil === 'tercatat' ? t.berhasilJudul : t.sudahJudul}</h2>
      {pilih && <p className="text-lg font-medium">{pilih.nama}</p>}
      <p className="text-base text-muted-foreground">{hasil === 'tercatat' ? t.berhasilKet : t.sudahKet}</p>
    </div>
    <Tombol varian="hantu" onClick={ulang}>{t.lainnya}</Tombol>
  </Kerangka>;

  if (pilih) return <Kerangka>{kepala}
    <div className="grid justify-items-center gap-4 rounded-xl border bg-card p-6 text-center shadow-xs">
      <InisialAvatar nama={pilih.nama} ukuran="lg" />
      <h2 className="text-xl font-semibold">{t.yakin(pilih.nama)}</h2>
      <div className="grid w-full gap-2">
        <Tombol varian="utama" besar penuh sibuk={sibuk} onClick={() => void kirim()}><CheckCircle2 />{t.kirim}</Tombol>
        <Tombol besar penuh disabled={sibuk} onClick={() => setPilih(null)}>{t.batal}</Tombol>
      </div>
    </div>
  </Kerangka>;

  return <Kerangka>{kepala}
    <section aria-labelledby="judul-pilih" className="grid gap-3">
      <div className="grid gap-1">
        <h2 id="judul-pilih" className="text-lg font-semibold">{t.pilih}</h2>
        <p className="text-sm text-muted-foreground">{t.pilihKet}</p>
      </div>
      {data.murid.length === 0 ? <p className="rounded-xl border bg-card p-4 text-base text-muted-foreground">{t.kosong}</p>
        : <ul className="grid gap-2">
          {data.murid.map(m => <li key={m.id}>
            <button type="button" disabled={m.sudah} onClick={() => setPilih({ id: m.id, nama: m.nama })}
              className="flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-4 text-left shadow-xs transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99]">
              <InisialAvatar nama={m.nama} ukuran="sm" />
              <span className="min-w-0 flex-1 truncate text-base font-medium">{m.nama}</span>
              {m.sudah && <Badge variant="secondary" className="bg-success-soft text-success">{t.sudah}</Badge>}
            </button>
          </li>)}
        </ul>}
    </section>
  </Kerangka>;
}

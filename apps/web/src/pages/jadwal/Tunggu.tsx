// Class capacity and waiting list: the list inside a class's sheet, and the offer shown when a
// student cannot join a full class.
import { useState } from 'react';
import { Hourglass } from 'lucide-react';
import { pesanGalat, post, tgl } from '../../api';
import { Galat, InisialAvatar, Tombol, useData, useToast } from '../../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useT } from '@/i18n';

interface Tunggu { kapasitas: number | null; terisi: number; kursiKosong: number | null; menunggu: { muridId: string; nama: string; sejak: string }[] }

export function DaftarTungguKelas({ jadwalId, pengelola, onBerubah }: { jadwalId: string; pengelola: boolean; onBerubah: () => void }) {
  const x = useT().kendali.kapasitas;
  const { tampil } = useToast();
  const hasil = useData<Tunggu>(pengelola ? `/api/jadwal/${jadwalId}/tunggu` : null);
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const d = hasil.data;
  if (!d || (d.kapasitas === null && d.menunggu.length === 0)) return null;
  const jalankan = async (aksi: 'tunggu-masuk' | 'tunggu-batal', m: Tunggu['menunggu'][number]) => {
    setSibuk(`${aksi}:${m.muridId}`); setGalat(null);
    try {
      await post(`/api/jadwal/${jadwalId}/${aksi}`, { muridId: m.muridId });
      tampil(aksi === 'tunggu-masuk' ? x.sudahMasuk(m.nama) : x.dihapus(m.nama));
      await hasil.muat(); onBerubah();
    } catch (e) { setGalat(pesanGalat(e)); }
    finally { setSibuk(null); }
  };
  return <section className="grid gap-2" aria-label={x.tungguJudul}>
    <div className="flex items-baseline justify-between gap-2">
      <h3 className="text-sm font-semibold">{x.tungguJudul} (<span className="tabular">{d.menunggu.length}</span>)</h3>
      {d.kapasitas !== null && <span className="text-xs text-muted-foreground tabular">{x.terisi(d.terisi, d.kapasitas)}</span>}
    </div>
    {d.menunggu.length === 0 ? <p className="text-sm text-muted-foreground">{x.tungguKosong}</p> : <ul className="divide-y rounded-xl border bg-card">
      {d.menunggu.map(m => <li key={m.muridId} className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
        <InisialAvatar nama={m.nama} ukuran="sm" />
        <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-medium">{m.nama}</span><span className="text-xs text-muted-foreground">{x.sejak(tgl(m.sejak))}</span></span>
        <span className="flex gap-2">
          {(d.kursiKosong ?? 0) > 0 && <Tombol kecil varian="utama" sibuk={sibuk === `tunggu-masuk:${m.muridId}`} onClick={() => void jalankan('tunggu-masuk', m)}>{x.masukkan}</Tombol>}
          <Tombol kecil varian="hantu" sibuk={sibuk === `tunggu-batal:${m.muridId}`} onClick={() => void jalankan('tunggu-batal', m)}>{x.hapus}</Tombol>
        </span>
      </li>)}
    </ul>}
    <Galat teks={galat} />
  </section>;
}

/** Shown when adding a student to a class failed with KELAS_PENUH: one tap puts them on its waiting list. */
export function TawaranTunggu({ muridId, kelas, onSelesai }: { muridId: string; kelas: { id: string; judul: string }[]; onSelesai: (id: string) => void }) {
  const x = useT().kendali.kapasitas;
  const { tampil } = useToast();
  const [sibuk, setSibuk] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const tunggu = async (id: string) => {
    setSibuk(id); setGalat(null);
    try { await post(`/api/jadwal/${id}/tunggu`, { muridId }); tampil(x.ditambahTunggu); onSelesai(id); }
    catch (e) { setGalat(pesanGalat(e)); }
    finally { setSibuk(null); }
  };
  return <div className="grid gap-2">
    {kelas.map(k => <Alert key={k.id}>
      <Hourglass />
      <AlertTitle>{x.penuhJudul}</AlertTitle>
      <AlertDescription className="grid gap-2">
        <span>{x.penuhPesan(k.judul)}</span>
        <span><Tombol kecil varian="utama" sibuk={sibuk === k.id} onClick={() => void tunggu(k.id)}>{x.masukTunggu}</Tombol></span>
      </AlertDescription>
    </Alert>)}
    <Galat teks={galat} />
  </div>;
}

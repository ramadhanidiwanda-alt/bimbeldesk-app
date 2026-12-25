// List of whiteboards (/papan): open one, start a blank one, delete old ones.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ChevronRight, Plus, Presentation, Trash2 } from 'lucide-react';
import { hapus, post, tgl } from '../../api';
import { Data, Galat, Isian, Kosong, Konfirmasi, Layar, Tombol, useAksi, useData, useToast } from '../../ui';
import { useT } from '../../i18n';
import { DialogResponsif } from '@/components/pola/DialogResponsif';

interface PapanRingkas { id: string; judul: string; tryoutId: string | null; jumlahHalaman: number; dibuatPada: string; diubahPada: string }

export default function DaftarPapan() {
  const t = useT();
  const x = t.papan.daftar;
  const nav = useNavigate();
  const hasil = useData<PapanRingkas[]>('/api/papan');
  const aksi = useAksi();
  const { tampil } = useToast();
  const [buka, setBuka] = useState(false);
  const [judul, setJudul] = useState('');

  const buat = async () => {
    const r = await aksi.jalankan(() => post<{ id: string }>('/api/papan', { judul: judul.trim() }));
    if (r) nav(`/papan/${r.id}`);
  };

  const tombolBaru = <Tombol varian="utama" onClick={() => { setJudul(''); setBuka(true); }}><Plus className="size-4" />{x.baru}</Tombol>;
  return <Layar judul={x.judul} ket={x.ket} kembali="/tryout" kembaliTeks={t.tryout.daftar.judul} aksi={tombolBaru}>
    <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong ikon={Presentation} judul={x.kosong} ket={x.kosongKet} aksi={tombolBaru} />}>
      {d => <ul className="grid gap-2">
        {d.map(p => <li key={p.id} className="flex items-center rounded-xl border bg-card shadow-xs">
          <Link to={`/papan/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-l-xl p-4 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Presentation className="size-5" /></span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-semibold">{p.judul}</span>
              <span className="text-sm text-muted-foreground">{[x.halaman(p.jumlahHalaman), p.tryoutId ? x.dariTryout : null, x.diubah(tgl(p.diubahPada))].filter(Boolean).join(', ')}</span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </Link>
          <Konfirmasi pesan={x.hapusTanya} yaLabel={x.hapus} bahaya onYa={async () => {
            const r = await aksi.jalankan(() => hapus(`/api/papan/${p.id}`));
            if (r) { tampil(x.dihapus); await hasil.muat(); }
          }}>
            {minta => <Tombol varian="hantu" aria-label={`${x.hapus}: ${p.judul}`} className="mr-2 px-2.5" onClick={minta}><Trash2 className="size-4" /></Tombol>}
          </Konfirmasi>
        </li>)}
      </ul>}
    </Data>


    <DialogResponsif buka={buka} setBuka={setBuka} judul={x.judulBaru} lebar="sm"
      kaki={<Tombol varian="utama" sibuk={aksi.sibuk} disabled={!judul.trim()} onClick={() => void buat()}>{x.buat}</Tombol>}>
      <form onSubmit={e => { e.preventDefault(); if (judul.trim()) void buat(); }} className="grid gap-3">
        <Isian label={x.judulLabel} value={judul} onChange={e => setJudul(e.target.value)} placeholder={x.judulContoh} maxLength={120} autoFocus />
        <Galat teks={aksi.galat} />
      </form>
    </DialogResponsif>
    {!buka && <Galat teks={aksi.galat} />}
  </Layar>;
}


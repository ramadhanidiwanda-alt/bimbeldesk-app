/* All grade classes: the active ones as cards, archived ones folded away. */
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronRight, NotebookPen, Plus } from 'lucide-react';
import { useT } from '@/i18n';
import { Data, Kosong, Layar, Tombol, useData, useSaya } from '../../ui';
import type { KelasRingkas } from './bersama';
import { FormKelas } from './FormKelas';

function KartuKelas({ k }: { k: KelasRingkas }) {
  const t = useT().nilai;
  return <li><Link to={`/nilai/${k.id}`} className="flex h-full items-center gap-3 rounded-xl border bg-card px-4 py-4 shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring">
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className="truncate text-lg font-semibold">{k.nama}</span>
      <span className="truncate text-sm text-muted-foreground">{[t.tahun(k.tahunAjaran, t.semester[k.semester]!), k.sekolah].filter(Boolean).join(', ')}</span>
      <span className="mt-1 text-sm">{t.daftar.siswa(k.jumlahSiswa)}, {t.daftar.mapel(k.jumlahMapel)}</span>
      <span className="text-sm text-muted-foreground">{k.jumlahTerbit ? t.daftar.terbit(k.jumlahTerbit, k.jumlahSiswa) : t.daftar.belumTerbit}</span>
    </span>
    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
  </Link></li>;
}

export default function DaftarKelas() {
  const t = useT().nilai.daftar;
  const { pengelola } = useSaya();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const hasil = useData<KelasRingkas[]>('/api/kelas-nilai');
  const [buka, setBuka] = useState(false);
  const tampil = pengelola && (buka || sp.has('baru'));
  const tutup = () => { setBuka(false); if (sp.has('baru')) setSp({}, { replace: true }); };
  const tombol = pengelola && <Tombol varian="utama" onClick={() => setBuka(true)}><Plus className="size-4" />{t.baru}</Tombol>;
  const daftar = (k: KelasRingkas[]) => <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{k.map(q => <KartuKelas key={q.id} k={q} />)}</ul>;
  return <Layar judul={t.judul} ket={t.ket} aksi={hasil.data?.length ? tombol : undefined}>
    <Data hasil={hasil} kosong={d => !d.length} kosongTampil={<Kosong ikon={NotebookPen} judul={pengelola ? t.kosong : t.kosongTutor} ket={pengelola ? t.kosongKet : t.kosongTutorKet} aksi={tombol} />}>
      {d => { const arsip = d.filter(k => !k.aktif); return <>
        {daftar(d.filter(k => k.aktif))}
        {arsip.length > 0 && <details className="grid gap-3"><summary className="w-fit cursor-pointer rounded-md py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">{t.arsipJudul(arsip.length)}</summary><div className="pt-2">{daftar(arsip)}</div></details>}
      </>; }}
    </Data>
    {tampil && <FormKelas lain={hasil.data ?? []} tutup={tutup} selesai={id => nav(`/nilai/${id}`)} />}
  </Layar>;
}

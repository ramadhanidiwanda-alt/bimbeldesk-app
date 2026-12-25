/* "Birthdays today" on Home: shown only when at least one active student has a birthday today. */
import { Cake, ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { Bagian, InisialAvatar, useData, useSaya } from '../../ui';
import { useT } from '../../i18n';

interface UlangTahun { id: string; nama: string; umur: number }

export function UlangTahunHariIni() {
  const t = useT().kegiatan.ulangTahun;
  const { pengelola } = useSaya();
  const hasil = useData<UlangTahun[]>('/api/ulang-tahun-hari-ini');
  // Supplementary card: nothing while loading, on error or when nobody has a birthday, so Home stays calm.
  if (!hasil.data?.length) return null;
  return <Bagian judul={<span className="inline-flex items-center gap-2"><Cake className="size-4 text-primary" />{t.judul}</span>} isiClassName="p-2 md:p-2">
    <ul className="grid">{hasil.data.map(m => {
      const isi = <>
        <InisialAvatar nama={m.nama} />
        <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-semibold">{m.nama}</span><span className="text-xs text-muted-foreground tabular">{t.umur(m.umur)}</span></span>
      </>;
      return <li key={m.id}>{pengelola
        ? <Link to={`/murid/${m.id}`} className="flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">{isi}<ChevronRight className="size-4 text-muted-foreground" /></Link>
        : <div className="flex min-h-11 items-center gap-3 px-2 py-2">{isi}</div>}</li>;
    })}</ul>
  </Bagian>;
}

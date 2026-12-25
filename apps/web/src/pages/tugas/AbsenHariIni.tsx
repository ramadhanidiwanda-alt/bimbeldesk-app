// "Take today's attendance" (Record button, + sheet, palette, the A key) lands here and goes as far as it can:
// one session left to mark opens its attendance sheet straight away; several ask which one; none says so.
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { CalendarPlus, CalendarX2, CheckCircle2, ChevronRight } from 'lucide-react';
import { hariIni } from '../../api';
import { Data, Kosong, Layar, Memuat, Tombol, useData, useSaya } from '../../ui';
import { useT } from '../../i18n';

interface MuridSesi { muridId: string; status: string | null }
interface Sesi { id: string; judul: string; jamMulai: string; batal: boolean; tutorNama: string; murid: MuridSesi[] }

const belumLengkap = (s: Sesi) => s.murid.some(m => !m.status);

function DaftarSesi({ sesi }: { sesi: Sesi[] }) {
  const t = useT().tugas.hariIni;
  // A tutor only sees their own sessions, so their name would just repeat.
  const { pengelola } = useSaya();
  return <ul className="divide-y rounded-xl border bg-card shadow-xs">
    {sesi.map(s => {
      const belum = s.murid.filter(m => !m.status).length;
      return <li key={s.id}>
        <Link to={`/sesi/${s.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring first:rounded-t-xl last:rounded-b-xl">
          <span className="w-12 shrink-0 text-sm font-semibold tabular">{s.jamMulai}</span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-medium">{s.judul}</span>
            <span className="truncate text-xs text-muted-foreground">{t.ket(pengelola ? s.tutorNama : null, belum, s.murid.length)}</span>
          </span>
          {belum === 0 ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
        </Link>
      </li>;
    })}
  </ul>;
}

export default function AbsenHariIni() {
  const t = useT().tugas.hariIni;
  const nav = useNavigate();
  const hasil = useData<Sesi[]>(`/api/hari-ini?tanggal=${hariIni()}`);
  const aktif = (hasil.data ?? []).filter(s => !s.batal && s.murid.length > 0);
  const belum = aktif.filter(belumLengkap);
  const satu = hasil.data !== null && belum.length === 1 ? belum[0]!.id : null;
  // replace: Back returns to where the button was pressed, not to this hop.
  useEffect(() => { if (satu) nav(`/sesi/${satu}`, { replace: true }); }, [satu, nav]);

  return <Layar judul={t.judul} ket={belum.length > 1 ? t.pilih : undefined} lebar="sempit">
    {satu ? <Memuat jumlah={1} /> : <Data hasil={hasil}>{() => belum.length > 1
      ? <DaftarSesi sesi={belum} />
      : aktif.length > 0
        ? <div className="grid gap-4">
          <Kosong ikon={CheckCircle2} judul={t.semuaJudul} ket={t.semuaKet} />
          <DaftarSesi sesi={aktif} />
        </div>
        : <Kosong ikon={CalendarX2} judul={t.kosongJudul} ket={t.kosongKet}
          aksi={<Tombol varian="utama" ke="/jadwal?sesi=1"><CalendarPlus />{t.buatSesi}</Tombol>} />}
    </Data>}
  </Layar>;
}

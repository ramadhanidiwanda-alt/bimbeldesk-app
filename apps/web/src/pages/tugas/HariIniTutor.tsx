// Home for tutors, phone first: their own sessions today and the next few days, one tap into
// attendance (or the QR code), and "My fee" for this month and last month. The API filters all of it
// to the signed-in tutor (GET /api/saya/hari-ini); nothing here hides other people's data client-side.
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CalendarCheck2, CalendarDays, ChevronRight, ClipboardCheck, Clock, QrCode, Wallet } from 'lucide-react';
import { Bagian, Data, Kosong, Statistik, Tombol, useData, useSaya } from '../../ui';
import { jamKini, namaBulan, namaHari, rupiah, tgl } from '../../api';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { DialogQr } from './DialogQr';

interface MuridSesi { muridId: string; nama: string; status: string | null }
interface Sesi { id: string; judul: string; tanggal: string; jamMulai: string; durasiMenit: number; batal: boolean; murid: MuridSesi[] }
interface Honor { periode: string; sesi: number; tarif: number; jumlah: number; dibayar: { jumlah: number; sesi: number; pada: string } | null }
interface HariSaya { hariIni: string; hari: { tanggal: string; sesi: Sesi[] }[]; honor: { bulanIni: Honor; bulanLalu: Honor } }

function KartuSesi({ s, hariIni, onQr }: { s: Sesi; hariIni: boolean; onQr: () => void }) {
  const k = useT().hadir;
  const t = k.tutor;
  const tercatat = s.murid.filter(m => m.status).length;
  const lengkap = s.murid.length > 0 && tercatat === s.murid.length;
  const status = s.batal ? <Badge variant="secondary">{t.libur}</Badge>
    : lengkap ? <Badge variant="secondary" className="bg-success-soft text-success">{t.lengkap}</Badge>
    : hariIni && s.murid.length > 0 ? <Badge variant="secondary" className="bg-warning-soft text-warning tabular">{t.tercatat(tercatat, s.murid.length)}</Badge> : null;
  const kepala = <div className="flex items-start gap-3">
    <span className="grid w-12 shrink-0 justify-items-center rounded-lg bg-secondary py-1.5 text-sm font-semibold text-primary tabular">{s.jamMulai}</span>
    <div className="grid min-w-0 flex-1 gap-0.5">
      <h3 className={cn('truncate text-base font-semibold', s.batal && 'line-through text-muted-foreground')}>{s.judul}</h3>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><Clock className="size-3.5" />{t.menit(s.durasiMenit)}<span>{t.murid(s.murid.length)}</span></p>
      {status && <div className="pt-1">{status}</div>}
    </div>
  </div>;
  if (!hariIni || s.batal) return <li>
    <Link to={`/sesi/${s.id}`} className="flex items-center gap-2 rounded-xl border bg-card p-3 shadow-xs hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring">
      <div className="min-w-0 flex-1">{kepala}</div><ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  </li>;
  return <li className="rounded-xl border bg-card shadow-xs">
    <div className="p-3">{kepala}</div>
    {s.murid.length > 0 && <div className="grid grid-cols-2 gap-2 rounded-b-xl border-t bg-muted/30 p-3">
      <Tombol varian={lengkap ? 'biasa' : 'utama'} ke={`/sesi/${s.id}`}><ClipboardCheck />{lengkap ? t.lihat : t.absen}</Tombol>
      <Tombol onClick={onQr}><QrCode />{k.qr.tombol}</Tombol>
    </div>}
  </li>;
}

function KartuHonor({ judul, h, berjalan }: { judul: string; h: Honor; berjalan: boolean }) {
  const t = useT().hadir.tutor;
  const nol = h.jumlah === 0;
  return <div className="grid gap-1 rounded-xl border bg-card p-4 shadow-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium text-muted-foreground">{judul}<span className="font-normal">, {namaBulan(h.periode)}</span></span>
      {h.dibayar ? <Badge variant="secondary" className="bg-success-soft text-success">{t.dibayar(tgl(h.dibayar.pada))}</Badge>
        : berjalan ? <Badge variant="secondary">{t.berjalan}</Badge>
        : !nol ? <Badge variant="secondary" className="bg-warning-soft text-warning">{t.belumDibayar}</Badge> : null}
    </div>
    <p className={cn('text-2xl font-semibold tracking-tight tabular', nol && 'text-muted-foreground/70')}>{rupiah(h.jumlah)}</p>
    <p className="text-xs text-muted-foreground tabular">{t.rincian(h.dibayar?.sesi ?? h.sesi, rupiah(h.tarif))}</p>
  </div>;
}

export default function HariIniTutor() {
  const kamus = useT();
  const t = kamus.hadir.tutor;
  const { saya } = useSaya();
  const hasil = useData<HariSaya>('/api/saya/hari-ini?hari=4');
  const [qr, setQr] = useState<Sesi | null>(null);
  useEffect(() => { document.title = kamus.umum.judulHalaman(kamus.shell.menu.tugas); }, [kamus]);
  const namaDepan = saya.namaPengguna.split(' ')[0];
  const salam = kamus.tugas.beranda.salam(Number(jamKini().slice(0, 2)));

  return <main className="grid gap-6">
    <header className="grid gap-1">
      <p className="text-sm text-muted-foreground">{hasil.data ? `${namaHari(hasil.data.hariIni)}, ${tgl(hasil.data.hariIni)}` : ' '}</p>
      <h1 className="text-2xl md:text-[1.75rem] font-semibold tracking-tight">{salam}, {namaDepan}</h1>
    </header>
    <Data hasil={hasil}>{d => {
      const hariIni = d.hari[0]?.sesi.filter(s => !s.batal) ?? [];
      const diabsen = hariIni.filter(s => s.murid.length > 0 && s.murid.every(m => m.status)).length;
      const perlu = hariIni.filter(s => s.murid.some(m => !m.status)).length;
      const adaSesi = d.hari.some(h => h.sesi.length > 0);
      const judulHari = (tanggal: string, i: number) => i === 0 ? t.hariIni : i === 1 ? t.besok : t.hariLain(namaHari(tanggal), tgl(tanggal));
      return <>
        <section aria-label={t.ringkasan} className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Statistik ikon={CalendarCheck2} label={t.sesiHariIni} nilai={<>{diabsen}<span className="text-base font-normal text-muted-foreground">/{hariIni.length}</span></>} ket={t.ketSesiHariIni}
            nada={hariIni.length > 0 && diabsen === hariIni.length ? 'ok' : ''} redup={hariIni.length === 0} />
          <Statistik ikon={ClipboardCheck} label={t.perluDiabsen} nilai={perlu} ket={t.ketPerluDiabsen} nada={perlu > 0 ? 'warn' : ''} redup={perlu === 0} />
          <div className="col-span-2 grid lg:col-span-1"><Statistik ikon={Wallet} label={`${t.honorJudul}, ${t.bulanIni.toLowerCase()}`} nilai={rupiah(d.honor.bulanIni.jumlah)} ket={t.rincian(d.honor.bulanIni.sesi, rupiah(d.honor.bulanIni.tarif))}
            redup={d.honor.bulanIni.jumlah === 0} /></div>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 gap-5">
            {!adaSesi && <Kosong ikon={CalendarDays} judul={t.kosongJudul} ket={t.kosongKet} aksi={<Tombol ke="/jadwal">{t.semuaJadwal}</Tombol>} />}
            {adaSesi && d.hari.map((h, i) => <section key={h.tanggal} aria-labelledby={`hari-${h.tanggal}`} className="grid gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id={`hari-${h.tanggal}`} className="text-lg font-semibold">{judulHari(h.tanggal, i)}</h2>
                {i === 0 && <Tombol varian="hantu" kecil ke="/jadwal">{t.semuaJadwal}</Tombol>}
              </div>
              {h.sesi.length === 0 ? <p className="text-sm text-muted-foreground">{t.tidakAdaSesi}</p>
                : <ul className="grid gap-2">{h.sesi.map(s => <KartuSesi key={s.id} s={s} hariIni={i === 0} onQr={() => setQr(s)} />)}</ul>}
            </section>)}
          </div>

          <aside className="lg:sticky lg:top-20">
            <Bagian judul={t.honorJudul} ket={t.honorKet} isiClassName="grid gap-3">
              <KartuHonor judul={t.bulanIni} h={d.honor.bulanIni} berjalan />
              <KartuHonor judul={t.bulanLalu} h={d.honor.bulanLalu} berjalan={false} />
              {d.honor.bulanIni.tarif === 0 && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t.tanpaTarif}</p>}
            </Bagian>
          </aside>
        </div>
      </>;
    }}</Data>
    {qr && <DialogQr sesiId={qr.id} murid={qr.murid} buka={!!qr} setBuka={b => { if (!b) setQr(null); }} onBerubah={() => void hasil.muat()} />}
  </main>;
}

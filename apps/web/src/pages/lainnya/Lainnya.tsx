import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router';
import { Banknote, Building2, Globe, UserPlus, Sparkles, CalendarDays, ChartPie, ClipboardCheck, Library, ChevronRight, FileText, HelpCircle, LogOut, MessageCircle, Package, Settings, ShieldCheck, ScrollText, Gem, type LucideProps, NotebookPen } from 'lucide-react';
import { post } from '../../api';
import { hapusTabelTersimpan } from '@/components/pola/TabelData';
import { Galat, InisialAvatar, Layar, Status, punyaBanyakCabang, useAksi, useData, useSaya } from '../../ui';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { KotakIkon, tautanBantuan, type NadaIkon } from './umum';

interface WaRingkas { tersedia: boolean; status: string; }

const KELAS_BARIS = 'flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

function Baris({ ikon, nada, judul, ket, nilai, ke, luar, onClick, sibuk, bahaya }: {
  ikon: ComponentType<LucideProps>; nada?: NadaIkon; judul: string; ket?: string; nilai?: ReactNode; ke?: string; luar?: string; onClick?: () => void; sibuk?: boolean; bahaya?: boolean;
}) {
  const isi = <>
    <KotakIkon ikon={ikon} nada={bahaya ? 'merah' : nada} />
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className={cn('text-sm font-medium leading-snug', bahaya && 'text-destructive')}>{judul}</span>
      {ket && <span className="text-xs text-muted-foreground">{ket}</span>}
    </span>
    {nilai && <span className="shrink-0">{nilai}</span>}
    {sibuk ? <Spinner className="size-4 text-muted-foreground" /> : !bahaya && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
  </>;
  if (ke) return <Link to={ke} className={KELAS_BARIS}>{isi}</Link>;
  if (luar) return <a href={luar} target="_blank" rel="noopener noreferrer" className={KELAS_BARIS}>{isi}</a>;
  return <button type="button" onClick={onClick} disabled={sibuk} className={cn(KELAS_BARIS, 'disabled:opacity-60')}>{isi}</button>;
}

function Kelompok({ judul, children }: { judul: string; children: ReactNode }) {
  return <section className="grid gap-2">
    <h2 className="px-1 text-sm font-medium text-muted-foreground">{judul}</h2>
    <div className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">{children}</div>
  </section>;
}

export default function Halaman() {
  const t = useT();
  const m = t.lainnya.menu;
  const { saya, pengelola } = useSaya();
  const bantuan = tautanBantuan(saya.bantuanWa);
  const wa = useData<WaRingkas>(pengelola ? '/api/wa' : null);
  const keluar = useAksi();
  const bimbel = saya.mode === 'bimbel';

  const nilaiWa = !wa.data ? null : !wa.data.tersedia ? <Status s="belum" /> : <Status s={wa.data.status} />;

  const pergi = async () => {
    const r = await keluar.jalankan(() => post('/api/auth/keluar'));
    if (r !== undefined) { hapusTabelTersimpan(); location.assign('/masuk'); }
  };

  return <Layar judul={m.judul} lebar="sempit">
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <InisialAvatar nama={saya.nama} ukuran="lg" />
      <div className="grid min-w-0 gap-0.5">
        <p className="truncate text-base font-semibold">{saya.nama}</p>
        <p className="truncate text-sm text-muted-foreground">{t.lainnya.umum.peran[saya.peran] ?? saya.peran}, {saya.namaPengguna}</p>
      </div>
    </div>

    <Kelompok judul={m.harian}>
      <Baris ikon={CalendarDays} judul={m.jadwal} ket={m.jadwalKet} ke="/jadwal" />
      {saya.guruSekolah && <Baris ikon={Banknote} nada="hijau" judul={t.shell.menu.uang} ke="/uang" />}
      {pengelola && <Baris ikon={Package} judul={m.program} ket={m.programKet} ke="/program" />}
    </Kelompok>

    {pengelola && <Kelompok judul={t.calon.menu.kelompok}>
      <Baris ikon={UserPlus} judul={t.calon.menu.judul} ket={t.calon.menu.ket} ke="/calon-murid" />
      <Baris ikon={Globe} nada="hijau" judul={t.calon.menu.halaman} ket={t.calon.menu.halamanKet} ke="/halaman-lembaga" />
    </Kelompok>}

    <Kelompok judul={m.belajar}>
      <Baris ikon={NotebookPen} nada="kuning" judul={t.nilai.menuLain.judul} ket={t.nilai.menuLain.ket} ke="/nilai" />
      <Baris ikon={ClipboardCheck} judul={m.tryout} ket={m.tryoutKet} ke="/tryout" />
      <Baris ikon={Library} nada="hijau" judul={m.bankSoal} ket={m.bankSoalKet} ke="/bank-soal" />
    </Kelompok>

    <Kelompok judul={m.laporan}>
      {punyaBanyakCabang(saya) && <Baris ikon={Building2} judul={m.semuaCabang} ket={m.semuaCabangKet} ke="/cabang" />}
      {pengelola && <Baris ikon={ChartPie} judul={t.keuangan.menu.judul} ket={t.keuangan.menu.ket} ke="/keuangan" />}
      {pengelola && <Baris ikon={FileText} nada="hijau" judul={m.laporanBulanan} ket={m.laporanKet} ke="/laporan" />}
      {!pengelola && <Baris ikon={Banknote} nada="hijau" judul={m.honorSaya} ket={m.honorSayaKet} ke="/honor" />}
      {pengelola && bimbel && <Baris ikon={Banknote} nada="hijau" judul={m.honorTutor} ket={m.honorTutorKet} ke="/honor" />}
    </Kelompok>

    {pengelola && <Kelompok judul={m.pengaturan}>
      <Baris ikon={MessageCircle} nada="hijau" judul="WhatsApp" ket={m.waKet} nilai={nilaiWa} ke="/whatsapp" />
      <Baris ikon={Settings} nada="abu" judul={m.pengaturanLembaga} ket={m.pengaturanKet} ke="/pengaturan" />
      {saya.berbayar && <Baris ikon={Sparkles} nada="kuning" judul={m.kreditAi} ket={m.kreditAiKet} ke="/pengaturan?bagian=kredit" />}
      {saya.berbayar && saya.peran === 'owner' && <Baris ikon={Gem} judul={t.langganan.menu} ket={t.langganan.menuKet} ke="/harga" />}
    </Kelompok>}

    <Kelompok judul={m.bantuan}>
      {bantuan && <Baris ikon={HelpCircle} nada="kuning" judul={m.bantuanWa} ket={m.bantuanKet} luar={bantuan} />}
      <Baris ikon={ShieldCheck} nada="abu" judul={m.privasi} ke="/privasi" />
      <Baris ikon={ScrollText} nada="abu" judul={m.syarat} ke="/syarat" />
    </Kelompok>

    <Galat teks={keluar.galat} />
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <Baris ikon={LogOut} bahaya judul={keluar.sibuk ? m.sebentar : m.keluar} onClick={() => void pergi()} sibuk={keluar.sibuk} />
    </div>
  </Layar>;
}

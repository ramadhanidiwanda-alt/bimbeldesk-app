import { Navigate, Link } from 'react-router';
import { ArrowRight, Check, PartyPopper, Rocket } from 'lucide-react';
import { Layar, Memuat, Tombol, useData, useSaya } from '../../ui';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';

interface WaStatus { status: string }

export default function Panduan() {
  const t = useT().tugas.panduan;
  const { pengelola, saya } = useSaya();
  const program = useData<unknown[]>(pengelola ? '/api/program' : null);
  const murid = useData<unknown[]>(pengelola ? '/api/murid' : null);
  const jadwal = useData<unknown[]>(pengelola ? '/api/jadwal' : null);
  const wa = useData<WaStatus>(pengelola ? '/api/wa' : null);
  const profil = useData<{ perlu: boolean }>(saya.peran === 'owner' ? '/api/profil-lembaga' : null);
  if (!pengelola) return <Navigate to="/tugas" replace />;

  const muat = [program, murid, jadwal, wa].some(h => h.memuat);
  const ada = (a: unknown[] | null) => Array.isArray(a) && a.length >= 1;
  const langkah = [
    { ...t.langkah.program, selesai: ada(program.data), ke: '/program' },
    { ...t.langkah.murid, selesai: ada(murid.data), ke: '/murid/baru' },
    { ...t.langkah.jadwal, selesai: ada(jadwal.data), ke: '/jadwal' },
    { ...t.langkah.wa, selesai: wa.data?.status === 'terhubung', ke: '/whatsapp' },
  ];
  const jumlah = langkah.filter(l => l.selesai).length;
  const sekarang = langkah.findIndex(l => !l.selesai);

  return <Layar judul={t.judul} ket={t.ket} lebar="sedang" aksi={<Tombol ke="/tugas" varian="hantu">{t.nantiSaja}</Tombol>}>
    {muat ? <Memuat jumlah={2} /> : <div className="grid gap-5">
      {profil.data?.perlu && <Link to="/kenalan" className="flex items-center justify-between gap-3 rounded-xl border border-dashed bg-card/60 px-4 py-3 text-sm outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="grid gap-0.5"><span className="font-medium">{t.kenalanJudul}</span><span className="text-muted-foreground">{t.kenalanKet}</span></span>
        <span className="flex shrink-0 items-center gap-1 font-medium text-primary">{t.kenalanAksi}<ArrowRight className="size-4" /></span>
      </Link>}
      <section aria-label={t.kemajuan} className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Rocket className="size-5" /></span>
          <div className="grid gap-0.5">
            <p className="text-base font-semibold"><span className="tabular">{t.selesaiN(jumlah, 4)}</span></p>
            <p className="text-sm text-muted-foreground">{jumlah === 4 ? t.semuaSiap : t.santai}</p>
          </div>
        </div>
        <Progress value={(jumlah / 4) * 100} aria-label={t.kemajuanPersiapan} />
      </section>

      <ol className="grid gap-3">
        {langkah.map((l, i) => {
          const kini = i === sekarang;
          return <li key={l.judul} className={cn('flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs sm:flex-row sm:items-center sm:gap-4 md:p-5',
            l.selesai && 'border-success/25 bg-success-soft/40', kini && 'border-primary/40 ring-3 ring-primary/10')}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold tabular',
                l.selesai ? 'border-success bg-success text-white' : kini ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-muted text-muted-foreground')}>
                {l.selesai ? <Check className="size-5" /> : i + 1}
              </span>
              <div className="grid gap-0.5">
                <h2 className="text-base font-semibold leading-snug">{l.judul}{l.selesai && <span className="sr-only">{t.selesaiSr}</span>}</h2>
                <p className="text-sm text-muted-foreground">{l.ket}</p>
              </div>
            </div>
            {l.selesai
              ? <span className="pl-12 text-sm font-medium text-success sm:pl-0">{t.selesai}</span>
              : <Tombol varian={kini ? 'utama' : 'biasa'} ke={l.ke} className="w-full sm:w-auto">{l.aksi}<ArrowRight /></Tombol>}
          </li>;
        })}
      </ol>

      {jumlah === 4 && <section className="flex flex-col items-start gap-3 rounded-xl border border-success/25 bg-success-soft p-4 md:flex-row md:items-center md:justify-between md:p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success text-white"><PartyPopper className="size-5" /></span>
          <div className="grid gap-0.5"><h2 className="text-base font-semibold">{t.siapJudul}</h2><p className="text-sm text-muted-foreground">{t.siapKet}</p></div>
        </div>
        <Tombol varian="utama" ke="/tugas" className="w-full md:w-auto">{t.keTugas}</Tombol>
      </section>}
    </div>}
  </Layar>;
}

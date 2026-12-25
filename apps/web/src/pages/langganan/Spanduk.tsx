// The slim plan banner above every page: for the owner, with billing on, when something about the plan
// needs a decision soon. Pro ending within 7 days, Pro in its grace period, or the free plan near its
// student cap. Dismissed for the rest of the day; it comes back tomorrow if it still applies.
import { useState } from 'react';
import { useLocation } from 'react-router';
import { Gem, X } from 'lucide-react';
import { tgl } from '../../api';
import { Tombol, useSaya } from '../../ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

const HARI = 86_400_000;
/** Pro's end is announced this many days ahead. */
const HARI_SEBELUM = 7;
/** The free plan's student cap is announced when this many places or fewer are left. */
const SISA_MURID = 3;
const SIMPAN = 'bimbeldesk.spanduk-paket';

// The user's own calendar day (sv-SE formats as YYYY-MM-DD), so "hide for today" ends at local midnight.
const hariIni = () => new Date().toLocaleDateString('sv-SE');
const ditutup = (kunci: string) => { try { return localStorage.getItem(SIMPAN) === `${hariIni()}:${kunci}`; } catch { return false; } };

export default function SpandukPaket() {
  const x = useT().langganan.spanduk;
  const { saya } = useSaya();
  const { pathname } = useLocation();
  const [tutup, setTutup] = useState<string | null>(null);
  const p = saya.paket;
  if (!saya.berbayar || saya.peran !== 'owner' || saya.demo || !p) return null;
  // The plan pages already say all of this.
  if (pathname.startsWith('/harga') || pathname.startsWith('/checkout')) return null;

  const now = Date.now();
  let pesan: string | null = null, aksi = x.lihatPaket, kunci = '', mendesak = false;
  if (p.jenis === 'pro' && p.sampai) {
    if (p.dalamTenggang && p.tenggangSampai) {
      pesan = x.tenggang(Math.max(1, Math.ceil((Date.parse(p.tenggangSampai) - now) / HARI)));
      aksi = x.perpanjang; kunci = `tenggang:${p.sampai}`; mendesak = true;
    } else if (Date.parse(p.sampai) - now <= HARI_SEBELUM * HARI) {
      pesan = x.proBerakhir(tgl(p.sampai)); aksi = x.perpanjang; kunci = `akhir:${p.sampai}`;
    }
  } else if (p.jenis === 'gratis' && saya.pemakaian && p.batas.muridAktif !== null) {
    const n = saya.pemakaian.muridAktif, batas = p.batas.muridAktif;
    if (batas - n <= SISA_MURID) { pesan = x.dekatBatas(n, batas); kunci = `murid:${n}`; }
  }
  if (!pesan || tutup === kunci || ditutup(kunci)) return null;

  const sembunyikan = () => { try { localStorage.setItem(SIMPAN, `${hariIni()}:${kunci}`); } catch { /* private mode */ } setTutup(kunci); };
  return <div role="status" className={cn('print:hidden flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-2 text-sm',
    mendesak ? 'border-warning/40 bg-warning-soft' : 'bg-secondary/60')}>
    <Gem aria-hidden className="size-4 shrink-0 text-primary" />
    <span className="min-w-48 flex-1">{pesan}</span>
    <Tombol kecil varian="utama" ke="/harga">{aksi}</Tombol>
    <Button size="icon" variant="ghost" className="size-8" aria-label={x.tutup} onClick={sembunyikan}><X /></Button>
  </div>;
}

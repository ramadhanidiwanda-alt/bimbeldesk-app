// Shared by the plan, checkout and return pages (decision 0006): API types, the "not available"
// and "owner only" states, and loading Midtrans Snap.js.
import { Clock, GraduationCap, Lock, X } from 'lucide-react';
import { useNavigate } from 'react-router';
import { rupiah, tgl } from '../../api';
import { Kosong, Layar, Tombol, useSaya, type BatasPaket, type JenisPaket } from '../../ui';
import { useT, type Kamus } from '@/i18n';
import type { ReactNode } from 'react';

export type IdProduk = 'pro_bulanan' | 'pro_tahunan' | 'seumur_hidup' | 'kredit_kecil' | 'kredit_sedang' | 'kredit_besar';
export interface Produk { id: IdProduk; jenis: 'pro' | 'seumur_hidup' | 'kredit'; harga: number; bulan?: number; kredit?: number; }
export type Paket = { jenis: 'gratis' } | { jenis: 'pro'; sampai: string } | { jenis: 'seumur_hidup' };
/** midtrans: Snap. whatsapp/email: a manual order, then a message to the team and a bank transfer. */
export interface Pembayaran { mode: 'midtrans' | 'whatsapp' | 'email'; whatsapp: string | null; email: string; }
export interface InfoLangganan {
  paket: Paket; proSampai: string | null; katalog: Produk[]; kursi: { total: number; sisa: number }; lembaga: { dimiliki: number; gratis: number };
  /** Bytes of uploads over all the owner's institutions. */ penyimpananTerpakai: number;
  fiturSegera: string[]; /** Pro extras already built. */ fiturPro?: string[]; bisaBeli: boolean; midtrans: { clientKey: string; produksi: boolean; snapJs: string } | null;
  pembayaran: Pembayaran;
  /** Manual orders of this account still waiting for a transfer. */
  menunggu: Pesanan[];
  /** What each plan allows (BATAS_PAKET in packages/modules/src/hak.ts). */
  batasPaket: Record<JenisPaket, BatasPaket>;
  masaTenggangHari: number;
}
export type StatusPesanan = 'menunggu' | 'dibayar' | 'kedaluwarsa' | 'dibatalkan' | 'gagal' | 'perlu_tinjau';
export interface Pesanan {
  id: string; produk: IdProduk; jumlah: number; bulan: number | null; kredit: number | null; status: StatusPesanan; metodeBayar: string | null; dibayarPada: string | null;
  metode: 'midtrans' | 'manual'; referensi: string | null; dibuatPada: string; paket?: Paket;
}

/** The message a manual buyer sends us, in their own language. */
export function pesanBeli(x: Kamus['langganan'], p: Pick<Pesanan, 'produk' | 'jumlah' | 'referensi'>, lembaga: string, email: string) {
  return x.checkout.pesan({ produk: x.checkout.namaProduk[p.produk] ?? p.produk, harga: rupiah(p.jumlah), lembaga, email, referensi: p.referensi ?? '' });
}
/** wa.me with the message, or a mailto: when there is no sales WhatsApp. Null with Midtrans. */
export function tautanBeli(b: Pembayaran, x: Kamus['langganan'], p: Pick<Pesanan, 'produk' | 'jumlah' | 'referensi'>, lembaga: string, email: string): string | null {
  const pesan = pesanBeli(x, p, lembaga, email);
  if (b.mode === 'whatsapp' && b.whatsapp) return `https://wa.me/${b.whatsapp}?text=${encodeURIComponent(pesan)}`;
  if (b.mode === 'email') return `mailto:${b.email}?subject=${encodeURIComponent(x.checkout.subjek(p.referensi ?? ''))}&body=${encodeURIComponent(pesan)}`;
  return null;
}

/**
 * Billing off (the web is told by /api/saya) or not the owner: one plain state instead of the page.
 * Direct URLs to these pages land here rather than on an error.
 */
/**
 * The full-screen frame of the plans and checkout pages (no app sidebar, like the onboarding wizard):
 * the institution's name on the left and a close button that goes back where the owner came from,
 * or to Settings when the page was opened directly.
 */
export function BingkaiPenuh({ children }: { children: ReactNode }) {
  const x = useT().langganan;
  const { saya } = useSaya();
  const nav = useNavigate();
  const tutup = () => { if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) nav(-1); else nav('/pengaturan'); };
  return <div className="flex min-h-dvh flex-col bg-background">
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur print:hidden">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 md:px-8">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs"><GraduationCap className="size-5" /></span>
          <span className="truncate font-semibold">{saya.nama}</span>
        </span>
        <Tombol varian="hantu" onClick={tutup} aria-label={x.tutupHalaman}><X />{x.tutupHalaman}</Tombol>
      </div>
    </header>
    <div className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-12 md:px-8 [&>main]:mx-auto">{children}</div>
  </div>;
}

export function Gerbang({ judul, kembali, children }: { judul: string; kembali?: string; children: ReactNode }) {
  const x = useT().langganan;
  const { saya } = useSaya();
  if (!saya.berbayar) return <Layar judul={judul} lebar="sempit">
    <Kosong ikon={Clock} judul={x.belumTersedia.judul} ket={x.belumTersedia.ket} aksi={<Tombol ke="/tugas">{x.belumTersedia.aksi}</Tombol>} />
  </Layar>;
  if (saya.peran !== 'owner') return <Layar judul={judul} lebar="sempit" kembali={kembali}>
    <Kosong ikon={Lock} judul={x.hanyaPemilik.judul} ket={x.hanyaPemilik.ket} />
  </Layar>;
  return <>{children}</>;
}

interface Snap { pay: (token: string, cb: { onSuccess?: () => void; onPending?: () => void; onError?: () => void; onClose?: () => void }) => void; }
declare global { interface Window { snap?: Snap } }

let memuatSnap: Promise<Snap> | null = null;
/**
 * Loads Snap.js once (sandbox or production URL and client key come from the server). Rejects when the
 * script cannot load within 8 seconds (blocked, offline): the caller then sends the browser to
 * Midtrans' own payment page instead.
 */
export function muatSnap(src: string, clientKey: string): Promise<Snap> {
  if (window.snap) return Promise.resolve(window.snap);
  memuatSnap ??= new Promise<Snap>((ok, gagal) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.dataset.clientKey = clientKey;
    const waktu = window.setTimeout(() => gagal(new Error('snap timeout')), 8000);
    s.onload = () => { window.clearTimeout(waktu); if (window.snap) ok(window.snap); else gagal(new Error('snap missing')); };
    s.onerror = () => { window.clearTimeout(waktu); gagal(new Error('snap failed')); };
    document.head.appendChild(s);
  }).catch(e => { memuatSnap = null; throw e; });
  return memuatSnap;
}

/** "Pro until 9 Jan 2027", "Free", "Founders' lifetime". */
export function teksPaket(p: Paket, x: Kamus['langganan']) {
  return p.jenis === 'pro' ? x.proSampai(tgl(p.sampai)) : x.namaPaket[p.jenis]!;
}

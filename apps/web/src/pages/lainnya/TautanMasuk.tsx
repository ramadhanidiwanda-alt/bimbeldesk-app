import { useState } from 'react';
import { Check, Copy, SquareArrowOutUpRight } from 'lucide-react';
import { tglJam } from '../../api';
import { kamusAktif, useT, type Bahasa } from '@/i18n';
import { kamusDokumen } from '@/i18n/dokumen';
import { Tombol, useSaya } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type StatusWa = 'diantrekan' | 'tidak_aktif' | 'tanpa_nomor' | 'dibatasi';
export interface HasilTautan { tautan: string; berlakuSampai: string; tujuan?: 'undangan' | 'atur_ulang'; wa: StatusWa; /** The recipient's own language: the manual message is written in it. */ bahasa?: Bahasa; }

/** Toast sentence depending on the fate of its WhatsApp message. */
export function pesanTautan(nama: string, wa: StatusWa): { teks: string; info: boolean } {
  const x = kamusAktif().lainnya.tautan;
  if (wa === 'diantrekan') return { teks: x.diantrekan(nama), info: false };
  if (wa === 'tanpa_nomor') return { teks: x.tanpaNomor(nama), info: true };
  if (wa === 'dibatasi') return { teks: x.dibatasi, info: true };
  return { teks: x.belumTersambung, info: true };
}

/** Text to send manually via wa.me: the recipient's language, same meaning as the automatic message. */
function teksManual(h: HasilTautan, nama: string, lembaga: string) {
  const x = kamusDokumen(h.bahasa ?? 'en').lainnya.tautan;
  return h.tujuan === 'atur_ulang' ? x.manualUlang(nama, lembaga, h.tautan) : x.manualUndangan(nama, lembaga, h.tautan);
}

/** Sign-in link to copy or send yourself, used when the institution's WhatsApp is not connected or the automatic message has not arrived. */
export function DialogTautan({ nama, msisdn, hasil, tutup }: { nama: string; msisdn: string | null; hasil: HasilTautan; tutup: () => void }) {
  const x = useT().lainnya.tautan;
  const { saya } = useSaya();
  const [tersalin, setTersalin] = useState(false);
  const salin = async () => {
    try { await navigator.clipboard.writeText(hasil.tautan); } catch { /* permission denied: the link can still be selected manually */ return; }
    setTersalin(true);
    window.setTimeout(() => setTersalin(false), 2500);
  };
  const ket = hasil.wa === 'diantrekan' ? x.ketDiantrekan(nama)
    : hasil.wa === 'tanpa_nomor' ? x.ketTanpaNomor(nama)
    : hasil.wa === 'dibatasi' ? x.ketDibatasi
    : x.ketBelumTersambung;
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.judul(nama)} ket={ket} lebar="md"
    kaki={<>
      {msisdn && <Tombol onClick={() => window.open(`https://wa.me/${msisdn}?text=${encodeURIComponent(teksManual(hasil, nama, saya.nama))}`, '_blank', 'noopener,noreferrer')}><SquareArrowOutUpRight />{x.kirimManual}</Tombol>}
      <Tombol varian="utama" onClick={tutup}>{x.selesai}</Tombol>
    </>}>
    <div className="grid gap-1.5">
      <Label htmlFor="tautan-masuk">{x.tautan}</Label>
      <div className="flex gap-2">
        <Input id="tautan-masuk" readOnly value={hasil.tautan} onFocus={e => e.currentTarget.select()} className="text-base md:text-sm" />
        <Tombol onClick={() => void salin()} aria-live="polite">{tersalin ? <Check /> : <Copy />}{tersalin ? x.tersalin : x.salin}</Tombol>
      </div>
    </div>
    <p className="text-sm text-muted-foreground">{x.berlaku(tglJam(hasil.berlakuSampai))} {x.peringatan(nama)}</p>
  </DialogResponsif>;
}

// National holiday on the month calendar: a banner on the chosen day and, for managers, one action
// that cancels the day's sessions without attendance (nothing recorded is ever removed).
import { CalendarOff } from 'lucide-react';
import { hariIni, pesanGalat, post, tgl } from '../../api';
import { Konfirmasi, Tombol, useToast } from '../../ui';
import { geserHari } from '@/components/pola/Tanggal';
import { useT } from '@/i18n';

export interface Libur { tanggal: string; nama: string; jenis: 'nasional' | 'cuti_bersama' }

export function SpandukLibur({ libur, pengelola, aturan, adaSesi, onBerubah }: {
  libur: Libur; pengelola: boolean; aturan: 'tandai' | 'lewati'; adaSesi: boolean; onBerubah: () => void;
}) {
  const x = useT().kendali.libur;
  const { tampil } = useToast();
  const kini = hariIni();
  // The server accepts today up to 60 days ahead.
  const bisaBatal = pengelola && adaSesi && libur.tanggal >= kini && libur.tanggal <= geserHari(kini, 60);
  const batalkan = async () => {
    try {
      const r = await post<{ dibatalkan: number; berisiAbsen: number }>('/api/libur-nasional/batalkan', { tanggal: libur.tanggal });
      tampil(x.hasil(r.dibatalkan, r.berisiAbsen)); onBerubah();
    } catch (e) { tampil(pesanGalat(e), { jenis: 'galat' }); }
  };
  return <div className="grid gap-2 rounded-lg border border-destructive/30 bg-danger-soft p-3">
    <p className="flex items-start gap-2 text-sm">
      <CalendarOff aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      <span className="grid gap-0.5"><span className="font-medium">{libur.nama}</span>
        <span className="text-muted-foreground">{libur.jenis === 'nasional' ? x.nasional : x.cutiBersama}{aturan === 'lewati' ? `. ${x.dilewati}` : ''}</span></span>
    </p>
    {bisaBatal && <Konfirmasi judul={x.batalkanJudul} pesan={x.batalkanPesan(`${libur.nama} (${tgl(libur.tanggal)})`)} yaLabel={x.batalkanYa} tidakLabel={x.batalkanTidak} bahaya onYa={batalkan}>
      {minta => <div><Tombol kecil varian="bahaya" onClick={minta}>{x.batalkanSemua}</Tombol></div>}
    </Konfirmasi>}
  </div>;
}

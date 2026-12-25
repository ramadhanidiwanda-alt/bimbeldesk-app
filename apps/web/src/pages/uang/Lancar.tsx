// Money comes in more smoothly: discount reasons, the "give a discount" replacement, the
// instalment plan of an invoice, and the WhatsApp step after a one-tap package renewal.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CalendarRange, MessageCircle, Percent, Trash2 } from 'lucide-react';
import { hapus, post, put, rupiah, tgl } from '../../api';
import { Bagian, Galat, Isian, Konfirmasi, Status, Tombol, useAksi, useToast } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { IsianRupiah } from '@/components/pola/IsianAngka';
import { IsianTanggal } from '@/components/pola/Tanggal';
import { Button } from '@/components/ui/button';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';

export const JENIS_DISKON = ['saudara', 'promo', 'beasiswa', 'lain'] as const;
export type JenisDiskon = typeof JENIS_DISKON[number];

/** Select for the reason of a discount (sibling, promo, scholarship, other). */
export function PilihJenisDiskon({ nilai, onUbah }: { nilai: JenisDiskon | ''; onUbah: (v: JenisDiskon | '') => void }) {
  const t = useT().uang.lancar;
  return <Isian jenis="pilih" label={t.pilihJenis} value={nilai} onChange={(e: { target: { value: string } }) => onUbah(e.target.value as JenisDiskon | '')}>
    <option value="">{t.tanpaJenis}</option>
    {JENIS_DISKON.map(j => <option key={j} value={j}>{t.jenisDiskon[j]}</option>)}
  </Isian>;
}

/** A discount on an unpaid invoice: the server cancels it and issues a replacement with the discount. */
export function BeriDiskon({ id, jumlah, buka, setBuka }: { id: string; jumlah: number; buka: boolean; setBuka: (b: boolean) => void }) {
  const t = useT().uang.lancar;
  const aksi = useAksi();
  const { tampil } = useToast();
  const navigate = useNavigate();
  const [nilai, setNilai] = useState<number | null>(null);
  const [jenis, setJenis] = useState<JenisDiskon | ''>('');
  const [catatan, setCatatan] = useState('');
  const [coba, setCoba] = useState(false);
  const galat = nilai == null || nilai < 1 || nilai > jumlah ? t.galatDiskon : null;
  const kirim = async () => {
    const h = await aksi.jalankan(() => post<{ id: string; nomor: string }>(`/api/tagihan/${id}/diskon`,
      { diskon: nilai, ...(jenis ? { jenisDiskon: jenis } : {}), ...(catatan.trim() ? { catatanDiskon: catatan.trim() } : {}) }));
    if (!h) return;
    tampil(t.diskonToast(h.nomor));
    setBuka(false);
    navigate(`/uang/tagihan/${h.id}`, { replace: true });
  };
  return <DialogResponsif buka={buka} setBuka={setBuka} judul={t.beriDiskon} ket={t.beriDiskonKet} lebar="sm"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.batal}</Tombol>
      <Konfirmasi pesan={t.konfirmasiDiskon(rupiah(jumlah), rupiah(jumlah - (nilai ?? 0)))} yaLabel={t.yaDiskon} sibuk={aksi.sibuk} onYa={kirim}>
        {minta => <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => { setCoba(true); if (!galat) minta(); }}>{t.beriDiskon}</Tombol>}
      </Konfirmasi>
    </>}>
    <form noValidate className="grid gap-4" onSubmit={e => e.preventDefault()}>
      <IsianRupiah label={t.beriDiskon} nilai={nilai} onUbah={setNilai} maks={jumlah} galat={coba ? galat : null} />
      <PilihJenisDiskon nilai={jenis} onUbah={setJenis} />
      <Isian label={useT().uang.buat.catatanDiskon} value={catatan} maxLength={120} onChange={e => setCatatan(e.target.value)} petunjuk={useT().uang.buat.boleh} />
      <Galat teks={aksi.galat} />
    </form>
  </DialogResponsif>;
}

export interface Cicilan { ke: number; jatuhTempo: string; jumlah: number; sisa: number; status: 'lunas' | 'sebagian' | 'belum_bayar'; terlambatHari: number }

/** Adds n months to an ISO date, keeping the day (clamped to 28 so every month has it). */
const tambahBulan = (s: string, n: number) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + n, Math.min(d, 28)));
  return t.toISOString().slice(0, 10);
};
/** n equal instalments (the remainder goes on the last), monthly from `mulai`. */
const bagiRata = (netto: number, n: number, mulai: string) => Array.from({ length: n }, (_, i) => ({
  jatuhTempo: tambahBulan(mulai, i), jumlah: i < n - 1 ? Math.floor(netto / n) : netto - Math.floor(netto / n) * (n - 1),
}));

/** Instalment plan section on the invoice page: the instalments and their state, plus set/change/end. */
export function BagianCicilan({ id, netto, cicilan, terbuka, jatuhTempo, muat }: {
  id: string; netto: number; cicilan: Cicilan[]; terbuka: boolean; jatuhTempo: string; muat: () => Promise<void>;
}) {
  const t = useT().uang.lancar;
  const [buka, setBuka] = useState(false);
  const aksi = useAksi();
  const { tampil } = useToast();
  if (!terbuka && cicilan.length === 0) return null;
  return <Bagian judul={t.cicilan} ket={t.cicilanKet}
    aksi={terbuka ? <Tombol kecil onClick={() => setBuka(true)}><CalendarRange className="size-4" />{cicilan.length ? t.ubah : t.atur}</Tombol> : undefined}>
    {cicilan.length === 0
      ? <p className="text-sm text-muted-foreground">{t.belumAda}</p>
      : <ol className="divide-y">
        {cicilan.map(c => <li key={c.ke} className="flex items-center justify-between gap-3 py-2.5">
          <div className="grid gap-0.5">
            <span className="text-sm font-medium">{t.ke(c.ke)}</span>
            <span className={cn('text-xs tabular', c.terlambatHari > 0 ? 'font-medium text-destructive' : 'text-muted-foreground')}>{tgl(c.jatuhTempo)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold tabular">{rupiah(c.jumlah)}</span>
            <Status s={c.terlambatHari > 0 ? 'terlambat' : c.status} />
          </div>
        </li>)}
      </ol>}
    {terbuka && cicilan.length > 0 && <Konfirmasi bahaya pesan={t.hapusTanya} yaLabel={t.yaHapus} sibuk={aksi.sibuk}
      onYa={async () => { if (await aksi.jalankan(() => hapus(`/api/tagihan/${id}/cicilan`))) { tampil(t.dihapus); await muat(); } }}>
      {minta => <Button variant="ghost" size="sm" className="justify-self-start text-muted-foreground" onClick={minta}><Trash2 />{t.hapus}</Button>}
    </Konfirmasi>}
    <Galat teks={aksi.galat} />
    {buka && <AturCicilan id={id} netto={netto} awal={cicilan} jatuhTempo={jatuhTempo} buka={buka} setBuka={setBuka} muat={muat} />}
  </Bagian>;
}

function AturCicilan({ id, netto, awal, jatuhTempo, buka, setBuka, muat }: {
  id: string; netto: number; awal: Cicilan[]; jatuhTempo: string; buka: boolean; setBuka: (b: boolean) => void; muat: () => Promise<void>;
}) {
  const t = useT().uang.lancar;
  const aksi = useAksi();
  const { tampil } = useToast();
  const [baris, setBaris] = useState<{ jatuhTempo: string; jumlah: number | null }[]>(() =>
    awal.length ? awal.map(c => ({ jatuhTempo: c.jatuhTempo, jumlah: c.jumlah })) : bagiRata(netto, 3, jatuhTempo));
  const [coba, setCoba] = useState(false);
  const total = baris.reduce((s, b) => s + (b.jumlah ?? 0), 0);
  const urut = baris.every((b, i) => i === 0 || b.jatuhTempo > baris[i - 1]!.jatuhTempo);
  const galat = total !== netto || baris.some(b => !b.jumlah) ? t.galatTotal(rupiah(netto)) : !urut ? t.galatUrut : null;
  const ubahJumlah = (n: number) => setBaris(bagiRata(netto, n, baris[0]?.jatuhTempo ?? jatuhTempo));
  const simpan = async () => {
    setCoba(true);
    if (galat) return;
    if (await aksi.jalankan(() => put(`/api/tagihan/${id}/cicilan`, { angsuran: baris.map(b => ({ jatuhTempo: b.jatuhTempo, jumlah: b.jumlah })) }))) {
      tampil(t.tersimpan); setBuka(false); await muat();
    }
  };
  return <DialogResponsif buka={buka} setBuka={setBuka} judul={awal.length ? t.ubah : t.atur} ket={t.cicilanKet}
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.batal}</Tombol>
      <Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void simpan()}>{t.simpan}</Tombol>
    </>}>
    <form noValidate className="grid gap-4" onSubmit={e => { e.preventDefault(); void simpan(); }}>
      <Isian jenis="pilih" label={t.jumlahCicilan} value={String(baris.length)} onChange={(e: { target: { value: string } }) => ubahJumlah(Number(e.target.value))}>
        {[2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{n}</option>)}
      </Isian>
      {baris.map((b, i) => <div key={i} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
        <IsianTanggal label={t.ke(i + 1)} value={b.jatuhTempo} onChange={v => setBaris(x => x.map((y, j) => j === i ? { ...y, jatuhTempo: v } : y))} />
        <IsianRupiah label={t.ke(i + 1)} nilai={b.jumlah} onUbah={v => setBaris(x => x.map((y, j) => j === i ? { ...y, jumlah: v } : y))} />
      </div>)}
      <p className={cn('text-sm tabular', total === netto ? 'text-muted-foreground' : 'font-medium text-destructive')}>{t.total(rupiah(total), rupiah(netto))}</p>
      {coba && <Galat teks={galat} />}
      <Galat teks={aksi.galat} />
    </form>
  </DialogResponsif>;
}

export type HasilWa = { cara: 'antre' } | { cara: 'manual'; tujuan: string | null; teks: string } | null;

/** After a one-tap renewal: offer the WhatsApp message to send from the staff's own phone (when it isn't queued). */
export function DialogWaPerpanjangan({ hasil, wali, onTutup }: { hasil: HasilWa; wali: string; onTutup: () => void }) {
  const t = useT().uang.lancar;
  const manual = hasil?.cara === 'manual' ? hasil : null;
  return <DialogResponsif buka={!!manual} setBuka={b => { if (!b) onTutup(); }} judul={t.waJudul} ket={manual?.tujuan ? t.waKet(wali) : t.waTanpaNomor} lebar="sm"
    kaki={<>
      <Tombol onClick={onTutup}>{t.waNanti}</Tombol>
      {manual?.tujuan && <Button asChild><a href={`https://wa.me/${manual.tujuan}?text=${encodeURIComponent(manual.teks)}`} target="_blank" rel="noopener noreferrer" onClick={onTutup}>
        <MessageCircle />{t.waBuka}</a></Button>}
    </>}>
    {manual && <p className="whitespace-pre-line rounded-lg bg-muted p-3 text-sm">{manual.teks}</p>}
  </DialogResponsif>;
}

export { Percent as IkonDiskon };

/** Receipt lines for the discount and the instalment plan, in the receipt's own language (`tk`, `tglDok`). */
export function RincianKuitansiLancar({ k, tk, tglDok, namaStatus }: {
  k: { jumlahTagihan: number; diskon: number; jenisDiskon: string | null; catatanDiskon: string | null; cicilan?: Cicilan[] };
  tk: { hargaAwal: string; diskon: (jenis: string | null, catatan: string | null) => string; jenisDiskon: Record<string, string>; cicilan: string; cicilanKe: (n: number, tgl: string) => string };
  tglDok: (s: string) => string; namaStatus: (s: string) => string;
}) {
  const cicilan = k.cicilan ?? [];
  if (k.diskon <= 0 && cicilan.length === 0) return null;
  return <div className="grid gap-3 border-t pt-4 text-sm">
    {k.diskon > 0 && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5">
      <dt className="text-muted-foreground">{tk.hargaAwal}</dt><dd className="text-right tabular">{rupiah(k.jumlahTagihan)}</dd>
      <dt className="text-muted-foreground">{tk.diskon(k.jenisDiskon ? tk.jenisDiskon[k.jenisDiskon] ?? null : null, k.catatanDiskon)}</dt>
      <dd className="text-right tabular">-{rupiah(k.diskon)}</dd>
    </dl>}
    {cicilan.length > 0 && <div className="grid gap-1.5">
      <span className="font-medium">{tk.cicilan}</span>
      <ul className="grid gap-1">{cicilan.map(c => <li key={c.ke} className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground tabular">{tk.cicilanKe(c.ke, tglDok(c.jatuhTempo))}</span>
        <span className="text-right tabular">{rupiah(c.jumlah)}, {namaStatus(c.status)}</span>
      </li>)}</ul>
    </div>}
  </div>;
}

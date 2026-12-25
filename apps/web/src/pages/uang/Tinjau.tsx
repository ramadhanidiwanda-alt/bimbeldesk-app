// Money, "Needs review": online payments that do not fit their invoice. Each item says what happened,
// what to do, and what Midtrans reported; the institution decides and closes it (decision 0009).
import { useState } from 'react';
import { Link } from 'react-router';
import { CircleCheck } from 'lucide-react';
import { post, rupiah, tgl, tglJam } from '../../api';
import { Data, Galat, Isian, Konfirmasi, Kosong, Tombol, useAksi, useToast, type HasilData } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { namaKanal } from '@/kanal';

export interface ItemTinjau {
  id: string; alasan: string; jumlah: number; dibuatPada: string; ditanganiPada: string | null; ditanganiOleh: string | null; catatan: string | null;
  kode: string; kanal: string | null; pembayaranId: string | null; nomorKuitansi: string | null; tagihanId: string; nomorTagihan: string; deskripsi: string;
  muridNama: string; waliNama: string; riwayat: { pada: string; sumber: string; status: string | null; fraud: string | null; jumlah: string | number | null }[]; bisaDicatat: boolean;
}

export function Tinjau({ hasil }: { hasil: HasilData<ItemTinjau[]> }) {
  const x = useT().bayarOnline.tinjau;
  const [tutup, setTutup] = useState<ItemTinjau | null>(null);
  return <Data hasil={hasil} kosong={d => d.length === 0} kosongTampil={<Kosong ikon={CircleCheck} judul={x.kosong} ket={x.kosongKet} />}>
    {d => {
      const buka = d.filter(i => !i.ditanganiPada), sudah = d.filter(i => i.ditanganiPada);
      return <div className="grid gap-5">
        {buka.length === 0 ? <Kosong ikon={CircleCheck} judul={x.kosong} ket={x.kosongKet} /> : <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">{x.intro}</p>
          <ul className="grid gap-3">{buka.map(i => <Item key={i.id} i={i} muat={hasil.muat} onTutup={() => setTutup(i)} />)}</ul>
        </div>}
        {sudah.length > 0 && <section aria-labelledby="judul-tinjau-sudah" className="grid gap-2">
          <h2 id="judul-tinjau-sudah" className="text-sm font-semibold text-muted-foreground">{x.sudah}</h2>
          <ul className="divide-y rounded-xl border bg-card">{sudah.map(i => <li key={i.id} className="grid gap-0.5 px-4 py-3 text-sm">
            <span className="flex justify-between gap-3"><span className="font-medium">{x.alasan[i.alasan]?.judul ?? i.alasan}</span><span className="tabular">{rupiah(i.jumlah)}</span></span>
            <span className="text-muted-foreground"><Link to={`/uang/tagihan/${i.tagihanId}`} className="tabular underline underline-offset-2">{i.nomorTagihan}</Link>, {i.waliNama}. {i.ditanganiOleh ? x.oleh(i.ditanganiOleh, tgl(i.ditanganiPada)) : x.sendiri(tgl(i.ditanganiPada))}</span>
            {i.catatan && <span className="text-muted-foreground">{i.catatan}</span>}
          </li>)}</ul>
        </section>}
        {tutup && <TandaiSelesai i={tutup} onBatal={() => setTutup(null)} onSelesai={() => { setTutup(null); void hasil.muat(); }} />}
      </div>;
    }}
  </Data>;
}

function Item({ i, muat, onTutup }: { i: ItemTinjau; muat: () => Promise<void>; onTutup: () => void }) {
  const x = useT().bayarOnline.tinjau;
  const { tampil } = useToast();
  const catat = useAksi();
  const a = x.alasan[i.alasan];
  return <li className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 className="text-base font-semibold">{a?.judul ?? i.alasan}</h2>
      <span className="text-lg font-semibold tabular">{rupiah(i.jumlah)}</span>
    </div>
    <p className="text-sm text-muted-foreground">
      <Link to={`/uang/tagihan/${i.tagihanId}`} className="font-medium text-primary underline underline-offset-2 tabular">{i.nomorTagihan}</Link>, {i.deskripsi}. {i.waliNama}, {i.muridNama}.{i.kanal ? ` ${namaKanal(i.kanal)}.` : ''}
    </p>
    {a && <div className="grid max-w-prose gap-1.5 text-sm"><p>{a.ket}</p><p><span className="font-medium">{x.langkah}:</span> {a.langkah}</p></div>}
    <p className="text-sm text-muted-foreground">{x.order}: <span className="font-mono text-xs [overflow-wrap:anywhere]">{i.kode}</span></p>
    {i.riwayat.length > 0 && <details className="text-sm">
      <summary className="w-fit cursor-pointer rounded-sm py-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">{x.riwayat}</summary>
      <ul className="mt-1 grid gap-1 text-muted-foreground">{i.riwayat.map((r, n) => <li key={n} className="[overflow-wrap:anywhere]">
        <span className="tabular">{tglJam(r.pada)}</span>, {r.sumber === 'notifikasi' ? x.notifikasi : x.status}: <span className="font-mono text-xs">{[r.status, r.fraud, r.jumlah].filter(v => v !== null && v !== undefined && v !== '').join(', ')}</span></li>)}</ul>
    </details>}
    <Galat teks={catat.galat} />
    <div className="flex flex-wrap gap-2">
      {i.bisaDicatat && <Konfirmasi pesan={x.catatTanya(rupiah(i.jumlah), i.nomorTagihan)} yaLabel={x.catat} sibuk={catat.sibuk}
        onYa={async () => { if (await catat.jalankan(async () => { await post(`/api/pembayaran-tinjau/${i.id}/catat`); return true; })) tampil(x.dicatat); await muat(); }}>
        {minta => <Tombol varian="utama" sibuk={catat.sibuk} onClick={minta}>{x.catat}</Tombol>}
      </Konfirmasi>}
      {i.pembayaranId && <Tombol ke={`/uang/kuitansi/${i.pembayaranId}`}>{x.kuitansi}</Tombol>}
      <Tombol onClick={onTutup}>{x.selesai}</Tombol>
    </div>
  </li>;
}

function TandaiSelesai({ i, onBatal, onSelesai }: { i: ItemTinjau; onBatal: () => void; onSelesai: () => void }) {
  const x = useT().bayarOnline.tinjau;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [catatan, setCatatan] = useState('');
  return <DialogResponsif buka setBuka={b => { if (!b) onBatal(); }} judul={x.selesai} ket={x.selesaiKet} lebar="sm" kaki={<>
    <Tombol onClick={onBatal}>{x.batal}</Tombol>
    <Tombol varian="utama" sibuk={aksi.sibuk} onClick={async () => {
      if (await aksi.jalankan(async () => { await post(`/api/pembayaran-tinjau/${i.id}/selesai`, catatan.trim() ? { catatan: catatan.trim() } : {}); return true; })) { tampil(x.ditandai); onSelesai(); }
    }}>{x.simpan}</Tombol></>}>
    <Isian jenis="teks-panjang" label={x.catatan} value={catatan} maxLength={500} onChange={e => setCatatan(e.target.value)} />
    <Galat teks={aksi.galat} />
  </DialogResponsif>;
}

// Settings sections for the owner in control: national holidays and "export all data".
import { useState } from 'react';
import { CalendarOff, Download, Gem, ShieldCheck } from 'lucide-react';
import { ApiError, patch, pesanGalat, tgl } from '../../api';
import { Alur, Data, Galat, Kosong, Tombol, useData, useSaya, useToast } from '../../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { useT } from '@/i18n';

type Aturan = 'tandai' | 'lewati';
interface Libur { tanggal: string; nama: string; jenis: 'nasional' | 'cuti_bersama' }

export function BagianLibur({ owner }: { owner: boolean }) {
  const x = useT().kendali.libur;
  const { saya, muat } = useSaya();
  const { tampil } = useToast();
  const daftar = useData<{ aturan: Aturan; hariIni: string; libur: Libur[] }>('/api/libur-nasional');
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const aturan: Aturan = saya.liburNasional ?? daftar.data?.aturan ?? 'tandai';
  const ubah = async (v: Aturan) => {
    if (v === aturan || sibuk) return;
    setSibuk(true); setGalat(null);
    try { await patch('/api/lembaga', { liburNasional: v }); await muat(); tampil(x.tersimpan); }
    catch (e) { setGalat(pesanGalat(e)); }
    finally { setSibuk(false); }
  };
  return <div className="grid gap-4">
    <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5">
      <div className="grid gap-1"><h3 className="text-sm font-semibold">{x.aturanJudul}</h3><p className="text-sm text-muted-foreground">{x.aturanKet}</p></div>
      {owner ? <Alur label={x.aturanJudul} value={aturan} onChange={v => void ubah(v)} pilihan={[{ nilai: 'tandai', label: x.tandai }, { nilai: 'lewati', label: x.lewati }]} />
        : <p className="text-sm font-medium">{aturan === 'tandai' ? x.tandai : x.lewati}</p>}
      <p className="text-sm text-muted-foreground">{aturan === 'tandai' ? x.tandaiKet : x.lewatiKet}</p>
      {!owner && <p className="text-xs text-muted-foreground">{x.hanyaPemilik}</p>}
      <Galat teks={galat} />
    </div>
    <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs md:p-5">
      <h3 className="text-sm font-semibold">{x.daftarJudul}</h3>
      <Data hasil={daftar}>{d => {
        const nanti = d.libur.filter(l => l.tanggal >= d.hariIni).slice(0, 12);
        return nanti.length === 0 ? <Kosong ikon={CalendarOff} judul={x.kosong} /> : <ul className="grid divide-y">
          {nanti.map(l => <li key={l.tanggal} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="w-28 shrink-0 tabular text-muted-foreground">{tgl(l.tanggal)}</span>
            <span className="min-w-0 flex-1 font-medium">{l.nama}</span>
            <Badge variant={l.jenis === 'nasional' ? 'destructive' : 'secondary'} className="font-normal">{l.jenis === 'nasional' ? x.nasional : x.cutiBersama}</Badge>
          </li>)}
        </ul>;
      }}</Data>
      <p className="text-xs text-muted-foreground">{x.sumber}</p>
    </div>
  </div>;
}

/** Downloads the workbook: a POST (audited on the server), then a blob link. */
async function unduhEkspor(): Promise<void> {
  const res = await fetch('/api/ekspor', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) {
    let data: { error?: string; detail?: unknown } | null = null;
    try { data = await res.json(); } catch { /* empty body */ }
    throw new ApiError(res.status, data?.error ?? 'GAGAL_DIPROSES', data?.detail);
  }
  const nama = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'bimbeldesk.xlsx';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = nama;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function BagianData() {
  const x = useT().kendali.ekspor;
  const { saya } = useSaya();
  const { tampil } = useToast();
  const boleh = useData<{ boleh: boolean }>(saya.peran === 'owner' ? '/api/ekspor' : null);
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  if (saya.peran !== 'owner') return <Kosong ikon={ShieldCheck} judul={x.hanyaPemilik} />;
  const unduh = async () => {
    setSibuk(true); setGalat(null);
    try { await unduhEkspor(); tampil(x.berhasil); }
    catch (e) { setGalat(pesanGalat(e)); }
    finally { setSibuk(false); }
  };
  return <div className="grid gap-4 rounded-xl border bg-card p-4 shadow-xs md:p-5">
    <div className="grid gap-1"><h3 className="text-sm font-semibold">{x.judul}</h3><p className="text-sm text-muted-foreground">{x.ket}</p></div>
    <Data hasil={boleh}>{d => d.boleh
      ? <div className="grid gap-3">
          <Alert><ShieldCheck /><AlertDescription>{x.pdp} {x.dicatat}</AlertDescription></Alert>
          <div><Tombol varian="utama" sibuk={sibuk} onClick={() => void unduh()}><Download />{x.tombol}</Tombol></div>
        </div>
      : <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/60 p-3">
          <p className="flex items-center gap-2 text-sm"><Gem aria-hidden className="size-4 text-primary" />{x.pro}</p>
          <Tombol kecil ke="/harga">{x.lihatPro}</Tombol>
        </div>}</Data>
    <Galat teks={galat} />
  </div>;
}

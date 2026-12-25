/* The roster: paste a whole class, or take over students that are already in BimbelDesk. */
import { useState } from 'react';
import { ArrowDown, ArrowDownAZ, ArrowUp, ClipboardPaste, Link2, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { PilihBanyak, PilihSatu } from '@/components/pola/Pilih';
import { useT } from '@/i18n';
import { hapus, patch, post, put } from '../../api';
import { Galat, Isian, Konfirmasi, Kosong, Tombol, useAksi, useData, useSaya, useToast } from '../../ui';
import type { Kelas, Siswa } from './bersama';
import { bacaDaftarNama, kunciNama, type BarisNama } from './hitung';

interface MuridCari { id: string; nama: string; jenjang: string | null; waliNama: string; aktif: boolean }
const sedikit = (n: string[]) => (n.length > 6 ? `${n.slice(0, 6).join(', ')} (+${n.length - 6})` : n.join(', '));

export default function TabSiswa({ k, muat }: { k: Kelas; muat: () => Promise<void> }) {
  const x = useT().nilai.siswa;
  const { pengelola } = useSaya();
  const { tampil } = useToast();
  const urut = useAksi();
  const [dialog, setDialog] = useState<'tempel' | 'murid' | Siswa | null>(null);
  const tutup = () => setDialog(null);
  const selesai = () => { tutup(); void muat(); };
  const simpanUrutan = async (siswa: Siswa[]) => { if (await urut.jalankan(async () => { await put(`/api/kelas-nilai/${k.id}/urutan`, { siswaIds: siswa.map(s => s.id) }); return true; })) tampil(x.diurutkan); await muat(); };
  const geser = (i: number, d: 1 | -1) => { const s = [...k.siswa]; [s[i], s[i + d]] = [s[i + d]!, s[i]!]; void simpanUrutan(s); };
  const ubah = pengelola && k.aktif;
  const tombol = ubah && <>
    <Tombol varian="utama" onClick={() => setDialog('tempel')}><ClipboardPaste className="size-4" />{x.tempel}</Tombol>
    <Tombol onClick={() => setDialog('murid')}><UserPlus className="size-4" />{x.dariMurid}</Tombol>
  </>;
  return <div className="grid gap-4">
    {!k.siswa.length ? <Kosong ikon={Users} judul={x.kosong} ket={ubah ? x.kosongKet : undefined} aksi={tombol} /> : <>
      <div className="flex flex-wrap gap-2">{tombol}{ubah && k.siswa.length > 1 && <Tombol varian="hantu" sibuk={urut.sibuk} onClick={() => void simpanUrutan([...k.siswa].sort((a, b) => a.nama.localeCompare(b.nama, 'id')))}><ArrowDownAZ className="size-4" />{x.abjad}</Tombol>}</div>
      <Galat teks={urut.galat} />
      <ol className="divide-y rounded-xl border bg-card shadow-xs">{k.siswa.map((s, i) => <li key={s.id} className="flex items-center gap-3 px-3 py-1.5 md:px-4">
        <span aria-hidden className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular">{i + 1}</span>
        <div className="grid min-w-0 flex-1 py-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)] sm:items-center sm:gap-3">
          <span className="truncate font-medium">{s.nama}</span>
          <span className="truncate text-sm text-muted-foreground tabular">{[s.nis, s.nisn].filter(Boolean).join(' / ')}</span>
          {s.muridNama && <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"><Link2 aria-hidden className="size-3.5 shrink-0" /><span className="truncate">{x.tertaut} {s.muridNama}</span></span>}
        </div>
        {ubah && <div className="flex shrink-0">
          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" disabled={i === 0 || urut.sibuk} aria-label={x.naik(s.nama)} onClick={() => geser(i, -1)}><ArrowUp /></Button>
          <Button variant="ghost" size="icon" className="hidden sm:inline-flex" disabled={i === k.siswa.length - 1 || urut.sibuk} aria-label={x.turun(s.nama)} onClick={() => geser(i, 1)}><ArrowDown /></Button>
          <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={x.ubah(s.nama)} onClick={() => setDialog(s)}><Pencil /></Button>
        </div>}
      </li>)}</ol>
    </>}
    {dialog === 'tempel' && <TempelNama k={k} tutup={tutup} selesai={selesai} />}
    {dialog === 'murid' && <DariMurid k={k} tutup={tutup} selesai={selesai} />}
    {dialog && typeof dialog === 'object' && <UbahSiswa k={k} s={dialog} tutup={tutup} selesai={selesai} />}
  </div>;
}

interface P { k: Kelas; tutup: () => void; selesai: () => void }

function TempelNama({ k, tutup, selesai }: P) {
  const t = useT();
  const x = t.nilai.siswa;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [teks, setTeks] = useState('');
  const [jawaban, setJawaban] = useState<boolean[]>([]);
  const daftar = bacaDaftarNama(teks, jawaban);
  const ada = new Set(k.siswa.map(s => kunciNama(s.nama)));
  const baru: BarisNama[] = [], ganda: string[] = [];
  for (const b of daftar.nama) { const n = kunciNama(b.nama); if (ada.has(n)) ganda.push(b.nama); else { ada.add(n); baru.push(b); } }
  const kirim = async () => { if (await aksi.jalankan(async () => { await post(`/api/kelas-nilai/${k.id}/siswa`, { siswa: baru }); return true; })) { tampil(x.ditambah(baru.length)); selesai(); } };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.tempelJudul} ket={x.tempelKet} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!baru.length || daftar.tanya !== null} onClick={() => void kirim()}>{x.tambah(baru.length)}</Tombol></>}>
    <Isian jenis="teks-panjang" label={x.tempelLabel} placeholder={x.tempelContoh} rows={10} autoFocus value={teks} onChange={e => { setTeks(e.target.value); setJawaban([]); }} className="max-h-72" />
    {daftar.tanya !== null && <div role="alert" className="grid justify-items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm">
      <p><span className="font-medium">{t.nilai.tanyaJudul.judul}</span> {x.judulKet(daftar.tanya)}</p>
      <div className="flex flex-wrap gap-2"><Tombol kecil onClick={() => setJawaban([...jawaban, true])}>{t.nilai.tanyaJudul.ya}</Tombol><Tombol kecil onClick={() => setJawaban([...jawaban, false])}>{x.judulBukan}</Tombol></div>
    </div>}
    <div role="status" className="grid gap-1 text-sm">
      {teks.trim() && daftar.tanya === null && <p className="font-medium">{x.terbaca(baru.length)}</p>}
      {daftar.judul.length > 0 && <p>{t.nilai.kisi.ditempelJudul(daftar.judul.join(', '))}</p>}
      {ganda.length > 0 && <p className="text-warning">{x.ganda(sedikit(ganda))}</p>}
    </div>
    <Galat teks={aksi.galat} />
  </DialogResponsif>;
}

function DariMurid({ k, tutup, selesai }: P) {
  const t = useT();
  const x = t.nilai.siswa;
  const { tampil } = useToast();
  const aksi = useAksi();
  const murid = useData<MuridCari[]>('/api/murid');
  const [pilih, setPilih] = useState<string[]>([]);
  const dipakai = new Set(k.siswa.map(s => s.muridId));
  const opsi = (murid.data ?? []).filter(m => m.aktif && !dipakai.has(m.id)).map(m => ({ nilai: m.id, label: m.nama, ket: [m.jenjang, m.waliNama].filter(Boolean).join(', '), avatar: m.nama }));
  const kirim = async () => {
    const siswa = pilih.map(id => ({ nama: opsi.find(o => o.nilai === id)!.label, muridId: id }));
    if (await aksi.jalankan(async () => { await post(`/api/kelas-nilai/${k.id}/siswa`, { siswa }); return true; })) { tampil(x.ditambah(siswa.length)); selesai(); }
  };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.dariMurid} ket={x.dariMuridKet} kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!pilih.length} onClick={() => void kirim()}>{x.tambah(pilih.length)}</Tombol></>}>
    <PilihBanyak label={x.dariMuridLabel} opsi={opsi} value={pilih} onChange={setPilih} />
    <Galat teks={murid.galat ?? aksi.galat} />
  </DialogResponsif>;
}

function UbahSiswa({ k, s, tutup, selesai }: P & { s: Siswa }) {
  const t = useT();
  const x = t.nilai.siswa;
  const { tampil } = useToast();
  const aksi = useAksi();
  const murid = useData<MuridCari[]>('/api/murid');
  const [f, setF] = useState({ nama: s.nama, nis: s.nis ?? '', nisn: s.nisn ?? '', muridId: s.muridId ?? '' });
  const dipakai = new Set(k.siswa.filter(q => q.id !== s.id).map(q => q.muridId));
  const opsi = (murid.data ?? []).filter(m => (m.aktif || m.id === s.muridId) && !dipakai.has(m.id)).map(m => ({ nilai: m.id, label: m.nama, ket: [m.jenjang, m.waliNama].filter(Boolean).join(', '), avatar: m.nama }));
  const kirim = async () => {
    if (!f.nama.trim()) return;
    const badan = { nama: f.nama.trim(), nis: f.nis.trim() || null, nisn: f.nisn.trim() || null, ...f.muridId !== (s.muridId ?? '') ? { muridId: f.muridId || null } : {} };
    if (await aksi.jalankan(async () => { await patch(`/api/siswa-nilai/${s.id}`, badan); return true; })) { tampil(x.tersimpan); selesai(); }
  };
  const buang = async () => { if (await aksi.jalankan(async () => { await hapus(`/api/siswa-nilai/${s.id}`); return true; })) { tampil(x.dihapus); selesai(); } };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.ubahJudul} kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{t.umum.simpan}</Tombol></>}>
    <Isian label={x.nama} maxLength={120} value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} galat={!f.nama.trim() ? x.namaKosong : null} />
    <div className="grid grid-cols-2 gap-4">
      <Isian label={x.nis} inputMode="numeric" maxLength={30} value={f.nis} onChange={e => setF({ ...f, nis: e.target.value })} />
      <Isian label={x.nisn} inputMode="numeric" maxLength={30} value={f.nisn} onChange={e => setF({ ...f, nisn: e.target.value })} />
    </div>
    <div className="grid justify-items-start gap-2">
      <PilihSatu label={x.tautan} petunjuk={x.tautanKet} placeholder={x.tautanKosong} opsi={opsi} value={f.muridId} onChange={v => setF({ ...f, muridId: v })} />
      {f.muridId && <Tombol kecil varian="hantu" onClick={() => setF({ ...f, muridId: '' })}>{x.lepas}</Tombol>}
      {s.muridId && f.muridId !== s.muridId && <p role="status" className="text-sm text-warning">{x.tautanBerubah}</p>}
    </div>
    <Galat teks={murid.galat ?? aksi.galat} />
    <div className="border-t pt-4"><Konfirmasi bahaya pesan={x.hapusPesan(s.nama)} yaLabel={x.hapus} onYa={buang}>{minta => <Tombol varian="hantu" className="text-destructive" onClick={minta}><Trash2 className="size-4" />{x.hapus}</Tombol>}</Konfirmasi></div>
  </DialogResponsif>;
}

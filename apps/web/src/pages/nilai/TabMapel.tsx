/* Subjects of a class with their passing grade, components, weights and assessments. */
import { useState } from 'react';
import { BookOpen, Pencil, Plus, Scale, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { hapus, patch, post, put } from '../../api';
import { Bagian, Galat, Isian, Konfirmasi, Kosong, NADA, Tombol, useAksi, useToast, useSaya } from '../../ui';
import { angka, angkaWajib, type Kelas, type Mapel } from './bersama';
import { DialogPenilaian, type SasaranPenilaian } from './DialogPenilaian';
import { totalBobot } from './hitung';
import { PilihanKartu } from './PilihanKartu';

export default function TabMapel({ k, muat, isiNilai }: { k: Kelas; muat: () => Promise<void>; isiNilai: (mapelId: string) => void }) {
  const t = useT();
  const x = t.nilai.mapel;
  const [dialog, setDialog] = useState<'tambah' | { ubah: Mapel } | { bobot: Mapel } | { penilaian: SasaranPenilaian } | null>(null);
  const tutup = () => setDialog(null);
  const selesai = () => { tutup(); void muat(); };
  const { pengelola } = useSaya();
  const ubah = pengelola && k.aktif;
  const tombol = ubah && <Tombol varian="utama" onClick={() => setDialog('tambah')}><Plus className="size-4" />{x.tambah}</Tombol>;
  return <div className="grid gap-4">
    {!k.mapel.length ? <Kosong ikon={BookOpen} judul={x.kosong} ket={ubah ? x.kosongKet : undefined} aksi={tombol} /> : <>
      <div>{tombol}</div>
      <div className="grid items-start gap-4 lg:grid-cols-2">{k.mapel.map(m => {
        const total = totalBobot(m.komponen);
        return <Bagian key={m.id} judul={m.nama} ket={x.kkmSingkat(angka(m.kkm))} aksi={ubah && <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={`${x.ubah}: ${m.nama}`} onClick={() => setDialog({ ubah: m })}><Pencil /></Button>}>
          <ul className="grid gap-3">{m.komponen.map(c => <li key={c.id} className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm"><span className={cn('font-medium', !c.dihitung && 'text-muted-foreground')}>{c.nama}</span><span className="shrink-0 text-muted-foreground tabular">{c.dihitung ? x.bobot(angka(c.bobot)) : x.tidakDihitung}</span></div>
            <div className="flex flex-wrap gap-1.5">
              {c.penilaian.map(p => <button key={p.id} type="button" disabled={!ubah} onClick={() => setDialog({ penilaian: { penilaian: p } })} aria-label={t.nilai.penilaian.ubah(p.nama)} className="inline-flex min-h-9 max-w-full items-center rounded-full border px-3 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"><span className="truncate">{p.nama}{p.maks !== 100 ? `, ${t.nilai.penilaian.maksDari(angka(p.maks))}` : ''}</span></button>)}
              {ubah && <button type="button" onClick={() => setDialog({ penilaian: { komponen: c } })} aria-label={t.nilai.penilaian.tambah(c.nama)} className="grid size-9 place-items-center rounded-full border border-dashed text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-md:size-11"><Plus className="size-4" /></button>}
            </div>
          </li>)}</ul>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
            <Badge variant="outline" className={NADA[total === 100 ? 'ok' : 'bad']}>{total === 100 ? x.bobotPas : x.bobotSalah(angka(total))}</Badge>
            <span className="ml-auto flex flex-wrap gap-2">
              {ubah && <Tombol onClick={() => setDialog({ bobot: m })}><Scale className="size-4" />{x.aturBobot}</Tombol>}
              <Tombol onClick={() => isiNilai(m.id)}>{x.isiNilai}</Tombol>
            </span>
          </div>
        </Bagian>;
      })}</div>
    </>}
    {dialog === 'tambah' && <TambahMapel k={k} tutup={tutup} selesai={selesai} />}
    {dialog && typeof dialog === 'object' && 'ubah' in dialog && <UbahMapel m={dialog.ubah} tutup={tutup} selesai={selesai} />}
    {dialog && typeof dialog === 'object' && 'bobot' in dialog && <AturBobot m={dialog.bobot} tutup={tutup} selesai={selesai} />}
    {dialog && typeof dialog === 'object' && 'penilaian' in dialog && <DialogPenilaian sasaran={dialog.penilaian} tutup={tutup} selesai={selesai} />}
  </div>;
}

const SALIN = 'salin';
function TambahMapel({ k, tutup, selesai }: { k: Kelas; tutup: () => void; selesai: () => void }) {
  const t = useT();
  const x = t.nilai.mapel;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [teks, setTeks] = useState('');
  const [kkm, setKkm] = useState(angka(k.mapel[0]?.kkm ?? 75));
  const [skema, setSkema] = useState(k.mapel.length ? SALIN : 'tradisional');
  const [salin, setSalin] = useState(k.mapel[0]?.id ?? '');
  const nama = [...new Set(teks.split(/[\n,;\t]/).map(s => s.trim().slice(0, 80)).filter(Boolean))];
  const n = angkaWajib(kkm, 0, 100);
  const kirim = async () => {
    if (n === undefined || !nama.length) return;
    if (await aksi.jalankan(async () => { await post(`/api/kelas-nilai/${k.id}/mapel`, { nama, kkm: n, ...skema === SALIN ? { salinMapelId: salin } : { skema } }); return true; })) { tampil(x.ditambah); selesai(); }
  };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.tambahJudul} ket={x.tambahKet} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!nama.length || n === undefined} onClick={() => void kirim()}>{x.simpan(nama.length)}</Tombol></>}>
    <Isian jenis="teks-panjang" label={x.nama} placeholder={x.namaContoh} rows={4} autoFocus value={teks} onChange={e => setTeks(e.target.value)} />
    <Isian label={x.kkm} inputMode="decimal" value={kkm} onChange={e => setKkm(e.target.value)} galat={n === undefined ? x.kkmGalat : null} />
    <PilihanKartu label={x.skema} value={skema} onChange={setSkema} pilihan={[...k.mapel.length ? [{ nilai: SALIN, judul: x.salin, ket: '' }] : [], ...['tradisional', 'sumatif', 'ujian'].map(s => ({ nilai: s, ...x.skemaPilihan[s]! }))]} />
    {skema === SALIN && k.mapel.length > 1 && <Isian jenis="pilih" label={x.salinPilih} value={salin} onChange={e => setSalin(e.target.value)}>{k.mapel.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}</Isian>}
    <p className="text-sm text-muted-foreground">{x.bisaDiubah}</p>
    <Galat teks={aksi.galat} />
  </DialogResponsif>;
}

function UbahMapel({ m, tutup, selesai }: { m: Mapel; tutup: () => void; selesai: () => void }) {
  const t = useT();
  const x = t.nilai.mapel;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [nama, setNama] = useState(m.nama);
  const [kkm, setKkm] = useState(angka(m.kkm));
  const n = angkaWajib(kkm, 0, 100);
  const kirim = async () => { if (nama.trim() && n !== undefined && await aksi.jalankan(async () => { await patch(`/api/mapel-nilai/${m.id}`, { nama: nama.trim(), kkm: n }); return true; })) { tampil(x.tersimpan); selesai(); } };
  const buang = async () => { if (await aksi.jalankan(async () => { await hapus(`/api/mapel-nilai/${m.id}`); return true; })) { tampil(x.dihapus); selesai(); } };
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.ubah} kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} onClick={() => void kirim()}>{t.umum.simpan}</Tombol></>}>
    <Isian label={x.ubahNama} maxLength={80} value={nama} onChange={e => setNama(e.target.value)} galat={!nama.trim() ? x.namaKosong : null} />
    <Isian label={x.kkm} inputMode="decimal" value={kkm} onChange={e => setKkm(e.target.value)} galat={n === undefined ? x.kkmGalat : null} />
    <Galat teks={aksi.galat} />
    <div className="border-t pt-4"><Konfirmasi bahaya pesan={x.hapusPesan(m.nama)} yaLabel={x.hapus} onYa={buang}>{minta => <Tombol varian="hantu" className="text-destructive" onClick={minta}><Trash2 className="size-4" />{x.hapus}</Tombol>}</Konfirmasi></div>
  </DialogResponsif>;
}

interface BarisBobot { kunci: string; id?: string; nama: string; bobot: string; dihitung: boolean }
function AturBobot({ m, tutup, selesai }: { m: Mapel; tutup: () => void; selesai: () => void }) {
  const t = useT();
  const x = t.nilai.komponen;
  const { tampil } = useToast();
  const aksi = useAksi();
  const [baris, setBaris] = useState<BarisBobot[]>(m.komponen.map(c => ({ kunci: c.id, id: c.id, nama: c.nama, bobot: angka(c.bobot), dihitung: c.dihitung })));
  const ubah = (kunci: string, u: Partial<BarisBobot>) => setBaris(b => b.map(q => (q.kunci === kunci ? { ...q, ...u } : q)));
  const terbaca = baris.map(b => ({ ...b.id ? { id: b.id } : {}, nama: b.nama.trim(), bobot: b.dihitung ? angkaWajib(b.bobot, 0, 100) : angkaWajib(b.bobot, 0, 100) ?? 0, dihitung: b.dihitung }));
  const sah = baris.length > 0 && terbaca.every(b => b.nama && b.bobot !== undefined);
  const total = totalBobot(terbaca.map(b => ({ bobot: b.bobot ?? 0, dihitung: b.dihitung })));
  const kirim = async (hapusBerisi = false) => {
    if (!sah) return;
    if (await aksi.jalankan(async () => { await put(`/api/mapel-nilai/${m.id}/komponen`, { komponen: terbaca, hapusBerisi }); return true; })) { tampil(x.tersimpan); selesai(); }
  };
  const berisi = aksi.kode === 'KOMPONEN_ADA_NILAI' ? (Array.isArray(aksi.detail?.komponen) ? aksi.detail.komponen.join(', ') : '') : null;
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} judul={x.judul(m.nama)} ket={x.ket} lebar="lg"
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" sibuk={aksi.sibuk} disabled={!sah} onClick={() => void kirim()}>{x.simpan}</Tombol></>}>
    <ul className="grid gap-3">{baris.map(b => <li key={b.kunci} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2 rounded-lg border p-3">
      <Input aria-label={x.nama} placeholder={x.nama} maxLength={60} value={b.nama} onChange={e => ubah(b.kunci, { nama: e.target.value })} aria-invalid={!b.nama.trim() || undefined} />
      <Input aria-label={`${x.bobot}: ${b.nama}`} inputMode="decimal" value={b.dihitung ? b.bobot : ''} placeholder={b.dihitung ? '' : '-'} disabled={!b.dihitung} onChange={e => ubah(b.kunci, { bobot: e.target.value })} aria-invalid={(b.dihitung && angkaWajib(b.bobot, 0, 100) === undefined) || undefined} className="text-right tabular" />
      <Button type="button" variant="ghost" size="icon" className="max-md:size-11" disabled={baris.length === 1} aria-label={x.hapus(b.nama)} onClick={() => setBaris(s => s.filter(q => q.kunci !== b.kunci))}><Trash2 /></Button>
      <label className="col-span-3 flex min-h-9 w-fit items-center gap-2 text-sm text-muted-foreground"><Switch checked={b.dihitung} onCheckedChange={v => ubah(b.kunci, { dihitung: v, ...v && angkaWajib(b.bobot, 0, 100) === undefined ? { bobot: '0' } : {} })} aria-label={`${x.dihitung}: ${b.nama}`} />{x.dihitung}</label>
    </li>)}</ul>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Tombol disabled={baris.length >= 12} onClick={() => setBaris(s => [...s, { kunci: crypto.randomUUID?.() ?? String(Math.random()), nama: '', bobot: '0', dihitung: true }])}><Plus className="size-4" />{x.tambah}</Tombol>
      <p role="status" className={cn('text-sm font-medium', total === 100 ? 'text-success' : 'text-destructive')}>{x.total(angka(total))}. {total === 100 ? x.totalPas : total < 100 ? x.totalKurang(angka(Math.round((100 - total) * 100) / 100)) : x.totalLebih(angka(Math.round((total - 100) * 100) / 100))}</p>
    </div>
    {!sah && <p className="text-sm text-destructive">{x.belumSah}</p>}
    {berisi !== null ? <div role="alert" className="grid justify-items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm"><p className="font-semibold">{x.adaNilaiJudul}</p><p>{x.adaNilai(berisi)}</p><Tombol kecil varian="bahaya" sibuk={aksi.sibuk} onClick={() => void kirim(true)}>{x.tetapHapus}</Tombol></div> : <Galat teks={aksi.galat} />}
  </DialogResponsif>;
}

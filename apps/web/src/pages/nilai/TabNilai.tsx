/* The Grades tab: pick a subject, fill in the sheet. Kisi.tsx on wide screens, DaftarHp.tsx on phones. */
import { useEffect, useRef, useState } from 'react';
import { FileUp, History, NotebookPen, TriangleAlert, Users } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useIsMobile } from '@/hooks/use-mobile';
import { useT } from '@/i18n';
import { tglJam } from '../../api';
import { Data, Galat, Isian, Kosong, Memuat, Tombol, useData, useSaya } from '../../ui';
import { angka, semuaPenilaian, useLembar, type Kelas, type LembarHidup } from './bersama';
import { DaftarHp } from './DaftarHp';
import { DialogPenilaian, type SasaranPenilaian } from './DialogPenilaian';
import { DialogHitungan } from './Hitungan';
import { ImporNilai } from './ImporNilai';
import { Kisi } from './Kisi';
import { StatusSimpan } from './StatusSimpan';
import type { SelNilai } from './hitung';

export function TabNilai({ k, segar, mapelId, setMapelId, keTab, muatKelas }: { k: Kelas; /** changes when the class rules changed */ segar: number; mapelId: string; setMapelId: (id: string) => void; keTab: (tab: string) => void; muatKelas: () => Promise<void> }) {
  const x = useT().nilai.kisi, n = useT().nilai;
  const { pengelola } = useSaya();
  if (!k.siswa.length) return <Kosong ikon={Users} judul={x.belumSiswa} ket={x.belumSiswaKet} aksi={pengelola && <Tombol varian="utama" onClick={() => keTab('siswa')}>{n.siswa.tempel}</Tombol>} />;
  if (!k.mapel.length) return <Kosong ikon={NotebookPen} judul={x.belumMapel} ket={x.belumMapelKet} aksi={pengelola && <Tombol varian="utama" onClick={() => keTab('mapel')}>{n.mapel.tambah}</Tombol>} />;
  const m = k.mapel.find(q => q.id === mapelId) ?? k.mapel[0]!;
  return <LembarMapel key={m.id} k={k} segar={segar} mapelId={m.id} setMapelId={setMapelId} muatKelas={muatKelas} />;
}

function LembarMapel({ k, segar, mapelId, setMapelId, muatKelas }: { k: Kelas; segar: number; mapelId: string; setMapelId: (id: string) => void; muatKelas: () => Promise<void> }) {
  const t = useT();
  const x = t.nilai.kisi;
  const hp = useIsMobile();
  const { pengelola } = useSaya();
  const l = useLembar(mapelId, k.id);
  // New thresholds or another remedial rule: the final column has to follow at once.
  const lama = useRef(segar), { muat } = l;
  useEffect(() => { if (lama.current !== segar) { lama.current = segar; void muat(); } }, [segar, muat]);
  const [remedial, setRemedial] = useState(false);
  const [dialog, setDialog] = useState<{ hitungan: string } | { penilaian: SasaranPenilaian } | 'impor' | 'riwayat' | null>(null);
  const [pilih, setPilih] = useState('');
  const terkunci = !k.aktif, struktur = pengelola && k.aktif;
  const tutup = () => setDialog(null);
  const penilaian = l.data ? semuaPenilaian(l.data.mapel) : [];
  const umum = { l, remedial, terkunci, struktur, onHitungan: (id: string) => setDialog({ hitungan: id }), onPenilaian: (p: (typeof penilaian)[number] | any) => setDialog({ penilaian: { penilaian: p } }), onTambah: (komponen: any) => setDialog({ penilaian: { komponen } }) };
  const pertama = l.data?.mapel.komponen[0];

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <div className="w-full sm:w-64"><Isian jenis="pilih" label={x.mapel} value={mapelId} onChange={e => setMapelId(e.target.value)}>{k.mapel.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}</Isian></div>
      <StatusSimpan p={l.p} />
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
        <span className="flex min-h-11 items-center gap-2 pr-2 md:min-h-9"><Switch id="tampil-remedial" checked={remedial} onCheckedChange={setRemedial} /><Label htmlFor="tampil-remedial">{x.tampilRemedial}</Label></span>
        <Tombol varian="hantu" onClick={() => setDialog('riwayat')}><History className="size-4" />{x.riwayat}</Tombol>
        {!terkunci && <Tombol disabled={!penilaian.length} aria-label={x.impor} onClick={() => setDialog('impor')}><FileUp className="size-4" /><span className="max-sm:hidden">{x.impor}</span></Tombol>}
      </div>
    </div>
    <Galat teks={l.galat} onCobaLagi={() => void l.muat()} />
    {l.jumlahSalah > 0 && <p role="status" className="flex items-center gap-2 text-sm font-medium text-destructive"><TriangleAlert aria-hidden className="size-4 shrink-0" />{x.tidakSah(l.jumlahSalah)}</p>}
    {l.data && <Bentrok l={l} />}
    {!l.data ? !l.galat && <Memuat /> : !penilaian.length
      ? <Kosong ikon={NotebookPen} judul={x.belumPenilaian} ket={x.belumPenilaianKet} aksi={pertama && struktur && <Tombol varian="utama" onClick={() => umum.onTambah(pertama)}>{t.nilai.penilaian.tambah(pertama.nama)}</Tombol>} />
      : hp ? <DaftarHp {...umum} pilih={pilih} setPilih={setPilih} /> : <>
        <Kisi {...umum} />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span aria-hidden className="size-3.5 rounded border bg-warning-soft" />{x.ket.kosong}</span>
          <span className="flex items-center gap-1.5"><span aria-hidden className="font-medium text-destructive tabular">60</span>{x.ket.kurang}</span>
          <span className="flex items-center gap-1.5"><span aria-hidden className="rounded border bg-danger-soft px-1 text-destructive line-through">8o</span>{x.ket.salah}</span>
          {!terkunci && <span className="sm:ml-auto">{x.petunjuk}</span>}
        </div>
      </>}
    {l.data && dialog && typeof dialog === 'object' && 'hitungan' in dialog && <DialogHitungan nama={l.data.siswa.find(s => s.id === dialog.hitungan)?.nama ?? ''} kkm={l.data.mapel.kkm} aturan={l.data.kelas.aturanRemedial} hasil={l.hitung(dialog.hitungan)} tutup={tutup} />}
    {dialog && typeof dialog === 'object' && 'penilaian' in dialog && <DialogPenilaian sasaran={dialog.penilaian} tutup={tutup} selesai={id => { tutup(); if (id) setPilih(id); void l.muat(); void muatKelas(); }} />}
    {l.data && dialog === 'impor' && <ImporNilai l={l} semuaMapel={k.mapel.map(m => m.nama)} tutup={tutup} />}
    {dialog === 'riwayat' && <Riwayat mapelId={mapelId} tutup={tutup} />}
  </div>;
}

/** Cells somebody else changed first: theirs is in the sheet, ours waits here until one is chosen. */
function Bentrok({ l }: { l: LembarHidup }) {
  const x = useT().nilai.kisi;
  const daftar = l.p.bentrok();
  if (!daftar.length) return null;
  const siswa = new Map(l.data!.siswa.map(s => [s.id, s.nama])), penilaian = new Map(semuaPenilaian(l.data!.mapel).map(p => [p.id, p.nama]));
  const teks = (s: SelNilai) => (s.nilai === null ? x.nilaiKosong : `${angka(s.nilai)}${s.remedial !== null ? ` / ${angka(s.remedial)}` : ''}`);
  return <section role="alert" className="grid gap-3 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-semibold">{x.bentrokJudul(daftar.length)}</h2><p>{x.bentrokKet}</p></div>
      {daftar.length > 1 && <Tombol kecil onClick={() => daftar.forEach(b => l.p.putuskan(b.kunci, false))}>{x.pakaiSemuaMereka}</Tombol>}
    </div>
    <ul className="grid max-h-56 gap-2 overflow-y-auto">{daftar.map(b => {
      const [p, s] = b.kunci.split(':');
      return <li key={b.kunci} className="flex flex-wrap items-center gap-2"><span className="min-w-40 flex-1">{x.bentrokBaris(penilaian.get(p!) ?? '', siswa.get(s!) ?? '')}</span>
        <Tombol kecil onClick={() => l.p.putuskan(b.kunci, false)}>{x.mereka(teks(b.mereka))}</Tombol><Tombol kecil varian="utama" onClick={() => l.p.putuskan(b.kunci, true)}>{x.milikku(teks(b.milikku))}</Tombol></li>;
    })}</ul>
  </section>;
}

interface Perubahan { id: string; siswa: string; komponen: string; penilaian: string; nilaiLama: number | null; nilaiBaru: number | null; remedialLama: number | null; remedialBaru: number | null; sumber: string; oleh: string | null; pada: string }
function Riwayat({ mapelId, tutup }: { mapelId: string; tutup: () => void }) {
  const t = useT();
  const x = t.nilai.riwayat;
  const hasil = useData<Perubahan[]>(`/api/mapel-nilai/${mapelId}/riwayat`);
  const n = (v: number | null) => (v === null ? x.kosongNilai : angka(v));
  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} lebar="lg" judul={x.judul} ket={x.ket} kaki={<Tombol onClick={tutup}>{t.umum.tutup}</Tombol>}>
    <Data hasil={hasil} kosong={d => !d.length} kosongTampil={<p className="py-6 text-center text-sm text-muted-foreground">{x.kosong}</p>}>
      {d => <ul className="divide-y text-sm">{d.map(r => <li key={r.id} className="grid gap-0.5 py-2">
        <span className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{r.siswa}, {r.penilaian}</span><span className="tabular">{[r.nilaiLama !== r.nilaiBaru && x.dari(n(r.nilaiLama), n(r.nilaiBaru)), r.remedialLama !== r.remedialBaru && x.remedial(n(r.remedialLama), n(r.remedialBaru))].filter(Boolean).join(', ')}</span></span>
        <span className="text-xs text-muted-foreground">{[r.oleh ?? x.tanpaNama, tglJam(r.pada), x.sumber[r.sumber]].filter(Boolean).join(', ')}</span>
      </li>)}</ul>}
    </Data>
  </DialogResponsif>;
}

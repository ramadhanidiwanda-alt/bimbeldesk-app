/* The grade sheet on a phone: one assessment at a time, a large field per student, "next" on the keyboard goes down the list. */
import { useRef, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Isian } from '../../ui';
import { angka, kunciSel, semuaPenilaian, type Komponen, type LembarHidup, type Penilaian } from './bersama';
import type { HasilNilai } from './hitung';
import { NilaiAkhir, useSel } from './Kisi';

export function DaftarHp({ l, pilih, setPilih, remedial, terkunci, struktur, onHitungan, onPenilaian, onTambah }: {
  l: LembarHidup; pilih: string; setPilih: (id: string) => void; remedial: boolean; terkunci: boolean; struktur: boolean; onHitungan: (siswaId: string) => void; onPenilaian: (p: Penilaian) => void; onTambah: (k: Komponen) => void;
}) {
  const t = useT();
  const x = t.nilai.kisi;
  const { mapel, siswa } = l.data!;
  const daftar = semuaPenilaian(mapel);
  const i = Math.max(0, daftar.findIndex(p => p.id === pilih));
  const p = daftar[i]!;
  const wadah = useRef<HTMLOListElement>(null);
  const terisi = siswa.filter(s => l.p.baca(kunciSel(p.id, s.id)).nilai !== null).length;
  const lanjut = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const semua = [...wadah.current!.querySelectorAll<HTMLInputElement>('input[data-utama]')];
    const el = semua[semua.findIndex(s => s === e.currentTarget) + 1];
    if (el) { el.focus(); el.select(); el.scrollIntoView({ block: 'center' }); } else e.currentTarget.blur();
  };
  return <div className="grid gap-3">
    <div className="flex items-end gap-2">
      <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" disabled={i === 0} aria-label={x.sebelumnya} onClick={() => setPilih(daftar[i - 1]!.id)}><ChevronLeft /></Button>
      <div className="min-w-0 flex-1"><Isian jenis="pilih" label={x.penilaian} value={p.id} onChange={e => setPilih(e.target.value)}>
        {daftar.map(d => <option key={d.id} value={d.id}>{`${d.komponen.nama}: ${d.nama}`}</option>)}
      </Isian></div>
      <Button type="button" variant="outline" size="icon" className="size-11 shrink-0" disabled={i === daftar.length - 1} aria-label={x.berikutnya} onClick={() => setPilih(daftar[i + 1]!.id)}><ChevronRight /></Button>
    </div>
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{x.selesai(terisi, siswa.length)}, {x.maks(angka(p.maks))}, {p.komponen.dihitung ? t.nilai.mapel.bobot(angka(p.komponen.bobot)) : x.tidakDihitung}</span>
      {struktur && <span className="flex shrink-0">
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t.nilai.penilaian.ubah(p.nama)} onClick={() => onPenilaian(p)}><Pencil /></Button>
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t.nilai.penilaian.tambah(p.komponen.nama)} onClick={() => onTambah(p.komponen)}><Plus /></Button>
      </span>}
    </div>
    <ol ref={wadah} aria-label={x.label(`${mapel.nama}, ${p.nama}`)} className="divide-y rounded-xl border bg-card shadow-xs">
      {siswa.map((s, n) => <BarisHp key={`${s.id}${p.id}`} no={n + 1} nama={s.nama} siswaId={s.id} p={p} l={l} hasil={l.hitung(s.id)} remedial={remedial} terkunci={terkunci} lanjut={lanjut} onHitungan={onHitungan} />)}
    </ol>
  </div>;
}

const kelasIsian = 'h-11 w-20 shrink-0 rounded-lg border bg-card px-3 text-right text-base tabular outline-none focus:border-primary focus:ring-2 focus:ring-primary/30';

function BarisHp({ no, nama, siswaId, p, l, hasil, remedial, terkunci, lanjut, onHitungan }: {
  no: number; nama: string; siswaId: string; p: Penilaian; l: LembarHidup; hasil: HasilNilai; remedial: boolean; terkunci: boolean; lanjut: (e: KeyboardEvent<HTMLInputElement>) => void; onHitungan: (id: string) => void;
}) {
  const x = useT().nilai.kisi;
  const kkm = l.data!.mapel.kkm;
  const s = useSel(l, siswaId, p.id, 'n'), u = useSel(l, siswaId, p.id, 'r');
  const di = (n: number | null) => n !== null && (n / p.maks) * 100 < kkm;
  const kurang = di(s.nilai) && !s.salah;
  const adaRemedial = u.nilai !== null || u.salah || u.menyunting || (remedial && s.nilai !== null);
  return <li className="grid gap-2 px-3 py-2">
    <div className="flex items-center gap-3">
      <span aria-hidden className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular">{no}</span>
      <div className="grid min-w-0 flex-1 justify-items-start">
        <span className="max-w-full truncate font-medium">{nama}</span>
        <button type="button" onClick={() => onHitungan(siswaId)} aria-label={x.lihatHitung(nama)} className="-ml-1 inline-flex min-h-7 items-center gap-1.5 rounded-md px-1 text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"><span className="text-xs">{x.akhir}</span><NilaiAkhir hasil={hasil} /></button>
      </div>
      <input data-utama type="text" inputMode="decimal" enterKeyHint="next" autoComplete="off" maxLength={12} readOnly={terkunci} value={s.teks} aria-label={x.sel(nama, p.nama)} aria-invalid={s.salah || undefined}
        onFocus={e => { s.fokus(); e.currentTarget.select(); }} onBlur={s.selesai} onChange={e => s.ketik(e.target.value)} onKeyDown={lanjut}
        className={cn(kelasIsian, s.teks === '' && 'border-warning/40 bg-warning-soft', kurang && 'font-medium text-destructive', s.salah && 'border-destructive bg-danger-soft text-destructive')} />
    </div>
    {s.salah && <p className="text-right text-sm text-destructive">{x.tidakSahKet(angka(p.maks))}</p>}
    {adaRemedial && <label className="flex items-center justify-end gap-3 text-sm text-muted-foreground">{x.remedial}
      <input type="text" inputMode="decimal" autoComplete="off" maxLength={12} readOnly={terkunci} value={u.teks} aria-label={x.selRemedial(nama, p.nama)} aria-invalid={u.salah || undefined}
        onFocus={e => { u.fokus(); e.currentTarget.select(); }} onBlur={u.selesai} onChange={e => u.ketik(e.target.value)} className={cn(kelasIsian, u.salah && 'border-destructive bg-danger-soft text-destructive')} />
    </label>}
  </li>;
}

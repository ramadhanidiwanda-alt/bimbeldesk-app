/* Conduct, absences, activities and the homeroom note, per student, saved by itself like the grades. */
import { useState } from 'react';
import { ChevronDown, Plus, Trash2, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Galat, Isian, Kosong, Memuat, NADA, Tombol } from '../../ui';
import { useCatatan, type IsiCatatan, type Kelas, type Siswa } from './bersama';
import type { Predikat } from './hitung';
import { BedaCatatan } from './BedaCatatan';
import { StatusSimpan } from './StatusSimpan';

export default function TabSikap({ k }: { k: Kelas }) {
  const x = useT().nilai.sikap;
  const c = useCatatan(k.id);
  const [buka, setBuka] = useState<string | null>(null);
  if (!k.siswa.length) return <Kosong ikon={Users} judul={x.kosong} />;
  if (!c.data) return c.galat ? <Galat teks={c.galat} onCobaLagi={() => void c.muat()} /> : <Memuat />;
  const bentrok = c.p.bentrok();
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{x.ket}</p><StatusSimpan p={c.p} /></div>
    {bentrok.map(b => <section key={b.kunci} role="alert" className="grid gap-3 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm">
      <p className="font-semibold">{x.bentrok(k.siswa.find(s => s.id === b.kunci)?.nama ?? '')}</p>
      <div className="grid gap-3 sm:grid-cols-2">{([['milikku', b.milikku, b.mereka], ['mereka', b.mereka, b.milikku]] as const).map(([siapa, isi, lain]) => <div key={siapa} className="grid content-between justify-items-start gap-2 rounded-lg border bg-card p-3">
        <div className="grid gap-1"><h3 className="font-medium">{x.versi[siapa]}</h3><BedaCatatan isi={isi} lain={lain} /></div>
        <Tombol kecil varian={siapa === 'milikku' ? 'utama' : undefined} onClick={() => c.p.putuskan(b.kunci, siapa === 'milikku')}>{x.pakai[siapa]}</Tombol>
      </div>)}</div>
    </section>)}
    <ul className="divide-y rounded-xl border bg-card shadow-xs">{k.siswa.map((s, i) => <BarisSikap key={s.id} no={i + 1} s={s} isi={c.p.baca(s.id)} terkunci={!k.aktif} buka={buka === s.id} setBuka={b => setBuka(b ? s.id : null)}
      salah={j => c.p.salah.get(`${s.id}:${j}`)} aturSalah={(j, teks) => { const m = new Map(c.p.salah); if (teks === null) m.delete(`${s.id}:${j}`); else m.set(`${s.id}:${j}`, teks); c.p.aturSalah(m); }}
      ubah={(isi, tunda) => c.p.ubah([[s.id, isi]], { tunda })} />)}</ul>
  </div>;
}

const TANPA = '-';
function BarisSikap({ no, s, isi, terkunci, buka, setBuka, ubah, salah, aturSalah }: { salah: (j: string) => string | undefined; aturSalah: (j: string, teks: string | null) => void; no: number; s: Siswa; isi: IsiCatatan; terkunci: boolean; buka: boolean; setBuka: (b: boolean) => void; ubah: (isi: IsiCatatan, tunda?: number) => void }) {
  const x = useT().nilai.sikap;
  const terisi = !!(isi.sikapDeskripsi || isi.catatan || isi.ekskul.length);
  return <li className="grid gap-3 px-3 py-3 md:px-4">
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto_auto] md:items-center">
      <span className="flex min-w-0 items-baseline gap-3"><span aria-hidden className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular">{no}</span><span className="truncate font-medium">{s.nama}</span></span>
      <ToggleGroup type="single" variant="outline" disabled={terkunci} value={isi.sikapPredikat ?? TANPA} aria-label={x.predikatUntuk(s.nama)} onValueChange={v => ubah({ ...isi, sikapPredikat: !v || v === TANPA ? null : v as Predikat })}>
        {[TANPA, 'A', 'B', 'C', 'D'].map(p => <ToggleGroupItem key={p} value={p} aria-label={p === TANPA ? x.tanpa : p} className="min-w-10 max-md:h-11 max-md:min-w-12">{p}</ToggleGroupItem>)}
      </ToggleGroup>
      <div className="flex gap-2">{(['sakit', 'izin', 'alpa'] as const).map(j => <Hari key={j} label={x[j]} aria={x.hari(x[j], s.nama)} nilai={isi[j]} teksSalah={salah(j)} aturSalah={teks => aturSalah(j, teks)} terkunci={terkunci} ubah={n => ubah({ ...isi, [j]: n }, 1200)} />)}</div>
      <Button type="button" variant="ghost" className="justify-between max-md:h-11 md:w-28 md:justify-end" aria-expanded={buka} aria-label={x.rinciUntuk(s.nama)} onClick={() => setBuka(!buka)}>
        <span className="md:sr-only">{x.rinci}</span>{terisi && <Badge variant="outline" className={NADA.ok}>{x.terisi}</Badge>}<ChevronDown className={cn('transition-transform', buka && 'rotate-180')} />
      </Button>
    </div>
    {buka && <div className="grid gap-4 rounded-lg bg-muted/40 p-3 md:ml-9 md:grid-cols-2">
      <Isian jenis="teks-panjang" label={x.deskripsi} placeholder={x.deskripsiContoh} maxLength={600} readOnly={terkunci} value={isi.sikapDeskripsi ?? ''} onChange={e => ubah({ ...isi, sikapDeskripsi: e.target.value || null }, 1500)} />
      <Isian jenis="teks-panjang" label={x.catatan} maxLength={1000} readOnly={terkunci} value={isi.catatan ?? ''} onChange={e => ubah({ ...isi, catatan: e.target.value || null }, 1500)} />
      <fieldset className="grid gap-2 md:col-span-2"><legend className="mb-2 text-sm font-medium">{x.ekskul}</legend>
        {isi.ekskul.map((e, i) => { const ganti = (u: Partial<typeof e>) => ubah({ ...isi, ekskul: isi.ekskul.map((q, j) => (j === i ? { ...q, ...u } : q)) }, 1500); return <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto]">
          <div className="max-sm:col-span-2"><Isian label={x.ekskulNama} maxLength={60} readOnly={terkunci} value={e.nama} onChange={v => ganti({ nama: v.target.value })} /></div>
          <Isian label={x.ekskulKet} maxLength={200} readOnly={terkunci} value={e.keterangan ?? ''} onChange={v => ganti({ keterangan: v.target.value || null })} />
          {!terkunci && <Button type="button" variant="ghost" size="icon" className="max-md:size-11" aria-label={`${x.ekskulHapus}: ${e.nama}`} onClick={() => ubah({ ...isi, ekskul: isi.ekskul.filter((_, j) => j !== i) })}><Trash2 /></Button>}
        </div>; })}
        {!terkunci && isi.ekskul.length < 6 && <Tombol className="w-fit" onClick={() => ubah({ ...isi, ekskul: [...isi.ekskul, { nama: '', keterangan: null }] }, 5000)}><Plus className="size-4" />{x.ekskulTambah}</Tombol>}
      </fieldset>
    </div>}
  </li>;
}

function Hari({ label, aria, nilai, teksSalah, aturSalah, terkunci, ubah }: { /** typed before and not a number of days */ teksSalah: string | undefined; aturSalah: (teks: string | null) => void; label: string; aria: string; nilai: number | null; terkunci: boolean; ubah: (n: number | null) => void }) {
  const x = useT().nilai.sikap;
  const [draf, setDraf] = useState<string | null>(null);
  const baca = (v: string) => (v.trim() === '' ? null : /^\d{1,3}$/.test(v.trim()) && Number(v) <= 366 ? Number(v) : undefined);
  const salah = teksSalah !== undefined;
  return <label className="grid flex-1 gap-0.5 text-xs whitespace-nowrap text-muted-foreground">{label}
    <input type="text" inputMode="numeric" aria-label={aria} aria-invalid={salah || undefined} title={salah ? x.hariGalat : undefined} readOnly={terkunci} maxLength={3} value={draf ?? teksSalah ?? nilai ?? ''} onFocus={e => e.currentTarget.select()}
      onChange={e => { setDraf(e.target.value); const n = baca(e.target.value); if (n === undefined) aturSalah(e.target.value); else { if (salah) aturSalah(null); ubah(n); } }} onBlur={() => setDraf(null)}
      className={cn('h-9 w-full min-w-16 rounded-lg border bg-card px-2 text-right text-sm text-foreground tabular outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 max-md:h-11 max-md:text-base md:w-18', salah && 'border-destructive bg-danger-soft text-destructive')} />
  </label>;
}

/* Form pieces shared by "new tryout" and the Settings tab: sections editor and participant picker. */
import { useMemo } from 'react';
import { Plus, X } from 'lucide-react';
import { Galat, Tombol, useData } from '../../ui';
import { PilihBanyak } from '@/components/pola/Pilih';
import { Input } from '@/components/ui/input';
import { useT } from '@/i18n';
import type { Pilihan } from './bersama';

export interface BagianForm { id?: string; judul: string; durasiMenit: string; }
export const bagianSah = (b: BagianForm[]) => b.length > 0 && b.every(x => x.judul.trim() && Number(x.durasiMenit) >= 1 && Number(x.durasiMenit) <= 300 && Number.isInteger(Number(x.durasiMenit)));
export const bagianKeApi = (b: BagianForm[]) => b.map(x => ({ ...(x.id ? { id: x.id } : {}), judul: x.judul.trim(), durasiMenit: Number(x.durasiMenit) }));

export function EditorBagian({ nilai, onUbah, terkunci, tampilGalat }: { nilai: BagianForm[]; onUbah: (b: BagianForm[]) => void; terkunci?: boolean; tampilGalat?: boolean }) {
  const t = useT();
  const f = t.tryout.form;
  const total = nilai.reduce((n, b) => n + (Number(b.durasiMenit) || 0), 0);
  const ubah = (i: number, p: Partial<BagianForm>) => onUbah(nilai.map((b, j) => (j === i ? { ...b, ...p } : b)));
  return <fieldset className="grid min-w-0 gap-2" disabled={terkunci}>
    <legend className="mb-1 text-sm font-medium">{f.bagian}</legend>
    <p className="-mt-1 text-sm text-muted-foreground">{terkunci ? t.tryout.pengaturan.bagianTerkunci : f.bagianKet}</p>
    <div aria-hidden className="grid grid-cols-[minmax(0,1fr)_5.5rem_2.25rem] gap-2 text-xs text-muted-foreground"><span>{f.namaBagian}</span><span>{f.durasi}</span></div>
    <ol className="grid gap-2">
      {nilai.map((b, i) => <li key={b.id ?? `baru-${i}`} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2">
        <Input aria-label={`${f.namaBagian} ${i + 1}`} value={b.judul} maxLength={80} onChange={e => ubah(i, { judul: e.target.value })} className="bg-card" />
        <Input aria-label={`${f.durasi} ${i + 1}`} type="number" inputMode="numeric" min={1} max={300} value={b.durasiMenit} onChange={e => ubah(i, { durasiMenit: e.target.value })} className="bg-card tabular" />
        {nilai.length > 1 ? <Tombol varian="hantu" kecil aria-label={f.hapusBagian(i + 1)} onClick={() => onUbah(nilai.filter((_, j) => j !== i))} className="size-9 p-0"><X className="size-4" /></Tombol> : <span className="size-9" />}
      </li>)}
    </ol>
    <div className="flex flex-wrap items-center justify-between gap-2">
      {nilai.length < 10 && !terkunci ? <Tombol kecil varian="hantu" onClick={() => onUbah([...nilai, { judul: f.bagianBawaan(nilai.length + 1), durasiMenit: '30' }])}><Plus className="size-4" />{f.tambahBagian}</Tombol> : <span />}
      <span className="text-sm text-muted-foreground tabular">{f.totalWaktu(total)}</span>
    </div>
    {tampilGalat && !bagianSah(nilai) && <p className="text-sm text-destructive">{f.galatBagian}</p>}
  </fieldset>;
}

/** Participants: whole classes (jadwal) and/or single students. The result is the union. */
export function PilihPeserta({ kelasIds, muridIds, onUbah, terkunciIds }: {
  kelasIds: string[]; muridIds: string[]; onUbah: (kelasIds: string[], muridIds: string[]) => void; /** participants who started (cannot be removed) */ terkunciIds?: string[];
}) {
  const t = useT();
  const f = t.tryout.form;
  const pilihan = useData<Pilihan>('/api/tryout-pilihan');
  const total = useMemo(() => {
    const s = new Set(muridIds);
    for (const k of pilihan.data?.kelas ?? []) if (kelasIds.includes(k.id)) for (const m of k.muridIds) s.add(m);
    for (const m of terkunciIds ?? []) s.add(m);
    return s.size;
  }, [kelasIds, muridIds, pilihan.data, terkunciIds]);
  if (pilihan.galat) return <Galat teks={pilihan.galat} onCobaLagi={() => void pilihan.muat()} />;
  const p = pilihan.data;
  return <fieldset className="grid min-w-0 gap-3">
    <legend className="mb-1 text-sm font-medium">{f.peserta}</legend>
    <p className="-mt-2 text-sm text-muted-foreground">{f.pesertaKet}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <PilihBanyak label={f.kelas} placeholder={f.pilihKelas} cari={f.cariKelas} value={kelasIds} onChange={v => onUbah(v, muridIds)}
        opsi={(p?.kelas ?? []).map(k => ({ nilai: k.id, label: k.judul, ket: f.kelasKet(k.muridIds.length) }))} />
      <PilihBanyak label={f.murid} placeholder={f.pilihMurid} cari={f.cariMurid} value={muridIds} onChange={v => onUbah(kelasIds, v)}
        opsi={(p?.murid ?? []).map(m => ({ nilai: m.id, label: m.nama, ket: m.jenjang ?? undefined, avatar: m.nama, nonaktif: terkunciIds?.includes(m.id) }))} />
    </div>
    <p className="text-sm font-medium tabular">{total ? f.totalPeserta(total) : f.tanpaPeserta}</p>
  </fieldset>;
}

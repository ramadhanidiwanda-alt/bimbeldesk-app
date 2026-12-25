/* Import questions from Excel/CSV: read in the browser, check on the server (per-row errors), save only when every row is valid. */
import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { post } from '../../api';
import { Galat, Tombol, NADA, useAksi } from '../../ui';
import { parseCsv } from '../murid/Impor';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { Badge } from '@/components/ui/badge';
import { kamusAktif, useT } from '@/i18n';
import { en } from '@/i18n/en';
import { id as kamusId } from '@/i18n/id';
import { cn } from '@/lib/utils';
import { huruf } from './bersama';
import { TeksSoal, gambarStaf } from '@/components/soal/TeksSoal';

const MAKS = 200;
const KOLOM = ['teks', 'a', 'b', 'c', 'd', 'e', 'kunci', 'pembahasan', 'topik'] as const;
type Kunci = typeof KOLOM[number];
interface BarisHasil { baris: number; teks: string; opsi: string[]; kunci: number | null; salah: string[]; }
interface Hasil { valid: boolean; disimpan: number; baris: BarisHasil[]; }

const kataKolom = (k: Kunci): string[] => {
  const urut = kamusAktif() === kamusId ? [kamusId, en] : [en, kamusId];
  return [...new Set(urut.flatMap(x => x.tryout.impor.kata[k]))];
};
const sel = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

function unduhTemplat() {
  const im = kamusAktif().tryout.impor;
  const q = (s: string) => /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const isi = '﻿' + [KOLOM.map(k => im.kolom[k]), ...im.contoh].map(b => b.map(q).join(';')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([isi], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = im.berkasTemplat; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ImporSoal({ buka, setBuka, tryoutId, bagianId, onSelesai }: {
  buka: boolean; setBuka: (b: boolean) => void; tryoutId: string; bagianId: string; onSelesai: (jumlah: number) => void;
}) {
  const t = useT();
  const im = t.tryout.impor;
  const baca = useAksi();
  const periksa = useAksi();
  const simpan = useAksi();
  const berkas = useRef<HTMLInputElement>(null);
  const [nama, setNama] = useState('');
  const [baris, setBaris] = useState<Record<Kunci, string>[] | null>(null);
  const [hasil, setHasil] = useState<Hasil | null>(null);

  useEffect(() => { if (buka) { setNama(''); setBaris(null); setHasil(null); baca.setGalat(null); periksa.setGalat(null); simpan.setGalat(null); } }, [buka]); // eslint-disable-line react-hooks/exhaustive-deps

  const pilih = async (file: File | undefined) => {
    setHasil(null); setBaris(null); setNama(''); periksa.setGalat(null);
    if (!file) return;
    const data = await baca.jalankan(async () => {
      if (/\.xlsx$/i.test(file.name)) { const { readSheet } = await import('read-excel-file/browser'); return (await readSheet(file)) as unknown[][]; }
      if (/\.(csv|txt)$/i.test(file.name)) return parseCsv(await file.text()) as unknown[][];
      throw new Error('FORMAT');
    });
    if (!data) { baca.setGalat(im.formatSalah); return; }
    const judul = (data[0] ?? []).map(h => sel(h).toLowerCase());
    const peta = {} as Record<Kunci, number>;
    const dipakai = new Set<number>();
    for (const k of KOLOM) {
      let i = -1;
      for (const kata of kataKolom(k)) { i = judul.findIndex((j, n) => !dipakai.has(n) && j === kata); if (i >= 0) break; }
      peta[k] = i; if (i >= 0) dipakai.add(i);
    }
    if (peta.teks < 0 || peta.kunci < 0) { baca.setGalat(im.kolomTidakAda); return; }
    const isi = data.slice(1).filter(r => r.some(c => sel(c) !== ''))
      .map(r => Object.fromEntries(KOLOM.map(k => [k, peta[k] >= 0 ? sel(r[peta[k]]) : ''])) as Record<Kunci, string>);
    if (isi.length === 0) { baca.setGalat(im.fileKosong); return; }
    if (isi.length > MAKS) { baca.setGalat(im.kebanyakan(MAKS, isi.length)); return; }
    setNama(file.name);
    setBaris(isi);
    const h = await periksa.jalankan(() => post<Hasil>(`/api/tryout/${tryoutId}/impor-soal`, { bagianId, simpan: false, baris: isi }));
    if (h) setHasil(h);
  };

  const kirim = async () => {
    if (!baris) return;
    const h = await simpan.jalankan(() => post<Hasil>(`/api/tryout/${tryoutId}/impor-soal`, { bagianId, simpan: true, baris }));
    if (h && h.disimpan > 0) { onSelesai(h.disimpan); setBuka(false); }
    else if (h) { setHasil(h); simpan.setGalat(im.masihSalah); }
  };

  const salah = hasil?.baris.filter(b => b.salah.length > 0) ?? [];
  return <DialogResponsif buka={buka} setBuka={setBuka} judul={im.judul} ket={im.ket} lebar="lg"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={simpan.sibuk} disabled={!hasil?.valid} onClick={() => void kirim()}>{im.simpan(hasil?.baris.length ?? 0)}</Tombol>
    </>}>
    <input ref={berkas} type="file" className="sr-only" tabIndex={-1} accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      onChange={e => { void pilih(e.target.files?.[0]); e.target.value = ''; }} />
    <div className="flex justify-end"><Tombol kecil varian="hantu" onClick={unduhTemplat}><Download className="size-4" />{im.unduhTemplat}</Tombol></div>
    <div className={cn('grid justify-items-center gap-3 rounded-xl border-2 border-dashed px-4 py-6 text-center', baris ? 'border-success/40 bg-success-soft/40' : 'bg-muted/30')}>
      <span className={cn('grid size-11 place-items-center rounded-full', baris ? 'bg-success-soft text-success' : 'bg-secondary text-primary')}><FileSpreadsheet className="size-5" /></span>
      {baris
        ? <div className="grid gap-0.5"><span className="break-all text-sm font-semibold">{nama}</span><span className="text-sm text-muted-foreground tabular">{im.terbaca(baris.length)}</span></div>
        : <span className="text-sm text-muted-foreground">{im.pilihKet}</span>}
      <Tombol varian={baris ? 'biasa' : 'utama'} sibuk={baca.sibuk || periksa.sibuk} onClick={() => berkas.current?.click()}>{baris ? im.ganti : im.pilih}</Tombol>
    </div>
    <p className="text-sm text-muted-foreground">{im.rumusKet}</p>
    <Galat teks={baca.galat ?? periksa.galat} />

    {hasil && <div className="grid gap-3">
      <p className="text-sm font-medium tabular">{im.ringkas(hasil.baris.length - salah.length, salah.length)}</p>
      {salah.length > 0 && <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning"><TriangleAlert className="mt-0.5 size-4 shrink-0" />{im.perbaiki}</p>}
      <ul className="grid max-h-80 gap-2 overflow-y-auto">
        {(salah.length ? salah : hasil.baris.slice(0, 20)).map(b => <li key={b.baris} className={cn('grid gap-1 rounded-lg border px-3 py-2', b.salah.length && 'bg-danger-soft/40')}>
          <div className="flex items-center justify-between gap-2">
            <TeksSoal inline teks={b.teks || '-'} gambarUrl={gambarStaf} className="line-clamp-2 min-w-0 text-sm" />
            <span className="shrink-0 text-xs text-muted-foreground tabular">{im.barisKe(b.baris)}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {b.salah.length === 0
              ? <><Badge variant="outline" className={NADA.ok}>{im.benar}</Badge><span className="text-xs text-muted-foreground">{t.tryout.soal.kunci(huruf(b.kunci))}</span></>
              : b.salah.map(s => <Badge key={s} variant="outline" className={NADA.bad}>{im.pesan[s] ?? s}</Badge>)}
          </div>
        </li>)}
      </ul>
      <Galat teks={simpan.galat} />
    </div>}
  </DialogResponsif>;
}

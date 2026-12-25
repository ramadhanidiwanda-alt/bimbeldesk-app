/*
 * The grade sheet on a wide screen. Every cell is a plain text field, so typing, selecting and
 * screen readers work as everywhere else; the arrows, Enter, Tab, paste and undo make it feel like
 * the spreadsheet teachers come from.
 */
import { memo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useToast } from '../../ui';
import { angka, kunciSel, semuaPenilaian, type KolomSel, type Komponen, type LembarHidup, type Penilaian } from './bersama';
import type { HasilNilai, SelNilai } from './hitung';
import { TanyaJudul } from './TanyaJudul';
import { susunTempel, type HasilTempel } from './tempel';

export interface Kolom { p: Penilaian; komponen: Komponen; kolom: KolomSel }
const lebarSel = 'h-10 w-16 min-w-16';

export function Kisi({ l, remedial, terkunci, struktur, onHitungan, onPenilaian, onTambah }: {
  l: LembarHidup; /** show the remedial column of every assessment, not only of those that have one */ remedial: boolean; terkunci: boolean; /** may add and change assessments */ struktur: boolean;
  onHitungan: (siswaId: string) => void; onPenilaian: (p: Penilaian) => void; onTambah: (k: Komponen) => void;
}) {
  const t = useT();
  const x = t.nilai.kisi;
  const { tampil } = useToast();
  const { siswa, mapel } = l.data!;
  const tabel = useRef<HTMLTableElement>(null);
  const adaRemedial = (id: string) => remedial || siswa.some(s => l.p.baca(kunciSel(id, s.id)).remedial !== null || l.bacaSalah(id, s.id, 'r') !== undefined);
  const kolomDari = (k: Komponen): Kolom[] => k.penilaian.flatMap(p => (['n', 'r'] as const).filter(c => c === 'n' || adaRemedial(p.id)).map(kolom => ({ p, komponen: k, kolom })));
  const kolom = mapel.komponen.flatMap(kolomDari);

  const ke = (r: number, c: number) => {
    const el = tabel.current?.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`);
    el?.focus(); el?.select();
    return !!el;
  };
  // Columns and students as they were at the paste: the answer may come after a reload.
  const [tanya, setTanya] = useState<{ r: number; c: number; teks: string; kolom: Kolom[]; siswa: typeof siswa; jawaban: boolean[]; isi: NonNullable<HasilTempel['tanya']> } | null>(null);
  const tempel = (r: number, c: number, teks: string, jawaban: boolean[] = [], k = kolom, s = siswa) => {
    const h = susunTempel(teks, r, c, k.map(q => ({ penilaian: q.p.nama, komponen: q.komponen.nama, kolom: q.kolom })), s.length, jawaban);
    setTanya(h.tanya && { r, c, teks, kolom: k, siswa: s, jawaban, isi: h.tanya });
    if (h.tanya) return;
    const n = l.tulis(h.sel.map(i => ({ penilaianId: k[i.kolom]!.p.id, siswaId: s[i.baris]!.id, kolom: k[i.kolom]!.kolom, teks: i.teks })));
    tampil([x.ditempel(n), h.judul !== null && x.ditempelJudul(h.judul), h.lewat > 0 && x.ditempelLewat(h.lewat)].filter(Boolean).join(' '), { urungkan: () => { l.urungkan(); } });
    ke(r, c);
  };

  return <>
    {tanya && <TanyaJudul key={tanya.jawaban.length} tanya={tanya.isi} baris={tanya.r} siswa={tanya.siswa} kolom={tanya.kolom.map(q => (q.kolom === 'r' ? `${q.p.nama}, ${x.remedial}` : q.p.nama))}
      jawab={j => tempel(tanya.r, tanya.c, tanya.teks, [...tanya.jawaban, j], tanya.kolom, tanya.siswa)} batal={() => setTanya(null)} />}
    <div className="max-h-[calc(100dvh-13rem)] min-h-72 overflow-auto rounded-xl border bg-card shadow-xs">
    <table ref={tabel} aria-label={x.label(mapel.nama)} className="w-max min-w-full border-separate border-spacing-0 text-sm">
      <thead>
        <tr>
          <th scope="col" rowSpan={2} className="sticky top-0 left-0 z-30 w-52 min-w-52 border-r border-b bg-muted px-3 text-left font-medium">{x.nama}</th>
          {mapel.komponen.map(k => <th key={k.id} scope="colgroup" colSpan={Math.max(1, kolomDari(k).length) + (k.penilaian.length > 1 ? 1 : 0)}
            className={cn('sticky top-0 z-20 h-14 border-r border-b bg-muted px-2 text-left font-medium', !k.dihitung && 'text-muted-foreground')}>
            <span className="flex items-center gap-1">
              <span className="grid text-xs leading-tight" style={{ maxWidth: `${Math.max(1, kolomDari(k).length) * 4.5}rem` }}><span className="line-clamp-2" title={k.nama}>{k.nama}</span>
                <span className="font-normal whitespace-nowrap text-muted-foreground">{k.dihitung ? t.nilai.mapel.bobot(angka(k.bobot)) : x.tidakDihitung}</span></span>
              {struktur && <button type="button" onClick={() => onTambah(k)} aria-label={t.nilai.penilaian.tambah(k.nama)} title={t.nilai.penilaian.tambah(k.nama)}
                className="ml-auto grid size-7 shrink-0 place-items-center rounded-md text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"><Plus className="size-4" /></button>}
            </span>
          </th>)}
          <th scope="col" rowSpan={2} className="sticky top-0 right-0 z-30 w-28 min-w-28 border-b border-l bg-muted px-3 text-right font-medium">{x.akhir}</th>
        </tr>
        <tr>{mapel.komponen.flatMap(k => {
          const kepala = kolomDari(k).map(({ p, kolom: c }) => <th key={`${p.id}${c}`} scope="col" className="sticky top-14 z-20 border-r border-b bg-muted p-0 font-normal">
            {c === 'r' ? <span className="block px-1 text-xs text-muted-foreground" title={x.remedial}>{x.remedialSingkat}</span>
              : <button type="button" disabled={!struktur} onClick={() => onPenilaian(p)} aria-label={t.nilai.penilaian.ubah(p.nama)} className="group grid min-h-10 w-full place-items-center px-1 py-1 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent">
                <span className="flex max-w-28 items-center gap-1"><span className="truncate" title={p.nama}>{p.nama}</span>{struktur && <Pencil aria-hidden className="hidden size-3 shrink-0 group-hover:block group-focus-visible:block" />}</span>
                {p.maks !== 100 && <span className="text-muted-foreground">{x.maks(angka(p.maks))}</span>}
              </button>}
          </th>);
          if (!kepala.length) kepala.push(<th key={k.id} scope="col" className="sticky top-14 z-20 border-r border-b bg-muted px-2 text-xs font-normal text-muted-foreground">{t.nilai.mapel.tanpaPenilaian}</th>);
          if (k.penilaian.length > 1) kepala.push(<th key={`${k.id}rata`} scope="col" className="sticky top-14 z-20 border-r border-b bg-muted px-2 text-right text-xs font-medium text-muted-foreground">{x.rata}</th>);
          return kepala;
        })}</tr>
      </thead>
      <tbody>{siswa.map((s, r) => {
        const sel = semuaPenilaian(mapel).map(p => l.p.baca(kunciSel(p.id, s.id)));
        const salah = kolom.map(k => l.bacaSalah(k.p.id, s.id, k.kolom));
        return <Baris key={s.id} r={r} nama={s.nama} siswaId={s.id} kolom={kolom} l={l} hasil={l.hitung(s.id)} terkunci={terkunci} ke={ke} tempel={tempel} akhirBaris={r === siswa.length - 1}
          onHitungan={onHitungan} tanda={JSON.stringify([s.nama, sel, salah, kolom.map(k => k.p.id + k.kolom), terkunci, siswa.length])} skema={l.data} bahasa={t.nilai} />;
      })}</tbody>
    </table>
    </div>
  </>;
}

/** Only re-rendered when its own cells, the columns or the language change: a class sheet has hundreds of fields. */
const Baris = memo(function Baris({ r, nama, siswaId, kolom, l, hasil, terkunci, ke, tempel, onHitungan }: {
  r: number; nama: string; siswaId: string; kolom: Kolom[]; l: LembarHidup; hasil: HasilNilai; terkunci: boolean; ke: (r: number, c: number) => boolean; tempel: (r: number, c: number, teks: string) => void;
  onHitungan: (id: string) => void; akhirBaris: boolean; tanda: string; skema: unknown; bahasa: unknown;
}) {
  const x = useT().nilai.kisi;
  const kkm = l.data!.mapel.kkm;
  let c = 0;
  return <tr className="group/baris">
    <th scope="row" className="sticky left-0 z-10 border-r border-b bg-card px-3 text-left font-normal group-focus-within/baris:bg-accent">
      <span className="flex items-baseline gap-2"><span aria-hidden className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular">{r + 1}</span><span className="max-w-40 truncate" title={nama}>{nama}</span></span>
    </th>
    {hasil.komponen.flatMap(k => {
      const isi = kolom.filter(q => q.komponen.id === k.id).map(q => {
        const b = k.butir.find(i => i.id === q.p.id)!;
        return <td key={`${q.p.id}${q.kolom}`} className="border-r border-b p-0"><SelIsian r={r} c={c++} nama={nama} siswaId={siswaId} q={q} l={l} kkm={kkm} perlu={q.kolom === 'n' && k.dihitung && b.nilai === null} terkunci={terkunci} ke={ke} tempel={tempel} /></td>;
      });
      if (!isi.length) isi.push(<td key={k.id} className="border-r border-b bg-muted/40" />);
      if (k.jumlah > 1) isi.push(<td key={`${k.id}rata`} className="border-r border-b bg-muted/40 px-2 text-right text-muted-foreground tabular">{k.rata === null || k.terisi < k.jumlah ? '-' : angka(k.rata)}</td>);
      return isi;
    })}
    <td className="sticky right-0 z-10 border-b border-l bg-card p-0 group-focus-within/baris:bg-accent">
      <button type="button" onClick={() => onHitungan(siswaId)} aria-label={x.lihatHitung(nama)} className="flex h-10 w-full items-center justify-end gap-1.5 px-3 text-right hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <NilaiAkhir hasil={hasil} />
      </button>
    </td>
  </tr>;
}, (a, b) => a.tanda === b.tanda && a.skema === b.skema && a.bahasa === b.bahasa && a.r === b.r);

export function NilaiAkhir({ hasil }: { hasil: HasilNilai }) {
  const x = useT().nilai.kisi;
  if (hasil.akhir === null) return <span className="text-xs text-warning">{hasil.alasan === 'bobot' ? x.bobotSalah : x.kosong(hasil.kosong)}</span>;
  return <><span data-akhir className={cn('text-base font-semibold tabular', !hasil.tuntas && 'text-destructive')}>{hasil.akhir}</span><span className="w-3 text-xs text-muted-foreground">{hasil.predikat}</span></>;
}

/** Text of a cell, its state, and what happens while typing: shared by the sheet and the phone list. */
export function useSel(l: LembarHidup, siswaId: string, penilaianId: string, kolom: KolomSel) {
  const [draf, setDraf] = useState<string | null>(null);
  const awal = useRef<{ nilai: SelNilai; teks: string; versi: number } | null>(null);
  const kunci = kunciSel(penilaianId, siswaId);
  const s = l.p.baca(kunci), salah = l.bacaSalah(penilaianId, siswaId, kolom);
  const nilai = kolom === 'n' ? s.nilai : s.remedial;
  const teks = draf ?? salah ?? (nilai === null ? '' : angka(nilai));
  const tulis = (v: string, tunda?: number) => l.tulis([{ siswaId, penilaianId, kolom, teks: v }], { catat: false, tunda, versi: awal.current?.versi });
  return {
    teks, nilai, salah: salah !== undefined, menyunting: draf !== null,
    fokus: () => { awal.current = { nilai: s, teks, versi: l.p.dasar(kunci) }; },
    // Long pause while typing, so "8" on the way to "80" is not saved as a grade of its own.
    ketik: (v: string) => {
      setDraf(v); tulis(v, 2500);
      // "800" passes through "80": once the text is not a grade, that half-typed value must not be saved either.
      if (awal.current && l.bacaSalah(penilaianId, siswaId, kolom) !== undefined) l.p.ubah([[kunci, awal.current.nilai, awal.current.versi]]);
    },
    selesai: () => {
      const a = awal.current;
      if (draf === null) return;
      setDraf(null);
      if (a && (a.nilai.nilai !== s.nilai || a.nilai.remedial !== s.remedial)) l.catatUrung([[kunci, a.nilai, a.versi]]);
      l.p.jadwalkan(400);
    },
    batal: () => { const a = awal.current; if (draf !== null && a) { setDraf(null); tulis(a.teks); } },
  };
}

function SelIsian({ r, c, nama, siswaId, q, l, kkm, perlu, terkunci, ke, tempel }: {
  r: number; c: number; nama: string; siswaId: string; q: Kolom; l: LembarHidup; kkm: number; /** empty, and the final grade waits for it */ perlu: boolean; terkunci: boolean;
  ke: (r: number, c: number) => boolean; tempel: (r: number, c: number, teks: string) => void;
}) {
  const x = useT().nilai.kisi;
  const s = useSel(l, siswaId, q.p.id, q.kolom);
  const kurang = s.nilai !== null && !s.salah && (s.nilai / q.p.maks) * 100 < kkm;
  const tombol = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget, semua = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    const pindah = (dr: number, dc: number) => { if (ke(r + dr, c + dc)) e.preventDefault(); };
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !s.menyunting) { e.preventDefault(); l.urungkan(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); if (!ke(r + 1, c) && e.key === 'Enter') { el.blur(); el.focus(); el.select(); } }
    else if (e.key === 'ArrowUp' || e.key === 'Enter') { e.preventDefault(); ke(r - 1, c); }
    else if (e.shiftKey && e.key !== 'Tab') return;
    else if (e.key === 'ArrowLeft' && (semua || el.selectionStart === 0)) pindah(0, -1);
    else if (e.key === 'ArrowRight' && (semua || el.selectionEnd === el.value.length)) pindah(0, 1);
    else if (e.key === 'Escape') { s.batal(); }
    // At the end of a row Tab goes on with the next student instead of the final grade.
    else if (e.key === 'Tab' && !e.shiftKey && !document.querySelector(`input[data-r="${r}"][data-c="${c + 1}"]`)) pindah(1, -c);
  };
  const salin = (e: ClipboardEvent<HTMLInputElement>) => {
    const teks = e.clipboardData.getData('text/plain');
    if (terkunci || !/[\t\n]/.test(teks.replace(/[\r\n]+$/, ''))) return;
    e.preventDefault(); tempel(r, c, teks);
  };
  return <input data-r={r} data-c={c} size={1} type="text" inputMode="decimal" autoComplete="off" readOnly={terkunci} value={s.teks} maxLength={12}
    aria-label={(q.kolom === 'n' ? x.sel : x.selRemedial)(nama, q.p.nama)} aria-invalid={s.salah || undefined} title={s.salah ? x.tidakSahKet(angka(q.p.maks)) : undefined}
    data-keadaan={s.salah ? 'salah' : kurang ? 'kurang' : s.teks === '' ? 'kosong' : 'isi'}
    onFocus={e => { s.fokus(); e.currentTarget.select(); }} onBlur={s.selesai} onChange={e => s.ketik(e.target.value)} onKeyDown={tombol} onPaste={salin}
    className={cn(lebarSel, 'block w-full bg-transparent px-2 text-right text-sm tabular outline-none focus:relative focus:z-[1] focus:bg-card focus:ring-2 focus:ring-primary focus:ring-inset',
      q.kolom === 'r' && 'text-muted-foreground italic', perlu && s.teks === '' && 'bg-warning-soft', kurang && 'font-medium text-destructive', s.salah && 'bg-danger-soft font-medium text-destructive line-through')} />;
}

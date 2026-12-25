import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { post, tampilNomor } from '../../api';
import { Check, Download, FileSpreadsheet, Save, TriangleAlert } from 'lucide-react';
import { Bagian, Galat, Isian, Layar, Tombol, NADA, useAksi, useToast } from '../../ui';
import { KECIL_HP, namaJenjang, nilaiJenjang } from './bersama';
import { kamusAktif, useT } from '@/i18n';
import { en } from '@/i18n/en';
import { id as kamusId } from '@/i18n/id';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GalatPaket } from '../langganan/NaikPaket';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const MAKS = 500;
const KOLOM = [
  { k: 'nama', wajib: true },
  { k: 'jenjang' },
  { k: 'sekolah' },
  { k: 'namaWali', wajib: true },
  { k: 'nomorWali', wajib: true },
  { k: 'hubungan' },
  { k: 'tanggalLahir' },
] as const;
type Kunci = typeof KOLOM[number]['k'];

/** Column headings recognised automatically: all languages, active language first. */
const kataKolom = (k: Kunci): string[] => {
  const urut = kamusAktif() === kamusId ? [kamusId, en] : [en, kamusId];
  return [...new Set(urut.flatMap(x => x.murid.impor.kata[k]))];
};

interface BarisHasil { baris: number; nama: string; jenjang?: string; sekolah?: string; namaWali: string; nomorWali: string; hubungan?: string; tanggalLahir?: string; salah: string[]; }
/** batasMurid: billing on and the plan caps active students; how many more it allows (null = no cap). */
interface Hasil { valid: boolean; disimpan: number; baris: BarisHasil[]; batasMurid?: { batas: number; sisa: number; paket: string } | null; }

/** The separator is detected from the first line (Indonesian-locale Excel uses semicolons). */
export function parseCsv(teks: string): string[][] {
  const t = teks.replace(/^﻿/, '');
  const awal = t.split(/\r?\n/, 1)[0] ?? '';
  const pisah = (awal.match(/;/g)?.length ?? 0) > (awal.match(/,/g)?.length ?? 0) ? ';' : ',';
  const hasil: string[][] = [];
  let baris: string[] = [], sel = '', kutip = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (kutip) {
      if (c === '"') { if (t[i + 1] === '"') { sel += '"'; i++; } else kutip = false; } else sel += c;
    } else if (c === '"') kutip = true;
    else if (c === pisah) { baris.push(sel); sel = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; baris.push(sel); hasil.push(baris); baris = []; sel = ''; }
    else sel += c;
  }
  if (sel !== '' || baris.length) { baris.push(sel); hasil.push(baris); }
  return hasil;
}

function unduhTemplat() {
  const im = kamusAktif().murid.impor;
  const judul = KOLOM.map(k => im.kolom[k.k]);
  const isi = '﻿' + [judul, ...im.templat.contoh].map(b => b.join(';')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([isi], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = im.templat.berkas; a.click();
  URL.revokeObjectURL(url);
}

const sel = (v: unknown, nomor = false): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') { const t = String(Math.trunc(v)); return nomor && !t.startsWith('62') ? `0${t}` : t; }
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

export default function Impor() {
  const t = useT();
  const im = t.murid.impor;
  const nav = useNavigate();
  const { tampil } = useToast();
  const baca = useAksi();
  const periksa = useAksi();
  const simpan = useAksi();
  const [nama, setNama] = useState('');
  const [data, setData] = useState<unknown[][] | null>(null);
  const [peta, setPeta] = useState<Record<Kunci, number>>({ nama: -1, jenjang: -1, sekolah: -1, namaWali: -1, nomorWali: -1, hubungan: -1, tanggalLahir: -1 });
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [seret, setSeret] = useState(false);
  const [lihat, setLihat] = useState<'semua' | 'salah'>('semua');
  const berkas = useRef<HTMLInputElement>(null);

  const header = (data?.[0] ?? []).map(h => sel(h));
  const isi = (data ?? []).slice(1).filter(r => r.some(c => sel(c) !== ''));

  const pilihBerkas = async (file: File | undefined) => {
    setHasil(null); setData(null); setNama(''); setLihat('semua');
    if (!file) return;
    const h = await baca.jalankan(async () => {
      if (/\.xlsx$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        return (await readSheet(file)) as unknown[][];
      }
      if (/\.(csv|txt)$/i.test(file.name)) return parseCsv(await file.text()) as unknown[][];
      throw new Error('FORMAT');
    });
    if (!h) { if (!baca.galat) baca.setGalat(im.formatSalah); return; }
    if (h.length < 2) { baca.setGalat(im.fileKosong); return; }
    setNama(file.name);
    setData(h);
    const judul = (h[0] ?? []).map(x => sel(x).toLowerCase());
    const baru = {} as Record<Kunci, number>;
    const dipakai = new Set<number>();
    for (const k of KOLOM) {
      let i = -1;
      for (const kata of kataKolom(k.k)) { i = judul.findIndex((j, n) => !dipakai.has(n) && j === kata); if (i >= 0) break; }
      baru[k.k] = i; if (i >= 0) dipakai.add(i);
    }
    setPeta(baru);
  };

  const wajibLengkap = KOLOM.every(k => !('wajib' in k && k.wajib) || peta[k.k] >= 0);
  const susun = () => isi.map(r => {
    const ambil = (k: Kunci) => peta[k] >= 0 ? sel(r[peta[k]], k === 'nomorWali') : '';
    return { nama: ambil('nama'), jenjang: nilaiJenjang(ambil('jenjang')), sekolah: ambil('sekolah'), namaWali: ambil('namaWali'), nomorWali: ambil('nomorWali'), hubungan: ambil('hubungan'), tanggalLahir: ambil('tanggalLahir') };
  });

  const cek = async () => {
    if (isi.length > MAKS) { periksa.setGalat(im.kebanyakan(MAKS, isi.length)); return; }
    const h = await periksa.jalankan(() => post<Hasil>('/api/impor-murid', { baris: susun(), simpan: false }));
    if (h) { setHasil(h); setLihat('semua'); }
  };
  const kirim = async () => {
    const h = await simpan.jalankan(() => post<Hasil>('/api/impor-murid', { baris: susun(), simpan: true }));
    if (h && h.disimpan > 0) { tampil(im.toastSimpan(h.disimpan)); nav('/murid'); }
    else if (h) { setHasil(h); simpan.setGalat(im.masihSalah); }
  };

  const salahJumlah = hasil?.baris.filter(b => b.salah.length > 0).length ?? 0;
  const lewatBatas = !!hasil?.batasMurid && hasil.baris.length > hasil.batasMurid.sisa;
  const langkah = hasil ? 3 : data ? 2 : 1;
  const LANGKAH = im.langkah;
  const pesanSalah = (b: BarisHasil) => b.salah.map(s => im.pesanBaris[s] ?? s);
  const barisTampil = (hasil?.baris ?? []).filter(b => lihat === 'semua' || b.salah.length > 0);
  const contoh = data ? susun().slice(0, 3) : [];
  const nomorTampil = (n: string) => /^62\d+$/.test(n) ? tampilNomor(n) : n || '-';

  return <Layar judul={im.judul} ket={im.ket} kembali="/murid" kembaliTeks={t.murid.kembaliTeks} lebar="sedang">
    <ol className="grid grid-cols-3 gap-2 sm:gap-4" aria-label={im.langkahLabel}>
      {LANGKAH.map((t, i) => {
        const n = i + 1;
        const selesai = n < langkah;
        const sekarang = n === langkah;
        return <li key={t} aria-current={sekarang ? 'step' : undefined} className="grid gap-2">
          <span className={cn('h-1 rounded-full', selesai || sekarang ? 'bg-primary' : 'bg-muted')} />
          <span className="flex items-center gap-2">
            <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular', selesai ? 'bg-primary text-primary-foreground' : sekarang ? 'border-2 border-primary text-primary' : 'border text-muted-foreground')}>
              {selesai ? <Check className="size-3.5" /> : n}
            </span>
            <span className={cn('text-xs font-medium sm:text-sm', sekarang ? 'text-foreground' : 'text-muted-foreground')}>{t}</span>
          </span>
        </li>;
      })}
    </ol>

    <Bagian judul={im.bagian1} ket={im.bagian1Ket(MAKS)}
      aksi={<Tombol kecil className={KECIL_HP} onClick={unduhTemplat}><Download className="size-4" />{im.unduhTemplat}</Tombol>}>
      <input ref={berkas} id="berkas" type="file" className="sr-only" tabIndex={-1} accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={e => { void pilihBerkas(e.target.files?.[0]); e.target.value = ''; }} />
      <div onDragOver={e => { e.preventDefault(); setSeret(true); }} onDragLeave={() => setSeret(false)}
        onDrop={e => { e.preventDefault(); setSeret(false); void pilihBerkas(e.dataTransfer.files?.[0]); }}
        className={cn('grid justify-items-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors', seret ? 'border-primary bg-secondary' : 'bg-muted/30', data && 'border-success/40 bg-success-soft/40')}>
        <span className={cn('grid size-12 place-items-center rounded-full', data ? 'bg-success-soft text-success' : 'bg-secondary text-primary')}><FileSpreadsheet className="size-6" /></span>
        {data
          ? <div className="grid gap-0.5"><span className="break-all text-sm font-semibold">{nama}</span><span className="text-sm text-muted-foreground tabular">{im.terbaca(isi.length)}</span></div>
          : <div className="grid gap-0.5"><span className="text-sm font-semibold">{im.pilihJudul}</span><span className="text-sm text-muted-foreground">{im.pilihKet}</span></div>}
        <Tombol varian={data ? 'biasa' : 'utama'} sibuk={baca.sibuk} onClick={() => berkas.current?.click()}>{data ? im.ganti : im.pilih}</Tombol>
      </div>
      <div className="mt-3"><Galat teks={baca.galat} /></div>
    </Bagian>

    {data && <Bagian judul={im.bagian2} ket={im.bagian2Ket}>
      <div className="grid gap-4 sm:grid-cols-2">
        {KOLOM.map(k => <Isian key={k.k} jenis="pilih" label={`${im.kolom[k.k]}${'wajib' in k && k.wajib ? '' : im.boleh}`} value={peta[k.k]}
          onChange={e => { setPeta(p => ({ ...p, [k.k]: Number(e.target.value) })); setHasil(null); }}>
          <option value={-1}>{'wajib' in k && k.wajib ? im.pilihKolom : im.tidakDipakai}</option>
          {header.map((h, i) => <option key={i} value={i}>{h || im.kolomKe(i + 1)}</option>)}
        </Isian>)}
      </div>
      {wajibLengkap && contoh.length > 0 && <div className="mt-4 grid gap-2">
        <h3 className="text-sm font-semibold tabular">{im.pratinjau(contoh.length)}</h3>
        <ul className="grid gap-2 md:hidden">{contoh.map((c, i) => <li key={i} className="grid gap-0.5 rounded-lg border bg-muted/30 px-3 py-2">
          <span className="truncate text-sm font-semibold">{c.nama || '-'}</span>
          <span className="text-xs text-muted-foreground">{[c.jenjang && namaJenjang(c.jenjang), c.sekolah].filter(Boolean).join(', ') || im.tanpaJenjang}</span>
          <span className="text-xs text-muted-foreground">{c.namaWali || '-'}{c.hubungan ? ` (${c.hubungan})` : ''}, <span className="tabular">{nomorTampil(c.nomorWali)}</span></span>
        </li>)}</ul>
        <div className="hidden overflow-hidden rounded-lg border md:block">
          <Table>
            <TableHeader><TableRow><TableHead>{im.kolomMurid}</TableHead><TableHead>{im.kolomJenjang}</TableHead><TableHead>{im.kolomWali}</TableHead><TableHead>{im.kolomNomor}</TableHead></TableRow></TableHeader>
            <TableBody>{contoh.map((c, i) => <TableRow key={i}>
              <TableCell className="font-medium">{c.nama || '-'}</TableCell>
              <TableCell>{[c.jenjang && namaJenjang(c.jenjang), c.sekolah].filter(Boolean).join(', ') || '-'}</TableCell>
              <TableCell>{c.namaWali || '-'}{c.hubungan ? ` (${c.hubungan})` : ''}</TableCell>
              <TableCell className="tabular">{nomorTampil(c.nomorWali)}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>
      </div>}
      <div className="mt-4 grid gap-3">
        <Galat teks={periksa.galat} />
        <div className="flex justify-end"><Tombol varian="utama" sibuk={periksa.sibuk} disabled={!wajibLengkap || isi.length === 0} onClick={() => void cek()}>{im.periksa(isi.length)}</Tombol></div>
      </div>
    </Bagian>}

    {hasil && <Bagian judul={im.bagian3} isiClassName="grid gap-4 p-0 md:p-0">
      <div className="grid grid-cols-2 gap-3 px-4 pt-4 md:px-5 md:pt-5">
        <div className="rounded-lg bg-success-soft px-3 py-2.5 text-success"><div className="text-2xl font-semibold tabular">{hasil.baris.length - salahJumlah}</div><div className="text-sm">{im.barisBenar}</div></div>
        <div className={cn('rounded-lg px-3 py-2.5', salahJumlah ? 'bg-danger-soft text-destructive' : 'bg-muted text-muted-foreground')}><div className="text-2xl font-semibold tabular">{salahJumlah}</div><div className="text-sm">{im.barisSalah}</div></div>
      </div>
      {salahJumlah > 0 && <p className="mx-4 flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning md:mx-5"><TriangleAlert className="mt-0.5 size-4 shrink-0" />{im.perbaiki}</p>}

      {salahJumlah > 0 && <Tabs value={lihat} onValueChange={v => setLihat(v as 'semua' | 'salah')} className="px-4 md:px-5">
        <TabsList aria-label={im.saringHasil} className="w-max justify-start group-data-horizontal/tabs:h-11 md:group-data-horizontal/tabs:h-9">
          <TabsTrigger value="semua" className="flex-none gap-2 px-3">{im.semua}<Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-xs tabular">{hasil.baris.length}</Badge></TabsTrigger>
          <TabsTrigger value="salah" className="flex-none gap-2 px-3">{im.salah}<Badge variant="secondary" className="h-5 min-w-5 px-1.5 text-xs tabular">{salahJumlah}</Badge></TabsTrigger>
        </TabsList>
      </Tabs>}

      <ul className="divide-y border-t md:hidden">{barisTampil.map(b => <li key={b.baris} className={cn('grid gap-1 px-4 py-3', b.salah.length > 0 && 'bg-danger-soft/40')}>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold">{b.nama || '-'}</span>
          <span className="text-xs text-muted-foreground tabular">{im.barisKe(b.baris)}</span>
        </div>
        <span className="text-xs text-muted-foreground">{[b.jenjang && namaJenjang(b.jenjang), b.sekolah].filter(Boolean).join(', ') || im.tanpaJenjang}</span>
        <span className="text-xs text-muted-foreground">{b.namaWali || '-'}{b.hubungan ? ` (${b.hubungan})` : ''}, <span className="tabular">{nomorTampil(b.nomorWali)}</span></span>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {b.salah.length === 0 ? <Badge variant="outline" className={NADA.ok}>{im.benar}</Badge> : pesanSalah(b).map(m => <Badge key={m} variant="outline" className={NADA.bad}>{m}</Badge>)}
        </div>
      </li>)}</ul>

      <div className="hidden border-t md:block">
        <Table>
          <TableHeader><TableRow><TableHead className="w-16 pl-5">{im.kolomBaris}</TableHead><TableHead>{im.kolomMurid}</TableHead><TableHead>{im.kolomWali}</TableHead><TableHead>{im.kolomNomor}</TableHead><TableHead className="pr-5">{im.kolomHasil}</TableHead></TableRow></TableHeader>
          <TableBody>{barisTampil.map(b => <TableRow key={b.baris} className={b.salah.length ? 'bg-danger-soft/40' : ''}>
            <TableCell className="pl-5 tabular">{b.baris}</TableCell>
            <TableCell><div className="font-medium">{b.nama || '-'}</div><div className="text-xs text-muted-foreground">{[b.jenjang && namaJenjang(b.jenjang), b.sekolah].filter(Boolean).join(', ')}</div></TableCell>
            <TableCell><div>{b.namaWali || '-'}</div><div className="text-xs text-muted-foreground">{b.hubungan}</div></TableCell>
            <TableCell className="tabular">{nomorTampil(b.nomorWali)}</TableCell>
            <TableCell className="pr-5 whitespace-normal"><div className="flex flex-wrap gap-1.5">
              {b.salah.length === 0 ? <Badge variant="outline" className={NADA.ok}>{im.benar}</Badge> : pesanSalah(b).map(m => <Badge key={m} variant="outline" className={NADA.bad}>{m}</Badge>)}
            </div></TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>

      <div className="grid gap-3 border-t p-4 md:p-5">
        <GalatPaket teks={simpan.galat} kode={simpan.kode} detail={simpan.detail} />
        {/* Known from the preview already: say so before the owner presses save. */}
        {!simpan.galat && lewatBatas && hasil.batasMurid && <GalatPaket teks={im.simpan(hasil.baris.length)} kode="BATAS_MURID"
          detail={{ batas: hasil.batasMurid.batas, sisa: hasil.batasMurid.sisa, diminta: hasil.baris.length, paket: hasil.batasMurid.paket }} />}
        <div className="flex justify-end"><Tombol varian="utama" besar sibuk={simpan.sibuk} disabled={!hasil.valid || lewatBatas} onClick={() => void kirim()} className="w-full sm:w-auto"><Save className="size-4" />{im.simpan(hasil.baris.length)}</Tombol></div>
      </div>
    </Bagian>}
  </Layar>;
}

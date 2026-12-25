/* Import grades of one subject from a sheet: read in the browser, shown first, saved through the same autosave as typing. */
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { Galat, Isian, NADA, Tombol, useAksi, useToast } from '../../ui';
import { bacaLembarFile, pratinjauImpor, teksSel } from './bacaImpor';
import { bacaCsv, lembarUntuk, tulisPersen } from './berkasImpor';
import { angka, kunciSel, semuaPenilaian, type LembarHidup } from './bersama';

interface LembarFile { nama: string; data: string[][] }
const daftarNama = (n: string[]) => (n.length > 8 ? `${n.slice(0, 8).join(', ')} (+${n.length - 8})` : n.join(', '));

export function ImporNilai({ l, semuaMapel, tutup }: { l: LembarHidup; /** names of all subjects of the class */ semuaMapel: string[]; tutup: () => void }) {
  const t = useT();
  const x = t.nilai.impor;
  const { tampil } = useToast();
  const { siswa, mapel } = l.data!;
  const penilaian = useMemo(() => semuaPenilaian(mapel), [mapel]);
  const baca = useAksi();
  const [file, setFile] = useState<LembarFile[] | null>(null);
  const [aktif, setAktif] = useState<number | null>(null);
  const [ubahan, setUbahan] = useState<ReadonlyMap<number, string>>(new Map());

  const pilihBerkas = async (f: File | undefined) => {
    setFile(null); setUbahan(new Map());
    if (!f) return;
    const h = await baca.jalankan(async (): Promise<LembarFile[]> => {
      if (/\.(csv|txt)$/i.test(f.name)) {
        return [{ nama: f.name, data: bacaCsv(await f.text()) }];
      }
      const { default: bacaXlsx } = await import('read-excel-file/browser');
      const { unzipSync, zipSync } = await import('fflate');
      const persen = tulisPersen(unzipSync(new Uint8Array(await f.arrayBuffer())));
      return (await bacaXlsx(persen ? new Blob([zipSync(persen, { level: 0 }) as Uint8Array<ArrayBuffer>]) : f)).map(s => ({ nama: s.sheet, data: s.data.map(b => b.map(teksSel)) }));
    });
    if (!h?.length) { baca.setGalat(x.tidakTerbaca); return; }
    setFile(h);
    // Never just the first of several sheets: that may be another subject with the same names in it.
    setAktif(h.length === 1 ? 0 : lembarUntuk(h.map(s => s.nama), mapel.nama, semuaMapel));
  };

  const data = aktif === null ? undefined : file?.[aktif]?.data;
  const hasil = useMemo(() => (data ? bacaLembarFile(data, siswa, penilaian) : null), [data, siswa, penilaian]);
  const pilihan = useMemo(() => new Map(hasil?.kolom.map(k => [k.j, ubahan.get(k.j) ?? k.tebakan])), [hasil, ubahan]);
  const terpakai = [...pilihan.values()].filter(Boolean);
  const ganda = new Set(terpakai).size !== terpakai.length;
  const maks = useMemo(() => new Map(penilaian.map(p => [p.id, p.maks])), [penilaian]);
  const pratinjau = data && hasil && !ganda ? pratinjauImpor(data, hasil.baris, pilihan, maks, (p, s) => l.p.baca(kunciSel(p, s))) : [];
  const ubah = pratinjau.filter(b => b.keadaan === 'isi' || b.keadaan === 'ganti');
  const hitung = (k: string) => pratinjau.filter(b => b.keadaan === k).length;
  const namaSiswa = new Map(siswa.map(s => [s.id, s.nama])), namaP = new Map(penilaian.map(p => [p.id, p.nama]));
  const simpan = () => {
    const n = l.tulis(ubah.map(b => ({ penilaianId: b.penilaianId, siswaId: b.siswaId, kolom: b.kolom, teks: b.teks })), { tunda: 0, sumber: 'impor' });
    tampil(x.diimpor(n), { urungkan: () => { l.urungkan(); } });
    tutup();
  };

  return <DialogResponsif buka setBuka={b => { if (!b) tutup(); }} lebar="lg" judul={x.judul} ket={x.ket}
    kaki={<><Tombol onClick={tutup}>{t.umum.batal}</Tombol><Tombol varian="utama" disabled={!ubah.length} onClick={simpan}>{x.simpan(ubah.length)}</Tombol></>}>
    <Isian label={x.berkas} type="file" accept=".xlsx,.csv,.txt" onChange={e => void pilihBerkas(e.target.files?.[0])} />
    <Galat teks={baca.galat} />
    {file && file.length > 1 && <Isian jenis="pilih" label={x.lembar} petunjuk={aktif === null ? x.pilihLembar(mapel.nama) : undefined} value={aktif === null ? '' : String(aktif)} onChange={e => { setAktif(Number(e.target.value)); setUbahan(new Map()); }}><option value="" disabled>-</option>{file.map((s, i) => <option key={i} value={String(i)}>{s.nama}</option>)}</Isian>}
    {data && !hasil && <Galat teks={x.tanpaNama} />}
    {hasil && <>
      <fieldset className="grid gap-3"><legend className="mb-2 text-sm font-semibold">{x.kolom}</legend>
        {hasil.kolom.map(k => <Isian key={k.j} jenis="pilih" label={x.kolomFile(k.judul || x.kolomKe(k.j + 1), k.contoh)} value={pilihan.get(k.j) ?? ''} onChange={e => setUbahan(new Map(ubahan).set(k.j, e.target.value))}>
          <option value="">{x.lewati}</option>
          {penilaian.flatMap(p => [<option key={`${p.id}n`} value={`${p.id}:n`}>{`${p.komponen.nama}: ${p.nama}`}</option>, <option key={`${p.id}r`} value={`${p.id}:r`}>{`${p.komponen.nama}: ${p.nama}, ${t.nilai.kisi.remedial.toLowerCase()}`}</option>])}
        </Isian>)}
      </fieldset>
      {ganda && <Galat teks={x.penilaianGanda} />}
      <div className="grid gap-1 text-sm text-muted-foreground">
        {hasil.tidakDikenal.length > 0 && <p>{x.tidakDikenal(daftarNama(hasil.tidakDikenal))}</p>}
        {hasil.ganda.length > 0 && <p className="text-warning">{x.namaGanda(daftarNama(hasil.ganda))}</p>}
        {hasil.tidakAda.length > 0 && <p>{x.tidakAda(daftarNama(hasil.tidakAda))}</p>}
      </div>
      {terpakai.length > 0 && !ganda && <section className="grid gap-2" aria-label={x.pratinjau}>
        <div className="flex flex-wrap gap-2">
          {([['isi', 'ok'], ['ganti', 'warn'], ['sama', ''], ['salah', 'bad']] as const).map(([k, nada]) => hitung(k) > 0 && <Badge key={k} variant="outline" className={NADA[nada]}>{x[k]}: {hitung(k)}</Badge>)}
        </div>
        {pratinjau.some(b => b.keadaan !== 'sama') ? <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border text-sm" tabIndex={0} aria-label={x.pratinjau}>
          {pratinjau.filter(b => b.keadaan !== 'sama').map(b => <li key={`${b.penilaianId}${b.siswaId}${b.kolom}`} className="flex justify-between gap-3 px-3 py-1.5">
            <span className="min-w-0 truncate">{namaSiswa.get(b.siswaId)}, {namaP.get(b.penilaianId)}{b.kolom === 'r' ? `, ${t.nilai.kisi.remedial.toLowerCase()}` : ''}</span>
            <span className={`shrink-0 tabular ${b.keadaan === 'salah' ? 'text-destructive line-through' : b.keadaan === 'ganti' ? 'text-warning' : ''}`}>{b.keadaan === 'ganti' ? x.dari(angka(b.lama!), b.teks) : b.teks}</span>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">{x.tidakAdaPerubahan}</p>}
      </section>}
    </>}
  </DialogResponsif>;
}

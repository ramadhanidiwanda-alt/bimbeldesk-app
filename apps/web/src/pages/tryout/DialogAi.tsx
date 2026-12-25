/* AI helpers: generate new questions, or tidy pasted raw questions. Results are drafts reviewed and edited before saving. */
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { post } from '../../api';
import { Alur, Galat, Isian, Tombol, useAksi } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { useT } from '@/i18n';
import { aiBisa, cekDraf, InfoKuota, keSoal, type Draf, type Soal, type StatusAi } from './bersama';
import { EditorSoal } from './EditorSoal';

type Mode = 'buat' | 'rapikan';
type Kesulitan = 'mudah' | 'sedang' | 'sulit';
interface DrafApi { teks: string; opsi: string[]; kunci: number | null; pembahasan: string | null; }

export function DialogAi({ buka, setBuka, mode, ai, onAiSelesai, mapelAwal, onSimpan }: {
  buka: boolean; setBuka: (b: boolean) => void; mode: Mode; ai: StatusAi | null; onAiSelesai: () => void;
  mapelAwal?: string | null; onSimpan: (soal: Soal[]) => Promise<boolean>;
}) {
  const t = useT();
  const a = t.tryout.ai;
  const minta = useAksi();
  const [mapel, setMapel] = useState(mapelAwal ?? '');
  const [jenjang, setJenjang] = useState('');
  const [topik, setTopik] = useState('');
  const [jumlah, setJumlah] = useState('10');
  const [kesulitan, setKesulitan] = useState<Kesulitan>('sedang');
  const [jumlahOpsi, setJumlahOpsi] = useState<'4' | '5'>('5');
  const [bahasa, setBahasa] = useState<'id' | 'en'>('id');
  const [catatan, setCatatan] = useState('');
  const [tempel, setTempel] = useState('');
  const [galatIsi, setGalatIsi] = useState<string | null>(null);
  const [draf, setDraf] = useState<Draf[] | null>(null);
  const [cek, setCek] = useState(false);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => { if (buka) { setDraf(null); setCek(false); setGalatIsi(null); minta.setGalat(null); if (mapelAwal) setMapel(mapelAwal); } }, [buka]); // eslint-disable-line react-hooks/exhaustive-deps

  const habis = !!ai && !aiBisa(ai, mode);
  const kirim = async () => {
    setGalatIsi(null);
    if (mode === 'buat' && (!mapel.trim() || !topik.trim())) { setGalatIsi(a.galatIsi); return; }
    if (mode === 'rapikan' && !tempel.trim()) { setGalatIsi(a.galatTempel); return; }
    const n = Math.min(20, Math.max(1, Number(jumlah) || 1));
    const r = await minta.jalankan(() => mode === 'buat'
      ? post<{ soal: DrafApi[] }>('/api/ai-soal/buat', { mapel: mapel.trim(), jenjang: jenjang.trim() || undefined, topik: topik.trim(), jumlah: n, kesulitan, jumlahOpsi: Number(jumlahOpsi), bahasa, catatan: catatan.trim() || undefined })
      : post<{ soal: DrafApi[] }>('/api/ai-soal/rapikan', { teks: tempel, bahasa }));
    onAiSelesai();
    if (r) setDraf(r.soal.map(s => ({ teks: s.teks, opsi: s.opsi, kunci: s.kunci, pembahasan: s.pembahasan, topik: mode === 'buat' ? topik.trim() || null : null })));
  };

  const belumKunci = (draf ?? []).filter(d => d.kunci === null).length;
  const simpan = async () => {
    if (!draf?.length) return;
    setCek(true);
    if (draf.some(d => cekDraf(d))) return;
    setSibuk(true);
    try { if (await onSimpan(draf.map(keSoal))) setBuka(false); } finally { setSibuk(false); }
  };

  const tinjau = draf !== null;
  return <DialogResponsif buka={buka} setBuka={setBuka} lebar="xl"
    judul={tinjau && draf.length ? a.tinjau(draf.length) : mode === 'buat' ? a.buatJudul : a.rapikanJudul}
    ket={tinjau && draf.length ? a.tinjauKet : mode === 'buat' ? a.buatKet : a.rapikanKet}
    kaki={tinjau
      ? <>
        <Tombol onClick={() => setDraf(null)}>{a.mulaiUlang}</Tombol>
        <Tombol varian="utama" sibuk={sibuk} disabled={!draf.length} onClick={() => void simpan()}>{a.simpanSemua(draf.length)}</Tombol>
      </>
      : <>
        <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
        <Tombol varian="utama" sibuk={minta.sibuk} disabled={habis} onClick={() => void kirim()}>{mode === 'buat' ? a.buat : a.rapikan}</Tombol>
      </>}>
    {!tinjau && <>
      <InfoKuota ai={ai} jenis={mode} />
      {mode === 'buat' ? <div className="grid gap-4 sm:grid-cols-2">
        <Isian label={a.mapel} value={mapel} onChange={e => setMapel(e.target.value)} maxLength={80} />
        <Isian label={a.jenjang} placeholder={a.jenjangContoh} value={jenjang} onChange={e => setJenjang(e.target.value)} maxLength={40} />
        <div className="sm:col-span-2"><Isian label={a.topik} placeholder={a.topikContoh} value={topik} onChange={e => setTopik(e.target.value)} maxLength={120} /></div>
        <Isian label={a.jumlah} type="number" inputMode="numeric" min={1} max={20} value={jumlah} onChange={e => setJumlah(e.target.value)} />
        <div className="grid gap-1.5"><span className="text-sm font-medium">{a.jumlahOpsi}</span>
          <Alur label={a.jumlahOpsi} value={jumlahOpsi} onChange={setJumlahOpsi} pilihan={[{ nilai: '4', label: '4 (A–D)' }, { nilai: '5', label: '5 (A–E)' }]} /></div>
        <div className="grid gap-1.5 sm:col-span-2"><span className="text-sm font-medium">{a.kesulitan}</span>
          <Alur label={a.kesulitan} value={kesulitan} onChange={setKesulitan} pilihan={[{ nilai: 'mudah', label: a.mudah }, { nilai: 'sedang', label: a.sedang }, { nilai: 'sulit', label: a.sulit }]} /></div>
        <div className="grid gap-1.5 sm:col-span-2"><span className="text-sm font-medium">{a.bahasa}</span>
          <Alur label={a.bahasa} value={bahasa} onChange={setBahasa} pilihan={[{ nilai: 'id', label: a.bahasaId }, { nilai: 'en', label: a.bahasaEn }]} /></div>
        <div className="sm:col-span-2"><Isian jenis="teks-panjang" label={a.catatan} placeholder={a.catatanContoh} value={catatan} onChange={e => setCatatan(e.target.value)} maxLength={500} rows={2} /></div>
      </div> : <>
        <Isian jenis="teks-panjang" label={a.tempel} placeholder={a.tempelContoh} value={tempel} onChange={e => setTempel(e.target.value)} maxLength={20000} rows={10} className="font-mono text-sm" />
        <div className="grid gap-1.5"><span className="text-sm font-medium">{a.bahasa}</span>
          <Alur label={a.bahasa} value={bahasa} onChange={setBahasa} pilihan={[{ nilai: 'id', label: a.bahasaId }, { nilai: 'en', label: a.bahasaEn }]} /></div>
      </>}
      {minta.sibuk && <p className="text-sm text-muted-foreground" role="status">{a.membuat}</p>}
      <Galat teks={galatIsi ?? minta.galat} />
    </>}

    {tinjau && <>
      {draf.length === 0 && <p className="text-sm text-muted-foreground">{a.kosongHasil}</p>}
      {belumKunci > 0 && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{a.belumAdaKunci(belumKunci)}</p>}
      <ol className="grid gap-4">
        {draf.map((d, i) => <li key={i} className="grid gap-3 rounded-xl border p-3 md:p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{a.draftKe(i + 1)}</h3>
            <Tombol kecil varian="hantu" onClick={() => setDraf(draf.filter((_, j) => j !== i))}><Trash2 className="size-4" />{a.buang}</Tombol>
          </div>
          <EditorSoal ringkas nilai={d} onUbah={n => setDraf(draf.map((x, j) => (j === i ? n : x)))} tampilGalat={cek}
            ai={aiBisa(ai, 'pembahasan')} onAiSelesai={onAiSelesai} />
        </li>)}
      </ol>
    </>}
  </DialogResponsif>;
}

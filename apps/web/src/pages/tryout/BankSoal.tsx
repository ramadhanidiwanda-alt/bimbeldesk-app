/* Question bank: reusable questions for all tryouts. Filter, add (manual or AI), edit, remove. */
import { useMemo, useState } from 'react';
import { BookCopy, Library, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { hapus, patch, pesanGalat, post } from '../../api';
import { Data, Galat, Isian, Konfirmasi, Kosong, Layar, Tombol, useData, useToast } from '../../ui';
import { pilihKolom, TabelData, type ColumnDef } from '@/components/pola/TabelData';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useT } from '@/i18n';
import { aiBisa, InfoKuota, KonfirmasiTerkendali, keDraf, TampilSoal, useAi, type Soal, type SoalBank } from './bersama';
import { DialogSoal } from './EditorSoal';
import { DialogAi } from './DialogAi';
import { kolomBank, MetaSoal, saringBank } from './AmbilBank';
import { DialogBankSiap } from './BankSiap';

export default function BankSoal() {
  const t = useT();
  const b = t.tryout.bank;
  const { tampil } = useToast();
  const x = t.tryout.tabel;
  const hasil = useData<SoalBank[]>('/api/bank-soal');
  const ai = useAi();
  const [baru, setBaru] = useState(false);
  const [ubah, setUbah] = useState<SoalBank | null>(null);
  const [arsip, setArsip] = useState<SoalBank | null>(null);
  const [aiMode, setAiMode] = useState<'buat' | 'rapikan' | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [siap, setSiap] = useState(false);
  const [mapel, setMapel] = useState('');
  const [jenjang, setJenjang] = useState('');
  const aiAda = !!ai.data?.tersedia;

  const jalankan = async (fn: () => Promise<unknown>) => {
    setGalat(null);
    try { await fn(); return true; } catch (e) { setGalat(pesanGalat(e)); return false; }
  };
  const simpanBaru = async (s: Soal) => {
    const ok = await jalankan(() => post('/api/bank-soal', { ...s, mapel: mapel.trim() || undefined, jenjang: jenjang.trim() || undefined, sumber: 'manual' }));
    if (ok) { tampil(t.tryout.editor.tersimpan); await hasil.muat(); }
    return ok;
  };
  const simpanUbah = async (s: Soal) => {
    if (!ubah) return false;
    const ok = await jalankan(() => patch(`/api/bank-soal/${ubah.id}`, { ...s, mapel: mapel.trim() || null, jenjang: jenjang.trim() || null }));
    if (ok) { tampil(t.tryout.editor.tersimpan); await hasil.muat(); }
    return ok;
  };
  const simpanAi = async (soal: Soal[]) => {
    const ok = await jalankan(async () => { for (const s of soal) await post('/api/bank-soal', { ...s, sumber: 'ai' }); });
    if (ok) { tampil(t.tryout.editor.ditambah(soal.length)); await hasil.muat(); }
    return ok;
  };
  const bukaBaru = () => { setMapel(''); setJenjang(''); setBaru(true); };
  const bukaUbah = (s: SoalBank) => { setMapel(s.mapel ?? ''); setJenjang(s.jenjang ?? ''); setUbah(s); };

  const menu = (s: SoalBank) => <DropdownMenu>
    <DropdownMenuTrigger asChild><Tombol varian="hantu" kecil aria-label={t.tryout.detail.aksiLain} className="size-8 p-0"><MoreHorizontal className="size-4" /></Tombol></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => bukaUbah(s)}><Pencil />{b.ubah}</DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => setArsip(s)}><Trash2 />{b.arsip}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
  const kolom = useMemo<ColumnDef<SoalBank>[]>(() => [
    pilihKolom<SoalBank>(),
    ...kolomBank(t),
    { id: 'aksi', enableSorting: false, enableHiding: false, header: () => <span className="sr-only">{x.aksi}</span>, cell: ({ row: { original: s } }) => menu(s) },
  ], [t]);

  const ekstra = <div className="grid gap-4 sm:grid-cols-2">
    <Isian label={t.tryout.editor.mapel} value={mapel} onChange={e => setMapel(e.target.value)} maxLength={80} />
    <Isian label={t.tryout.editor.jenjang} placeholder={t.tryout.editor.jenjangContoh} value={jenjang} onChange={e => setJenjang(e.target.value)} maxLength={40} />
  </div>;

  return <Layar judul={b.judul} ket={b.ket} kembali="/tryout" kembaliTeks={b.kembali} lebar="penuh"
    aksi={<>
      <Tombol onClick={() => setSiap(true)}><BookCopy className="size-4" />{t.bankSiap.tombol}</Tombol>
      {aiAda && <Tombol onClick={() => setAiMode('buat')} disabled={!aiBisa(ai.data, 'buat')}><Sparkles className="size-4" />{t.tryout.soal.ai}</Tombol>}
      {aiAda && <Tombol onClick={() => setAiMode('rapikan')} disabled={!aiBisa(ai.data, 'rapikan')}><WandSparkles className="size-4" />{t.tryout.soal.rapikan}</Tombol>}
      <Tombol varian="utama" onClick={bukaBaru}><Plus className="size-4" />{b.tambah}</Tombol>
    </>}>
    <InfoKuota ai={ai.data} />
    <Galat teks={galat} />
    <Data hasil={hasil} kosong={d => d.length === 0}
      kosongTampil={<Kosong ikon={Library} judul={b.kosong} ket={b.kosongKet} aksi={<div className="flex flex-wrap justify-center gap-2">
        <Tombol varian="utama" onClick={bukaBaru}><Plus className="size-4" />{b.tambah}</Tombol>
        <Tombol onClick={() => setSiap(true)}><BookCopy className="size-4" />{t.bankSiap.kosongAjak}</Tombol>
      </div>} />}>
      {d => <>{d.length >= 2000 && <p role="status" className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{x.batasBank(2000)}</p>}<TabelData data={d} kolom={kolom} idBaris={s => s.id} simpanKe="tryout-bank"
        urutAwal={[{ id: 'dibuatPada', desc: true }]} sembunyiAwal={['jenjang', 'opsi']}
        cari={{ placeholder: b.cari, kolom: ['teks', 'mapel', 'topik', 'jenjang'] }} saring={saringBank(t)}
        onBaris={bukaUbah}
        kaki={r => b.jumlah(r.length)}
        aksiMassal={(dipilih, bersihkan) => <Konfirmasi bahaya pesan={x.arsipMassalTanya(dipilih.length)} yaLabel={x.arsipMassal(dipilih.length)}
          onYa={async () => {
            let n = 0;
            await jalankan(async () => { for (const s of dipilih) { await hapus(`/api/bank-soal/${s.id}`); n++; } });
            if (n) tampil(x.arsipMassalToast(n));
            bersihkan(); await hasil.muat();
          }}>
          {minta => <Tombol kecil varian="bahaya" onClick={minta}><Trash2 className="size-4" />{x.arsipMassal(dipilih.length)}</Tombol>}
        </Konfirmasi>}
        ekspor={{ nama: x.berkasBank, kolom: [
          { judul: x.teksSoal, nilai: s => s.teks }, ...['A', 'B', 'C', 'D', 'E'].map((l, i) => ({ judul: l, nilai: (s: SoalBank) => s.opsi[i] ?? '' })),
          { judul: x.kunci, nilai: s => 'ABCDE'[s.kunci] ?? '' }, { judul: t.tryout.editor.pembahasan, nilai: s => s.pembahasan ?? '' },
          { judul: x.mapel, nilai: s => s.mapel ?? '' }, { judul: x.topik, nilai: s => s.topik ?? '' }, { judul: x.jenjang, nilai: s => s.jenjang ?? '' },
          { judul: x.sumber, nilai: s => b.sumber[s.sumber] ?? s.sumber }, { judul: x.dibuat, nilai: s => s.dibuatPada.slice(0, 10) },
        ] }}
        kartu={s => <div className="rounded-xl border bg-card p-4 pr-12 shadow-xs">
          <TampilSoal s={s} aksi={menu(s)}><MetaSoal s={s} /></TampilSoal>
        </div>} /></>}
    </Data>

    <DialogSoal buka={baru} setBuka={setBaru} judul={t.tryout.editor.judulBaru} onSimpan={simpanBaru} ekstra={ekstra} ai={aiBisa(ai.data, 'pembahasan')} onAiSelesai={() => void ai.muat()} />
    <DialogSoal buka={!!ubah} setBuka={v => { if (!v) setUbah(null); }} awal={ubah ? keDraf(ubah) : null} judul={t.tryout.editor.judulUbah} onSimpan={simpanUbah} ekstra={ekstra} ai={aiBisa(ai.data, 'pembahasan')} onAiSelesai={() => void ai.muat()} />
    {aiMode && <DialogAi buka={!!aiMode} setBuka={v => { if (!v) setAiMode(null); }} mode={aiMode} ai={ai.data} onAiSelesai={() => void ai.muat()} onSimpan={simpanAi} />}
    <DialogBankSiap buka={siap} setBuka={setSiap} onSelesai={(baru, ada) => { tampil(t.bankSiap.salinToast(baru, ada)); void hasil.muat(); }} />
    <KonfirmasiTerkendali buka={!!arsip} setBuka={v => { if (!v) setArsip(null); }} pesan={b.arsipTanya} yaLabel={b.arsip} bahaya
      onYa={async () => { if (!arsip) return; if (await jalankan(() => hapus(`/api/bank-soal/${arsip.id}`))) { tampil(b.arsipToast); await hasil.muat(); } }} />
  </Layar>;
}

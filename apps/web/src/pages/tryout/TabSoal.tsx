/* Questions tab: questions per section, add (manual, Excel, bank, AI), edit, reorder, delete. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, FileSpreadsheet, FileQuestion, Library, MoreHorizontal, PenLine, Pencil, Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { hapus, patch, pesanGalat, post } from '../../api';
import { Bagian, Galat, Kosong, Tombol, useToast } from '../../ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useT } from '@/i18n';
import { aiBisa, InfoKuota, KonfirmasiTerkendali, keDraf, TampilSoal, useAi, type Soal, type SoalTryout, type TryoutDetail } from './bersama';
import { DialogSoal } from './EditorSoal';
import { ImporSoal } from './ImporSoal';
import { AmbilBank } from './AmbilBank';
import { DialogAi } from './DialogAi';

type Dialog = { jenis: 'manual' | 'impor' | 'bank' | 'buat' | 'rapikan'; bagianId: string } | { jenis: 'ubah'; soal: SoalTryout } | { jenis: 'hapus'; soal: SoalTryout } | null;

export function TabSoal({ d, muat }: { d: TryoutDetail; muat: () => Promise<void> }) {
  const t = useT();
  const s = t.tryout.soal;
  const { tampil } = useToast();
  const ai = useAi();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const terkunci = d.sudahDikerjakan;
  const aiAda = !!ai.data?.tersedia;
  const aiHabis = !aiBisa(ai.data, 'pembahasan');
  const tutup = (b: boolean) => { if (!b) setDialog(null); };
  const bagianId = dialog && 'bagianId' in dialog ? dialog.bagianId : '';

  const jalankan = async (fn: () => Promise<unknown>, toast?: string) => {
    setGalat(null);
    try { await fn(); if (toast) tampil(toast); await muat(); return true; } catch (e) { setGalat(pesanGalat(e)); return false; }
  };
  const tambah = (soal: Soal[], sumber: 'manual' | 'ai', simpanKeBank = true) =>
    jalankan(() => post(`/api/tryout/${d.id}/soal`, { bagianId, soal, sumber, simpanKeBank, mapel: d.mapel ?? undefined }), t.tryout.editor.ditambah(soal.length));

  let nomor = 0;
  const total = d.bagian.reduce((n, b) => n + b.soal.length, 0);

  const menuTambah = (id: string) => <DropdownMenu>
    <DropdownMenuTrigger asChild><Tombol kecil varian={total === 0 ? 'utama' : 'biasa'} disabled={terkunci}><Plus className="size-4" />{s.tambah}</Tombol></DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={() => setDialog({ jenis: 'manual', bagianId: id })}><PenLine />{s.manual}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setDialog({ jenis: 'impor', bagianId: id })}><FileSpreadsheet />{s.impor}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setDialog({ jenis: 'bank', bagianId: id })}><Library />{s.bank}</DropdownMenuItem>
      {aiAda && <><DropdownMenuSeparator />
        <DropdownMenuItem disabled={!aiBisa(ai.data, 'buat')} onSelect={() => setDialog({ jenis: 'buat', bagianId: id })}><Sparkles />{s.ai}</DropdownMenuItem>
        <DropdownMenuItem disabled={!aiBisa(ai.data, 'rapikan')} onSelect={() => setDialog({ jenis: 'rapikan', bagianId: id })}><WandSparkles />{s.rapikan}</DropdownMenuItem>
      </>}
    </DropdownMenuContent>
  </DropdownMenu>;

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
    <Galat teks={galat} />
    <InfoKuota ai={ai.data} />
    {total === 0 && d.bagian.length === 1 && <Kosong ikon={FileQuestion} judul={s.kosongSemua} ket={s.kosongSemuaKet} aksi={d.bagian[0] && menuTambah(d.bagian[0].id)} />}
    {(total > 0 || d.bagian.length > 1) && d.bagian.map(b => <Bagian key={b.id} judul={b.judul} ket={`${t.tryout.jumlahSoal(b.soal.length)}, ${t.tryout.menit(b.durasiMenit)}`} aksi={menuTambah(b.id)} isiClassName="p-0 md:p-0">
      {b.soal.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-foreground md:px-5">{s.bagianKosong}</p> :
        <ol className="divide-y">
          {b.soal.map((q, i) => {
            nomor++;
            const n = nomor;
            return <li key={q.id} className="px-4 py-4 md:px-5">
              <TampilSoal nomor={n} s={q} aksi={<DropdownMenu>
                <DropdownMenuTrigger asChild><Tombol varian="hantu" kecil aria-label={s.aksi(n)} className="size-8 p-0"><MoreHorizontal className="size-4" /></Tombol></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setDialog({ jenis: 'ubah', soal: q })}><Pencil />{s.ubah}</DropdownMenuItem>
                  {!terkunci && i > 0 && <DropdownMenuItem onSelect={() => void jalankan(() => post(`/api/tryout-soal/${q.id}/geser`, { arah: 'naik' }))}><ArrowUp />{s.naik}</DropdownMenuItem>}
                  {!terkunci && i < b.soal.length - 1 && <DropdownMenuItem onSelect={() => void jalankan(() => post(`/api/tryout-soal/${q.id}/geser`, { arah: 'turun' }))}><ArrowDown />{s.turun}</DropdownMenuItem>}
                  {!terkunci && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setDialog({ jenis: 'hapus', soal: q })}><Trash2 />{s.hapus}</DropdownMenuItem></>}
                </DropdownMenuContent>
              </DropdownMenu>} />
            </li>;
          })}
        </ol>}
    </Bagian>)}

    <DialogSoal buka={dialog?.jenis === 'manual'} setBuka={tutup} judul={t.tryout.editor.judulBaru} pilihanBank ai={aiAda && !aiHabis} onAiSelesai={() => void ai.muat()}
      onSimpan={(q, bank) => tambah([q], 'manual', bank)} />
    <DialogSoal buka={dialog?.jenis === 'ubah'} setBuka={tutup} judul={t.tryout.editor.judulUbah} awal={dialog?.jenis === 'ubah' ? keDraf(dialog.soal) : null}
      ai={aiAda && !aiHabis} onAiSelesai={() => void ai.muat()}
      catatan={terkunci ? <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t.tryout.editor.ubahSetelahMulaiKet}</p> : undefined}
      onSimpan={q => dialog?.jenis === 'ubah' ? jalankan(() => patch(`/api/tryout-soal/${dialog.soal.id}`, q), t.tryout.editor.tersimpan) : Promise.resolve(false)} />
    {dialog?.jenis === 'impor' && <ImporSoal buka setBuka={tutup} tryoutId={d.id} bagianId={bagianId} onSelesai={n => { tampil(t.tryout.editor.ditambah(n)); void muat(); }} />}
    {dialog?.jenis === 'bank' && <AmbilBank buka setBuka={tutup} tryoutId={d.id} bagianId={bagianId} onSelesai={n => { tampil(t.tryout.editor.ditambah(n)); void muat(); }} />}
    {(dialog?.jenis === 'buat' || dialog?.jenis === 'rapikan') && <DialogAi buka setBuka={tutup} mode={dialog.jenis} ai={ai.data} onAiSelesai={() => void ai.muat()} mapelAwal={d.mapel}
      onSimpan={soal => tambah(soal, 'ai')} />}
    <KonfirmasiTerkendali buka={dialog?.jenis === 'hapus'} setBuka={tutup} pesan={s.hapusTanya} yaLabel={s.hapus} bahaya
      onYa={async () => { if (dialog?.jenis === 'hapus') await jalankan(() => hapus(`/api/tryout-soal/${dialog.soal.id}`), s.dihapusToast); }} />
  </div>;
}

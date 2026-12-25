/* Question editor: text, 2 to 5 options (tap a letter to mark the key), explanation, topic. Used for manual questions, edits and AI drafts. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import { post } from '../../api';
import { Galat, Isian, Tombol, useAksi, useToast } from '../../ui';
import { DialogResponsif } from '@/components/pola/DialogResponsif';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { cekDraf, drafKosong, huruf, keSoal, type Draf, type Soal } from './bersama';
import { AlatRumus, Pratinjau, useSasaran } from '@/components/soal/AlatRumus';
import { adaFormat } from '@/components/soal/TeksSoal';

export function EditorSoal({ nilai, onUbah, tampilGalat, ai, onAiSelesai, ringkas }: {
  nilai: Draf; onUbah: (d: Draf) => void; /** show validation errors (after a save attempt) */ tampilGalat?: boolean;
  /** AI is available: show "write the explanation with AI" */ ai?: boolean; onAiSelesai?: () => void; /** fewer captions (AI review list) */ ringkas?: boolean;
}) {
  const t = useT();
  const e = t.tryout.editor;
  const { tampil } = useToast();
  const tulis = useAksi();
  const idPembahasan = useId();
  const idTeks = useId();
  const refTeks = useRef<HTMLTextAreaElement>(null);
  const { ref: sasaran, daftar } = useSasaran();
  const setTeks = (v: string) => ubah({ teks: v });
  const galat = tampilGalat ? cekDraf(nilai) : null;
  // The toolbar calls setters captured when a field got focus: read the latest draft, not that render's.
  const terkini = useRef(nilai);
  terkini.current = nilai;
  const ubah = (p: Partial<Draf>) => onUbah({ ...terkini.current, ...p });
  const ubahOpsi = (i: number, v: string) => ubah({ opsi: terkini.current.opsi.map((o, j) => (j === i ? v : o)) });
  const hapusOpsi = (i: number) => {
    const k = nilai.kunci;
    ubah({ opsi: nilai.opsi.filter((_, j) => j !== i), kunci: k === null || k === i ? null : k > i ? k - 1 : k });
  };
  const bisaPembahasan = cekDraf({ ...nilai, pembahasan: null }) === null;
  const tulisPembahasan = async () => {
    const s = keSoal(nilai);
    const r = await tulis.jalankan(() => post<{ pembahasan: string }>('/api/ai-soal/pembahasan', { teks: s.teks, opsi: s.opsi, kunci: s.kunci }));
    onAiSelesai?.();
    if (r) { ubah({ pembahasan: r.pembahasan }); tampil(t.tryout.ai.pembahasanToast); }
  };

  return <div className="grid min-w-0 gap-4">
    <AlatRumus sasaran={sasaran} cadangan={() => refTeks.current ? { el: refTeks.current, set: setTeks } : null}
      className="sticky -top-1 z-10 -mx-1 bg-background/95 px-1 py-1 backdrop-blur supports-[backdrop-filter]:bg-background/80" />

    <div className="grid gap-1.5">
      <Label htmlFor={idTeks} className="text-sm font-medium">{e.teks}</Label>
      <Textarea ref={refTeks} id={idTeks} placeholder={e.teksContoh} value={nilai.teks} rows={ringkas ? 2 : 3} {...daftar(setTeks)}
        onChange={ev => setTeks(ev.target.value)} aria-invalid={galat === 'teks' || undefined} className="bg-card" />
      {adaFormat(nilai.teks) && <Pratinjau teks={nilai.teks} />}
      {galat === 'teks' && <p className="text-sm text-destructive">{e.galatTeks}</p>}
    </div>

    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 text-sm font-medium">{e.opsi}</legend>
      {!ringkas && <p className="-mt-1 text-sm text-muted-foreground">{e.opsiKet}</p>}
      <div role="radiogroup" aria-label={e.opsi} className="grid gap-2">
        {nilai.opsi.map((o, i) => {
          const benar = nilai.kunci === i;
          return <div key={i} className={cn('grid gap-1 rounded-lg border p-1.5', benar ? 'border-success/50 bg-success-soft/50' : 'bg-card')}><div className="flex items-start gap-2">
            <button type="button" role="radio" aria-checked={benar} aria-label={e.tandaiBenar(huruf(i))} onClick={() => ubah({ kunci: i })}
              className={cn('grid size-9 shrink-0 place-items-center rounded-md border text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                benar ? 'border-success bg-success text-white' : 'bg-muted/50 text-muted-foreground hover:bg-accent')}>
              {benar ? <Check className="size-4" aria-hidden /> : huruf(i)}
            </button>
            <Textarea aria-label={e.opsiKe(huruf(i))} value={o} rows={1} onChange={ev => ubahOpsi(i, ev.target.value)} {...daftar(v => ubahOpsi(i, v))}
              className="min-h-9 flex-1 resize-y border-0 bg-transparent px-1 py-1.5 shadow-none focus-visible:ring-0" />
            {nilai.opsi.length > 2 && <Tombol varian="hantu" kecil aria-label={e.hapusOpsi(huruf(i))} onClick={() => hapusOpsi(i)} className="size-9 shrink-0 p-0"><X className="size-4" /></Tombol>}
          </div>{adaFormat(o) && <Pratinjau teks={o} className="ml-11" />}</div>;
        })}
      </div>
      {nilai.opsi.length < 5 && <Tombol kecil varian="hantu" className="w-fit" onClick={() => ubah({ opsi: [...nilai.opsi, ''] })}><Plus className="size-4" />{e.tambahOpsi}</Tombol>}
      {galat === 'opsi' && <p className="text-sm text-destructive">{e.galatOpsi}</p>}
      {galat === 'kunci' && <p className="text-sm text-destructive">{e.galatKunci}</p>}
    </fieldset>

    <div className="grid gap-1.5">
      <div className="flex items-end justify-between gap-2">
        <Label htmlFor={idPembahasan} className="text-sm font-medium">{e.pembahasan}</Label>
        {ai && <Tombol kecil varian="hantu" sibuk={tulis.sibuk} disabled={!bisaPembahasan} onClick={() => void tulisPembahasan()}><Sparkles className="size-4" />{e.buatPembahasan}</Tombol>}
      </div>
      <Textarea id={idPembahasan} value={nilai.pembahasan ?? ''} rows={ringkas ? 2 : 3} onChange={ev => ubah({ pembahasan: ev.target.value })} {...daftar(v => ubah({ pembahasan: v }))} className="bg-card" />
      {adaFormat(nilai.pembahasan) && <Pratinjau teks={nilai.pembahasan} />}
      {!ringkas && <p className="text-sm text-muted-foreground">{e.pembahasanKet}</p>}
      <Galat teks={tulis.galat} />
    </div>

    <Isian label={e.topik} value={nilai.topik ?? ''} onChange={ev => ubah({ topik: ev.target.value })} petunjuk={ringkas ? undefined : e.topikKet} maxLength={120} />
  </div>;
}

/** Dialog for writing a new question or editing one. `onSimpan` returns true when saved (the dialog then closes). */
export function DialogSoal({ buka, setBuka, awal, judul, onSimpan, pilihanBank, ai, onAiSelesai, ekstra, catatan }: {
  buka: boolean; setBuka: (b: boolean) => void; awal?: Draf | null; judul: string;
  onSimpan: (s: Soal, simpanKeBank: boolean) => Promise<boolean>;
  /** show the "also save to the question bank" checkbox */ pilihanBank?: boolean;
  ai?: boolean; onAiSelesai?: () => void; /** extra fields above the editor (subject, level) */ ekstra?: ReactNode; catatan?: ReactNode;
}) {
  const t = useT();
  const e = t.tryout.editor;
  const [d, setD] = useState<Draf>(awal ?? drafKosong());
  const [cek, setCek] = useState(false);
  const [bank, setBank] = useState(true);
  const [sibuk, setSibuk] = useState(false);
  // Reset only when the dialog opens (`awal` may be a new object on every render).
  useEffect(() => { if (buka) { setD(awal ?? drafKosong()); setCek(false); } }, [buka]); // eslint-disable-line react-hooks/exhaustive-deps

  const simpan = async () => {
    setCek(true);
    if (cekDraf(d)) return;
    setSibuk(true);
    try { if (await onSimpan(keSoal(d), bank)) setBuka(false); } finally { setSibuk(false); }
  };

  return <DialogResponsif buka={buka} setBuka={setBuka} judul={judul} lebar="lg"
    kaki={<>
      <Tombol onClick={() => setBuka(false)}>{t.umum.batal}</Tombol>
      <Tombol varian="utama" sibuk={sibuk} onClick={() => void simpan()}>{e.simpan}</Tombol>
    </>}>
    {catatan}
    {ekstra}
    <EditorSoal nilai={d} onUbah={setD} tampilGalat={cek} ai={ai} onAiSelesai={onAiSelesai} />
    {pilihanBank && <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={bank} onCheckedChange={v => setBank(v === true)} />{e.simpanBank}
    </label>}
  </DialogResponsif>;
}

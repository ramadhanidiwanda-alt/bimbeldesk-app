/* Shared types, helpers and small components for the tryout pages (staff side). API shapes follow the tryout contract. */
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { Link } from 'react-router';
import { NADA, useData, useSaya } from '../../ui';
import { TeksSoal, gambarStaf } from '@/components/soal/TeksSoal';

export interface Soal { teks: string; opsi: string[]; kunci: number; pembahasan: string | null; topik: string | null; }
/** A question being edited or an AI draft: the key may still be missing. */
export interface Draf { teks: string; opsi: string[]; kunci: number | null; pembahasan: string | null; topik: string | null; }
export interface SoalTryout extends Soal { id: string; urutan: number; asalSoalId: string | null; }
export interface BagianTryout { id: string; urutan: number; judul: string; durasiMenit: number; soal: SoalTryout[]; }
export type StatusTryout = 'draf' | 'dibuka' | 'ditutup';
export type StatusPeserta = 'belum' | 'mengerjakan' | 'selesai';
export type TampilHasil = 'langsung' | 'setelah_ditutup' | 'tidak';
export interface Peserta { id: string; muridId: string | null; calonMuridId?: string | null; nama: string; jenjang: string | null; status: StatusPeserta; terkunci: boolean; mulaiPada: string | null; selesaiPada: string | null; }
export interface TryoutDetail {
  id: string; judul: string; mapel: string | null; petunjuk: string | null; status: StatusTryout; tautan: string;
  acakSoal: boolean; acakOpsi: boolean; tampilHasil: TampilHasil; tampilPembahasan: boolean; poinBenar: number; poinSalah: number; poinKosong: number;
  dibukaPada: string | null; ditutupPada: string | null; hasilDibagikanPada: string | null; sudahDikerjakan: boolean; terbukaUmum?: boolean;
  bagian: BagianTryout[]; peserta: Peserta[];
}
export interface TryoutRingkas {
  id: string; judul: string; mapel: string | null; status: StatusTryout; jumlahSoal: number; jumlahPeserta: number; selesai: number;
  dibuatPada: string; dibukaPada: string | null; ditutupPada: string | null; hasilDibagikanPada: string | null;
}
export interface BarisPeringkat { pesertaId: string; muridId: string | null; nama: string; peringkat: number; skor: number; nilai: number; benar: number; salah: number; kosong: number; durasiDetik: number; selesaiPada: string; }
export interface Analisis { soalId: string; nomor: number; bagian: string; topik: string | null; teks: string; kunci: number; opsi: string[]; jumlahJawab: number; persenBenar: number; pilihan: number[]; kosong: number; }
export interface Hasil { jumlahSoal: number; skorMaks: number; peringkat: BarisPeringkat[]; belumSelesai: { pesertaId: string; nama: string; status: StatusPeserta }[]; analisis: Analisis[]; }
export interface SoalBank { id: string; mapel: string | null; topik: string | null; jenjang: string | null; teks: string; opsi: string[]; kunci: number; pembahasan: string | null; sumber: string; dibuatPada: string; }
export interface Pilihan { kelas: { id: string; judul: string; muridIds: string[] }[]; murid: { id: string; nama: string; jenjang: string | null }[]; }
export type JenisAi = 'buat' | 'rapikan' | 'pembahasan';
export interface StatusAi {
  tersedia: boolean; sisaHariIni: number; batasHarian: number;
  /** Billing on: free allowance this month, then credit. */ berbayar: boolean;
  /** Whether each action can run now (daily limit, and with billing on also allowance or credit). */ bisa: Record<JenisAi, boolean>;
  /** the institution's own AI key is used: the provider's name */ kunciSendiri?: string;
  gratis?: { batas: number; terpakai: number; sisa: number }; /** null for tutors */ saldo?: number | null; biaya?: Record<JenisAi, number>;
}
/** AI is configured and this action can run now. */
export const aiBisa = (ai: StatusAi | null | undefined, jenis: JenisAi) => !!ai?.tersedia && !!ai.bisa?.[jenis];

export const HURUF = ['A', 'B', 'C', 'D', 'E'] as const;
export const huruf = (i: number | null | undefined) => (i === null || i === undefined ? '-' : HURUF[i] ?? '?');
export const drafKosong = (): Draf => ({ teks: '', opsi: ['', '', '', ''], kunci: null, pembahasan: null, topik: null });
export const keDraf = (s: Soal): Draf => ({ teks: s.teks, opsi: [...s.opsi], kunci: s.kunci, pembahasan: s.pembahasan, topik: s.topik });

/** Check a draft; returns the error kind, or null when it can be saved. Empty trailing options are dropped first. */
export function cekDraf(d: Draf): 'teks' | 'opsi' | 'kunci' | null {
  if (!d.teks.trim()) return 'teks';
  const isi = d.opsi.map(o => o.trim());
  if (isi.filter(Boolean).length < 2 || isi.some((o, i) => !o && isi.slice(i + 1).some(Boolean))) return 'opsi';
  if (d.kunci === null || !isi[d.kunci]) return 'kunci';
  return null;
}
/** A checked draft as an API question (empty options removed; the key keeps pointing at the same option). */
export function keSoal(d: Draf): Soal {
  const opsi = d.opsi.map(o => o.trim()).filter(Boolean);
  return { teks: d.teks.trim(), opsi, kunci: d.kunci ?? 0, pembahasan: d.pembahasan?.trim() || null, topik: d.topik?.trim() || null };
}

const NADA_TRYOUT: Record<StatusTryout, keyof typeof NADA> = { draf: 'warn', dibuka: 'ok', ditutup: '' };
export function StatusTryoutBadge({ s }: { s: StatusTryout }) {
  const t = useT();
  return <Badge variant="outline" className={cn('font-medium', NADA[NADA_TRYOUT[s]])}>{t.tryout.status[s] ?? s}</Badge>;
}
const NADA_PESERTA: Record<StatusPeserta, keyof typeof NADA> = { belum: '', mengerjakan: 'info', selesai: 'ok' };
export function StatusPesertaBadge({ s }: { s: StatusPeserta }) {
  const t = useT();
  return <Badge variant="outline" className={cn('font-medium', NADA[NADA_PESERTA[s]])}>{t.tryout.statusPeserta[s] ?? s}</Badge>;
}

/** Status of the AI helpers (availability and remaining daily quota). */
export const useAi = () => useData<StatusAi>('/api/ai-soal');

export function InfoKuota({ ai, jenis }: { ai: StatusAi | null; /** the action about to run; absent = AI in general */ jenis?: JenisAi }) {
  const t = useT();
  const a = t.tryout.ai;
  const { pengelola } = useSaya();
  if (!ai?.tersedia) return null;
  const teks = (isi: ReactNode, bahaya = false) => <p className={cn('text-sm', bahaya ? 'text-destructive' : 'text-muted-foreground')}>{isi}</p>;
  if (ai.sisaHariIni <= 0) return teks(a.habis, true);
  if (ai.kunciSendiri !== undefined) return teks(t.kunciAi.dipakai(ai.kunciSendiri));
  if (!ai.berbayar || !ai.gratis) return teks(a.sisa(ai.sisaHariIni, ai.batasHarian));
  if (ai.gratis.sisa > 0) return teks(a.gratisSisa(ai.gratis.sisa, ai.gratis.batas));
  // A plan without a monthly allowance (lifetime) has nothing that could be "used up".
  const adaJatah = ai.gratis.batas > 0;
  const bisa = jenis ? ai.bisa[jenis] : Object.values(ai.bisa).some(Boolean);
  if (bisa) return teks(jenis && ai.biaya ? a.pakaiKredit(ai.biaya[jenis], ai.saldo ?? null, adaJatah) : a.adaKredit(ai.saldo ?? null, adaJatah));
  return teks(<>{a.kreditHabis(adaJatah)} {pengelola ? <Link to="/pengaturan?bagian=kredit" className="font-medium underline underline-offset-4">{a.isiKredit}</Link> : a.mintaPemilik}</>, true);
}

/** A question as read-only text: number, question, options with the key marked. */
export function TampilSoal({ nomor, s, aksi, children }: { nomor?: number; s: Soal; aksi?: ReactNode; children?: ReactNode }) {
  const t = useT();
  return <article className="grid gap-3">
    <div className="flex items-start gap-3">
      {nomor !== undefined && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-primary tabular">{nomor}</span>}
      <TeksSoal teks={s.teks} gambarUrl={gambarStaf} className="min-w-0 flex-1 pt-0.5 text-sm leading-relaxed" />
      {aksi && <div className="shrink-0">{aksi}</div>}
    </div>
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {s.opsi.map((o, i) => <li key={i} className={cn('flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-sm', i === s.kunci ? 'border-success/40 bg-success-soft text-success' : 'bg-muted/30')}>
        <span className="font-semibold tabular">{huruf(i)}</span>
        <TeksSoal inline teks={o} gambarUrl={gambarStaf} className="min-w-0 flex-1 text-foreground" />
        {i === s.kunci && <span className="sr-only">{t.tryout.editor.benar}</span>}
      </li>)}
    </ul>
    {s.pembahasan && <details className="group rounded-lg bg-muted/40 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">{t.tryout.soal.lihatPembahasan}</summary>
      <TeksSoal teks={s.pembahasan} gambarUrl={gambarStaf} className="mt-2" />
    </details>}
    {children}
  </article>;
}

/** Controlled confirmation dialog (for actions picked from a menu). */
export function KonfirmasiTerkendali({ buka, setBuka, pesan, yaLabel, bahaya, onYa }: {
  buka: boolean; setBuka: (b: boolean) => void; pesan: string; yaLabel: string; bahaya?: boolean; onYa: () => Promise<unknown> | void;
}) {
  const t = useT();
  return <AlertDialog open={buka} onOpenChange={setBuka}>
    <AlertDialogContent className="sm:max-w-md">
      <AlertDialogHeader>
        <AlertDialogTitle>{bahaya ? t.umum.yakin : t.umum.konfirmasi}</AlertDialogTitle>
        <AlertDialogDescription className="text-base text-foreground/80">{pesan}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{t.umum.batal}</AlertDialogCancel>
        <TombolYa bahaya={bahaya} label={yaLabel} onYa={async () => { await onYa(); setBuka(false); }} />
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
function TombolYa({ bahaya, label, onYa }: { bahaya?: boolean; label: string; onYa: () => Promise<void> }) {
  const [jalan, setJalan] = useState(false);
  return <AlertDialogAction variant={bahaya ? 'destructive' : 'default'} disabled={jalan}
    onClick={async e => { e.preventDefault(); setJalan(true); try { await onYa(); } finally { setJalan(false); } }}>
    {jalan && <Spinner data-icon="inline-start" />}{label}
  </AlertDialogAction>;
}

// Public tryout API for the student page. No session: the student's key (given after picking a name)
// lives in localStorage and is sent as the `x-kunci-peserta` header on every call.
import { ApiError } from '../../api';

const kunciStorage = (token: string) => `bimbeldesk:tryout:${token}`;
export const bacaKunci = (token: string): string | null => { try { return localStorage.getItem(kunciStorage(token)); } catch { return null; } };
export const simpanKunci = (token: string, kunci: string) => { try { localStorage.setItem(kunciStorage(token), kunci); } catch { /* storage blocked */ } };
export const hapusKunci = (token: string) => { try { localStorage.removeItem(kunciStorage(token)); } catch { /* storage blocked */ } };

export async function panggil<T = any>(token: string, method: string, jalan = '', body?: unknown): Promise<T> {
  const kunci = bacaKunci(token);
  const headers: Record<string, string> = {};
  if (kunci) headers['x-kunci-peserta'] = kunci;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api/publik/tryout/${encodeURIComponent(token)}${jalan}`, {
    method, credentials: 'omit', cache: 'no-store', headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'GAGAL_DIPROSES', data?.detail);
  return data as T;
}

// ---------- Response shapes (see the tryout contract) ----------
export type StatusSaya = 'belum' | 'mengerjakan' | 'selesai';
export interface Info {
  judul: string; mapel: string | null; petunjuk: string | null; lembaga: { nama: string };
  status: 'draf' | 'dibuka' | 'ditutup'; bahasa: 'en' | 'id';
  /** Open to anyone: visitors register with a form instead of picking a name. */ terbukaUmum?: boolean; turnstile?: string | null;
  bagian: { judul: string; durasiMenit: number; jumlahSoal: number }[]; jumlahSoal: number;
  peserta: { id: string; nama: string; terkunci: boolean }[];
  saya: null | { pesertaId: string; nama: string; status: StatusSaya; bagianKe: number; sisaDetik: number };
}
export interface SoalUjian { id: string; nomor: number; teks: string; opsi: { i: number; teks: string }[] }
export type HasilSoal =
  | { selesai: true }
  | { selesai: false; bagian: { ke: number; jumlah: number; judul: string; sisaDetik: number }; soal: SoalUjian[]; jawaban: Record<string, number> };
export type HasilSaya =
  | { tampil: false; alasan: 'belum_selesai' | 'menunggu_ditutup' | 'disembunyikan' }
  | { tampil: true; sementara: boolean; skor: number; skorMaks: number; nilai: number; benar: number; salah: number; kosong: number; peringkat: number; jumlahPeserta: number;
      pembahasan: null | { nomor: number; teks: string; opsi: string[]; kunci: number; pilihan: number | null; pembahasan: string | null }[] };

export const HURUF = ['A', 'B', 'C', 'D', 'E'];

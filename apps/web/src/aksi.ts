// Quick actions: used by the Record button (desktop) and the action sheet (phone). Labels live in i18n (shell.aksiCepat).
import { CalendarDays, GraduationCap, ReceiptText, UserPlus, Wallet, type LucideIcon } from 'lucide-react';
import type { Kamus } from './i18n';

export const AKSI_CEPAT: { ke: string; kunci: keyof Kamus['shell']['aksiCepat']; ikon: LucideIcon; pengelola?: boolean }[] = [
  { ke: '/absen', kunci: 'absen', ikon: GraduationCap },
  { ke: '/uang', kunci: 'bayar', ikon: ReceiptText, pengelola: true },
  { ke: '/uang/baru', kunci: 'tagihan', ikon: Wallet, pengelola: true },
  { ke: '/murid/baru', kunci: 'murid', ikon: UserPlus, pengelola: true },
  { ke: '/jadwal?sesi=1', kunci: 'sesi', ikon: CalendarDays },
];

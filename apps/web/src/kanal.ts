// How an online payment was made, as people know it. Mirrors namaKanal in packages/midtrans/src/client.ts.
import type { Kamus } from './i18n';

const NAMA: Record<string, string> = { qris: 'QRIS', gopay: 'GoPay', shopeepay: 'ShopeePay', dana: 'DANA', ovo: 'OVO', credit_card: 'Card', indomaret: 'Indomaret', alfamart: 'Alfamart', akulaku: 'Akulaku', kredivo: 'Kredivo', simulasi: 'Demo' };
export const namaKanal = (kode: string) => kode === 'va' || kode.startsWith('va_') ? `Virtual account ${kode.slice(3).toUpperCase()}`.trim() : NAMA[kode] ?? kode.replaceAll('_', ' ');

/** "Cash", or "Online (QRIS)" for an online payment. */
export const namaMetode = (t: Kamus, metode: string, kanal?: string | null) => `${t.uang.metode[metode] ?? t.uang.metode.lain}${kanal ? ` (${namaKanal(kanal)})` : ''}`;

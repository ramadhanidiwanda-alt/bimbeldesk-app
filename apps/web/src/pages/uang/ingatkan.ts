import { post } from '../../api';
import { kamusAktif } from '../../i18n';

export type AlasanLewat = 'TIDAK_DITEMUKAN' | 'SUDAH_LUNAS' | 'BATAL' | 'TANPA_NOMOR' | 'SUDAH_DIINGATKAN_HARI_INI' | 'WA_TIDAK_AKTIF';
export interface HasilIngatkan { diantrekan: number; dilewati: { id: string; alasan: AlasanLewat }[]; }

/** Send WhatsApp reminders for many invoices; split into batches of 100 per the backend limit, results merged. */
export async function ingatkan(ids: string[]): Promise<HasilIngatkan> {
  const gabung: HasilIngatkan = { diantrekan: 0, dilewati: [] };
  for (let i = 0; i < ids.length; i += 100) {
    const h = await post<HasilIngatkan>('/api/tagihan/ingatkan', { ids: ids.slice(i, i + 100) });
    gabung.diantrekan += h.diantrekan ?? 0;
    gabung.dilewati.push(...(h.dilewati ?? []));
  }
  return gabung;
}

/** Result summary for the toast, without raw codes. */
export function ringkasIngatkan(h: HasilIngatkan): { pesan: string; jenis: 'sukses' | 'info' } {
  const t = kamusAktif().uang.ingatkan;
  const hitung = new Map<AlasanLewat, number>();
  for (const l of h.dilewati) hitung.set(l.alasan, (hitung.get(l.alasan) ?? 0) + 1);
  const lewat = [...hitung].map(([a, n]) => `${n} ${t.alasan[a] ?? t.tidakBisa}`).join(', ');
  const awal = h.diantrekan > 0 ? t.antre(h.diantrekan) : t.belumAda;
  return { pesan: lewat ? t.dilewati(awal, lewat) : awal, jenis: h.diantrekan > 0 ? 'sukses' : 'info' };
}

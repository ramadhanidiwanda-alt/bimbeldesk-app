// Shared steps for the online payment specs (pc and phone).
import { expect, type Page } from '@playwright/test';
import { api, masukDemo } from './bantu.js';

export interface TagihanDemo { id: string; nomor: string; sisa: number; tautan: string }

/** Enters the demo and picks an untouched open invoice without instalments, with its guardian's page. */
export async function tagihanDemo(page: Page): Promise<TagihanDemo> {
  await masukDemo(page);
  const semua = await api<any[]>(page.request, 'GET', '/api/tagihan?status=terbuka');
  const t = semua.find(x => x.status === 'belum_bayar')!;
  expect(t).toBeTruthy();
  const murid = (await api<any[]>(page.request, 'GET', '/api/murid')).find(m => m.nama === t.muridNama)!;
  const detail = await api(page.request, 'GET', `/api/murid/${murid.id}`);
  const wali = await api<{ tautanPortal: string }>(page.request, 'GET', `/api/wali/${detail.waliId ?? detail.wali.id}`);
  return { id: t.id, nomor: t.nomor, sisa: t.sisa, tautan: new URL(wali.tautanPortal).pathname };
}

export const rupiah = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

/** On the guardian page: presses "pay online" on this invoice and lands on the simulated payment page. */
export async function mulaiBayar(page: Page, t: TagihanDemo) {
  await page.goto(t.tautan);
  await page.getByRole('button', { name: new RegExp(`^(Bayar online|Pay online), ${rupiah(t.sisa).replaceAll('.', '\\.')}$`) }).first().click();
  await expect(page).toHaveURL(/\/bayar\/[0-9a-f-]{36}\/simulasi$/);
  await expect(page.getByRole('heading', { name: /^(Simulasi pembayaran|Payment simulation)$/ })).toBeVisible();
}

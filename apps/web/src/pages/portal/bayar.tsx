// The parent's side of an online payment: the buttons on an unpaid invoice and the notice while one is
// under way. Amounts come from the server and are computed again there when the payment starts.
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, pesanGalat, post, rupiah } from '../../api';
import { Galat, Tombol } from '../../ui';
import { useT } from '@/i18n';

export interface InfoBayarOnline {
  bayarOnline?: { sisa: number; cicilan: { ke: number; jumlah: number } | null } | null;
  onlineBerjalan?: { id: string; jumlah: number; diperiksa: boolean } | null;
}

// The payment pages have no guardian token in their address (Midtrans sees it), so the way back is
// remembered in this tab only.
const kunci = (id: string) => `les-bayar:${id}`;
export const ingatAsal = (id: string, token: string) => { try { sessionStorage.setItem(kunci(id), token); } catch { /* storage blocked: the page explains how to get back */ } };
export const asalBayar = (id: string) => { try { return sessionStorage.getItem(kunci(id)); } catch { return null; } };

export function BayarOnline({ token, tagihanId, info, muat }: { token: string; tagihanId: string; info: InfoBayarOnline; muat: () => Promise<void> }) {
  const x = useT().bayarOnline.wali;
  const [sibuk, setSibuk] = useState<'sisa' | 'cicilan' | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const b = info.bayarOnline, j = info.onlineBerjalan;
  if (!b && !j) return null;
  async function bayar(pilihan: 'sisa' | 'cicilan') {
    setSibuk(pilihan); setGalat(null);
    try {
      const r = await post<{ id: string; url: string }>(`/api/publik/wali/${encodeURIComponent(token)}/tagihan/${encodeURIComponent(tagihanId)}/bayar`, { pilihan });
      ingatAsal(r.id, token);
      window.location.assign(r.url); // stays busy: the page is leaving
    } catch (e) {
      setGalat(pesanGalat(e)); setSibuk(null);
      if (e instanceof ApiError && e.status === 409) void muat(); // paid or being checked meanwhile
    }
  }
  const cicilan = b?.cicilan && b.cicilan.jumlah < b.sisa ? b.cicilan : null;
  return <div className="grid gap-2 border-t pt-3">
    {j && <p className="text-base">{j.diperiksa ? x.diperiksa(rupiah(j.jumlah)) : x.berjalan(rupiah(j.jumlah))}{' '}
      <Link to={`/bayar/${j.id}`} onClick={() => ingatAsal(j.id, token)} className="font-medium text-primary underline underline-offset-2">{x.lihat}</Link></p>}
    {b && <>
      {cicilan && <Tombol varian="utama" besar penuh className="h-12 text-base" sibuk={sibuk === 'cicilan'} disabled={!!sibuk} onClick={() => void bayar('cicilan')}>{x.bayarCicilan(cicilan.ke, rupiah(cicilan.jumlah))}</Tombol>}
      <Tombol varian={cicilan ? 'biasa' : 'utama'} besar penuh className="h-12 text-base" sibuk={sibuk === 'sisa'} disabled={!!sibuk} onClick={() => void bayar('sisa')}>{cicilan ? x.bayarSemua(rupiah(b.sisa)) : x.bayarSisa(rupiah(b.sisa))}</Tombol>
      <p className="text-sm text-muted-foreground">{x.aman}</p>
    </>}
    <Galat teks={galat} />
  </div>;
}

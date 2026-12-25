import { z } from 'zod';
import { periodeDari,periodeSebelumnya,tambahHari } from '../../shared/src/time.js';
import { hariIniLembaga } from './paket.js';
import { sesiPadaTanggal } from './jadwal.js';
import { rekapHonor } from './honor.js';
import type { Ctx } from './context.js';

/*
 * "My day" for whoever is signed in, built for tutors on a phone: their own sessions today and the
 * next few days, and their own fee for this month and last month. Everything is filtered to
 * ctx.penggunaId here on the server, whatever the role, so it never carries another tutor's
 * sessions or fees, nor any finance figure of the institution. The fee comes from the honor module
 * (rekapHonor) unchanged: countable sessions x rate, or the frozen figure once it was paid.
 */
export const hariSayaQuery=z.object({hari:z.coerce.number().int().min(1).max(7).default(4)}).strict();

export interface HonorSaya {
  periode:string;
  /** Sessions that count so far (at least one student present, absent or excused late). */
  sesi:number;
  tarif:number;
  /** sesi x tarif, or the paid amount once the month was paid. */
  jumlah:number;
  dibayar:{jumlah:number;sesi:number;pada:string}|null;
}

async function honorSaya(ctx:Ctx,periode:string):Promise<HonorSaya> {
  const baris=(await rekapHonor(ctx,{periode})).find((x:any)=>x.tutorId===ctx.penggunaId) as any;
  if(baris){
    const dibayar=baris.pembayaranId?{jumlah:Number(baris.dibayarJumlah),sesi:Number(baris.dibayarSesi),pada:String(baris.dibayarPada)}:null;
    return {periode,sesi:baris.sesi,tarif:Number(baris.tarif),jumlah:dibayar?dibayar.jumlah:baris.jumlah,dibayar};
  }
  const r=await ctx.db.query<{tarif:number}>('SELECT tarif_sesi AS tarif FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2',[ctx.lembagaId,ctx.penggunaId]);
  return {periode,sesi:0,tarif:Number(r.rows[0]?.tarif??0),jumlah:0,dibayar:null};
}

export async function hariSaya(ctx:Ctx,q:z.infer<typeof hariSayaQuery>) {
  const hariIni=hariIniLembaga(ctx);
  const hari=[];
  for(let i=0;i<q.hari;i++){
    const tanggal=tambahHari(hariIni,i);
    const sesi=(await sesiPadaTanggal(ctx,tanggal)).filter((s:any)=>s.tutorId===ctx.penggunaId);
    hari.push({tanggal,sesi});
  }
  const bulanIni=periodeDari(hariIni);
  return {hariIni,hari,honor:{bulanIni:await honorSaya(ctx,bulanIni),bulanLalu:await honorSaya(ctx,periodeSebelumnya(bulanIni))}};
}

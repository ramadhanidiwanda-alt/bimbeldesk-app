import { createHash,randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../../database/src/client.js';
import { withTransaction } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { ctxAnggota } from './auth.js';
import { paketEfektifLembaga } from './hak.js';

/*
 * Keys of the public API (decision 0008). A key belongs to one institution, is made by its owner, is shown
 * once and stored as SHA-256 only (192 random bits: no slow hash needed). A request with a key runs with the
 * maker's own Ctx, so it can never do more than the owner; the scopes narrow that further.
 */

/** Areas a key can be given, each `:read` and, where the API can change something, `:write`. A new resource adds its area here. */
export const AREA_API={
  students:['read','write'],guardians:['read','write'],programs:['read','write'],packages:['read','write'],classes:['read','write'],
  sessions:['read','write'],attendance:['read','write'],invoices:['read','write'],payments:['read','write'],tutor_fees:['read','write'],
  reports:['read','write'],tryouts:['read'],finance:['read'],grades:['read','write'],
} as const satisfies Record<string,readonly ('read'|'write')[]>;
export type AreaApi=keyof typeof AREA_API;
export type Cakupan={[A in AreaApi]:`${A}:${typeof AREA_API[A][number]}`}[AreaApi];
export const CAKUPAN=Object.entries(AREA_API).flatMap(([a,h])=>h.map(x=>`${a}:${x}`)) as Cakupan[];

/**
 * The read scope of the same area. A change answers with the row, so writing without reading would be a way
 * around it (an empty PATCH shows a guardian's phone number): such a key is not made, and would not work.
 */
export const bacaDari=(c:Cakupan)=>c.replace(/:write$/,':read') as Cakupan;

export const AWALAN_KUNCI='bd_live_';
export const polaKunci=/^bd_live_[0-9a-f]{48}$/;
/** Working keys one institution may hold. */
export const BATAS_KUNCI=20;
/** last-used is written at most this often. */
const JEDA_TERAKHIR_MS=5*60_000;

export interface OpsiApi { berbayar?:boolean; }
const hashKunci=(k:string)=>createHash('sha256').update(k).digest('hex');

/** With billing on, the API is part of Pro. */
export const bolehApi=async(ctx:Ctx,opsi:OpsiApi)=>!ctx.demo&&(!opsi.berbayar||(await paketEfektifLembaga(ctx.db,ctx.lembagaId,ctx.now())).batas.premium);

/** Owner only, never in a demo, and only with a plan that includes the API. */
export async function wajibBolehApi(ctx:Ctx,opsi:OpsiApi) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  if(!await bolehApi(ctx,opsi))throw new AppError(403,'FITUR_PRO');
}

export const kunciInput=z.object({
  nama:z.string().trim().min(1).max(80),
  cakupan:z.array(z.enum(CAKUPAN as [Cakupan,...Cakupan[]])).min(1).max(CAKUPAN.length).refine(c=>c.every(x=>c.includes(bacaDari(x))),{message:'CAKUPAN_TULIS_PERLU_BACA'}),
  /** Days until the key stops working; null = no end. */
  berlakuHari:z.number().int().min(1).max(730).nullable().default(null),
}).strict();

/** The only moment the key itself exists outside the caller's hands. */
export async function buatKunci(ctx:Ctx,input:z.output<typeof kunciInput>,opsi:OpsiApi) {
  await wajibBolehApi(ctx,opsi);
  const kunci=AWALAN_KUNCI+randomBytes(24).toString('hex');
  const now=ctx.now(),cakupan=[...new Set(input.cakupan)].sort();
  const sampai=input.berlakuHari===null?null:new Date(now.getTime()+input.berlakuHari*86_400_000);
  return withTransaction(ctx.db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`kunci_api:${ctx.lembagaId}`]);
    const n=(await tx.query<{n:number}>('SELECT count(*)::int AS n FROM kunci_api WHERE lembaga_id=$1 AND dicabut_pada IS NULL AND (kedaluwarsa_pada IS NULL OR kedaluwarsa_pada>$2)',[ctx.lembagaId,now])).rows[0]!.n;
    if(n>=BATAS_KUNCI)throw new AppError(409,'BATAS_KUNCI_API',{batas:BATAS_KUNCI});
    const r=await tx.query<{id:string}>(`INSERT INTO kunci_api(lembaga_id,nama,awalan,hash,cakupan,dibuat_oleh,dibuat_pada,kedaluwarsa_pada) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [ctx.lembagaId,input.nama,kunci.slice(0,AWALAN_KUNCI.length+4),hashKunci(kunci),cakupan,ctx.penggunaId,now,sampai]);
    const id=r.rows[0]!.id;
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'kunci_api.dibuat',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({id,nama:input.nama,cakupan,kedaluwarsaPada:sampai})]);
    return {id,kunci};
  });
}

export type StatusKunci='aktif'|'dicabut'|'kedaluwarsa'|'pemilik_berganti';
const SELECT_KUNCI=`SELECT k.id,k.lembaga_id,k.nama,k.awalan,k.cakupan,k.dibuat_oleh,k.dibuat_pada,k.kedaluwarsa_pada,k.terakhir_dipakai_pada,k.dicabut_pada,
    EXISTS (SELECT 1 FROM keanggotaan a WHERE a.lembaga_id=k.lembaga_id AND a.pengguna_id=k.dibuat_oleh AND a.peran='owner' AND a.aktif) AS pemilik
  FROM kunci_api k`;
interface BarisKunci { id:string;lembaga_id:string;nama:string;awalan:string;cakupan:string[];dibuat_oleh:string;dibuat_pada:Date;kedaluwarsa_pada:Date|null;
  terakhir_dipakai_pada:Date|null;dicabut_pada:Date|null;pemilik:boolean }
const statusKunci=(k:BarisKunci,now:Date):StatusKunci=>k.dicabut_pada?'dicabut':k.kedaluwarsa_pada&&k.kedaluwarsa_pada<=now?'kedaluwarsa':k.pemilik?'aktif':'pemilik_berganti';

/** Working keys first; a key that stopped working stays listed (the latest 50), so the owner can see what happened to it. */
export async function daftarKunci(ctx:Ctx,opsi:OpsiApi) {
  wajibOwner(ctx);
  const r=await ctx.db.query<BarisKunci>(`${SELECT_KUNCI} WHERE k.lembaga_id=$1 ORDER BY k.dicabut_pada IS NOT NULL,k.dibuat_pada DESC,k.id LIMIT 50`,[ctx.lembagaId]);
  const now=ctx.now();
  return {boleh:await bolehApi(ctx,opsi),cakupan:CAKUPAN,kunci:r.rows.map(k=>({id:k.id,nama:k.nama,awalan:k.awalan,cakupan:k.cakupan,status:statusKunci(k,now),
    dibuatPada:k.dibuat_pada,kedaluwarsaPada:k.kedaluwarsa_pada,terakhirDipakaiPada:k.terakhir_dipakai_pada,dicabutPada:k.dicabut_pada}))};
}

/** Always allowed, also when the plan has ended. */
export async function cabutKunci(ctx:Ctx,id:string) {
  wajibOwner(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{nama:string}>('UPDATE kunci_api SET dicabut_pada=$3 WHERE lembaga_id=$1 AND id=$2 AND dicabut_pada IS NULL RETURNING nama',[ctx.lembagaId,id,ctx.now()]);
    if(!r.rows[0])throw notFound();
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'kunci_api.dicabut',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id,nama:r.rows[0].nama})]);
    return {ok:true};
  });
}

export interface KunciMasuk { id:string; nama:string; awalan:string; cakupan:ReadonlySet<string>; kedaluwarsaPada:Date|null; ctx:Ctx; }
export type HasilKunci={ok:true;kunci:KunciMasuk}|{ok:false;sebab:'tidak_dikenal'|Exclude<StatusKunci,'aktif'>};

/** Key -> the Ctx its maker would have, or why not. The plan is the caller's to check (it depends on billing). */
export async function bacaKunci(db:Db,teks:string,now:()=>Date):Promise<HasilKunci> {
  if(!polaKunci.test(teks))return {ok:false,sebab:'tidak_dikenal'};
  const k=(await db.query<BarisKunci>(`${SELECT_KUNCI} WHERE k.hash=$1`,[hashKunci(teks)])).rows[0];
  if(!k)return {ok:false,sebab:'tidak_dikenal'};
  const t=now(),status=statusKunci(k,t);
  if(status!=='aktif')return {ok:false,sebab:status};
  const ctx=await ctxAnggota(db,k.dibuat_oleh,k.lembaga_id,now);
  if(!ctx||ctx.peran!=='owner'||ctx.demo)return {ok:false,sebab:'pemilik_berganti'};
  const basi=new Date(t.getTime()-JEDA_TERAKHIR_MS);
  if(!k.terakhir_dipakai_pada||k.terakhir_dipakai_pada<basi)
    await db.query('UPDATE kunci_api SET terakhir_dipakai_pada=$2 WHERE id=$1 AND (terakhir_dipakai_pada IS NULL OR terakhir_dipakai_pada<$3)',[k.id,t,basi]);
  return {ok:true,kunci:{id:k.id,nama:k.nama,awalan:k.awalan,cakupan:new Set(k.cakupan),kedaluwarsaPada:k.kedaluwarsa_pada,ctx}};
}

/** Saved Idempotency-Key answers live a day. Worker, hourly. */
export async function hapusIdempotensiLama(db:Db,now:Date):Promise<number> {
  return (await db.query('DELETE FROM idempotensi_api WHERE dibuat_pada<$1',[new Date(now.getTime()-24*3600_000)])).rowCount??0;
}

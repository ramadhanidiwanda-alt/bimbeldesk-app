import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { notFound } from './errors.js';
import type { Ctx } from './context.js';
import { ambilDariBank } from './tryout.js';
import { BANK_SIAP,type SoalSiap } from './bank-siap-data.js';

/*
 * Ready-made question bank (bank siap pakai): starter questions shipped with the app, the same
 * for every institution (see bank-siap-data.ts). Browsing needs no copy; an owner copies the
 * questions they want into their own bank (sumber 'siap'), or straight into a tryout section,
 * which copies them into the bank first and then reuses the regular "take from bank" path.
 * A question already copied (and not removed) is reused instead of copied again.
 */
const PER_KODE=new Map(BANK_SIAP.map(s=>[s.kode,s]));
const kodeZ=z.string().regex(/^[a-z0-9-]{3,40}$/);
export const salinSiapInput=z.object({kode:z.array(kodeZ).min(1).max(200)}).strict();
export const ambilSiapInput=z.object({bagianId:z.uuid(),kode:z.array(kodeZ).min(1).max(200)}).strict();

/** The starter questions, each marked with whether this institution's bank already holds a copy. */
export async function daftarSiap(ctx:Ctx) {
  const r=await ctx.db.query<{kode_siap:string}>(`SELECT kode_siap FROM bank_soal WHERE lembaga_id=$1 AND kode_siap IS NOT NULL AND diarsipkan_pada IS NULL`,[ctx.lembagaId]);
  const ada=new Set(r.rows.map(x=>x.kode_siap));
  return BANK_SIAP.map(s=>({...s,disalin:ada.has(s.kode)}));
}

function pilihSoal(kode:string[]):SoalSiap[] {
  const unik=[...new Set(kode)];
  const soal=unik.map(k=>PER_KODE.get(k));
  if(soal.some(s=>!s))throw notFound();
  return soal as SoalSiap[];
}

/** Copies the given starter questions into the bank (skipping ones already there); returns their bank ids in input order. */
async function salin(ctx:Ctx,db:Queryable,soal:SoalSiap[]):Promise<{ids:string[];baru:number}> {
  let baru=0;
  for(const s of soal){
    const r=await db.query(`INSERT INTO bank_soal(lembaga_id,mapel,topik,jenjang,teks,opsi,kunci,pembahasan,sumber,kode_siap,dibuat_oleh,dibuat_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'siap',$9,$10,$11)
      ON CONFLICT (lembaga_id,kode_siap) WHERE kode_siap IS NOT NULL AND diarsipkan_pada IS NULL DO NOTHING`,
      [ctx.lembagaId,s.mapel,s.topik,s.jenjang,s.teks,JSON.stringify(s.opsi),s.kunci,s.pembahasan,s.kode,ctx.penggunaId,ctx.now()]);
    baru+=r.rowCount??0;
  }
  const r=await db.query<{id:string;kode_siap:string}>(`SELECT id,kode_siap FROM bank_soal WHERE lembaga_id=$1 AND kode_siap=ANY($2::text[]) AND diarsipkan_pada IS NULL`,
    [ctx.lembagaId,soal.map(s=>s.kode)]);
  const id=new Map(r.rows.map(x=>[x.kode_siap,x.id]));
  return {ids:soal.map(s=>id.get(s.kode)!),baru};
}

export async function salinSiap(ctx:Ctx,input:z.infer<typeof salinSiapInput>) {
  const soal=pilihSoal(input.kode);
  const {baru}=await withTransaction(ctx.db,tx=>salin(ctx,tx,soal));
  return {disalin:baru,sudahAda:soal.length-baru};
}

/** Adds starter questions to a tryout section, through the institution's bank like any bank question. */
export async function ambilSiap(ctx:Ctx,tryoutId:string,input:z.infer<typeof ambilSiapInput>) {
  const soal=pilihSoal(input.kode);
  // Same visibility rule as the tryout itself (a tutor only sees their own), checked before anything is copied.
  const t=await ctx.db.query('SELECT 1 FROM tryout WHERE lembaga_id=$1 AND id=$2 AND ($3::uuid IS NULL OR dibuat_oleh=$3)',[ctx.lembagaId,tryoutId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!t.rowCount)throw notFound();
  const b=await ctx.db.query('SELECT 1 FROM tryout_bagian WHERE lembaga_id=$1 AND tryout_id=$2 AND id=$3',[ctx.lembagaId,tryoutId,input.bagianId]);
  if(!b.rowCount)throw notFound();
  const {ids}=await withTransaction(ctx.db,tx=>salin(ctx,tx,soal));
  return ambilDariBank(ctx,tryoutId,{bagianId:input.bagianId,soalIds:ids});
}

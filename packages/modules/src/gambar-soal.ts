import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { instanLokal,tanggalLokal } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import type { Ctx } from './context.js';
import { wajibMuatBerkas } from './hak.js';

/*
 * Question images. A question refers to an image inline with the token
 * [gambar:<uuid>] in its text, options or explanation. Images belong to one
 * institution and are immutable.
 *
 * Staff read them with their session. Students have no session and load them as
 * plain <img src>, so the public route is opened by the tryout link token and only
 * serves an image that the questions of THAT tryout actually use, and only while
 * the tryout is open or closed (never a draft). Images used only in explanations
 * are served once explanations may be shown.
 */
export const BATAS_UKURAN=1024*1024;
export const BATAS_HARIAN=200;
export const MAKS_PER_SOAL=10;
const POLA_TOKEN=/\[gambar:([0-9a-fA-F-]{36})\]/g;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const gambarInput=z.object({dataUrl:z.string().max(1_500_000)}).strict();
export const tokenGambar=(id:string)=>`[gambar:${id.toLowerCase()}]`;

function cekGambar(buf:Buffer):'image/jpeg'|'image/png'|'image/webp'|null {
  if(buf.length>=3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)return 'image/jpeg';
  if(buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
  if(buf.length>=12&&buf.subarray(0,4).toString('ascii')==='RIFF'&&buf.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
  return null;
}

/** Decodes a data URL and checks it is a real JPEG/PNG/WebP (magic bytes) of at most BATAS_UKURAN. Also used for activity photos. */
export function uraiDataUrl(dataUrl:string):{mime:'image/jpeg'|'image/png'|'image/webp';isi:Buffer} {
  const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if(!m)throw new AppError(400,'GAMBAR_TIDAK_SAH');
  const isi=Buffer.from(m[2]!,'base64');
  if(isi.length===0)throw new AppError(400,'GAMBAR_TIDAK_SAH');
  if(isi.length>BATAS_UKURAN)throw new AppError(400,'GAMBAR_TERLALU_BESAR');
  const mime=cekGambar(isi);
  if(!mime)throw new AppError(400,'GAMBAR_TIDAK_SAH');
  return {mime,isi};
}

/** `berbayar` (BILLING_ENABLED): the plan's storage cap applies (hak.ts). */
export interface OpsiUnggah { berbayar?:boolean; }

export async function unggahGambar(ctx:Ctx,input:z.infer<typeof gambarInput>,opsi:OpsiUnggah={}) {
  const {mime,isi}=uraiDataUrl(input.dataUrl);
  // Daily quota per institution, midnight to midnight in its own time zone.
  const now=ctx.now();
  const awal=instanLokal(tanggalLokal(now,ctx.zona),'00:00',ctx.zona);
  const n=(await ctx.db.query<{n:number}>('SELECT count(*)::int AS n FROM gambar_soal WHERE lembaga_id=$1 AND diunggah_pada>=$2',[ctx.lembagaId,awal])).rows[0]!.n;
  if(n>=BATAS_HARIAN)throw new AppError(429,'KUOTA_GAMBAR_HABIS');
  return withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar)await wajibMuatBerkas(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now},isi.length);
    const r=await tx.query<{id:string}>('INSERT INTO gambar_soal(lembaga_id,mime,isi,diunggah_oleh,diunggah_pada) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [ctx.lembagaId,mime,isi,ctx.penggunaId,now]);
    return {id:r.rows[0]!.id};
  });
}

export async function ambilGambar(ctx:Ctx,id:string):Promise<{mime:string;isi:Buffer}> {
  const r=await ctx.db.query<{mime:string;isi:Buffer}>('SELECT mime,isi FROM gambar_soal WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** Image ids referenced by the given fields, in order, including repeats. */
export function tokenDalam(teks:Array<string|null|undefined>):string[] {
  return teks.flatMap(t=>t?[...t.matchAll(POLA_TOKEN)].map(m=>m[1]!.toLowerCase()):[]);
}

/**
 * Checks one question's fields: at most MAKS_PER_SOAL image tokens in total, and
 * every referenced image must belong to this institution (404 otherwise, like any
 * foreign id).
 */
export async function periksaGambarSoal(ctx:Ctx,db:Queryable,s:{teks?:string|null;opsi?:string[]|null;pembahasan?:string|null}) {
  const semua=tokenDalam([s.teks,...(s.opsi??[]),s.pembahasan]);
  if(semua.length===0)return;
  if(semua.length>MAKS_PER_SOAL)throw new AppError(400,'INPUT_TIDAK_VALID',{fields:[{path:'teks',message:'GAMBAR_TERLALU_BANYAK'}]});
  const ids=[...new Set(semua)];
  if(ids.some(i=>!uuidPattern.test(i)))throw notFound();
  const r=await db.query<{n:number}>('SELECT count(*)::int AS n FROM gambar_soal WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[ctx.lembagaId,ids]);
  if(r.rows[0]!.n!==ids.length)throw notFound();
}

/** Image for a student, opened with the tryout link. See the comment at the top. */
export async function gambarPublik(db:Db,token:string,id:string,tokenPattern:RegExp):Promise<{mime:string;isi:Buffer}> {
  if(!tokenPattern.test(token)||!uuidPattern.test(id))throw notFound();
  const r=await db.query<{mime:string;isi:Buffer}>(`SELECT g.mime,g.isi FROM tryout t
    JOIN gambar_soal g ON g.lembaga_id=t.lembaga_id AND g.id=$2
    WHERE t.token=$1 AND t.status IN ('dibuka','ditutup') AND EXISTS (
      SELECT 1 FROM tryout_soal q WHERE q.lembaga_id=t.lembaga_id AND q.tryout_id=t.id AND (
        strpos(lower(q.teks),$3)>0 OR strpos(lower(q.opsi::text),$3)>0
        OR (t.tampil_pembahasan AND (t.status='ditutup' OR t.tampil_hasil='langsung') AND strpos(lower(COALESCE(q.pembahasan,'')),$3)>0)))`,
    [token,id,tokenGambar(id)]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

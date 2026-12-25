import type { Queryable } from '../../database/src/client.js';
import { notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';

/*
 * Absence requests from guardians (izin tidak masuk). A guardian sends one from the parent page
 * for an upcoming session of their child (portal.ts, kirimIzin). The request is its own fact
 * (decision 0003): it does not record attendance and never changes quota. Staff:
 *   - see open requests as a task on Home (daftarIzin);
 *   - see the request on the attendance screen, where "excused" is suggested but only recorded
 *     when a staff member presses it, under the institution's quota rules like any other status;
 *   - may offer a make-up session with the ordinary extra-session form;
 *   - mark the request handled (tanganiIzin), the only change ever made to it.
 */

export interface IzinSesi { id:string; alasan:string; dibuatPada:string; ditangani:boolean; }

/** Requests for the given sessions, keyed `${sesiId}:${muridId}`. */
export async function izinPerSesi(db:Queryable,lembagaId:string,sesiIds:string[]):Promise<Map<string,IzinSesi>> {
  const peta=new Map<string,IzinSesi>();
  if(sesiIds.length===0)return peta;
  const r=await db.query<{id:string;sesi_id:string;murid_id:string;alasan:string;dibuat_pada:Date;ditangani:boolean}>(
    `SELECT id,sesi_id,murid_id,alasan,dibuat_pada,ditangani_pada IS NOT NULL AS ditangani FROM izin_wali WHERE lembaga_id=$1 AND sesi_id=ANY($2::uuid[])`,
    [lembagaId,sesiIds]);
  for(const x of r.rows)peta.set(`${x.sesi_id}:${x.murid_id}`,{id:x.id,alasan:x.alasan,dibuatPada:x.dibuat_pada.toISOString(),ditangani:x.ditangani});
  return peta;
}

/** Open requests, oldest session first: the Home task list. */
export async function daftarIzin(ctx:Ctx) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT i.id,i.murid_id AS "muridId",m.nama AS "muridNama",w.nama AS "waliNama",i.sesi_id AS "sesiId",s.tanggal,
      to_char(s.jam_mulai,'HH24:MI') AS "jamMulai",s.judul,i.alasan,i.dibuat_pada AS "dibuatPada",k.status,s.dibatalkan_pada IS NOT NULL AS batal
    FROM izin_wali i JOIN sesi s ON s.lembaga_id=i.lembaga_id AND s.id=i.sesi_id
    JOIN murid m ON m.lembaga_id=i.lembaga_id AND m.id=i.murid_id JOIN wali w ON w.lembaga_id=i.lembaga_id AND w.id=i.wali_id
    LEFT JOIN kehadiran k ON k.sesi_id=i.sesi_id AND k.murid_id=i.murid_id
    WHERE i.lembaga_id=$1 AND i.ditangani_pada IS NULL ORDER BY s.tanggal,s.jam_mulai,m.nama LIMIT 100`,[ctx.lembagaId]);
  return r.rows;
}

/** Marks a request handled. Repeating it is harmless. */
export async function tanganiIzin(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`UPDATE izin_wali SET ditangani_pada=$3,ditangani_oleh=$4 WHERE lembaga_id=$1 AND id=$2 AND ditangani_pada IS NULL RETURNING id`,
    [ctx.lembagaId,id,ctx.now(),ctx.penggunaId]);
  if(!r.rowCount){
    const ada=await ctx.db.query('SELECT 1 FROM izin_wali WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
    if(!ada.rowCount)throw notFound();
  } else {
    await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'izin_wali.ditangani',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id})]);
  }
  return {ok:true};
}

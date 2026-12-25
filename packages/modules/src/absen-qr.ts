import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { instanLokal,type ZonaWaktu } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { ctxAnggota } from './auth.js';
import { catatKehadiran } from './jadwal.js';
import type { Ctx } from './context.js';

/*
 * QR attendance (migration 0027). Staff open a short-lived link for one session and show it as a
 * QR code; a student scans it, picks their own name from that session's roster and is marked
 * present. No account, so the link is the only key:
 *
 *   - it opens from BUKA_SEBELUM_MENIT before the start and stops working TUTUP_SESUDAH_MENIT
 *     after the end, on the session's own date (never another day);
 *   - it only reaches the students of that one session (sesi_murid);
 *   - it only marks "present" for a student without a status yet, so it never overrides staff;
 *   - the check-in runs catatKehadiran as the staff member who opened the link, so quota is
 *     deducted exactly as when they tap "Present" (decision 0003), and the 7-day and ownership
 *     rules for tutors still apply. A wrong check-in is corrected on the normal attendance screen.
 *
 * The routes add per-IP rate limits (routes/absen-qr.ts); unknown tokens count as token guessing.
 */

export const BUKA_SEBELUM_MENIT=60;
export const TUTUP_SESUDAH_MENIT=30;
export const tokenAbsenPattern=/^[A-Za-z0-9_-]{22,64}$/;
const tokenAbsen=()=>randomBytes(16).toString('base64url');
export const tautanAbsen=(base:string,token:string)=>`${base.replace(/\/$/,'')}/h/${token}`;

interface WaktuSesi { tanggal:string; jam:string; durasi:number; batal:boolean; tutor_id:string }

function jendela(s:WaktuSesi,zona:ZonaWaktu) {
  const mulai=instanLokal(s.tanggal,s.jam,zona).getTime();
  return {buka:new Date(mulai-BUKA_SEBELUM_MENIT*60_000),tutup:new Date(mulai+(s.durasi+TUTUP_SESUDAH_MENIT)*60_000)};
}

/** The session as staff may see it: a tutor only their own (404 otherwise, like the attendance routes). */
async function sesiStaf(ctx:Ctx,db:Queryable,sesiId:string,kunci=false):Promise<WaktuSesi> {
  const r=await db.query<WaktuSesi>(`SELECT tanggal,to_char(jam_mulai,'HH24:MI') AS jam,durasi_menit AS durasi,dibatalkan_pada IS NOT NULL AS batal,tutor_id
    FROM sesi WHERE lembaga_id=$1 AND id=$2${kunci?' FOR UPDATE':''}`,[ctx.lembagaId,sesiId]);
  const s=r.rows[0];
  if(!s||(ctx.peran==='tutor'&&s.tutor_id!==ctx.penggunaId))throw notFound();
  return s;
}

/** For the staff screen: the link that is open now (or null), the window, and who checked in by QR. */
export async function statusAbsenQr(ctx:Ctx,sesiId:string,publicAppUrl:string) {
  const s=await sesiStaf(ctx,ctx.db,sesiId);
  const {buka,tutup}=jendela(s,ctx.zona);
  const now=ctx.now();
  const t=await ctx.db.query<{token:string;berlaku_sampai:Date}>(`SELECT token,berlaku_sampai FROM absen_qr
    WHERE lembaga_id=$1 AND sesi_id=$2 AND berlaku_sampai>$3 ORDER BY berlaku_sampai DESC,id LIMIT 1`,[ctx.lembagaId,sesiId,now]);
  const masuk=await ctx.db.query(`SELECT murid_id AS "muridId",masuk_pada AS "masukPada" FROM absen_qr_masuk
    WHERE lembaga_id=$1 AND sesi_id=$2 ORDER BY masuk_pada,murid_id`,[ctx.lembagaId,sesiId]);
  const aktif=t.rows[0]&&!s.batal?t.rows[0]:null;
  return {
    token:aktif?.token??null,
    tautan:aktif?tautanAbsen(publicAppUrl,aktif.token):null,
    berlakuSampai:aktif?.berlaku_sampai.toISOString()??null,
    bukaPada:buka.toISOString(),tutupPada:tutup.toISOString(),
    bisaDibuka:!s.batal&&now>=buka&&now<tutup,
    masuk:masuk.rows as {muridId:string;masukPada:string}[],
  };
}

/** Opens the link for a session (or returns the one already open). Only inside the session's window. */
export async function bukaAbsenQr(ctx:Ctx,sesiId:string,publicAppUrl:string) {
  await withTransaction(ctx.db,async tx=>{
    const s=await sesiStaf(ctx,tx,sesiId,true);
    if(s.batal)throw new AppError(409,'SESI_DIBATALKAN');
    const {buka,tutup}=jendela(s,ctx.zona);
    const now=ctx.now();
    if(now<buka||now>=tutup)throw new AppError(409,'ABSEN_QR_DI_LUAR_WAKTU',{bukaPada:buka.toISOString(),tutupPada:tutup.toISOString()});
    const ada=await tx.query('SELECT 1 FROM absen_qr WHERE lembaga_id=$1 AND sesi_id=$2 AND berlaku_sampai>$3',[ctx.lembagaId,sesiId,now]);
    if(ada.rowCount)return;
    await tx.query('INSERT INTO absen_qr(lembaga_id,sesi_id,token,dibuat_oleh,dibuat_pada,berlaku_sampai) VALUES ($1,$2,$3,$4,$5,$6)',
      [ctx.lembagaId,sesiId,tokenAbsen(),ctx.penggunaId,now,tutup]);
  });
  return statusAbsenQr(ctx,sesiId,publicAppUrl);
}

/** Closes the link early (the class is over, or the code was shared outside the room). */
export async function tutupAbsenQr(ctx:Ctx,sesiId:string,publicAppUrl:string) {
  await sesiStaf(ctx,ctx.db,sesiId);
  await ctx.db.query('UPDATE absen_qr SET berlaku_sampai=$3 WHERE lembaga_id=$1 AND sesi_id=$2 AND berlaku_sampai>$3',[ctx.lembagaId,sesiId,ctx.now()]);
  return statusAbsenQr(ctx,sesiId,publicAppUrl);
}

// ---------- Students: no session, opened with the link ----------

interface BarisToken { lembaga_id:string; sesi_id:string; dibuat_oleh:string; berlaku_sampai:Date; judul:string; tanggal:string; jam:string; durasi:number; batal:boolean; lembaga:string }

async function dariToken(db:Queryable,token:string,now:Date):Promise<BarisToken> {
  if(!tokenAbsenPattern.test(token))throw notFound();
  const r=await db.query<BarisToken>(`SELECT q.lembaga_id,q.sesi_id,q.dibuat_oleh,q.berlaku_sampai,s.judul,s.tanggal,to_char(s.jam_mulai,'HH24:MI') AS jam,
      s.durasi_menit AS durasi,s.dibatalkan_pada IS NOT NULL AS batal,l.nama AS lembaga
    FROM absen_qr q JOIN sesi s ON s.lembaga_id=q.lembaga_id AND s.id=q.sesi_id JOIN lembaga l ON l.id=q.lembaga_id WHERE q.token=$1`,[token]);
  const row=r.rows[0];
  if(!row)throw notFound();
  if(row.batal||now>=row.berlaku_sampai)throw new AppError(410,'ABSEN_QR_KEDALUWARSA');
  return row;
}

/**
 * Shortest form of each name that still tells the roster apart: "Budi Santoso" becomes "Budi S.".
 * Students recognise themselves; a passer-by holding the link learns as little as possible.
 */
export function namaSingkat(nama:string[]):string[] {
  const pendek=nama.map(n=>{const k=n.trim().split(/\s+/);return k.length>1?`${k[0]} ${k[1]![0]!.toUpperCase()}.`:k[0]??'';});
  return pendek.map((p,i)=>pendek.filter(x=>x===p).length>1?nama[i]!.trim():p);
}

export async function halamanAbsen(db:Queryable,token:string,now:Date) {
  const t=await dariToken(db,token,now);
  const r=await db.query<{id:string;nama:string;tercatat:boolean}>(`SELECT m.id,m.nama,k.id IS NOT NULL AS tercatat
    FROM sesi_murid sm JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id
    LEFT JOIN kehadiran k ON k.sesi_id=sm.sesi_id AND k.murid_id=sm.murid_id
    WHERE sm.lembaga_id=$1 AND sm.sesi_id=$2 ORDER BY m.nama,m.id`,[t.lembaga_id,t.sesi_id]);
  const singkat=namaSingkat(r.rows.map(m=>m.nama));
  return {lembaga:t.lembaga,judul:t.judul,tanggal:t.tanggal,jamMulai:t.jam,durasiMenit:t.durasi,berlakuSampai:t.berlaku_sampai.toISOString(),
    murid:r.rows.map((m,i)=>({id:m.id,nama:singkat[i]!,sudah:m.tercatat}))};
}

export const masukAbsenInput=z.object({muridId:z.uuid()}).strict();

/** A student marks themselves present. Answers only whether it was recorded now or already earlier. */
export async function masukAbsen(db:Db,token:string,input:z.infer<typeof masukAbsenInput>,now:()=>Date):Promise<{status:'tercatat'|'sudah'}> {
  const t=await dariToken(db,token,now());
  // Recorded as the staff member who opened the link; if they no longer work here, the link is dead.
  const ctx=await ctxAnggota(db,t.dibuat_oleh,t.lembaga_id,now);
  if(!ctx)throw new AppError(410,'ABSEN_QR_KEDALUWARSA');
  const hasil=await catatKehadiran(ctx,t.sesi_id,{muridId:input.muridId,status:'hadir'},{hanyaJikaBelum:true});
  if('sudahAda' in hasil&&hasil.sudahAda)return {status:'sudah'};
  await db.query('INSERT INTO absen_qr_masuk(lembaga_id,sesi_id,murid_id,masuk_pada) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [t.lembaga_id,t.sesi_id,input.muridId,now()]);
  return {status:'tercatat'};
}

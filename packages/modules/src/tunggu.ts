import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';
import { masukkanKeJadwal } from './jadwal.js';

/*
 * Waiting list for weekly classes with a capacity (jadwal.kapasitas, migration 0029).
 * Adding a student to a full class is refused with KELAS_PENUH; the form then offers to put the
 * student on that class's waiting list. When a seat frees up (a student leaves the class or is
 * switched off, or the capacity is raised), Home shows a card to move the next waiting student in.
 * Rows are closed, never deleted: 'masuk' (moved in) or 'batal' (taken off the list).
 */
export const muridTungguInput=z.object({muridId:z.uuid()}).strict();

async function jadwalAda(ctx:Ctx,db:Queryable,id:string,kunci=false) {
  const r=await db.query(`SELECT 1 FROM jadwal WHERE lembaga_id=$1 AND id=$2${kunci?' FOR UPDATE':''}`,[ctx.lembagaId,id]);
  if(!r.rowCount)throw notFound();
}

/** POST /api/jadwal/:id/tunggu: puts an active student on the class's waiting list (a no-op if already waiting). */
export async function tambahTunggu(ctx:Ctx,jadwalId:string,input:z.infer<typeof muridTungguInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    await jadwalAda(ctx,tx,jadwalId,true);
    if(!(await tx.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND id=$2 AND aktif',[ctx.lembagaId,input.muridId])).rowCount)throw notFound();
    if((await tx.query('SELECT 1 FROM jadwal_murid WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=$3',[ctx.lembagaId,jadwalId,input.muridId])).rowCount)
      throw new AppError(409,'SUDAH_DI_KELAS');
    await tx.query(`INSERT INTO daftar_tunggu(lembaga_id,jadwal_id,murid_id,dibuat_oleh) VALUES ($1,$2,$3,$4)
      ON CONFLICT (jadwal_id,murid_id) WHERE selesai_pada IS NULL DO NOTHING`,[ctx.lembagaId,jadwalId,input.muridId,ctx.penggunaId]);
    return {ok:true};
  });
}

/** POST /api/jadwal/:id/tunggu-masuk: moves a waiting student into the class, if a seat is free (else 409 KELAS_PENUH). */
export async function masukDariTunggu(ctx:Ctx,jadwalId:string,input:z.infer<typeof muridTungguInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    await jadwalAda(ctx,tx,jadwalId);
    const t=await tx.query('SELECT 1 FROM daftar_tunggu WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=$3 AND selesai_pada IS NULL',[ctx.lembagaId,jadwalId,input.muridId]);
    if(!t.rowCount)throw notFound();
    await masukkanKeJadwal(ctx,tx,jadwalId,input.muridId);
    return {ok:true};
  });
}

/** POST /api/jadwal/:id/tunggu-batal: takes a student off the waiting list. */
export async function batalTunggu(ctx:Ctx,jadwalId:string,input:z.infer<typeof muridTungguInput>) {
  wajibPengelola(ctx);
  await jadwalAda(ctx,ctx.db,jadwalId);
  const r=await ctx.db.query(`UPDATE daftar_tunggu SET selesai_pada=now(),hasil='batal' WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=$3 AND selesai_pada IS NULL`,
    [ctx.lembagaId,jadwalId,input.muridId]);
  if(!r.rowCount)throw notFound();
  return {ok:true};
}

/** GET /api/jadwal/:id/tunggu: the class's seats and its waiting students, first come first. */
export async function tungguJadwal(ctx:Ctx,jadwalId:string) {
  wajibPengelola(ctx);
  const j=await ctx.db.query<{kapasitas:number|null;terisi:number}>(`SELECT j.kapasitas,
      (SELECT count(*)::int FROM jadwal_murid jm JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif WHERE jm.jadwal_id=j.id) AS terisi
    FROM jadwal j WHERE j.lembaga_id=$1 AND j.id=$2`,[ctx.lembagaId,jadwalId]);
  if(!j.rows[0])throw notFound();
  const r=await ctx.db.query(`SELECT m.id AS "muridId",m.nama,dt.dibuat_pada AS "sejak" FROM daftar_tunggu dt
    JOIN murid m ON m.lembaga_id=dt.lembaga_id AND m.id=dt.murid_id AND m.aktif
    WHERE dt.lembaga_id=$1 AND dt.jadwal_id=$2 AND dt.selesai_pada IS NULL ORDER BY dt.dibuat_pada,m.nama`,[ctx.lembagaId,jadwalId]);
  const {kapasitas,terisi}=j.rows[0];
  return {kapasitas,terisi,kursiKosong:kapasitas===null?null:Math.max(0,kapasitas-terisi),menunggu:r.rows};
}

/**
 * GET /api/daftar-tunggu: running classes with a free seat and someone waiting, with the next
 * student in line. Home shows one card per class. Empty for tutors.
 */
export async function tungguSiap(ctx:Ctx) {
  if(ctx.peran==='tutor')return [];
  const r=await ctx.db.query(`SELECT j.id AS "jadwalId",j.judul,j.hari,to_char(j.jam_mulai,'HH24:MI') AS "jamMulai",j.kapasitas,x.terisi,
      (SELECT count(*)::int FROM daftar_tunggu dt JOIN murid m ON m.lembaga_id=dt.lembaga_id AND m.id=dt.murid_id AND m.aktif
        WHERE dt.jadwal_id=j.id AND dt.selesai_pada IS NULL) AS menunggu,
      (SELECT json_build_object('muridId',m.id,'nama',m.nama) FROM daftar_tunggu dt JOIN murid m ON m.lembaga_id=dt.lembaga_id AND m.id=dt.murid_id AND m.aktif
        WHERE dt.jadwal_id=j.id AND dt.selesai_pada IS NULL ORDER BY dt.dibuat_pada,m.nama LIMIT 1) AS berikut
    FROM jadwal j
    CROSS JOIN LATERAL (SELECT count(*)::int AS terisi FROM jadwal_murid jm JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif
      WHERE jm.jadwal_id=j.id) x
    WHERE j.lembaga_id=$1 AND j.aktif AND j.kapasitas IS NOT NULL AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai>=$2::date) AND x.terisi<j.kapasitas
    ORDER BY j.hari,j.jam_mulai`,[ctx.lembagaId,hariIniLembaga(ctx)]);
  return r.rows.filter((x:{berikut:unknown})=>x.berikut!==null);
}

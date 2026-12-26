import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { instanLokal,tambahHari,tanggalLokal } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import type { Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';
import { uraiDataUrl,type OpsiUnggah } from './gambar-soal.js';
import { wajibMuatBerkas } from './hak.js';
import { waliDariToken } from './portal.js';
import type { PenyimpananObjek } from '../../storage/src/r2.js';

/*
 * Session activity: one short class note and up to MAKS_FOTO photos per session, written by the
 * session's tutor (or a manager) on the attendance screen. Parents see them in the portal's
 * "Activity" feed for sessions their child was marked present at.
 *
 * Photos are private. Staff load them with their session (a tutor only for their own sessions);
 * parents load them through their own portal token, and only a photo of a session one of their
 * active children attended. There is no public, guessable URL.
 *
 * Where the bytes live (migration 0030): with object storage configured (Cloudflare R2, `media`)
 * a new photo is written to the private media bucket and the row keeps only its key; without it
 * (tests, development) the row keeps the bytes. Either way photos are read back through the API.
 */
export const MAKS_FOTO=3;
export const BATAS_FOTO_HARIAN=150;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const kegiatanInput=z.object({catatan:z.string().trim().max(1000).nullable()}).strict();
export const fotoInput=z.object({dataUrl:z.string().max(1_500_000)}).strict();

/** The session, if this member may write its activity: not cancelled, already started (today or earlier), and for a tutor their own and at most 7 days back. */
async function sesiBisaDitulis(ctx:Ctx,db:Queryable,sesiId:string) {
  const r=await db.query<{tutor_id:string;tanggal:string;batal:boolean}>(
    'SELECT tutor_id,tanggal,dibatalkan_pada IS NOT NULL AS batal FROM sesi WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,sesiId]);
  const s=r.rows[0];
  if(!s||(ctx.peran==='tutor'&&s.tutor_id!==ctx.penggunaId))throw notFound();
  if(s.batal)throw new AppError(409,'SESI_DIBATALKAN');
  const hariIni=hariIniLembaga(ctx);
  if(s.tanggal>hariIni)throw new AppError(400,'SESI_BELUM_TERJADI');
  if(ctx.peran==='tutor'&&s.tanggal<tambahHari(hariIni,-7))throw new AppError(403,'ABSEN_LAMA_HANYA_PENGELOLA');
  return s;
}

async function sesiTerlihat(ctx:Ctx,sesiId:string) {
  const r=await ctx.db.query<{tutor_id:string}>('SELECT tutor_id FROM sesi WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,sesiId]);
  const s=r.rows[0];
  if(!s||(ctx.peran==='tutor'&&s.tutor_id!==ctx.penggunaId))throw notFound();
}

export async function bacaKegiatan(ctx:Ctx,sesiId:string) {
  await sesiTerlihat(ctx,sesiId);
  const k=await ctx.db.query<{catatan:string|null;diubahPada:Date}>('SELECT catatan,diubah_pada AS "diubahPada" FROM kegiatan_sesi WHERE lembaga_id=$1 AND sesi_id=$2',[ctx.lembagaId,sesiId]);
  const f=await ctx.db.query<{id:string}>('SELECT id FROM foto_kegiatan WHERE lembaga_id=$1 AND sesi_id=$2 ORDER BY diunggah_pada,id',[ctx.lembagaId,sesiId]);
  return {catatan:k.rows[0]?.catatan??null,diubahPada:k.rows[0]?.diubahPada??null,foto:f.rows.map(r=>({id:r.id})),maksFoto:MAKS_FOTO};
}

async function pastikanKegiatan(ctx:Ctx,tx:Queryable,sesiId:string) {
  await tx.query(`INSERT INTO kegiatan_sesi(lembaga_id,sesi_id,dicatat_oleh,dibuat_pada,diubah_pada) VALUES ($1,$2,$3,$4,$4) ON CONFLICT (sesi_id) DO NOTHING`,
    [ctx.lembagaId,sesiId,ctx.penggunaId,ctx.now()]);
}

export async function simpanKegiatan(ctx:Ctx,sesiId:string,input:z.infer<typeof kegiatanInput>) {
  await withTransaction(ctx.db,async tx=>{
    await sesiBisaDitulis(ctx,tx,sesiId);
    await pastikanKegiatan(ctx,tx,sesiId);
    await tx.query('UPDATE kegiatan_sesi SET catatan=$3,dicatat_oleh=$4,diubah_pada=$5 WHERE lembaga_id=$1 AND sesi_id=$2',
      [ctx.lembagaId,sesiId,input.catatan||null,ctx.penggunaId,ctx.now()]);
  });
  return bacaKegiatan(ctx,sesiId);
}

/** Object key of a photo in the media bucket. */
export const kunciFoto=(lembagaId:string,id:string)=>`lembaga/${lembagaId}/kegiatan/${id}`;

export async function unggahFoto(ctx:Ctx,sesiId:string,input:z.infer<typeof fotoInput>,media?:PenyimpananObjek|null,opsi:OpsiUnggah={}) {
  const {mime,isi}=uraiDataUrl(input.dataUrl);
  // With R2 the object is written first, outside the transaction, so no lock or pool connection is
  // held during the upload. A cheap check up front avoids uploading for a session that cannot take
  // a photo; the transaction below checks everything again. If the row is not saved for any reason,
  // the object is queued for deletion (hapus_r2), and the worker deletes it only if no row uses it.
  const id=randomUUID();
  const kunci=media?kunciFoto(ctx.lembagaId,id):null;
  if(media&&kunci){
    await sesiBisaDitulis(ctx,ctx.db,sesiId);
    const ada=(await ctx.db.query<{n:number}>('SELECT count(*)::int AS n FROM foto_kegiatan WHERE lembaga_id=$1 AND sesi_id=$2',[ctx.lembagaId,sesiId])).rows[0]!.n;
    if(ada>=MAKS_FOTO)throw new AppError(409,'FOTO_PENUH',{maks:MAKS_FOTO});
    if(opsi.berbayar)await wajibMuatBerkas(ctx.db,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()},isi.length);
    try {await media.simpan(kunci,isi,mime);}
    catch(e){await antreHapusR2(ctx.db,kunci);throw e;}
  }
  try {
    await withTransaction(ctx.db,async tx=>{
      await sesiBisaDitulis(ctx,tx,sesiId);
      const ada=(await tx.query<{n:number}>('SELECT count(*)::int AS n FROM foto_kegiatan WHERE lembaga_id=$1 AND sesi_id=$2',[ctx.lembagaId,sesiId])).rows[0]!.n;
      if(ada>=MAKS_FOTO)throw new AppError(409,'FOTO_PENUH',{maks:MAKS_FOTO});
      // Daily quota per institution, midnight to midnight in its own time zone.
      const awal=instanLokal(tanggalLokal(ctx.now(),ctx.zona),'00:00',ctx.zona);
      const hari=(await tx.query<{n:number}>('SELECT count(*)::int AS n FROM foto_kegiatan WHERE lembaga_id=$1 AND diunggah_pada>=$2',[ctx.lembagaId,awal])).rows[0]!.n;
      if(hari>=BATAS_FOTO_HARIAN)throw new AppError(429,'KUOTA_GAMBAR_HABIS');
      await pastikanKegiatan(ctx,tx,sesiId);
      if(opsi.berbayar)await wajibMuatBerkas(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()},isi.length);
      await tx.query('INSERT INTO foto_kegiatan(id,lembaga_id,sesi_id,mime,isi,kunci_r2,diunggah_oleh,diunggah_pada,ukuran) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [id,ctx.lembagaId,sesiId,mime,kunci?null:isi,kunci,ctx.penggunaId,ctx.now(),isi.length]);
      await tx.query('UPDATE kegiatan_sesi SET diubah_pada=$3 WHERE lembaga_id=$1 AND sesi_id=$2',[ctx.lembagaId,sesiId,ctx.now()]);
    });
  } catch(e) {
    if(kunci)await antreHapusR2(ctx.db,kunci);
    throw e;
  }
  return {id};
}

/** Queue an object for deletion; the worker deletes it only while no photo row refers to it. */
async function antreHapusR2(db:Queryable,kunci:string) {
  await db.query('INSERT INTO hapus_r2(kunci) VALUES ($1) ON CONFLICT (kunci) DO NOTHING',[kunci]).catch(()=>{});
}

export async function hapusFoto(ctx:Ctx,id:string) {
  await withTransaction(ctx.db,async tx=>{
    const f=await tx.query<{sesi_id:string}>('SELECT sesi_id FROM foto_kegiatan WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
    if(!f.rows[0])throw notFound();
    await sesiBisaDitulis(ctx,tx,f.rows[0].sesi_id);
    await tx.query('DELETE FROM foto_kegiatan WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
  });
  return {ok:true};
}

type BarisFoto={mime:string;isi:Buffer|null;kunci_r2:string|null};

/** The photo's bytes, from the row or from object storage. */
async function isiFoto(f:BarisFoto,media?:PenyimpananObjek|null):Promise<{mime:string;isi:Buffer}> {
  if(f.isi)return {mime:f.mime,isi:f.isi};
  if(!media)throw new AppError(503,'MEDIA_TIDAK_TERSEDIA');
  const isi=await media.ambil(f.kunci_r2!);
  if(!isi)throw notFound();
  return {mime:f.mime,isi};
}

/** A photo for a member of the institution (a tutor only for their own sessions). */
export async function ambilFoto(ctx:Ctx,id:string,media?:PenyimpananObjek|null):Promise<{mime:string;isi:Buffer}> {
  const r=await ctx.db.query<BarisFoto>(`SELECT f.mime,f.isi,f.kunci_r2 FROM foto_kegiatan f JOIN sesi s ON s.lembaga_id=f.lembaga_id AND s.id=f.sesi_id
    WHERE f.lembaga_id=$1 AND f.id=$2 AND ($3::uuid IS NULL OR s.tutor_id=$3)`,[ctx.lembagaId,id,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!r.rows[0])throw notFound();
  return isiFoto(r.rows[0],media);
}

/** Sessions with an activity note or photos that one of these students attended (marked present), newest first, at most `batas` per student. */
export async function kegiatanUntukMurid(db:Queryable,lembagaId:string,muridIds:string[],batas=10) {
  if(!muridIds.length)return [];
  const r=await db.query<{muridId:string;sesiId:string;tanggal:string;judul:string;catatan:string|null;foto:string[]}>(`SELECT "muridId","sesiId",tanggal,judul,catatan,foto FROM (
      SELECT k.murid_id AS "muridId",s.id AS "sesiId",s.tanggal,s.judul,ks.catatan,
        COALESCE((SELECT array_agg(f.id ORDER BY f.diunggah_pada,f.id) FROM foto_kegiatan f WHERE f.lembaga_id=ks.lembaga_id AND f.sesi_id=ks.sesi_id),'{}') AS foto,
        row_number() OVER (PARTITION BY k.murid_id ORDER BY s.tanggal DESC,s.jam_mulai DESC) AS n
      FROM kegiatan_sesi ks JOIN sesi s ON s.lembaga_id=ks.lembaga_id AND s.id=ks.sesi_id AND s.dibatalkan_pada IS NULL
      JOIN kehadiran k ON k.lembaga_id=s.lembaga_id AND k.sesi_id=s.id AND k.status='hadir'
      WHERE ks.lembaga_id=$1 AND k.murid_id=ANY($2::uuid[])
        AND (ks.catatan IS NOT NULL OR EXISTS (SELECT 1 FROM foto_kegiatan f WHERE f.lembaga_id=ks.lembaga_id AND f.sesi_id=ks.sesi_id))
    ) x WHERE n<=$3 ORDER BY tanggal DESC`,[lembagaId,muridIds,batas]);
  return r.rows;
}

/** A photo opened from the parent portal: only of a session one of this guardian's active children attended. */
export async function fotoPortal(db:Db,token:string,id:string,media?:PenyimpananObjek|null):Promise<{mime:string;isi:Buffer}> {
  if(!uuidPattern.test(id))throw notFound();
  const w=await waliDariToken(db,token);
  const r=await db.query<BarisFoto>(`SELECT f.mime,f.isi,f.kunci_r2 FROM foto_kegiatan f
    JOIN sesi s ON s.lembaga_id=f.lembaga_id AND s.id=f.sesi_id AND s.dibatalkan_pada IS NULL
    WHERE f.lembaga_id=$1 AND f.id=$2 AND EXISTS (
      SELECT 1 FROM kehadiran k JOIN murid m ON m.lembaga_id=k.lembaga_id AND m.id=k.murid_id AND m.aktif AND m.wali_id=$3
      WHERE k.lembaga_id=s.lembaga_id AND k.sesi_id=s.id AND k.status='hadir')`,[w.lembagaId,id,w.id]);
  if(!r.rows[0])throw notFound();
  return isiFoto(r.rows[0],media);
}

/**
 * Worker: moves photos still stored as bytes into object storage, a few per round, oldest first.
 * The upload happens without holding a lock; the row then switches to the key only if it still
 * holds bytes. If it was deleted or moved meanwhile, the uploaded object is queued for deletion.
 * Stops at the first failure (R2 down) and tries again next round.
 */
export async function pindahkanFotoKeR2(db:Db,media:PenyimpananObjek,batas=20) {
  let dipindah=0,gagal=0;
  const r=await db.query<{id:string;lembaga_id:string;mime:string;isi:Buffer}>(`SELECT id,lembaga_id,mime,isi FROM foto_kegiatan
    WHERE kunci_r2 IS NULL ORDER BY diunggah_pada LIMIT $1`,[batas]);
  for(const f of r.rows){
    const kunci=kunciFoto(f.lembaga_id,f.id);
    try {await media.simpan(kunci,f.isi,f.mime);}
    catch {gagal++;break;}
    const u=await db.query('UPDATE foto_kegiatan SET kunci_r2=$2,ukuran=coalesce(ukuran,octet_length(isi)),isi=NULL WHERE id=$1 AND kunci_r2 IS NULL',[f.id,kunci]);
    if(u.rowCount)dipindah++;else await antreHapusR2(db,kunci);
  }
  return {dipindah,gagal};
}

/**
 * Worker: deletes the objects queued in hapus_r2 (photos that are gone). A key that a photo row
 * still refers to (an upload whose commit only looked failed) is dropped from the queue, never
 * deleted. Stops at the first failure (R2 down) so a round stays short; the rest waits for the next.
 */
export async function jalankanHapusR2(db:Db,media:PenyimpananObjek,batas=50) {
  await db.query('DELETE FROM hapus_r2 h WHERE EXISTS (SELECT 1 FROM foto_kegiatan f WHERE f.kunci_r2=h.kunci)');
  const r=await db.query<{kunci:string}>('SELECT kunci FROM hapus_r2 ORDER BY percobaan,dibuat_pada LIMIT $1',[batas]);
  let dihapus=0,gagal=0;
  for(const {kunci} of r.rows){
    try {await media.hapus(kunci);}
    catch(e){
      gagal++;
      await db.query('UPDATE hapus_r2 SET percobaan=percobaan+1,galat=$2 WHERE kunci=$1',[kunci,String((e as Error).message).slice(0,200)]);
      break;
    }
    await db.query('DELETE FROM hapus_r2 WHERE kunci=$1',[kunci]);dihapus++;
  }
  return {dihapus,gagal};
}

import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,wajibPengelola,type Ctx } from './context.js';
import { buatMurid,muridInput,type OpsiBatas } from './murid.js';
import { waliDariToken } from './portal.js';
import type { Bahasa } from './bahasa.js';

/*
 * Getting new students.
 *
 *   - Public page (/b/<slug>): name, description, programmes, optional schedule summary and prices,
 *     a WhatsApp button, approved testimonials, open public tryouts and a registration form.
 *   - Prospective students (calon murid): everyone who registered on the page or took a public
 *     tryout, plus prospects typed in by staff. Status new -> contacted -> trial -> enrolled / not
 *     continuing. "Make student" goes through the regular add-student module.
 *   - Testimonials: a guardian writes one in the parent portal; the owner approves it for the page.
 *
 * Prospects are personal data (UU PDP): owner and admins only, and the public side never reads them back.
 */

// ---------- Shared validation ----------
const msisdnZ=z.string().trim().max(30).transform((v,c)=>{
  const n=normalizeMsisdn(v);
  if(!n){c.addIssue({code:'custom',message:'NOMOR_TIDAK_VALID'});return z.NEVER;}
  return n;
});
const teksOpsional=(max:number)=>z.string().trim().max(max).nullish().transform(v=>v||null);
export const slugPattern=/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
export const STATUS_CALON=['baru','dihubungi','uji_coba','bergabung','tidak_lanjut'] as const;
export type StatusCalon=typeof STATUS_CALON[number];

/** Data every new prospect carries, whatever the source. */
export interface DataCalon { namaAnak:string; jenjang:string|null; namaWali:string|null; msisdn:string; programId:string|null; catatan:string|null; }

/**
 * Stores a prospect, or refreshes an open one with the same child name and number (a parent who sends
 * the form twice is one prospect, not two). Returns its id.
 */
export async function simpanCalon(db:Queryable,lembagaId:string,d:DataCalon,sumber:'halaman'|'tryout'|'manual',now:Date,tryoutId:string|null=null):Promise<string> {
  if(d.programId&&!(await db.query('SELECT 1 FROM program WHERE lembaga_id=$1 AND id=$2 AND aktif',[lembagaId,d.programId])).rowCount)throw notFound();
  const ada=await db.query<{id:string}>(`SELECT id FROM calon_murid WHERE lembaga_id=$1 AND msisdn=$2 AND lower(nama_anak)=lower($3)
      AND status IN ('baru','dihubungi','uji_coba') ORDER BY dibuat_pada DESC LIMIT 1 FOR UPDATE`,[lembagaId,d.msisdn,d.namaAnak]);
  if(ada.rows[0]){
    await db.query(`UPDATE calon_murid SET jenjang=COALESCE($3,jenjang),nama_wali=COALESCE($4,nama_wali),program_id=COALESCE($5,program_id),
        catatan=COALESCE($6,catatan),tryout_id=COALESCE($7,tryout_id),diubah_pada=$8 WHERE lembaga_id=$1 AND id=$2`,
      [lembagaId,ada.rows[0].id,d.jenjang,d.namaWali,d.programId,d.catatan,tryoutId,now]);
    return ada.rows[0].id;
  }
  const r=await db.query<{id:string}>(`INSERT INTO calon_murid(lembaga_id,nama_anak,jenjang,nama_wali,msisdn,program_id,catatan,sumber,tryout_id,dibuat_pada,diubah_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,[lembagaId,d.namaAnak,d.jenjang,d.namaWali,d.msisdn,d.programId,d.catatan,sumber,tryoutId,now]);
  return r.rows[0]!.id;
}

// ---------- Public page: settings (owner) ----------
export const halamanInput=z.object({
  aktif:z.boolean(),
  slug:z.string().trim().toLowerCase().regex(slugPattern,{message:'SLUG_TIDAK_SAH'}).nullish().transform(v=>v||null),
  deskripsi:teksOpsional(1000),
  wa:z.string().trim().max(30).nullish().transform((v,c)=>{
    if(!v)return null;
    const n=normalizeMsisdn(v);
    if(!n){c.addIssue({code:'custom',message:'NOMOR_TIDAK_VALID'});return z.NEVER;}
    return n;
  }),
  tampilHarga:z.boolean(),
  tampilJadwal:z.boolean(),
}).strict();

export async function ambilHalaman(ctx:Ctx,publicAppUrl:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query<{aktif:boolean;slug:string|null;deskripsi:string|null;wa:string|null;tampilHarga:boolean;tampilJadwal:boolean;demo:boolean}>(
    `SELECT halaman_aktif AS aktif,halaman_slug AS slug,halaman_deskripsi AS deskripsi,halaman_wa AS wa,halaman_harga AS "tampilHarga",
      halaman_jadwal AS "tampilJadwal",demo FROM lembaga WHERE id=$1`,[ctx.lembagaId]);
  const h=r.rows[0];
  if(!h)throw notFound();
  return {...h,tautan:h.slug?tautanHalaman(publicAppUrl,h.slug):null};
}

export const tautanHalaman=(base:string,slug:string)=>`${base.replace(/\/$/,'')}/b/${slug}`;

export async function simpanHalaman(ctx:Ctx,input:z.infer<typeof halamanInput>,publicAppUrl:string) {
  wajibOwner(ctx);
  if(input.aktif&&!input.slug)throw new AppError(400,'SLUG_WAJIB');
  // A demo lives for a day under a made-up name: it can be previewed but never published.
  if(input.aktif&&ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_TERBIT');
  try {
    await ctx.db.query(`UPDATE lembaga SET halaman_aktif=$2,halaman_slug=$3,halaman_deskripsi=$4,halaman_wa=$5,halaman_harga=$6,halaman_jadwal=$7 WHERE id=$1`,
      [ctx.lembagaId,input.aktif,input.slug,input.deskripsi,input.wa,input.tampilHarga,input.tampilJadwal]);
  } catch(error){
    if((error as {code?:string}).code==='23505')throw new AppError(409,'SLUG_SUDAH_DIPAKAI');
    throw error;
  }
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'halaman_publik.diubah',$3)`,
    [ctx.lembagaId,ctx.penggunaId,JSON.stringify({aktif:input.aktif,slug:input.slug})]);
  return ambilHalaman(ctx,publicAppUrl);
}

// ---------- Public page: what visitors see ----------
interface LembagaHalaman {
  id:string; nama:string; kota:string|null; bahasa:Bahasa; deskripsi:string|null; wa:string|null; harga:boolean; jadwal:boolean; aktif:boolean; demo:boolean;
}
const KOLOM_HALAMAN=`l.id,l.nama,l.kota,l.bahasa_wali AS bahasa,l.halaman_deskripsi AS deskripsi,l.halaman_wa AS wa,l.halaman_harga AS harga,
  l.halaman_jadwal AS jadwal,l.halaman_aktif AS aktif,l.demo`;

async function lembagaDariSlug(db:Queryable,slug:string):Promise<LembagaHalaman> {
  if(!slugPattern.test(slug))throw notFound();
  const r=await db.query<LembagaHalaman>(`SELECT ${KOLOM_HALAMAN} FROM lembaga l WHERE l.halaman_slug=$1 AND l.halaman_aktif AND NOT l.demo`,[slug]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

async function isiHalaman(db:Queryable,l:LembagaHalaman,publicAppUrl:string,turnstile:string|null) {
  const program=await db.query<{id:string;nama:string;tipe:'paket'|'spp';jumlahPertemuan:number|null;harga:number}>(
    `SELECT id,nama,tipe,jumlah_pertemuan AS "jumlahPertemuan",harga FROM program WHERE lembaga_id=$1 AND aktif ORDER BY nama`,[l.id]);
  // Class titles and times only: never tutors or students.
  const jadwal=l.jadwal?(await db.query(`SELECT judul,hari,to_char(jam_mulai,'HH24:MI') AS "jamMulai",durasi_menit AS "durasiMenit" FROM jadwal
    WHERE lembaga_id=$1 AND aktif AND (berlaku_sampai IS NULL OR berlaku_sampai>=CURRENT_DATE) ORDER BY hari,jam_mulai LIMIT 30`,[l.id])).rows:[];
  // The guardian's chosen display name and text only.
  const testimoni=(await db.query(`SELECT nama_tampil AS nama,isi FROM testimoni WHERE lembaga_id=$1 AND status='tampil' ORDER BY diubah_pada DESC LIMIT 12`,[l.id])).rows;
  const tryout=(await db.query<{judul:string;mapel:string|null;token:string}>(`SELECT judul,mapel,token FROM tryout WHERE lembaga_id=$1 AND terbuka_umum AND status='dibuka'
    ORDER BY dibuka_pada DESC NULLS LAST LIMIT 5`,[l.id])).rows;
  return {nama:l.nama,kota:l.kota,bahasa:l.bahasa,deskripsi:l.deskripsi,wa:l.wa,turnstile,
    program:program.rows.map(p=>({id:p.id,nama:p.nama,tipe:p.tipe,jumlahPertemuan:p.jumlahPertemuan,harga:l.harga?p.harga:null})),
    jadwal,testimoni,tryout:tryout.map(x=>({judul:x.judul,mapel:x.mapel,tautan:`${publicAppUrl.replace(/\/$/,'')}/t/${x.token}`}))};
}

export async function halamanPublik(db:Db,slug:string,publicAppUrl:string,turnstile:string|null) {
  return isiHalaman(db,await lembagaDariSlug(db,slug),publicAppUrl,turnstile);
}

/** What the page would look like, for staff, whether or not it is switched on (also in the demo). */
export async function pratinjauHalaman(ctx:Ctx,publicAppUrl:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query<LembagaHalaman>(`SELECT ${KOLOM_HALAMAN} FROM lembaga l WHERE l.id=$1`,[ctx.lembagaId]);
  if(!r.rows[0])throw notFound();
  return {...await isiHalaman(ctx.db,r.rows[0],publicAppUrl,null),pratinjau:true};
}

export const daftarHalamanInput=z.object({
  namaAnak:z.string().trim().min(1).max(120),
  jenjang:teksOpsional(40),
  namaWali:z.string().trim().min(1).max(120),
  msisdn:msisdnZ,
  programId:z.uuid().nullish().transform(v=>v??null),
  catatan:teksOpsional(1000),
}).strict();

/** A new prospect from many places at once is a flood, not interest: a ceiling per institution per day. */
export const BATAS_CALON_HARIAN=200;
async function wajibBelumBanjir(db:Queryable,lembagaId:string,now:Date) {
  const r=await db.query<{n:number}>(`SELECT count(*)::int AS n FROM calon_murid WHERE lembaga_id=$1 AND sumber<>'manual' AND dibuat_pada>$2`,
    [lembagaId,new Date(now.getTime()-24*3600_000)]);
  if(r.rows[0]!.n>=BATAS_CALON_HARIAN)throw new AppError(429,'TERLALU_BANYAK_PERCOBAAN');
}

export async function daftarDariHalaman(db:Db,slug:string,input:z.infer<typeof daftarHalamanInput>,now:Date) {
  return withTransaction(db,async tx=>{
    const l=await lembagaDariSlug(tx,slug);
    await wajibBelumBanjir(tx,l.id,now);
    await simpanCalon(tx,l.id,input,'halaman',now);
    // Whether it was new or a repeat is not told: the form must not reveal who is already listed.
    return {ok:true};
  });
}

export async function cekBanjirCalon(db:Queryable,lembagaId:string,now:Date) { await wajibBelumBanjir(db,lembagaId,now); }

// ---------- Prospects (owner and admins) ----------
export async function daftarCalon(ctx:Ctx) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT c.id,c.nama_anak AS "namaAnak",c.jenjang,c.nama_wali AS "namaWali",c.msisdn,c.catatan,c.sumber,c.status,
      c.program_id AS "programId",p.nama AS "programNama",c.tryout_id AS "tryoutId",t.judul AS "tryoutJudul",c.murid_id AS "muridId",
      c.dibuat_pada AS "dibuatPada",c.diubah_pada AS "diubahPada"
    FROM calon_murid c LEFT JOIN program p ON p.lembaga_id=c.lembaga_id AND p.id=c.program_id
    LEFT JOIN tryout t ON t.lembaga_id=c.lembaga_id AND t.id=c.tryout_id
    WHERE c.lembaga_id=$1 ORDER BY (c.status='baru') DESC,c.dibuat_pada DESC LIMIT 1000`,[ctx.lembagaId]);
  return r.rows;
}

export const calonInput=z.object({
  namaAnak:z.string().trim().min(1).max(120),
  jenjang:teksOpsional(40),
  namaWali:teksOpsional(120),
  msisdn:msisdnZ,
  programId:z.uuid().nullish().transform(v=>v??null),
  catatan:teksOpsional(1000),
}).strict();

export async function buatCalon(ctx:Ctx,input:z.infer<typeof calonInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>({id:await simpanCalon(tx,ctx.lembagaId,input,'manual',ctx.now())}));
}

export const ubahCalonInput=z.object({
  namaAnak:z.string().trim().min(1).max(120),
  jenjang:teksOpsional(40),
  namaWali:teksOpsional(120),
  msisdn:msisdnZ,
  programId:z.uuid().nullable(),
  catatan:teksOpsional(1000),
  status:z.enum(STATUS_CALON),
}).partial().strict();

export async function ubahCalon(ctx:Ctx,id:string,input:z.infer<typeof ubahCalonInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const c=(await tx.query<{murid_id:string|null}>('SELECT murid_id FROM calon_murid WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,id])).rows[0];
    if(!c)throw notFound();
    // "Enrolled" is set by making the student, so the list never claims a student that does not exist.
    if(input.status==='bergabung'&&!c.murid_id)throw new AppError(409,'BELUM_JADI_MURID');
    if(input.programId&&!(await tx.query('SELECT 1 FROM program WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,input.programId])).rowCount)throw notFound();
    const kolom:Array<[string,unknown]>=[];
    const map:Record<string,string>={namaAnak:'nama_anak',jenjang:'jenjang',namaWali:'nama_wali',msisdn:'msisdn',programId:'program_id',catatan:'catatan',status:'status'};
    for(const [k,col] of Object.entries(map))if((input as Record<string,unknown>)[k]!==undefined)kolom.push([col,(input as Record<string,unknown>)[k]]);
    kolom.push(['diubah_pada',ctx.now()]);
    await tx.query(`UPDATE calon_murid SET ${kolom.map(([col],i)=>`${col}=$${i+3}`).join(',')} WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,id,...kolom.map(([,v])=>v)]);
    return {ok:true};
  });
}

/** Deleting a prospect also deletes their public tryout attempt: nothing of theirs is kept (UU PDP). */
export async function hapusCalon(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('DELETE FROM calon_murid WHERE lembaga_id=$1 AND id=$2 RETURNING id',[ctx.lembagaId,id]);
  if(!r.rowCount)throw notFound();
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'calon_murid.dihapus',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id})]);
  return {ok:true};
}

export const jadikanMuridInput=z.object({
  nama:z.string().trim().min(1).max(120),
  jenjang:z.string().trim().max(40).optional(),
  namaWali:z.string().trim().min(1).max(120),
  msisdn:z.string().trim().max(30),
}).strict();

/**
 * Makes a real student through the regular add-student module (plan caps, guardian reuse by number),
 * then marks the prospect enrolled and moves their public tryout attempts over to the student, so the
 * results show up on the student's record and in the parent portal.
 */
export async function jadikanMurid(ctx:Ctx,id:string,input:z.infer<typeof jadikanMuridInput>,opsi:OpsiBatas={}) {
  wajibPengelola(ctx);
  const c=(await ctx.db.query<{murid_id:string|null}>('SELECT murid_id FROM calon_murid WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id])).rows[0];
  if(!c)throw notFound();
  if(c.murid_id)throw new AppError(409,'SUDAH_JADI_MURID');
  const m=await buatMurid(ctx,muridInput.parse({nama:input.nama,jenjang:input.jenjang||undefined,wali:{nama:input.namaWali,msisdn:input.msisdn}}),opsi);
  await withTransaction(ctx.db,async tx=>{
    // Only the first of two simultaneous taps links the prospect; the second gets a conflict.
    const u=await tx.query(`UPDATE calon_murid SET murid_id=$3,status='bergabung',diubah_pada=$4 WHERE lembaga_id=$1 AND id=$2 AND murid_id IS NULL`,[ctx.lembagaId,id,m.id,ctx.now()]);
    if(!u.rowCount)throw new AppError(409,'SUDAH_JADI_MURID');
    await tx.query('UPDATE tryout_peserta SET murid_id=$3,calon_murid_id=NULL WHERE lembaga_id=$1 AND calon_murid_id=$2',[ctx.lembagaId,id,m.id]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'calon_murid.jadi_murid',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id,muridId:m.id})]);
  });
  return {muridId:m.id};
}

// ---------- Testimonials ----------
export const testimoniInput=z.object({
  nama:z.string().trim().min(1).max(60),
  isi:z.string().trim().min(10).max(500),
}).strict();

/** The guardian's own testimonial, for the parent portal. */
export async function testimoniWali(db:Queryable,lembagaId:string,waliId:string) {
  return (await db.query<{nama:string;isi:string;status:string}>('SELECT nama_tampil AS nama,isi,status FROM testimoni WHERE lembaga_id=$1 AND wali_id=$2',[lembagaId,waliId])).rows[0]??null;
}

/** Writes or replaces the guardian's testimonial; a changed text waits for approval again. */
export async function kirimTestimoni(db:Db,token:string,input:z.infer<typeof testimoniInput>,now:Date) {
  const w=await waliDariToken(db,token);
  // Only guardians with a current student: the link of a family that left must not post praise.
  if(!(await db.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND wali_id=$2 AND aktif',[w.lembagaId,w.id])).rowCount)throw new AppError(409,'TIDAK_ADA_MURID_AKTIF');
  await db.query(`INSERT INTO testimoni(lembaga_id,wali_id,nama_tampil,isi,status,dibuat_pada,diubah_pada) VALUES ($1,$2,$3,$4,'menunggu',$5,$5)
    ON CONFLICT (wali_id) DO UPDATE SET nama_tampil=EXCLUDED.nama_tampil,isi=EXCLUDED.isi,diubah_pada=EXCLUDED.diubah_pada,
      status=CASE WHEN testimoni.isi=EXCLUDED.isi AND testimoni.nama_tampil=EXCLUDED.nama_tampil THEN testimoni.status ELSE 'menunggu' END`,
    [w.lembagaId,w.id,input.nama,input.isi,now]);
  return {testimoni:await testimoniWali(db,w.lembagaId,w.id)};
}

export async function daftarTestimoni(ctx:Ctx) {
  wajibPengelola(ctx);
  return (await ctx.db.query(`SELECT t.id,t.nama_tampil AS nama,t.isi,t.status,t.diubah_pada AS "diubahPada",w.nama AS "waliNama"
    FROM testimoni t JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
    WHERE t.lembaga_id=$1 ORDER BY (t.status='menunggu') DESC,t.diubah_pada DESC`,[ctx.lembagaId])).rows;
}

export const ubahTestimoniInput=z.object({status:z.enum(['tampil','disembunyikan'])}).strict();

export async function ubahTestimoni(ctx:Ctx,id:string,input:z.infer<typeof ubahTestimoniInput>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('UPDATE testimoni SET status=$3 WHERE lembaga_id=$1 AND id=$2 RETURNING id',[ctx.lembagaId,id,input.status]);
  if(!r.rowCount)throw notFound();
  return {ok:true};
}

export async function hapusTestimoni(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('DELETE FROM testimoni WHERE lembaga_id=$1 AND id=$2 RETURNING id',[ctx.lembagaId,id]);
  if(!r.rowCount)throw notFound();
  return {ok:true};
}

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { daftarPaketMurid,hariIniLembaga } from './paket.js';
import { wajibMuatMurid } from './hak.js';
import { tanggalLahirZ } from './ulang-tahun.js';
import { catatPeristiwa } from './webhook.js';

/** Billing (BILLING_ENABLED): the plan's cap on active students applies (hak.ts). */
export interface OpsiBatas { berbayar?:boolean; }

export const tokenPortal=()=>randomBytes(16).toString('base64url');

const msisdnInput=z.string().trim().transform((v,c)=>{
  const n=normalizeMsisdn(v);
  if(!n){c.addIssue({code:'custom',message:'NOMOR_TIDAK_VALID'});return z.NEVER;}
  return n;
});

export const waliInput=z.object({
  nama:z.string().trim().min(1).max(120),
  msisdn:msisdnInput,
  hubungan:z.string().trim().max(40).optional(),
}).strict();

/** A guardian with the same number in this institution is reused (siblings), not duplicated. */
export async function cariAtauBuatWali(ctx:Ctx,db:Queryable,input:z.infer<typeof waliInput>):Promise<string> {
  const ada=await db.query<{id:string}>('SELECT id FROM wali WHERE lembaga_id=$1 AND msisdn=$2',[ctx.lembagaId,input.msisdn]);
  if(ada.rows[0])return ada.rows[0].id;
  const r=await db.query<{id:string}>('INSERT INTO wali(lembaga_id,nama,msisdn,hubungan,token_portal) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [ctx.lembagaId,input.nama,input.msisdn,input.hubungan||null,tokenPortal()]);
  return r.rows[0]!.id;
}

export const muridInput=z.object({
  nama:z.string().trim().min(1).max(120),
  jenjang:z.string().trim().max(40).optional(),
  sekolah:z.string().trim().max(120).optional(),
  catatan:z.string().trim().max(2000).optional(),
  /** Optional birth date (YYYY-MM-DD), for the birthday greeting. */
  tanggalLahir:tanggalLahirZ.optional(),
  waliId:z.uuid().optional(),
  wali:waliInput.optional(),
}).strict().refine(v=>!!v.waliId!==!!v.wali,{message:'WALI_WAJIB_SATU'});

export async function buatMurid(ctx:Ctx,input:z.infer<typeof muridInput>,opsi:OpsiBatas={}) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar)await wajibMuatMurid(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()},1);
    let waliId=input.waliId;
    if(waliId){
      if(!(await tx.query('SELECT 1 FROM wali WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,waliId])).rowCount)throw notFound();
    } else waliId=await cariAtauBuatWali(ctx,tx,input.wali!);
    const r=await tx.query<{id:string}>('INSERT INTO murid(lembaga_id,wali_id,nama,jenjang,sekolah,catatan,tanggal_lahir) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [ctx.lembagaId,waliId,input.nama,input.jenjang||null,input.sekolah||null,input.catatan||null,input.tanggalLahir??null]);
    await catatPeristiwa(tx,ctx.lembagaId,'student.created',{student_id:r.rows[0]!.id,guardian_id:waliId},ctx.now());
    return {id:r.rows[0]!.id,waliId};
  });
}

export async function daftarMurid(ctx:Ctx,opsi:{aktif?:boolean}={}) {
  wajibPengelola(ctx);
  // kelas: titles of the active weekly classes the student is in (filter and column in the student table).
  // terjadwal: the student will meet again, either in a weekly class that has not ended or in an upcoming
  // one-off session. The home screen uses it to flag a paid package nobody will ever use.
  const r=await ctx.db.query(`SELECT m.id,m.nama,m.jenjang,m.sekolah,m.aktif,w.id AS "waliId",w.nama AS "waliNama",w.msisdn AS "waliMsisdn",
      COALESCE((SELECT array_agg(DISTINCT j.judul ORDER BY j.judul) FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id AND j.aktif
        WHERE jm.lembaga_id=m.lembaga_id AND jm.murid_id=m.id),'{}') AS kelas,
      (EXISTS (SELECT 1 FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id
          WHERE jm.lembaga_id=m.lembaga_id AND jm.murid_id=m.id AND j.aktif AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai>=$3::date))
        OR EXISTS (SELECT 1 FROM sesi_murid sm JOIN sesi s ON s.lembaga_id=sm.lembaga_id AND s.id=sm.sesi_id
          WHERE sm.lembaga_id=m.lembaga_id AND sm.murid_id=m.id AND s.dibatalkan_pada IS NULL AND s.tanggal>=$3::date)) AS terjadwal
    FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
    WHERE m.lembaga_id=$1 AND ($2::boolean IS NULL OR m.aktif=$2) ORDER BY m.aktif DESC,m.nama`,[ctx.lembagaId,opsi.aktif??null,hariIniLembaga(ctx)]);
  const paket=await daftarPaketMurid(ctx,null);
  // An expired package is included only if the student has no running package, and only the latest one: that's the one to renew.
  return r.rows.map(m=>{
    const milik=paket.filter(p=>p.muridId===m.id);
    const berjalan=milik.filter(p=>['aktif','dibekukan','belum_mulai','habis'].includes(p.status));
    const lewat=milik.filter(p=>p.status==='kedaluwarsa').sort((a,b)=>String(b.kedaluwarsaEfektif??'').localeCompare(String(a.kedaluwarsaEfektif??'')))[0];
    return {...m,paket:berjalan.length===0&&lewat?[lewat]:berjalan};
  });
}

export async function detailMurid(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT m.id,m.nama,m.jenjang,m.sekolah,m.catatan,m.aktif,m.tanggal_lahir AS "tanggalLahir",
      json_build_object('id',w.id,'nama',w.nama,'msisdn',w.msisdn,'hubungan',w.hubungan) AS wali
    FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id WHERE m.lembaga_id=$1 AND m.id=$2`,[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  const kehadiran=await ctx.db.query(`SELECT s.tanggal,s.judul,k.status,c.materi,c.capaian,c.nilai
    FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id
    LEFT JOIN catatan_sesi c ON c.sesi_id=k.sesi_id AND c.murid_id=k.murid_id
    WHERE k.lembaga_id=$1 AND k.murid_id=$2 ORDER BY s.tanggal DESC,s.jam_mulai DESC LIMIT 30`,[ctx.lembagaId,id]);
  // The weekly classes the student is in that have not ended, in weekday order.
  const jadwal=await ctx.db.query(`SELECT j.id,j.judul,j.hari,to_char(j.jam_mulai,'HH24:MI') AS "jamMulai",j.durasi_menit AS "durasiMenit",
      j.berlaku_mulai AS "berlakuMulai",j.berlaku_sampai AS "berlakuSampai",p.nama AS "tutorNama"
    FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id JOIN pengguna p ON p.id=j.tutor_id
    WHERE jm.lembaga_id=$1 AND jm.murid_id=$2 AND j.aktif AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai>=$3::date)
    ORDER BY j.hari,j.jam_mulai`,[ctx.lembagaId,id,hariIniLembaga(ctx)]);
  return {...r.rows[0],paket:await daftarPaketMurid(ctx,id),kehadiran:kehadiran.rows,jadwal:jadwal.rows};
}

/** Reasons a student stops (migration 0029). */
export const ALASAN_BERHENTI=['lulus','pindah','biaya','jadwal','hasil','lainnya'] as const;

export const ubahMuridInput=z.object({
  nama:z.string().trim().min(1).max(120).optional(),
  jenjang:z.string().trim().max(40).nullable().optional(),
  sekolah:z.string().trim().max(120).nullable().optional(),
  catatan:z.string().trim().max(2000).nullable().optional(),
  tanggalLahir:tanggalLahirZ.nullable().optional(),
  aktif:z.boolean().optional(),
  /** Only with aktif:false: why the student stopped (optional), recorded in murid_berhenti for the trends page. */
  alasanBerhenti:z.enum(ALASAN_BERHENTI).nullable().optional(),
  catatanBerhenti:z.string().trim().max(300).nullable().optional(),
}).strict();

/**
 * With billing on, making an inactive student active again counts against the plan's cap, under
 * the same lock as adding one. Deactivating, and every other change, is always allowed.
 */
export async function ubahMurid(ctx:Ctx,id:string,input:z.infer<typeof ubahMuridInput>,opsi:OpsiBatas={}) {
  wajibPengelola(ctx);
  const r=await withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar&&input.aktif===true){
      const m=await tx.query<{aktif:boolean}>('SELECT aktif FROM murid WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
      if(m.rows[0]&&!m.rows[0].aktif)await wajibMuatMurid(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()},1);
    }
    // Switching a student off is a fact with its moment and optional reason (the trends page counts it).
    if(input.aktif===false){
      const m=await tx.query<{aktif:boolean}>('SELECT aktif FROM murid WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,id]);
      if(m.rows[0]?.aktif)await tx.query(`INSERT INTO murid_berhenti(lembaga_id,murid_id,alasan,catatan,dicatat_oleh,dicatat_pada) VALUES ($1,$2,$3,$4,$5,$6)`,
        [ctx.lembagaId,id,input.alasanBerhenti??null,input.catatanBerhenti||null,ctx.penggunaId,ctx.now()]);
    }
    return tx.query(`UPDATE murid SET nama=COALESCE($3::text,nama),
      jenjang=CASE WHEN $4::boolean THEN $5::text ELSE jenjang END,
      sekolah=CASE WHEN $6::boolean THEN $7::text ELSE sekolah END,
      catatan=CASE WHEN $8::boolean THEN $9::text ELSE catatan END,
      aktif=COALESCE($10::boolean,aktif),
      tanggal_lahir=CASE WHEN $11::boolean THEN $12::date ELSE tanggal_lahir END
    WHERE lembaga_id=$1 AND id=$2 RETURNING id`,
    [ctx.lembagaId,id,input.nama??null,input.jenjang!==undefined,input.jenjang||null,input.sekolah!==undefined,input.sekolah||null,
     input.catatan!==undefined,input.catatan||null,input.aktif??null,input.tanggalLahir!==undefined,input.tanggalLahir??null]);
  });
  if(!r.rowCount)throw notFound();
  return {ok:true};
}

export async function daftarWali(ctx:Ctx) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT w.id,w.nama,w.msisdn,w.hubungan,
      COALESCE(json_agg(json_build_object('id',m.id,'nama',m.nama)) FILTER (WHERE m.id IS NOT NULL),'[]') AS murid
    FROM wali w LEFT JOIN murid m ON m.lembaga_id=w.lembaga_id AND m.wali_id=w.id AND m.aktif
    WHERE w.lembaga_id=$1 GROUP BY w.id ORDER BY w.nama`,[ctx.lembagaId]);
  return r.rows;
}

export async function detailWali(ctx:Ctx,id:string,publicAppUrl:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query<{id:string;nama:string;msisdn:string;hubungan:string|null;token_portal:string}>(
    'SELECT id,nama,msisdn,hubungan,token_portal FROM wali WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
  const w=r.rows[0];if(!w)throw notFound();
  return {id:w.id,nama:w.nama,msisdn:w.msisdn,hubungan:w.hubungan,tautanPortal:tautanPortal(publicAppUrl,w.token_portal)};
}

export const tautanPortal=(base:string,token:string)=>`${base.replace(/\/$/,'')}/w/${token}`;

export const ubahWaliInput=z.object({
  nama:z.string().trim().min(1).max(120).optional(),
  msisdn:msisdnInput.optional(),
  hubungan:z.string().trim().max(40).nullable().optional(),
}).strict();

export async function ubahWali(ctx:Ctx,id:string,input:z.infer<typeof ubahWaliInput>) {
  wajibPengelola(ctx);
  try {
    const r=await ctx.db.query(`UPDATE wali SET nama=COALESCE($3::text,nama),msisdn=COALESCE($4::text,msisdn),
        hubungan=CASE WHEN $5::boolean THEN $6::text ELSE hubungan END WHERE lembaga_id=$1 AND id=$2 RETURNING id`,
      [ctx.lembagaId,id,input.nama??null,input.msisdn??null,input.hubungan!==undefined,input.hubungan||null]);
    if(!r.rowCount)throw notFound();
  } catch(error){
    if((error as {code?:string}).code==='23505')throw new AppError(409,'NOMOR_WALI_SUDAH_ADA');
    throw error;
  }
  return {ok:true};
}

/** The old link dies immediately; use it when the link has spread to the wrong people. */
export async function putarTokenWali(ctx:Ctx,id:string,publicAppUrl:string) {
  wajibPengelola(ctx);
  const token=tokenPortal();
  const r=await ctx.db.query('UPDATE wali SET token_portal=$3 WHERE lembaga_id=$1 AND id=$2 RETURNING id',[ctx.lembagaId,id,token]);
  if(!r.rowCount)throw notFound();
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'wali.token_diputar',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({waliId:id})]);
  return {tautanPortal:tautanPortal(publicAppUrl,token)};
}

export const programInput=z.discriminatedUnion('tipe',[
  z.object({tipe:z.literal('paket'),nama:z.string().trim().min(1).max(120),jumlahPertemuan:z.number().int().min(1).max(365),
    masaBerlakuHari:z.number().int().min(1).max(730),harga:z.number().int().min(0).max(1_000_000_000)}).strict(),
  z.object({tipe:z.literal('spp'),nama:z.string().trim().min(1).max(120),harga:z.number().int().min(0).max(1_000_000_000)}).strict(),
]);

export async function buatProgram(ctx:Ctx,input:z.infer<typeof programInput>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query<{id:string}>(`INSERT INTO program(lembaga_id,nama,tipe,jumlah_pertemuan,masa_berlaku_hari,harga) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [ctx.lembagaId,input.nama,input.tipe,input.tipe==='paket'?input.jumlahPertemuan:null,input.tipe==='paket'?input.masaBerlakuHari:null,input.harga]);
  return {id:r.rows[0]!.id};
}

export async function daftarProgram(ctx:Ctx) {
  wajibPengelola(ctx);
  return (await ctx.db.query(`SELECT id,nama,tipe,jumlah_pertemuan AS "jumlahPertemuan",masa_berlaku_hari AS "masaBerlakuHari",harga,aktif
    FROM program WHERE lembaga_id=$1 ORDER BY aktif DESC,nama,id`,[ctx.lembagaId])).rows;
}

export async function detailProgram(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT id,nama,tipe,jumlah_pertemuan AS "jumlahPertemuan",masa_berlaku_hari AS "masaBerlakuHari",harga,aktif
    FROM program WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

export const ubahProgramInput=z.object({
  nama:z.string().trim().min(1).max(120).optional(),
  harga:z.number().int().min(0).max(1_000_000_000).optional(),
  aktif:z.boolean().optional(),
}).strict();

/** Session count and validity can't be changed: packages already bought have copied them. Create a new program. */
export async function ubahProgram(ctx:Ctx,id:string,input:z.infer<typeof ubahProgramInput>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('UPDATE program SET nama=COALESCE($3::text,nama),harga=COALESCE($4::bigint,harga),aktif=COALESCE($5::boolean,aktif) WHERE lembaga_id=$1 AND id=$2 RETURNING id',
    [ctx.lembagaId,id,input.nama??null,input.harga??null,input.aktif??null]);
  if(!r.rowCount)throw notFound();
  return {ok:true};
}

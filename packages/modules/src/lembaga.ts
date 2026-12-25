import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { ZONA_WAKTU } from '../../shared/src/time.js';
import { hashSandi,emailSchema,sandiSchema,emailGanda,simpanSandi } from './auth.js';
import { AppError,notFound } from './errors.js';
import { batalkanTautanPengguna,terbitkanTautan } from './tautan-masuk.js';
import { bahasaSchema } from './bahasa.js';
import { wajibOwner,wajibPengelola,type Ctx } from './context.js';
import { lembagaSaya } from './cabang.js';
import { wajibMuatTim } from './hak.js';
import type { OpsiBatas } from './murid.js';

export async function profil(ctx:Ctx) {
  const r=await ctx.db.query(`SELECT l.id,l.nama,l.kota,l.mode,l.guru_sekolah AS "guruSekolah",l.zona_waktu AS "zonaWaktu",l.aturan_kuota AS "aturanKuota",
      l.kontak_msisdn AS "kontakMsisdn",l.demo,l.laporan_otomatis AS "laporanOtomatis",l.bahasa_wali AS "bahasaWali",l.libur_nasional AS "liburNasional",p.bahasa,p.nama AS "namaPengguna",p.email,k.peran
    FROM lembaga l JOIN keanggotaan k ON k.lembaga_id=l.id JOIN pengguna p ON p.id=k.pengguna_id
    WHERE l.id=$1 AND p.id=$2`,[ctx.lembagaId,ctx.penggunaId]);
  return {...r.rows[0],lembagaSaya:await lembagaSaya(ctx)};
}

const efek=z.number().int().min(0).max(1);
export const ubahLembagaSchema=z.object({
  nama:z.string().trim().min(2).max(120).optional(),
  kota:z.string().trim().max(80).nullable().optional(),
  zonaWaktu:z.enum(ZONA_WAKTU).optional(),
  kontakMsisdn:z.string().nullable().optional(),
  aturanKuota:z.object({hadir:efek.optional(),alpa:efek.optional(),izin:efek.optional(),izin_mendadak:efek.optional(),sakit:efek.optional()}).strict().optional(),
  laporanOtomatis:z.boolean().optional(),
  /** Language of everything facing guardians: portal, receipts, reports, WhatsApp messages. */
  bahasaWali:bahasaSchema.optional(),
  /** National holidays: 'tandai' flags sessions on them, 'lewati' does not create them (libur.ts). */
  liburNasional:z.enum(['tandai','lewati']).optional(),
}).strict();

export async function ubahLembaga(ctx:Ctx,input:z.infer<typeof ubahLembagaSchema>) {
  wajibOwner(ctx);
  let kontak:string|null|undefined=undefined;
  if(input.kontakMsisdn!==undefined){
    kontak=input.kontakMsisdn===null||input.kontakMsisdn===''?null:normalizeMsisdn(input.kontakMsisdn);
    if(input.kontakMsisdn&&!kontak)throw new AppError(400,'NOMOR_TIDAK_VALID');
  }
  await ctx.db.query(`UPDATE lembaga SET
      nama=COALESCE($2::text,nama),
      kota=CASE WHEN $3::boolean THEN $4::text ELSE kota END,
      zona_waktu=COALESCE($5::text,zona_waktu),
      kontak_msisdn=CASE WHEN $6::boolean THEN $7::text ELSE kontak_msisdn END,
      -- Merged: keys that aren't sent stay as they were.
      aturan_kuota=aturan_kuota||COALESCE($8::jsonb,'{}'::jsonb),
      laporan_otomatis=COALESCE($9::boolean,laporan_otomatis),
      bahasa_wali=COALESCE($10::text,bahasa_wali),
      libur_nasional=COALESCE($11::text,libur_nasional)
    WHERE id=$1`,
    [ctx.lembagaId,input.nama??null,input.kota!==undefined,input.kota||null,input.zonaWaktu??null,kontak!==undefined,kontak??null,
     input.aturanKuota?JSON.stringify(input.aturanKuota):null,input.laporanOtomatis??null,input.bahasaWali??null,input.liburNasional??null]);
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'lembaga.diubah',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify(input)]);
  return profil(ctx);
}

export async function daftarTim(ctx:Ctx) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT p.id,p.nama,p.email,p.msisdn,k.peran,k.tarif_sesi AS "tarifSesi",k.aktif
    FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id WHERE k.lembaga_id=$1 ORDER BY k.peran,p.nama`,[ctx.lembagaId]);
  return r.rows;
}

export const tambahAnggotaSchema=z.object({
  nama:z.string().trim().min(1).max(120),
  email:emailSchema,
  /** Empty = invite via link: the member creates their own password. */
  sandi:sandiSchema.optional(),
  peran:z.enum(['admin','tutor']),
  tarifSesi:z.number().int().min(0).max(10_000_000).default(0),
  nomorWa:z.string().trim().max(30).optional(),
  /** UI language of the new member (also the language of WhatsApp messages to them). */
  bahasa:bahasaSchema.default('en'),
}).strict();

function nomorOpsional(v:string|null|undefined):string|null|undefined {
  if(v===undefined)return undefined;
  if(v===null||v==='')return null;
  const n=normalizeMsisdn(v);
  if(!n)throw new AppError(400,'NOMOR_TIDAK_VALID');
  return n;
}

/**
 * Owner creates a tutor/admin account. With `sandi`, the owner sets the initial password themselves.
 * Without `sandi`, the account is created without a password, then an invitation
 * link is created and sent via WhatsApp (`opsiTautan` required from the route).
 * With billing on, the plan's team cap applies (403 BATAS_TIM, hak.ts), to both paths.
 */
export async function tambahAnggota(ctx:Ctx,input:z.infer<typeof tambahAnggotaSchema>,opsiTautan?:{gatewayTersedia:boolean;publicAppUrl:string},opsi:OpsiBatas={}) {
  wajibOwner(ctx);
  if(ctx.mode==='privat')throw new AppError(400,'MODE_PRIVAT_SATU_PENGAJAR');
  const msisdn=nomorOpsional(input.nomorWa)??null;
  const undangan=input.sandi===undefined;
  if(undangan&&!opsiTautan)throw new Error('opsiTautan wajib untuk undangan');
  const hash=input.sandi===undefined?null:await hashSandi(input.sandi);
  return withTransaction(ctx.db,async tx=>{
    const ada=await tx.query<{id:string}>('SELECT id FROM pengguna WHERE email=$1 FOR UPDATE',[input.email]);
    if(ada.rows[0])return tambahDariCabang(tx,ctx,ada.rows[0].id,input,opsi);
    if(opsi.berbayar)await wajibMuatTim(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()});
    const p=await tx.query<{id:string}>('INSERT INTO pengguna(email,nama,msisdn,bahasa) VALUES ($1,$2,$3,$4) RETURNING id',[input.email,input.nama,msisdn,input.bahasa]);
    if(hash)await simpanSandi(tx,p.rows[0]!.id,hash);
    await tx.query('INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran,tarif_sesi) VALUES ($1,$2,$3,$4)',[ctx.lembagaId,p.rows[0]!.id,input.peran,input.tarifSesi]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tim.ditambah',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({email:input.email,peran:input.peran})]);
    const id=p.rows[0]!.id;
    if(!undangan)return {id};
    const t=await terbitkanTautan(tx,{lembagaId:ctx.lembagaId,penggunaId:id,nama:input.nama,msisdn,tujuan:'undangan',dibuatOleh:ctx.penggunaId,now:ctx.now(),
      publicAppUrl:opsiTautan!.publicAppUrl,gatewayTersedia:opsiTautan!.gatewayTersedia});
    return {id,tautan:t.tautan,berlakuSampai:t.berlakuSampai,wa:t.wa};
  }).catch(error=>{if(emailGanda(error))throw new AppError(409,'EMAIL_SUDAH_TERDAFTAR');throw error;});
}

/**
 * The email already has an account. It joins this institution only if that person already works at
 * another institution the same owner owns (a tutor teaching at two branches). Their name, number and
 * password stay as they are: no new account, no invitation. Anyone else's account stays out of reach,
 * with the same answer as before multi-branch existed.
 */
async function tambahDariCabang(tx:Queryable,ctx:Ctx,penggunaId:string,input:z.infer<typeof tambahAnggotaSchema>,opsi:OpsiBatas) {
  const cabangSendiri=await tx.query(`SELECT 1 FROM keanggotaan m JOIN keanggotaan o ON o.lembaga_id=m.lembaga_id AND o.peran='owner' AND o.pengguna_id=$2
    WHERE m.pengguna_id=$1 AND m.lembaga_id<>$3`,[penggunaId,ctx.penggunaId,ctx.lembagaId]);
  if(!cabangSendiri.rowCount)throw new AppError(409,'EMAIL_SUDAH_TERDAFTAR');
  if((await tx.query('SELECT 1 FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2',[ctx.lembagaId,penggunaId])).rowCount)throw new AppError(409,'SUDAH_ANGGOTA');
  if(opsi.berbayar)await wajibMuatTim(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()});
  await tx.query('INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran,tarif_sesi) VALUES ($1,$2,$3,$4)',[ctx.lembagaId,penggunaId,input.peran,input.tarifSesi]);
  await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tim.ditambah',$3)`,
    [ctx.lembagaId,ctx.penggunaId,JSON.stringify({email:input.email,peran:input.peran,dariCabang:true})]);
  return {id:penggunaId,dariCabang:true as const};
}

export const ubahAnggotaSchema=z.object({
  tarifSesi:z.number().int().min(0).max(10_000_000).optional(),
  aktif:z.boolean().optional(),
  peran:z.enum(['admin','tutor']).optional(),
  nomorWa:z.string().trim().max(30).nullable().optional(),
}).strict();

/** With billing on, making an inactive admin or tutor active again counts against the plan's team cap. */
export async function ubahAnggota(ctx:Ctx,penggunaId:string,input:z.infer<typeof ubahAnggotaSchema>,opsi:OpsiBatas={}) {
  wajibOwner(ctx);
  const r=await withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar&&input.aktif===true){
      const k=await tx.query<{aktif:boolean;peran:string}>('SELECT aktif,peran FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2',[ctx.lembagaId,penggunaId]);
      if(k.rows[0]&&!k.rows[0].aktif&&k.rows[0].peran!=='owner')await wajibMuatTim(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()});
    }
    return tx.query(`UPDATE keanggotaan SET tarif_sesi=COALESCE($3::bigint,tarif_sesi),aktif=COALESCE($4::boolean,aktif),
      peran=CASE WHEN peran='owner' THEN peran ELSE COALESCE($5::text,peran) END
    WHERE lembaga_id=$1 AND pengguna_id=$2 AND (peran<>'owner' OR $4::boolean IS NULL OR $4::boolean) RETURNING pengguna_id`,
    [ctx.lembagaId,penggunaId,input.tarifSesi??null,input.aktif??null,input.peran??null]);
  });
  if(!r.rowCount)throw notFound();
  const msisdn=nomorOpsional(input.nomorWa);
  if(msisdn!==undefined)await ctx.db.query('UPDATE pengguna SET msisdn=$2 WHERE id=$1',[penggunaId,msisdn]);
  // Only their sessions in this institution: the same person may still work at another branch.
  if(input.aktif===false)await ctx.db.query('DELETE FROM sesi_login WHERE pengguna_id=$1 AND lembaga_id=$2',[penggunaId,ctx.lembagaId]);
  if(input.aktif===false)await batalkanTautanPengguna(ctx.db,ctx.lembagaId,penggunaId,ctx.now());
  return {ok:true};
}

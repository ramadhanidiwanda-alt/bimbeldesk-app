import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import type { Bahasa } from './bahasa.js';
import { cocokSandi,hashSandi,hashToken,sandiSchema,simpanSandi } from './auth.js';
import { antreEmailAturUlang,emailTautanDibatasi } from './email.js';

/*
 * Sign-in links via WhatsApp: invitations for new members and password
 * reset. A random 32-byte token; only its sha256 hash is stored. Single use,
 * valid 72 hours (invitation) or 60 minutes (reset). The message goes through the
 * kiriman_wa queue with trigger 'tautan_masuk': fixed text, to the user's own number
 * (not a guardian, so quiet hours don't apply), and not recomputed by the
 * sender, which only checks that the link is still valid.
 */

export type Tujuan='undangan'|'atur_ulang';
export type StatusWa='diantrekan'|'tidak_aktif'|'tanpa_nomor'|'dibatasi';
/** At most this many sign-in link messages to one number per 24 hours, across institutions. */
const BATAS_PER_NOMOR=3;

const MENIT=60_000;
export const BERLAKU_MS:Record<Tujuan,number>={undangan:72*60*MENIT,atur_ulang:60*MENIT};
const POLA_TOKEN=/^[A-Za-z0-9_-]{43}$/;

export const tautanSchema=z.object({sandi:sandiSchema}).strict();
/** sandiLama is required only when the account has a password; an account made with Google sets its first one. */
export const gantiSandiSchema=z.object({sandiLama:z.string().min(1).max(200).optional(),sandiBaru:sandiSchema}).strict();

export const tautanUrl=(publicAppUrl:string,token:string)=>`${publicAppUrl.replace(/\/$/,'')}/atur-sandi/${token}`;

/** A name from another user may contain a link or phone number: strip them, tidy up, cut to 40 characters. */
export function bersihkanNama(s:string,cadangan:string):string {
  const b=s.replace(/https?:\/\/\S*/gi,' ').replace(/\S+\.(?:com|id|net|org|co|io|me|link|xyz|app|shop|top)\b\S*/gi,' ')
    .replace(/https?|www/gi,' ').replace(/(?:\d[\s.\-]?){6,}/g,' ').replace(/\s+/g,' ').trim().slice(0,40).trim();
  return b||cadangan;
}

/** Message language = the recipient's UI language (pengguna.bahasa). */
function teksPesan(tujuan:Tujuan,nama:string,lembaga:string,link:string,bahasa:Bahasa):string {
  if(bahasa==='en')return tujuan==='undangan'
    ?`Hi ${nama}, ${lembaga} has invited you to use BimbelDesk. Set your password with this link (valid for 3 days): ${link}`
    :`Hi ${nama}, here is the link to set a new password for BimbelDesk at ${lembaga} (valid for 1 hour): ${link}`;
  return tujuan==='undangan'
    ?`Halo ${nama}, ${lembaga} mengundang Anda memakai BimbelDesk. Buat kata sandi lewat tautan ini (berlaku 3 hari): ${link}`
    :`Halo ${nama}, ini tautan untuk membuat kata sandi baru di BimbelDesk ${lembaga} (berlaku 1 jam): ${link}`;
}

interface Terbit {
  lembagaId:string;
  penggunaId:string;
  nama:string;
  msisdn:string|null;
  tujuan:Tujuan;
  /** null = the user themselves requested it (forgot password). */
  dibuatOleh:string|null;
  now:Date;
  publicAppUrl:string;
  /** The institution's WhatsApp gateway is available (not null). The 'terhubung' number is checked here. */
  gatewayTersedia:boolean;
}

/**
 * Creates a new link (cancelling the old one for the same user+purpose,
 * including its still-queued message) and queues its message if WhatsApp is active.
 * Called inside the caller's transaction.
 */
export async function terbitkanTautan(tx:Queryable,o:Terbit):Promise<{id:string;tautan:string;berlakuSampai:Date;tujuan:Tujuan;wa:StatusWa;bahasa:Bahasa}> {
  const token=randomBytes(32).toString('base64url');
  const berlakuSampai=new Date(o.now.getTime()+BERLAKU_MS[o.tujuan]);
  const lama=await tx.query<{id:string}>(`UPDATE tautan_masuk SET dibatalkan_pada=$4 WHERE lembaga_id=$1 AND pengguna_id=$2 AND tujuan=$3
      AND dipakai_pada IS NULL AND dibatalkan_pada IS NULL RETURNING id`,[o.lembagaId,o.penggunaId,o.tujuan,o.now]);
  if(lama.rowCount)for(const tabel of ['kiriman_wa','kiriman_email'])await tx.query(`UPDATE ${tabel} SET status='batal',alasan='DIGANTI_TAUTAN_BARU' WHERE lembaga_id=$1 AND pemicu='tautan_masuk' AND status='antre' AND objek_id=ANY($2::uuid[])`,
    [o.lembagaId,lama.rows.map(r=>r.id)]);
  const t=await tx.query<{id:string}>(`INSERT INTO tautan_masuk(lembaga_id,pengguna_id,tujuan,token_hash,kedaluwarsa_pada,dibuat_oleh,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [o.lembagaId,o.penggunaId,o.tujuan,hashToken(token),berlakuSampai,o.dibuatOleh,o.now]);
  const id=t.rows[0]!.id;
  const tautan=tautanUrl(o.publicAppUrl,token);
  const bahasa=(await tx.query<{bahasa:Bahasa}>('SELECT bahasa FROM pengguna WHERE id=$1',[o.penggunaId])).rows[0]?.bahasa??'en';
  await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tautan_masuk.dibuat',$3)`,
    [o.lembagaId,o.dibuatOleh,JSON.stringify({untuk:o.penggunaId,tujuan:o.tujuan})]);
  if(!o.msisdn)return {id,tautan,berlakuSampai,tujuan:o.tujuan,wa:'tanpa_nomor',bahasa};
  const p=await tx.query<{status:string}>('SELECT status FROM perangkat_wa WHERE lembaga_id=$1',[o.lembagaId]);
  if(!o.gatewayTersedia||p.rows[0]?.status!=='terhubung')return {id,tautan,berlakuSampai,tujuan:o.tujuan,wa:'tidak_aktif',bahasa};
  const dipakai=await tx.query<{n:number}>(`SELECT count(*)::int AS n FROM kiriman_wa WHERE pemicu='tautan_masuk' AND tujuan=$1 AND dibuat_pada>$2`,[o.msisdn,new Date(o.now.getTime()-24*3600_000)]);
  if(dipakai.rows[0]!.n>=BATAS_PER_NOMOR)return {id,tautan,berlakuSampai,tujuan:o.tujuan,wa:'dibatasi',bahasa};
  const l=await tx.query<{nama:string}>('SELECT nama FROM lembaga WHERE id=$1',[o.lembagaId]);
  // Only the recipient's name and the institution's name: no other person's data in the message.
  const teks=teksPesan(o.tujuan,bersihkanNama(o.nama,bahasa==='en'?'there':'Anda'),bersihkanNama(l.rows[0]!.nama,bahasa==='en'?'your institution':'lembaga Anda'),tautan,bahasa).slice(0,1500);
  await tx.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,objek_id,wali_id,tujuan,teks,kirim_setelah,batas_kirim,dibuat_pada)
    VALUES ($1,$2,'tautan_masuk',$3,NULL,$4,$5,$6,$7,$6)`,[o.lembagaId,`tautan_masuk:${t.rows[0]!.id}`,t.rows[0]!.id,o.msisdn,teks,o.now,berlakuSampai]);
  return {id,tautan,berlakuSampai,tujuan:o.tujuan,wa:'diantrekan',bahasa};
}

/** Cancels all unused links of a member, along with their still-queued messages. */
export async function batalkanTautanPengguna(tx:Queryable,lembagaId:string,penggunaId:string,now:Date) {
  const r=await tx.query<{id:string}>(`UPDATE tautan_masuk SET dibatalkan_pada=$3 WHERE lembaga_id=$1 AND pengguna_id=$2 AND dipakai_pada IS NULL AND dibatalkan_pada IS NULL RETURNING id`,[lembagaId,penggunaId,now]);
  if(r.rowCount)for(const tabel of ['kiriman_wa','kiriman_email'])await tx.query(`UPDATE ${tabel} SET status='batal',alasan='TAUTAN_DIBATALKAN' WHERE lembaga_id=$1 AND pemicu='tautan_masuk' AND status='antre' AND objek_id=ANY($2::uuid[])`,[lembagaId,r.rows.map(x=>x.id)]);
}

/** Owner sends a sign-in link to an active member of their institution (not themselves). */
export async function kirimTautanMasuk(ctx:Ctx,penggunaId:string,gatewayTersedia:boolean,publicAppUrl:string) {
  wajibOwner(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{nama:string;msisdn:string|null;pernah:Date|null}>(`SELECT p.nama,p.msisdn,p.pernah_masuk_pada AS pernah
      FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id WHERE k.lembaga_id=$1 AND k.pengguna_id=$2 AND k.aktif AND k.peran<>'owner' FOR UPDATE OF p`,[ctx.lembagaId,penggunaId]);
    const m=r.rows[0];
    if(!m)throw notFound();
    const hasil=await terbitkanTautan(tx,{lembagaId:ctx.lembagaId,penggunaId,nama:m.nama,msisdn:m.msisdn,tujuan:m.pernah?'atur_ulang':'undangan',
      dibuatOleh:ctx.penggunaId,now:ctx.now(),publicAppUrl,gatewayTersedia});
    return {tautan:hasil.tautan,berlakuSampai:hasil.berlakuSampai,tujuan:hasil.tujuan,wa:hasil.wa,bahasa:hasil.bahasa};
  });
}

/**
 * "Forgot password": only for an active member of a non-demo institution. The link goes by
 * email (sender support@) when email is on, and by WhatsApp when the account has a number
 * and its institution's number is connected; with neither channel no link is created.
 * Never throws because the email doesn't exist; the caller always answers the same.
 */
export async function lupaSandi(db:Db,email:string,o:{now:Date;publicAppUrl:string;gatewayTersedia:boolean;email?:{alamatBalas:string}|null}):Promise<void> {
  const emailAktif=o.email??null;
  if(!o.gatewayTersedia&&!emailAktif)return;
  await withTransaction(db,async tx=>{
    const r=await tx.query<{id:string;nama:string;email:string;msisdn:string|null;lembaga_id:string;lembaga:string;wa:boolean}>(`SELECT p.id,p.nama,p.email,p.msisdn,k.lembaga_id,l.nama AS lembaga,
        (p.msisdn IS NOT NULL AND EXISTS (SELECT 1 FROM perangkat_wa w WHERE w.lembaga_id=l.id AND w.status='terhubung')) AS wa
      FROM pengguna p JOIN keanggotaan k ON k.pengguna_id=p.id AND k.aktif JOIN lembaga l ON l.id=k.lembaga_id AND NOT l.demo
      WHERE p.email=$1 AND ($2::boolean OR (p.msisdn IS NOT NULL AND EXISTS (SELECT 1 FROM perangkat_wa w WHERE w.lembaga_id=l.id AND w.status='terhubung')))
      ORDER BY (k.lembaga_id=p.lembaga_terakhir_id) IS TRUE DESC,l.dibuat_pada,l.id LIMIT 1 FOR UPDATE OF p`,[email,emailAktif!==null]);
    const u=r.rows[0];
    if(!u)return;
    const lewatWa=o.gatewayTersedia&&u.wa;
    if(!lewatWa&&!emailAktif)return;
    // An active, recent (10 minutes) reset link already exists: don't cancel it and send again,
    // so others can't keep harassing or locking out the account owner.
    const baru=await tx.query(`SELECT 1 FROM tautan_masuk WHERE lembaga_id=$1 AND pengguna_id=$2 AND tujuan='atur_ulang' AND dipakai_pada IS NULL AND dibatalkan_pada IS NULL
      AND kedaluwarsa_pada>$3 AND dibuat_pada>$4`,[u.lembaga_id,u.id,o.now,new Date(o.now.getTime()-10*MENIT)]);
    if(baru.rowCount)return;
    // Over the per-address email limit: don't issue a link nobody receives (it would cancel the valid one).
    const lewatEmail=emailAktif!==null&&!await emailTautanDibatasi(tx,u.email,o.now);
    if(!lewatWa&&!lewatEmail)return;
    const hasil=await terbitkanTautan(tx,{lembagaId:u.lembaga_id,penggunaId:u.id,nama:u.nama,msisdn:lewatWa?u.msisdn:null,tujuan:'atur_ulang',dibuatOleh:null,now:o.now,
      publicAppUrl:o.publicAppUrl,gatewayTersedia:lewatWa});
    if(lewatEmail&&emailAktif){
      await antreEmailAturUlang(tx,{lembagaId:u.lembaga_id,penggunaId:u.id,tautanId:hasil.id,email:u.email,
        nama:bersihkanNama(u.nama,hasil.bahasa==='en'?'there':'Anda'),lembagaNama:bersihkanNama(u.lembaga,hasil.bahasa==='en'?'your institution':'lembaga Anda'),
        tautan:hasil.tautan,bahasa:hasil.bahasa,now:o.now,berlakuSampai:hasil.berlakuSampai,alamatBalas:emailAktif.alamatBalas});
    }
  });
}

/**
 * For the person running the server (scripts/tautan-sandi.ts): a reset link when neither email nor
 * WhatsApp can deliver one, owners included. Null when there is no such active account.
 */
export async function tautanDariServer(db:Db,email:string,now:Date,publicAppUrl:string) {
  return withTransaction(db,async tx=>{
    const r=await tx.query<{id:string;nama:string;lembaga_id:string}>(`SELECT p.id,p.nama,k.lembaga_id
      FROM pengguna p JOIN keanggotaan k ON k.pengguna_id=p.id AND k.aktif JOIN lembaga l ON l.id=k.lembaga_id AND NOT l.demo
      WHERE p.email=$1 ORDER BY (k.lembaga_id=p.lembaga_terakhir_id) IS TRUE DESC,l.dibuat_pada,l.id LIMIT 1 FOR UPDATE OF p`,[email]);
    const u=r.rows[0];
    if(!u)return null;
    const h=await terbitkanTautan(tx,{lembagaId:u.lembaga_id,penggunaId:u.id,nama:u.nama,msisdn:null,tujuan:'atur_ulang',dibuatOleh:null,now,publicAppUrl,gatewayTersedia:false});
    return {tautan:h.tautan,berlakuSampai:h.berlakuSampai};
  });
}

const tautanTidakBerlaku=()=>new AppError(404,'TAUTAN_TIDAK_BERLAKU');

/** Link validity condition: not used/cancelled/expired and its member still active. */
const SYARAT_BERLAKU=`t.token_hash=$1 AND t.dipakai_pada IS NULL AND t.dibatalkan_pada IS NULL AND t.kedaluwarsa_pada>$2`;

export async function lihatTautan(db:Queryable,token:string,now:Date) {
  if(!POLA_TOKEN.test(token))throw tautanTidakBerlaku();
  const r=await db.query<{nama:string;lembaga:string;tujuan:Tujuan;berlaku:Date}>(`SELECT p.nama,l.nama AS lembaga,t.tujuan,t.kedaluwarsa_pada AS berlaku
    FROM tautan_masuk t JOIN keanggotaan k ON k.lembaga_id=t.lembaga_id AND k.pengguna_id=t.pengguna_id AND k.aktif
    JOIN pengguna p ON p.id=t.pengguna_id JOIN lembaga l ON l.id=t.lembaga_id WHERE ${SYARAT_BERLAKU}`,[hashToken(token),now]);
  const row=r.rows[0];
  if(!row)throw tautanTidakBerlaku();
  return {nama:row.nama,lembagaNama:row.lembaga,tujuan:row.tujuan,berlakuSampai:row.berlaku};
}

/** Use a link: set the password and revoke all old sessions. Returns whom to open a new session for. */
export async function pakaiTautan(db:Db,token:string,sandi:string,now:Date):Promise<{penggunaId:string;lembagaId:string}> {
  await lihatTautan(db,token,now); // cheap 404 before scrypt
  const hash=await hashSandi(sandi);
  return withTransaction(db,async tx=>{
    // Atomic claim: two simultaneous requests, only one wins.
    const r=await tx.query<{id:string;pengguna_id:string;lembaga_id:string}>(`UPDATE tautan_masuk t SET dipakai_pada=$2
      WHERE ${SYARAT_BERLAKU} AND EXISTS (SELECT 1 FROM keanggotaan k WHERE k.lembaga_id=t.lembaga_id AND k.pengguna_id=t.pengguna_id AND k.aktif)
      RETURNING t.id,t.pengguna_id,t.lembaga_id`,[hashToken(token),now]);
    const t=r.rows[0];
    if(!t)throw tautanTidakBerlaku();
    await simpanSandi(tx,t.pengguna_id,hash);
    // Other unused links for this person die too, in every institution they belong to:
    // the password belongs to the account, not to one branch.
    const lembagaLain=await tx.query<{lembaga_id:string}>(`SELECT DISTINCT lembaga_id FROM tautan_masuk WHERE pengguna_id=$1 AND dipakai_pada IS NULL AND dibatalkan_pada IS NULL`,[t.pengguna_id]);
    for(const {lembaga_id} of lembagaLain.rows)await batalkanTautanPengguna(tx,lembaga_id,t.pengguna_id,now);
    for(const tabel of ['kiriman_wa','kiriman_email'])await tx.query(`UPDATE ${tabel} SET status='batal',alasan='TAUTAN_DIPAKAI' WHERE lembaga_id=$1 AND pemicu='tautan_masuk' AND status='antre' AND objek_id=$2`,[t.lembaga_id,t.id]);
    await tx.query('DELETE FROM sesi_login WHERE pengguna_id=$1',[t.pengguna_id]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi) VALUES ($1,$2,'tautan_masuk.dipakai')`,[t.lembaga_id,t.pengguna_id]);
    return {penggunaId:t.pengguna_id,lembagaId:t.lembaga_id};
  });
}

/**
 * Change your own password. Other sessions are revoked; the session in use stays.
 * An account that only ever signed in with Google has no password yet and sets its first one.
 */
export async function gantiSandi(ctx:Ctx,input:z.infer<typeof gantiSandiSchema>) {
  if(ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_GANTI_SANDI');
  const r=await ctx.db.query<{sandi:string|null}>(`SELECT sandi FROM akun_masuk WHERE pengguna_id=$1 AND penyedia='credential'`,[ctx.penggunaId]);
  const lama=r.rows[0]?.sandi??null;
  if(lama!==null){
    if(input.sandiLama===undefined||!await cocokSandi(input.sandiLama,lama))throw new AppError(400,'SANDI_LAMA_SALAH');
    if(input.sandiBaru===input.sandiLama)throw new AppError(400,'SANDI_SAMA');
  }
  const hash=await hashSandi(input.sandiBaru);
  await withTransaction(ctx.db,async tx=>{
    await simpanSandi(tx,ctx.penggunaId,hash);
    await tx.query('DELETE FROM sesi_login WHERE pengguna_id=$1 AND id IS DISTINCT FROM $2::uuid',[ctx.penggunaId,ctx.sesiId??null]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi) VALUES ($1,$2,'sandi.diganti')`,[ctx.lembagaId,ctx.penggunaId]);
  });
  return {ok:true};
}

/** Whether the signed-in account has a password and which Google identity, if any, is linked to it. */
export async function caraMasuk(ctx:Ctx) {
  const r=await ctx.db.query<{penyedia:string|null;terverifikasi:boolean;email:string}>(
    `SELECT a.penyedia,p.email_terverifikasi AS terverifikasi,p.email FROM pengguna p LEFT JOIN akun_masuk a ON a.pengguna_id=p.id WHERE p.id=$1`,[ctx.penggunaId]);
  const ada=new Set(r.rows.map(x=>x.penyedia));
  return {sandi:ada.has('credential'),google:ada.has('google'),emailTerverifikasi:r.rows[0]?.terverifikasi??false,email:r.rows[0]?.email??''};
}

import { createHash,randomBytes,scrypt,timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { ZONA_WAKTU,type ZonaWaktu } from '../../shared/src/time.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { AppError,notFound } from './errors.js';
import type { Ctx,Peran } from './context.js';
import { bahasaSchema } from './bahasa.js';

const scryptAsync=promisify(scrypt) as (p:string,s:Buffer,k:number,o:object)=>Promise<Buffer>;
const SCRYPT={N:16384,r:8,p:1,maxmem:64*1024*1024};
const SESSION_DAYS=30;

export async function hashSandi(sandi:string):Promise<string> {
  const salt=randomBytes(16);
  const key=await scryptAsync(sandi,salt,32,SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function cocokSandi(sandi:string,simpan:string):Promise<boolean> {
  const [alg,salt,key]=simpan.split('$');
  if(alg!=='scrypt'||!salt||!key)return false;
  const expected=Buffer.from(key,'base64');
  const actual=await scryptAsync(sandi,Buffer.from(salt,'base64'),expected.length,SCRYPT);
  return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
// Fake hash for emails that don't exist, so the response time doesn't reveal
// whether an email is registered.
const DUMMY_HASH=await hashSandi('tidak-pernah-dipakai-'+randomBytes(8).toString('hex'));

export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');

export const emailSchema=z.string().trim().toLowerCase().pipe(z.email().max(254));
export const sandiSchema=z.string().min(8,'SANDI_TERLALU_PENDEK').max(200);

export const daftarSchema=z.object({
  nama:z.string().trim().min(1).max(120),
  email:emailSchema,
  sandi:sandiSchema,
  namaLembaga:z.string().trim().min(2).max(120),
  kota:z.string().trim().max(80).optional(),
  mode:z.enum(['privat','bimbel']),
  /** A school teacher: the app opens on Grades (nilai.ts). Only with mode 'privat', which has the same rules for one person. */
  guruSekolah:z.boolean().default(false),
  zonaWaktu:z.enum(ZONA_WAKTU).default('Asia/Jakarta'),
  /** UI language of the person signing up. The parent-facing language (institution) stays Indonesian. */
  bahasa:bahasaSchema.default('en'),
  /** Owner's WhatsApp number: the institution's contact (daily summary, test message). Optional. */
  nomorWa:z.string().trim().max(30).optional().transform((v,c)=>{
    if(!v)return undefined;
    const n=normalizeMsisdn(v);
    if(!n){c.addIssue({code:'custom',message:'NOMOR_TIDAK_VALID'});return z.NEVER;}
    return n;
  }),
}).strict();

/** Session lifetime in seconds, handed to Better Auth. */
export const MASA_SESI_DETIK=SESSION_DAYS*86_400;

/** Data for a new institution and its owner, without the person's own account details. */
export const lembagaBaruSchema=daftarSchema.pick({namaLembaga:true,kota:true,mode:true,guruSekolah:true,zonaWaktu:true,nomorWa:true});

/** Set (or replace) the password of an account: the 'credential' row of akun_masuk. */
export async function simpanSandi(db:Queryable,penggunaId:string,hash:string) {
  await db.query(`INSERT INTO akun_masuk(pengguna_id,penyedia,id_akun,sandi) VALUES ($1,'credential',$3,$2)
    ON CONFLICT (pengguna_id) WHERE penyedia='credential' DO UPDATE SET sandi=EXCLUDED.sandi,diubah_pada=now()`,[penggunaId,hash,penggunaId]);
}

/** A new institution owned by an existing account. Runs inside the caller's transaction. */
async function buatLembagaPemilik(tx:Queryable,penggunaId:string,input:z.output<typeof lembagaBaruSchema>,demo:boolean):Promise<string> {
  const l=await tx.query<{id:string}>('INSERT INTO lembaga(nama,kota,mode,zona_waktu,demo,kontak_msisdn,guru_sekolah) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [input.namaLembaga,input.kota||null,input.mode,input.zonaWaktu,demo,input.nomorWa??null,input.guruSekolah&&input.mode==='privat']);
  const lembagaId=l.rows[0]!.id;
  await tx.query(`INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran) VALUES ($1,$2,'owner')`,[lembagaId,penggunaId]);
  await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi) VALUES ($1,$2,'lembaga.dibuat')`,[lembagaId,penggunaId]);
  return lembagaId;
}

/** Sign-up with email and password: account, password and institution in one transaction. The route opens the session. */
export async function daftar(db:Db,input:z.output<typeof daftarSchema>,opsi:{demo?:boolean}={}):Promise<{lembagaId:string;penggunaId:string}> {
  const hash=await hashSandi(input.sandi);
  return withTransaction(db,async tx=>{
    const exists=await tx.query('SELECT 1 FROM pengguna WHERE email=$1',[input.email]);
    if(exists.rowCount)throw new AppError(409,'EMAIL_SUDAH_TERDAFTAR');
    const p=await tx.query<{id:string}>('INSERT INTO pengguna(email,nama,msisdn,bahasa) VALUES ($1,$2,$3,$4) RETURNING id',[input.email,input.nama,input.nomorWa??null,input.bahasa]);
    const penggunaId=p.rows[0]!.id;
    await simpanSandi(tx,penggunaId,hash);
    const lembagaId=await buatLembagaPemilik(tx,penggunaId,input,opsi.demo===true);
    return {lembagaId,penggunaId};
  }).catch(error=>{if(emailGanda(error))throw new AppError(409,'EMAIL_SUDAH_TERDAFTAR');throw error;});
}

/**
 * Second half of a Google sign-up: the account exists (Better Auth made it) but has no institution yet.
 * Refused once the account belongs to any institution, so this never adds a second one by the back door.
 */
export async function lengkapiPendaftaran(db:Db,penggunaId:string,input:z.output<typeof lembagaBaruSchema>&{bahasa?:'en'|'id'}):Promise<{lembagaId:string}> {
  return withTransaction(db,async tx=>{
    const p=await tx.query('SELECT 1 FROM pengguna WHERE id=$1 FOR UPDATE',[penggunaId]);
    if(!p.rowCount)throw new AppError(401,'PERLU_MASUK');
    const k=await tx.query('SELECT 1 FROM keanggotaan WHERE pengguna_id=$1 LIMIT 1',[penggunaId]);
    if(k.rowCount)throw new AppError(409,'SUDAH_PUNYA_LEMBAGA');
    if(input.nomorWa)await tx.query('UPDATE pengguna SET msisdn=COALESCE(msisdn,$2) WHERE id=$1',[penggunaId,input.nomorWa]);
    if(input.bahasa)await tx.query('UPDATE pengguna SET bahasa=$2 WHERE id=$1',[penggunaId,input.bahasa]);
    const lembagaId=await buatLembagaPemilik(tx,penggunaId,input,false);
    // Every session of this account still without an institution (another tab, another device) opens it too.
    await tx.query('UPDATE sesi_login SET lembaga_id=$2,diubah_pada=now() WHERE pengguna_id=$1 AND lembaga_id IS NULL',[penggunaId,lembagaId]);
    await tx.query('UPDATE pengguna SET lembaga_terakhir_id=$2 WHERE id=$1',[penggunaId,lembagaId]);
    return {lembagaId};
  });
}

/**
 * A session made before its account had an institution (a Google sign-up finished elsewhere, or a
 * membership added since) adopts the institution a new sign-in would open. Returns it, or null.
 */
export async function lengkapiSesi(db:Queryable,sesi:SesiMasuk):Promise<string|null> {
  const {lembagaId}=await lembagaAwal(db,sesi.penggunaId);
  if(!lembagaId)return null;
  const r=await db.query('UPDATE sesi_login SET lembaga_id=$2,diubah_pada=now() WHERE id=$1 AND lembaga_id IS NULL',[sesi.id,lembagaId]);
  return r.rowCount?lembagaId:null;
}

/**
 * The institution a new session opens: the one used last, if that membership is still active;
 * otherwise the oldest active one. `adaKeanggotaan` tells an account that was switched off
 * everywhere (no session at all) from a new account that has not created its institution yet.
 */
export async function lembagaAwal(db:Queryable,penggunaId:string):Promise<{lembagaId:string|null;adaKeanggotaan:boolean}> {
  const r=await db.query<{lembaga_id:string|null;ada:boolean}>(
    `SELECT (SELECT k.lembaga_id FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id
        WHERE k.pengguna_id=p.id AND k.aktif ORDER BY (k.lembaga_id=p.lembaga_terakhir_id) IS TRUE DESC,l.dibuat_pada,l.id LIMIT 1) AS lembaga_id,
        EXISTS (SELECT 1 FROM keanggotaan k WHERE k.pengguna_id=p.id) AS ada
       FROM pengguna p WHERE p.id=$1`,[penggunaId]);
  const row=r.rows[0];
  return {lembagaId:row?.lembaga_id??null,adaKeanggotaan:row?.ada??false};
}

/** Called after any session is created, whichever way the person signed in. */
export async function catatMasuk(db:Queryable,penggunaId:string,lembagaId:string|null) {
  await db.query('UPDATE pengguna SET pernah_masuk_pada=COALESCE(pernah_masuk_pada,now()),lembaga_terakhir_id=COALESCE($2,lembaga_terakhir_id) WHERE id=$1',[penggunaId,lembagaId]);
}

/**
 * Check an email and password. Returns who signed in and the institution to open; the route
 * opens the session. An account with no active membership can't sign in this way.
 */
export async function masuk(db:Db,email:string,sandi:string):Promise<{penggunaId:string;lembagaId:string}> {
  const r=await db.query<{id:string;sandi:string|null}>(
    `SELECT p.id,a.sandi FROM pengguna p LEFT JOIN akun_masuk a ON a.pengguna_id=p.id AND a.penyedia='credential' WHERE p.email=$1`,[email]);
  const row=r.rows[0];
  const ok=await cocokSandi(sandi,row?.sandi??DUMMY_HASH);
  if(!row||!ok)throw new AppError(401,'EMAIL_ATAU_SANDI_SALAH');
  const {lembagaId}=await lembagaAwal(db,row.id);
  if(!lembagaId)throw new AppError(401,'EMAIL_ATAU_SANDI_SALAH');
  return {penggunaId:row.id,lembagaId};
}

/**
 * Switch the current session to another institution the user is an active member of.
 * The only place a lembaga id comes from user input; anything else answers 404, the
 * same as an institution that doesn't exist.
 */
export async function pindahLembaga(ctx:Ctx,lembagaId:string) {
  return withTransaction(ctx.db,async tx=>{
    // Lock the membership: a deactivation running at the same time either waits and then also
    // removes this session, or commits first and this switch answers 404.
    const k=await tx.query('SELECT 1 FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2 AND aktif FOR SHARE',[lembagaId,ctx.penggunaId]);
    if(!k.rowCount||!ctx.sesiId)throw notFound();
    const r=await tx.query('UPDATE sesi_login SET lembaga_id=$3,diubah_pada=now() WHERE id=$1 AND pengguna_id=$2',[ctx.sesiId,ctx.penggunaId,lembagaId]);
    if(!r.rowCount)throw notFound();
    await tx.query('UPDATE pengguna SET lembaga_terakhir_id=$2 WHERE id=$1',[ctx.penggunaId,lembagaId]);
    return {ok:true};
  });
}

/** What a session cookie stands for, read straight from sesi_login. */
export type SesiMasuk={id:string;penggunaId:string;lembagaId:string|null};

/** Session token (from the signed cookie) -> session, or null if unknown or expired. */
export async function bacaSesiMasuk(db:Queryable,token:string):Promise<SesiMasuk|null> {
  const r=await db.query<{id:string;pengguna_id:string;lembaga_id:string|null}>(
    'SELECT id,pengguna_id,lembaga_id FROM sesi_login WHERE token=$1 AND kedaluwarsa_pada>now()',[token]);
  const row=r.rows[0];
  return row?{id:row.id,penggunaId:row.pengguna_id,lembagaId:row.lembaga_id}:null;
}

/** Ctx for a member of an institution, or null if that membership is not active. */
export async function ctxAnggota(db:Db,penggunaId:string,lembagaId:string,now:()=>Date,sesiId?:string):Promise<Ctx|null> {
  const r=await db.query<{peran:Peran;mode:'privat'|'bimbel';zona_waktu:ZonaWaktu;demo:boolean}>(
    `SELECT k.peran,l.mode,l.zona_waktu,l.demo FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id
      WHERE k.lembaga_id=$1 AND k.pengguna_id=$2 AND k.aktif`,[lembagaId,penggunaId]);
  const row=r.rows[0];
  if(!row)return null;
  return {db,lembagaId,penggunaId,peran:row.peran,mode:row.mode,zona:row.zona_waktu,demo:row.demo,now,...(sesiId?{sesiId}:{})};
}

/** Session token -> Ctx, or null if the session is invalid/expired, has no institution yet, or the member is inactive. */
export async function bacaSesi(db:Db,token:string,now:()=>Date):Promise<Ctx|null> {
  const s=await bacaSesiMasuk(db,token);
  if(!s?.lembagaId)return null;
  return ctxAnggota(db,s.penggunaId,s.lembagaId,now,s.id);
}

/**
 * In-memory attempt limit: `max` events per window per key. `cek` only
 * rejects; `catat` records. For login only failures are recorded, so
 * nobody can lock the owner out just by knowing their email through a
 * successful login. When the map is full, only expired entries are dropped —
 * flooding with random keys must not erase the count of a key under attack.
 */
export class PembatasMasuk {
  private readonly hits=new Map<string,number[]>();
  constructor(private readonly max=10,private readonly windowMs=15*60_000,private readonly maxKeys=50_000) {}
  private aktif(key:string,now:number){return (this.hits.get(key)??[]).filter(t=>now-t<this.windowMs);}
  cek(key:string,now=Date.now()) {
    if(this.aktif(key,now).length>=this.max)throw new AppError(429,'TERLALU_BANYAK_PERCOBAAN');
  }
  catat(key:string,now=Date.now()) {
    const list=this.aktif(key,now);list.push(now);this.hits.set(key,list);
    if(this.hits.size>this.maxKeys){
      for(const [k,v] of this.hits)if(!v.some(t=>now-t<this.windowMs))this.hits.delete(k);
      // Still full: drop the oldest key (Map keeps insertion order).
      while(this.hits.size>this.maxKeys){const first=this.hits.keys().next().value;if(first===undefined)break;this.hits.delete(first);}
    }
  }
  /** cek then catat, for actions where every attempt counts (sign-up, demo). */
  pakai(key:string,now=Date.now()){this.cek(key,now);this.catat(key,now);}
}

/** Unique email violation from an INSERT that lost a race with another sign-up. */
export function emailGanda(error:unknown):boolean {
  const e=error as {code?:string;constraint?:string};
  return e.code==='23505'&&e.constraint==='pengguna_email_uq';
}

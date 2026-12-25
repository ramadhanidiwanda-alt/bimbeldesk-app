import { createCipheriv,createDecipheriv,randomBytes } from 'node:crypto';
import type { Queryable } from '../../database/src/client.js';
import { AppError } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';

/*
 * The vault for secrets an institution hands to us (decisions 0008 and 0009): its own AI key, its own
 * payment gateway keys, and the signing secrets of its webhooks.
 *
 * AES-256-GCM with a key from the environment (SECRETS_KEY). The context string (institution and
 * kind) is authenticated too, so a ciphertext copied to another institution's row does not open.
 * Rules for callers: a decrypted secret goes straight to the provider client. It never goes into a
 * response, a log line, an error, or audit_log. Settings shows `petunjuk` only.
 */
const VERSI=1;

export class Brankas {
  constructor(private readonly kunci:Buffer) {
    if(kunci.length!==32)throw new Error('SECRETS_KEY harus 32 byte (base64)');
  }
  sandikan(teks:string,konteks:string):Buffer {
    const iv=randomBytes(12);
    const c=createCipheriv('aes-256-gcm',this.kunci,iv);
    c.setAAD(Buffer.from(konteks,'utf8'));
    const isi=Buffer.concat([c.update(teks,'utf8'),c.final()]);
    return Buffer.concat([Buffer.from([VERSI]),iv,c.getAuthTag(),isi]);
  }
  /** Throws 503 RAHASIA_TIDAK_TERBACA when the key changed or the row was tampered with. */
  buka(sandi:Buffer,konteks:string):string {
    try {
      if(sandi[0]!==VERSI||sandi.length<29)throw new Error('format');
      const d=createDecipheriv('aes-256-gcm',this.kunci,sandi.subarray(1,13),{authTagLength:16});
      d.setAAD(Buffer.from(konteks,'utf8'));
      d.setAuthTag(sandi.subarray(13,29));
      return Buffer.concat([d.update(sandi.subarray(29)),d.final()]).toString('utf8');
    } catch {throw new AppError(503,'RAHASIA_TIDAK_TERBACA');}
  }
}

/** SECRETS_KEY: 32 random bytes in base64 (`openssl rand -base64 32`). Unset = the vault, and every feature that needs it, is off. */
export function brankasDariEnv(env:NodeJS.ProcessEnv=process.env):Brankas|null {
  const k=env.SECRETS_KEY?.trim();
  if(!k)return null;
  if(!/^[A-Za-z0-9+/]{43}=$/.test(k))throw new Error('SECRETS_KEY harus 32 byte dalam base64 (openssl rand -base64 32)');
  return new Brankas(Buffer.from(k,'base64'));
}

export function wajibBrankas(b:Brankas|null|undefined):Brankas {
  if(!b)throw new AppError(503,'BRANKAS_MATI');
  return b;
}

export type JenisRahasia='ai'|'midtrans';
const konteks=(lembagaId:string,jenis:JenisRahasia)=>`rahasia_lembaga:${lembagaId}:${jenis}`;

export interface InfoRahasia<P=Record<string,unknown>> { petunjuk:string; pengaturan:P; diubahPada:Date; }

/** Owner only, never in a demo institution. `nilai` is serialised as JSON, so one row can hold a key pair. */
export async function simpanRahasia(ctx:Ctx,brankas:Brankas|null|undefined,jenis:JenisRahasia,o:{nilai:unknown;petunjuk:string;pengaturan:Record<string,unknown>}) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  const sandi=wajibBrankas(brankas).sandikan(JSON.stringify(o.nilai),konteks(ctx.lembagaId,jenis));
  await ctx.db.query(`WITH s AS (INSERT INTO rahasia_lembaga(lembaga_id,jenis,sandi,petunjuk,pengaturan,diubah_oleh,diubah_pada) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (lembaga_id,jenis) DO UPDATE SET sandi=EXCLUDED.sandi,petunjuk=EXCLUDED.petunjuk,pengaturan=EXCLUDED.pengaturan,diubah_oleh=EXCLUDED.diubah_oleh,diubah_pada=EXCLUDED.diubah_pada)
    INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$6,'rahasia.disimpan',jsonb_build_object('jenis',$2::text))`,
    [ctx.lembagaId,jenis,sandi,o.petunjuk.slice(-4),JSON.stringify(o.pengaturan),ctx.penggunaId,ctx.now()]);
}

export async function hapusRahasia(ctx:Ctx,jenis:JenisRahasia):Promise<void> {
  wajibOwner(ctx);
  const r=await ctx.db.query('DELETE FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis=$2',[ctx.lembagaId,jenis]);
  if(r.rowCount)await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'rahasia.dihapus',jsonb_build_object('jenis',$3::text))`,[ctx.lembagaId,ctx.penggunaId,jenis]);
}

/** What may be shown; never the secret. */
export async function infoRahasia<P=Record<string,unknown>>(db:Queryable,lembagaId:string,jenis:JenisRahasia):Promise<InfoRahasia<P>|null> {
  const r=await db.query<{petunjuk:string;pengaturan:P;diubah_pada:Date}>('SELECT petunjuk,pengaturan,diubah_pada FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis=$2',[lembagaId,jenis]);
  const b=r.rows[0];
  return b?{petunjuk:b.petunjuk,pengaturan:b.pengaturan,diubahPada:b.diubah_pada}:null;
}

/** Opens a ciphertext copied out of rahasia_lembaga as it was (gateway_kunci_lama). Same rules as bukaRahasia. */
export function bukaSalinan<T>(brankas:Brankas|null|undefined,sandi:Buffer,lembagaId:string,jenis:JenisRahasia):T {
  return JSON.parse(wajibBrankas(brankas).buka(sandi,konteks(lembagaId,jenis))) as T;
}

/** For the server's own calls to the provider. Null = the institution stored none. */
export async function bukaRahasia<T,P=Record<string,unknown>>(db:Queryable,brankas:Brankas|null|undefined,lembagaId:string,jenis:JenisRahasia):Promise<{nilai:T;pengaturan:P;diubahPada:Date}|null> {
  const r=await db.query<{sandi:Buffer;pengaturan:P;diubah_pada:Date}>('SELECT sandi,pengaturan,diubah_pada FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis=$2',[lembagaId,jenis]);
  const b=r.rows[0];
  if(!b)return null;
  return {nilai:JSON.parse(wajibBrankas(brankas).buka(b.sandi,konteks(lembagaId,jenis))) as T,pengaturan:b.pengaturan,diubahPada:b.diubah_pada};
}

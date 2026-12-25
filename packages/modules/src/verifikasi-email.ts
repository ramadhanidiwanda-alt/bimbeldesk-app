import { createEmailVerificationToken } from 'better-auth/api';
import { withTransaction,type Db } from '../../database/src/client.js';
import { antreEmail,tataLetak } from './email.js';
import type { Bahasa } from './bahasa.js';

/*
 * Email verification (decision 0006: before sign-up opens to the public). The token is Better Auth's
 * own (a JWT signed with BETTER_AUTH_SECRET, valid 1 hour), so its /api/auth/verify-email endpoint
 * checks it and sets pengguna.email_terverifikasi. The mail goes through our Mailketing queue
 * (kiriman_email), not through Better Auth, so it shares the queue's states, retries and limits.
 *
 * A verified email is what lets Google sign in to an account that began with a password (decision 0005).
 */

export const BERLAKU_VERIFIKASI_DETIK=3600;
/** Verification mails that went out to one address per 24 hours. */
export const BATAS_VERIFIKASI_PER_ALAMAT=3;
/** A second request this soon after the last queued mail reuses it instead of queuing another. */
const JEDA_MS=2*60_000;
/** Where the link lands after a successful verification; the web app shows a toast for it. */
export const SETELAH_VERIFIKASI='/tugas?email=terverifikasi';

export type HasilVerifikasi='diantrekan'|'sudah_terverifikasi'|'dibatasi';

export const tautanVerifikasi=(publicAppUrl:string,token:string)=>
  `${publicAppUrl.replace(/\/$/,'')}/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent(SETELAH_VERIFIKASI)}`;

/** Queue a verification mail for this account, unless it is verified already or over its limit. */
export async function antreEmailVerifikasi(db:Db,o:{penggunaId:string;publicAppUrl:string;secret:string;now:Date;alamatBalas:string}):Promise<HasilVerifikasi> {
  return withTransaction(db,async tx=>{
    const r=await tx.query<{email:string;nama:string;bahasa:Bahasa;terverifikasi:boolean;lembaga_id:string|null}>(
      `SELECT p.email,p.nama,p.bahasa,p.email_terverifikasi AS terverifikasi,
          (SELECT k.lembaga_id FROM keanggotaan k WHERE k.pengguna_id=p.id AND k.aktif
            ORDER BY (k.lembaga_id=p.lembaga_terakhir_id) IS TRUE DESC LIMIT 1) AS lembaga_id
        FROM pengguna p WHERE p.id=$1 FOR UPDATE`,[o.penggunaId]);
    const p=r.rows[0];
    if(!p||p.terverifikasi)return 'sudah_terverifikasi';
    if(p.email.endsWith('.invalid'))return 'dibatasi';// demo accounts have no real address
    const lalu=await tx.query<{n:number;baru:boolean}>(`SELECT count(*)::int AS n,coalesce(bool_or(dibuat_pada>$3),false) AS baru FROM kiriman_email
        WHERE pemicu='verifikasi_email' AND tujuan=$1 AND dibuat_pada>$2 AND status IN ('antre','mengirim','terkirim','tidak_pasti')`,
      [p.email,new Date(o.now.getTime()-24*3600_000),new Date(o.now.getTime()-JEDA_MS)]);
    if(lalu.rows[0]!.baru)return 'diantrekan';
    if(lalu.rows[0]!.n>=BATAS_VERIFIKASI_PER_ALAMAT)return 'dibatasi';
    const token=await createEmailVerificationToken(o.secret,p.email,undefined,BERLAKU_VERIFIKASI_DETIK);
    const en=p.bahasa==='en';
    const subjek=en?'Confirm your email for BimbelDesk':'Konfirmasi email Anda untuk BimbelDesk';
    const html=tataLetak({bahasa:p.bahasa,judul:subjek,alamatBalas:o.alamatBalas,
      paragraf:[en?`Hi ${p.nama},`:`Halo ${p.nama},`,
        en?'Confirm that this email address belongs to you. Once it is confirmed, you can also sign in to BimbelDesk with Google.'
          :'Konfirmasikan bahwa alamat email ini milik Anda. Setelah terkonfirmasi, Anda juga bisa masuk ke BimbelDesk dengan Google.'],
      tombol:{label:en?'Confirm email':'Konfirmasi email',url:tautanVerifikasi(o.publicAppUrl,token)},
      catatan:[en?'The link is valid for 1 hour. If you are not signed in to BimbelDesk on this device, you will be asked to sign in first.'
          :'Tautan berlaku 1 jam. Kalau di perangkat ini Anda belum masuk ke BimbelDesk, Anda akan diminta masuk dulu.',
        en?'If you did not create a BimbelDesk account, you can ignore this email.'
          :'Kalau Anda tidak membuat akun BimbelDesk, abaikan email ini.']});
    await antreEmail(tx,{lembagaId:p.lembaga_id,penggunaId:o.penggunaId,kunci:`verifikasi_email:${o.penggunaId}:${o.now.getTime()}`,
      pemicu:'verifikasi_email',objekId:null,pengirim:'support',tujuan:p.email,subjek,html,now:o.now,
      batasKirim:new Date(o.now.getTime()+BERLAKU_VERIFIKASI_DETIK*1000)});
    return 'diantrekan';
  });
}

import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { MailketingError,type EmailTransport,type Pengirim } from '../../email/src/mailketing.js';
import type { Bahasa } from './bahasa.js';

/*
 * Email through Mailketing. Mail is queued in kiriman_email inside the caller's
 * transaction (subject and body frozen) and sent by the worker, one row at a time:
 *
 *   antre -> mengirim -> terkirim | gagal | tidak_pasti
 *
 * Like WhatsApp (decision 0002), a send whose outcome is unknown is never retried;
 * only a 'not_sent' failure goes back to the queue, at most MAKS_PERCOBAAN times.
 * A row stuck in 'mengirim' (the process died midway) becomes 'tidak_pasti'.
 */

const MAKS_PERCOBAAN=3;
const PER_PUTARAN=20;
/**
 * At most this many sign-in link emails that actually went out to one address per 24 hours,
 * across institutions. Mail that never left (cancelled, rejected) does not count, and the
 * 10-minute guard in lupaSandi means a burst of requests sends one mail, not several.
 */
const BATAS_TAUTAN_PER_ALAMAT=5;
/** Finished rows (with their address and body) are kept this long, then deleted (UU PDP). */
const SIMPAN_HARI=30;
/** Mailketing account problems: the token is wrong (401) or the credit has run out (402). */
const GALAT_AKUN=/^MAILKETING_REJECTED_(401|402)$/;

const ESCAPE:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>ESCAPE[c]!);

/** One plain, email-client-safe layout: inline styles, no images, no remote assets. */
export function tataLetak(o:{bahasa:Bahasa;judul:string;paragraf:string[];tombol?:{label:string;url:string};catatan?:string[];alamatBalas:string}):string {
  const p=(t:string,warna='#1d2330')=>`<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:${warna}">${escapeHtml(t)}</p>`;
  const tombol=o.tombol?`<p style="margin:24px 0"><a href="${escapeHtml(o.tombol.url)}" style="display:inline-block;background:#1f4fd1;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(o.tombol.label)}</a></p>`
    +p(o.bahasa==='en'?'Or copy this address into your browser:':'Atau salin alamat ini ke browser Anda:','#5b6475')
    +`<p style="margin:0 0 16px;font-size:13px;line-height:1.5;word-break:break-all;color:#1f4fd1">${escapeHtml(o.tombol.url)}</p>`:'';
  const kaki=o.bahasa==='en'
    ?`Questions? Reply to this email or write to ${o.alamatBalas}.`
    :`Ada pertanyaan? Balas email ini atau tulis ke ${o.alamatBalas}.`;
  return `<!DOCTYPE html><html lang="${o.bahasa}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(o.judul)}</title></head>`
    +`<body style="margin:0;padding:0;background:#f6f7f9;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">`
    +`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7f9"><tr><td align="center" style="padding:24px 12px">`
    +`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6eb;border-radius:8px"><tr><td style="padding:28px 28px 12px">`
    +`<p style="margin:0 0 20px;font-size:14px;font-weight:700;letter-spacing:.02em;color:#1f4fd1">BimbelDesk</p>`
    +`<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#1d2330">${escapeHtml(o.judul)}</h1>`
    +o.paragraf.map(t=>p(t)).join('')+tombol+(o.catatan??[]).map(t=>p(t,'#5b6475')).join('')
    +`</td></tr><tr><td style="padding:16px 28px 24px;border-top:1px solid #e3e6eb">`
    +`<p style="margin:0;font-size:12px;line-height:1.5;color:#5b6475">${escapeHtml(kaki)}</p>`
    +`</td></tr></table></td></tr></table></body></html>`;
}

export interface Antrean {
  lembagaId:string|null;
  penggunaId:string|null;
  kunci:string;
  pemicu:string;
  objekId:string|null;
  pengirim:Pengirim;
  tujuan:string;
  subjek:string;
  html:string;
  now:Date;
  batasKirim:Date;
}

/** Queues one mail inside the caller's transaction. Returns false if the key was already queued. */
export async function antreEmail(tx:Queryable,a:Antrean):Promise<boolean> {
  const r=await tx.query(`INSERT INTO kiriman_email(lembaga_id,pengguna_id,kunci,pemicu,objek_id,pengirim,tujuan,subjek,html,kirim_setelah,batas_kirim,dibuat_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$10) ON CONFLICT (kunci) DO NOTHING`,
    [a.lembagaId,a.penggunaId,a.kunci,a.pemicu,a.objekId,a.pengirim,a.tujuan.toLowerCase(),a.subjek,a.html,a.now,a.batasKirim]);
  return (r.rowCount??0)>0;
}

/** Whether one address has reached its 24-hour limit of sign-in link emails. Callers check before issuing a link. */
export async function emailTautanDibatasi(tx:Queryable,email:string,now:Date):Promise<boolean> {
  const n=(await tx.query<{n:number}>(`SELECT count(*)::int AS n FROM kiriman_email WHERE pemicu='tautan_masuk' AND tujuan=$1 AND dibuat_pada>$2
      AND status IN ('antre','mengirim','terkirim','tidak_pasti')`,
    [email.toLowerCase(),new Date(now.getTime()-24*3600_000)])).rows[0]!.n;
  return n>=BATAS_TAUTAN_PER_ALAMAT;
}

/**
 * Password-reset email (sender support@). Only the recipient's and the institution's names appear in it.
 * The per-address limit is the caller's to check (emailTautanDibatasi), before a new link replaces the old one.
 */
export async function antreEmailAturUlang(tx:Queryable,o:{lembagaId:string;penggunaId:string;tautanId:string;email:string;nama:string;
  lembagaNama:string;tautan:string;bahasa:Bahasa;now:Date;berlakuSampai:Date;alamatBalas:string}):Promise<void> {
  const en=o.bahasa==='en';
  const subjek=en?'Set a new password for BimbelDesk':'Buat kata sandi baru BimbelDesk';
  const html=tataLetak({bahasa:o.bahasa,judul:subjek,alamatBalas:o.alamatBalas,
    paragraf:[en?`Hi ${o.nama},`:`Halo ${o.nama},`,
      en?`We received a request to set a new password for your BimbelDesk account at ${o.lembagaNama}.`
        :`Kami menerima permintaan untuk membuat kata sandi baru akun BimbelDesk Anda di ${o.lembagaNama}.`],
    tombol:{label:en?'Set a new password':'Buat kata sandi baru',url:o.tautan},
    catatan:[en?'The link is valid for 1 hour and works once.':'Tautan berlaku 1 jam dan hanya bisa dipakai sekali.',
      en?'If you did not ask for this, you can ignore this email. Your password stays the same.'
        :'Kalau Anda tidak memintanya, abaikan email ini. Kata sandi Anda tidak berubah.']});
  await antreEmail(tx,{lembagaId:o.lembagaId,penggunaId:o.penggunaId,kunci:`tautan_masuk:${o.tautanId}`,pemicu:'tautan_masuk',objekId:o.tautanId,
    pengirim:'support',tujuan:o.email,subjek,html,now:o.now,batasKirim:o.berlakuSampai});
}

/**
 * Stuck sends become 'tidak_pasti' and overdue mail is cancelled (which also masks its token).
 * Runs every round, also while email is off, so no queued token outlives its deadline.
 */
export async function rapikanAntreanEmail(db:Queryable,now:Date) {
  await db.query(`UPDATE kiriman_email SET status='tidak_pasti',alasan='PROSES_TERPUTUS' WHERE status='mengirim' AND mulai_kirim_pada<$1`,[new Date(now.getTime()-10*60_000)]);
  await db.query(`UPDATE kiriman_email SET status='batal',alasan='KEDALUWARSA' WHERE status='antre' AND batas_kirim<$1`,[now]);
}

/** Deletes finished mail older than SIMPAN_HARI days: addresses and bodies are personal data. */
export async function hapusEmailLama(db:Queryable,now:Date):Promise<number> {
  const r=await db.query(`DELETE FROM kiriman_email WHERE status IN ('terkirim','gagal','tidak_pasti','batal')
    AND COALESCE(dikirim_pada,mulai_kirim_pada,dibuat_pada)<$1`,[new Date(now.getTime()-SIMPAN_HARI*24*3600_000)]);
  return r.rowCount??0;
}

/** Sends what is due. Each row is claimed in its own transaction, then sent outside it. */
export async function kirimAntreanEmail(db:Db,transport:EmailTransport,now:Date):Promise<{terkirim:number;batal:number;gagal:number}> {
  const hasil={terkirim:0,batal:0,gagal:0};
  await rapikanAntreanEmail(db,now);
  for(let i=0;i<PER_PUTARAN;i++){
    const ambil=await withTransaction(db,async tx=>{
      const r=await tx.query<{id:string;pemicu:string;objek_id:string|null;pengirim:Pengirim;tujuan:string;subjek:string;html:string;percobaan:number}>(
        `SELECT id,pemicu,objek_id,pengirim,tujuan,subjek,html,percobaan FROM kiriman_email
         WHERE status='antre' AND kirim_setelah<=$1 ORDER BY kirim_setelah,dibuat_pada LIMIT 1 FOR UPDATE SKIP LOCKED`,[now]);
      const k=r.rows[0];
      if(!k)return null;
      // A sign-in link mail may only go out while its link is still valid and its member still active.
      if(k.pemicu==='tautan_masuk'){
        const berlaku=await tx.query(`SELECT 1 FROM tautan_masuk t JOIN keanggotaan a ON a.lembaga_id=t.lembaga_id AND a.pengguna_id=t.pengguna_id AND a.aktif
          WHERE t.id=$1 AND t.dipakai_pada IS NULL AND t.dibatalkan_pada IS NULL AND t.kedaluwarsa_pada>$2`,[k.objek_id,now]);
        if(!berlaku.rowCount){
          await tx.query(`UPDATE kiriman_email SET status='batal',alasan='TIDAK_RELEVAN_LAGI' WHERE id=$1`,[k.id]);
          return {k,batal:true};
        }
      }
      await tx.query(`UPDATE kiriman_email SET status='mengirim',mulai_kirim_pada=$2,percobaan=percobaan+1 WHERE id=$1`,[k.id,now]);
      return {k,batal:false};
    });
    if(!ambil)break;
    if(ambil.batal){hasil.batal++;continue;}
    const k=ambil.k;
    try {
      const {messageId}=await transport.kirim({pengirim:k.pengirim,recipient:k.tujuan,subject:k.subjek,html:k.html});
      await db.query(`UPDATE kiriman_email SET status='terkirim',message_id=$2,dikirim_pada=$3,alasan=NULL WHERE id=$1`,[k.id,messageId,now]);
      hasil.terkirim++;
    } catch(error) {
      const e=error instanceof MailketingError?error:new MailketingError('MAILKETING_SEND_OUTCOME_UNKNOWN','unknown');
      // Account problems are not this mail's fault: put it back and stop the round. The rest of
      // the queue stays queued until its deadline, so it goes out once the account is fixed.
      if(GALAT_AKUN.test(e.code)){
        await db.query(`UPDATE kiriman_email SET status='antre',alasan=$2,percobaan=percobaan-1,kirim_setelah=$3 WHERE id=$1`,[k.id,e.code,new Date(now.getTime()+5*60_000)]);
        console.warn(`email: Mailketing menolak akun (${e.code}). ${e.code.endsWith('401')?'Periksa MAILKETING_API_TOKEN.':'Kredit Mailketing habis.'} Antrean ditahan.`);
        break;
      }
      // Rate limited: nothing was sent. Try again later without using up an attempt, and stop the round.
      if(e.code==='MAILKETING_REJECTED_429'){
        await db.query(`UPDATE kiriman_email SET status='antre',alasan=$2,percobaan=percobaan-1,kirim_setelah=$3 WHERE id=$1`,[k.id,e.code,new Date(now.getTime()+5*60_000)]);
        console.warn('email: Mailketing membatasi laju (429). Dicoba lagi 5 menit lagi.');
        break;
      }
      // An invalid envelope stays invalid: retrying cannot help.
      if(e.outcome==='not_sent'&&e.code!=='MAILKETING_ENVELOPE_INVALID'&&k.percobaan+1<MAKS_PERCOBAAN){
        await db.query(`UPDATE kiriman_email SET status='antre',alasan=$2,kirim_setelah=$3 WHERE id=$1`,[k.id,e.code,new Date(now.getTime()+5*60_000)]);
      } else {
        await db.query(`UPDATE kiriman_email SET status=$2,alasan=$3 WHERE id=$1`,[k.id,e.outcome==='unknown'?'tidak_pasti':'gagal',e.code]);
        hasil.gagal++;
        console.error('email',k.id,e.code);
      }
    }
  }
  return hasil;
}

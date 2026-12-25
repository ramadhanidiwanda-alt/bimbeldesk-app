import { createHmac,randomBytes,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { ctxAnggota } from './auth.js';
import { bolehApi,wajibBolehApi,type OpsiApi } from './kunci-api.js';
import { wajibBrankas,type Brankas } from './rahasia.js';
import { urlWebhook,type Pengirim } from './https-aman.js';

/*
 * Webhooks (decision 0008): we tell the institution's own server that something happened.
 *   1. The module function that records the fact calls catatPeristiwa() in the SAME transaction, so the app,
 *      the API and a payment gateway all report it, and a rolled-back fact is never reported.
 *   2. The worker sends each delivery and retries with growing pauses (JEDA_ULANG). Delivery is at least
 *      once and in no fixed order: the receiver uses the event id to skip a repeat.
 *   3. An endpoint that has done nothing but fail for three days is paused, and its queue is cancelled.
 * The payload is small: ids and key facts, no names, numbers or notes. The receiver reads the rest with its key.
 */
export const PERISTIWA=['student.created','attendance.recorded','invoice.created','invoice.cancelled','payment.recorded','payment.cancelled','report.approved','report_card.published','report_card.withdrawn'] as const;
export type Peristiwa=typeof PERISTIWA[number];
/** The event of the test button; it cannot be chosen, and every endpoint understands it. */
export const PERISTIWA_UJI='webhook.test';

export const BATAS_WEBHOOK=10;
const MENIT=60_000,JAM=60*MENIT;
/** The pause after attempt 1, 2, …; after the last one the delivery is given up. About two days in all. */
export const JEDA_ULANG=[MENIT,5*MENIT,30*MENIT,2*JAM,6*JAM,12*JAM,24*JAM];
const JEDA_OTOMATIS={gagalSelamaMs:72*JAM,minimal:10};
/** How long a taken delivery stays taken; longer than one call can last. */
const SEWA_MS=2*MENIT;
const SIMPAN_LOG_MS=30*24*JAM;

/** Writes the event and one delivery per endpoint that asked for it. Nothing is written when nobody asked. */
export async function catatPeristiwa(tx:Queryable,lembagaId:string,jenis:Peristiwa,data:Record<string,unknown>|Record<string,unknown>[],now:Date):Promise<void> {
  const daftar=Array.isArray(data)?data:[data];
  if(!daftar.length)return;
  // KEY SHARE: an endpoint deleted at this very moment is skipped instead of breaking the fact's transaction.
  await tx.query(`WITH w AS MATERIALIZED (SELECT id FROM webhook WHERE lembaga_id=$1 AND aktif AND $2::text=ANY(peristiwa) FOR KEY SHARE),
      e AS (INSERT INTO peristiwa_webhook(lembaga_id,jenis,data,dibuat_pada) SELECT $1,$2,d,$4 FROM unnest($3::jsonb[]) d WHERE EXISTS (SELECT 1 FROM w) RETURNING id)
    INSERT INTO kiriman_webhook(lembaga_id,webhook_id,peristiwa_id,kirim_setelah,dibuat_pada) SELECT $1,w.id,e.id,$4,$4 FROM e CROSS JOIN w`,
    [lembagaId,jenis,daftar.map(d=>JSON.stringify(d)),now]);
}

// ---------- Owner's side ----------

export interface OpsiWebhook extends OpsiApi { brankas?:Brankas|null; }
const urlZ=z.string().trim().max(500).transform((v,c)=>{
  const u=urlWebhook(v);
  if(!u||u.href.length>500){c.addIssue({code:'custom',message:'URL_WEBHOOK_TIDAK_VALID'});return z.NEVER;}
  return u.href;
});
const peristiwaZ=z.array(z.enum(PERISTIWA)).min(1).max(PERISTIWA.length).transform(v=>[...new Set(v)]);
export const webhookInput=z.object({url:urlZ,peristiwa:peristiwaZ}).strict();
export const ubahWebhookInput=z.object({url:urlZ.optional(),peristiwa:peristiwaZ.optional(),aktif:z.boolean().optional()}).strict();

const konteks=(lembagaId:string,id:string)=>`webhook:${lembagaId}:${id}`;
const rahasiaBaru=()=>`whsec_${randomBytes(32).toString('hex')}`;
const catat=(tx:Queryable,ctx:Ctx,aksi:string,data:unknown)=>
  tx.query('INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,$3,$4)',[ctx.lembagaId,ctx.penggunaId,aksi,JSON.stringify(data)]);
/** The query string may hold a token of the customer's: only the host goes to the audit log. */
const host=(url:string)=>new URL(url).host;

export type StatusWebhook='aktif'|'mati'|'dijeda'|'pemilik_berganti';
export async function daftarWebhook(ctx:Ctx,opsi:OpsiWebhook) {
  wajibOwner(ctx);
  const r=await ctx.db.query(`SELECT w.id,w.url,w.peristiwa,w.gagal_beruntun AS "gagalBeruntun",w.dibuat_pada AS "dibuatPada",
      CASE WHEN w.dijeda_pada IS NOT NULL THEN 'dijeda' WHEN NOT w.aktif THEN 'mati'
        WHEN NOT EXISTS (SELECT 1 FROM keanggotaan a WHERE a.lembaga_id=w.lembaga_id AND a.pengguna_id=w.dibuat_oleh AND a.peran='owner' AND a.aktif) THEN 'pemilik_berganti'
        ELSE 'aktif' END AS status
    FROM webhook w WHERE w.lembaga_id=$1 ORDER BY w.dibuat_pada,w.id`,[ctx.lembagaId]);
  return {boleh:await bolehApi(ctx,opsi),siap:!!opsi.brankas,peristiwa:PERISTIWA,webhook:r.rows};
}

/** The signing secret is in this answer and nowhere else afterwards. */
export async function buatWebhook(ctx:Ctx,input:z.output<typeof webhookInput>,opsi:OpsiWebhook) {
  await wajibBolehApi(ctx,opsi);
  const brankas=wajibBrankas(opsi.brankas);
  return withTransaction(ctx.db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`webhook:${ctx.lembagaId}`]);
    if((await tx.query<{n:number}>('SELECT count(*)::int AS n FROM webhook WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0]!.n>=BATAS_WEBHOOK)
      throw new AppError(409,'BATAS_WEBHOOK',{batas:BATAS_WEBHOOK});
    const id=randomUUID(),rahasia=rahasiaBaru();
    await tx.query('INSERT INTO webhook(id,lembaga_id,url,peristiwa,sandi,dibuat_oleh,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id,ctx.lembagaId,input.url,input.peristiwa,brankas.sandikan(rahasia,konteks(ctx.lembagaId,id)),ctx.penggunaId,ctx.now()]);
    await catat(tx,ctx,'webhook.dibuat',{id,host:host(input.url),peristiwa:input.peristiwa});
    return {id,rahasia};
  });
}

/** Saving also makes the current owner responsible for the endpoint, and `aktif:true` clears an automatic pause. */
export async function ubahWebhook(ctx:Ctx,id:string,input:z.output<typeof ubahWebhookInput>,opsi:OpsiWebhook) {
  wajibOwner(ctx);
  // Switching off always works, also after the plan ended; anything else needs the plan.
  if(input.aktif!==false||input.url!==undefined||input.peristiwa!==undefined)await wajibBolehApi(ctx,opsi);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{url:string}>(`UPDATE webhook SET url=COALESCE($3::text,url),peristiwa=COALESCE($4::text[],peristiwa),aktif=COALESCE($5::boolean,aktif),dibuat_oleh=$6,
        dijeda_pada=CASE WHEN $5::boolean IS NULL THEN dijeda_pada ELSE NULL END,
        gagal_sejak=CASE WHEN $5::boolean THEN NULL ELSE gagal_sejak END,gagal_beruntun=CASE WHEN $5::boolean THEN 0 ELSE gagal_beruntun END
      WHERE lembaga_id=$1 AND id=$2 RETURNING url`,[ctx.lembagaId,id,input.url??null,input.peristiwa??null,input.aktif??null,ctx.penggunaId]);
    if(!r.rows[0])throw notFound();
    if(input.aktif===false)await batalkanAntrean(tx,id,'DIMATIKAN');
    await catat(tx,ctx,'webhook.diubah',{id,host:host(r.rows[0].url),...(input.peristiwa?{peristiwa:input.peristiwa}:{}),...(input.aktif===undefined?{}:{aktif:input.aktif})});
    return {ok:true};
  });
}

export async function gantiRahasiaWebhook(ctx:Ctx,id:string,opsi:OpsiWebhook) {
  await wajibBolehApi(ctx,opsi);
  const rahasia=rahasiaBaru(),sandi=wajibBrankas(opsi.brankas).sandikan(rahasia,konteks(ctx.lembagaId,id));
  return withTransaction(ctx.db,async tx=>{
    if(!(await tx.query('UPDATE webhook SET sandi=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,sandi])).rowCount)throw notFound();
    await catat(tx,ctx,'webhook.rahasia_diganti',{id});
    return {rahasia};
  });
}

export async function hapusWebhook(ctx:Ctx,id:string) {
  wajibOwner(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{url:string}>('DELETE FROM webhook WHERE lembaga_id=$1 AND id=$2 RETURNING url',[ctx.lembagaId,id]);
    if(!r.rows[0])throw notFound();
    await catat(tx,ctx,'webhook.dihapus',{id,host:host(r.rows[0].url)});
    return {ok:true};
  });
}

/** The delivery log of one endpoint: the latest 100, kept 30 days. */
export async function kirimanWebhook(ctx:Ctx,id:string) {
  wajibOwner(ctx);
  if(!(await ctx.db.query('SELECT 1 FROM webhook WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id])).rowCount)throw notFound();
  return (await ctx.db.query(`SELECT k.id,k.peristiwa_id AS "peristiwaId",p.jenis,k.status,k.percobaan,k.kode_http AS "kodeHttp",k.galat,k.durasi_ms AS "durasiMs",k.ulang,
      k.dicoba_pada AS "dicobaPada",CASE WHEN k.status='antre' THEN k.kirim_setelah END AS "berikutnyaPada",k.dibuat_pada AS "dibuatPada"
    FROM kiriman_webhook k JOIN peristiwa_webhook p ON p.lembaga_id=k.lembaga_id AND p.id=k.peristiwa_id
    WHERE k.lembaga_id=$1 AND k.webhook_id=$2 ORDER BY k.dibuat_pada DESC,k.id LIMIT 100`,[ctx.lembagaId,id])).rows;
}

const hasilSatu=async(ctx:Ctx,id:string)=>(await ctx.db.query<{status:string;kodeHttp:number|null;galat:string|null}>(
  'SELECT id,status,kode_http AS "kodeHttp",galat FROM kiriman_webhook WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id])).rows[0]!;

/** Made already taken: this request sends it, not the worker. If this process dies first, the worker does. */
const disewa=(ctx:Ctx)=>new Date(ctx.now().getTime()+SEWA_MS);

/** Test button: one signed event, sent right away so the owner sees the answer. Also works while paused. Tried once. */
export async function ujiWebhook(ctx:Ctx,id:string,deps:DepsKirim) {
  await wajibBolehApi(ctx,deps);
  wajibBrankas(deps.brankas);
  const kiriman=await withTransaction(ctx.db,async tx=>{
    if(!(await tx.query('SELECT 1 FROM webhook WHERE lembaga_id=$1 AND id=$2 FOR KEY SHARE',[ctx.lembagaId,id])).rowCount)throw notFound();
    const p=(await tx.query<{id:string}>('INSERT INTO peristiwa_webhook(lembaga_id,jenis,data,dibuat_pada) VALUES ($1,$2,$3,$4) RETURNING id',[ctx.lembagaId,PERISTIWA_UJI,JSON.stringify({webhook_id:id}),ctx.now()])).rows[0]!;
    return (await tx.query<{id:string}>('INSERT INTO kiriman_webhook(lembaga_id,webhook_id,peristiwa_id,kirim_setelah,dibuat_pada) VALUES ($1,$2,$3,$4,$5) RETURNING id',[ctx.lembagaId,id,p.id,disewa(ctx),ctx.now()])).rows[0]!.id;
  });
  await kirimWebhook({...deps,db:ctx.db,now:ctx.now},{id:kiriman});
  return hasilSatu(ctx,kiriman);
}

/** Sends the same event (same event id) again, right away; the old line in the log stays as it was. */
export async function ulangKiriman(ctx:Ctx,id:string,deps:DepsKirim) {
  await wajibBolehApi(ctx,deps);
  wajibBrankas(deps.brankas);
  const r=await ctx.db.query<{id:string}>(`INSERT INTO kiriman_webhook(lembaga_id,webhook_id,peristiwa_id,kirim_setelah,ulang,dibuat_pada)
    SELECT lembaga_id,webhook_id,peristiwa_id,$3,true,$4 FROM kiriman_webhook WHERE lembaga_id=$1 AND id=$2 RETURNING id`,[ctx.lembagaId,id,disewa(ctx),ctx.now()]);
  if(!r.rows[0])throw notFound();
  await kirimWebhook({...deps,db:ctx.db,now:ctx.now},{id:r.rows[0].id});
  return hasilSatu(ctx,r.rows[0].id);
}

// ---------- Sending ----------

/** `t` is part of what is signed, so an old call cannot be replayed with a new time. */
export const tandaTangan=(rahasia:string,t:number,isi:string)=>`t=${t},v1=${createHmac('sha256',rahasia).update(`${t}.${isi}`).digest('hex')}`;

export interface DepsKirim extends OpsiWebhook { kirim:Pengirim; }
interface Kiriman { id:string;webhook_id:string;lembaga_id:string;percobaan:number;ulang:boolean;peristiwa_id:string;jenis:string;data:unknown;terjadi:Date;
  url:string;sandi:Buffer;aktif:boolean;dibuat_oleh:string }

const batalkanAntrean=(db:Queryable,webhookId:string,galat:string)=>
  db.query(`UPDATE kiriman_webhook SET status='batal',galat=$2 WHERE webhook_id=$1 AND status='antre'`,[webhookId,galat]);

/**
 * Takes due deliveries and sends them; safe with several senders at once (SKIP LOCKED plus a lease). At most
 * `perWebhook` per endpoint and `perLembaga` per institution at a time, and everybody's first before anybody's
 * second: a long queue at slow endpoints costs its own institution time, not the others.
 */
export async function kirimWebhook(deps:DepsKirim&{db:Db;now:()=>Date},opsi:{id?:string;batas?:number;perWebhook?:number;perLembaga?:number}={}) {
  const {db,brankas}=deps;
  const hasil={terkirim:0,gagal:0,batal:0};
  if(!brankas)return hasil;
  const now=deps.now();
  const ambil=await db.query<Kiriman>(`WITH antre AS (
      SELECT id,lembaga_id,kirim_setelah,row_number() OVER (PARTITION BY webhook_id ORDER BY kirim_setelah,id) AS n FROM kiriman_webhook
        WHERE status='antre' AND CASE WHEN $4::uuid IS NULL THEN kirim_setelah<=$1 ELSE id=$4 END
    ), giliran AS (
      SELECT id,row_number() OVER (PARTITION BY lembaga_id ORDER BY n,kirim_setelah,id) AS n FROM antre WHERE n<=$3
    ), pilih AS (
      SELECT k.id FROM kiriman_webhook k JOIN giliran g ON g.id=k.id WHERE g.n<=$6 AND k.status='antre' AND ($4::uuid IS NOT NULL OR k.kirim_setelah<=$1)
        ORDER BY g.n,k.kirim_setelah LIMIT $2 FOR UPDATE OF k SKIP LOCKED
    )
    UPDATE kiriman_webhook k SET percobaan=k.percobaan+1,kirim_setelah=$5,dicoba_pada=$1
      FROM pilih,webhook w,peristiwa_webhook p WHERE k.id=pilih.id AND w.id=k.webhook_id AND p.id=k.peristiwa_id
    RETURNING k.id,k.webhook_id,k.lembaga_id,k.percobaan,k.ulang,p.id AS peristiwa_id,p.jenis,p.data,p.dibuat_pada AS terjadi,w.url,w.sandi,w.aktif,w.dibuat_oleh`,
    [now,opsi.batas??50,opsi.perWebhook??10,opsi.id??null,new Date(now.getTime()+SEWA_MS),opsi.perLembaga??10]);
  await Promise.all(ambil.rows.map(async k=>{
    try {hasil[await kirimSatu(deps,k,now)]++;}
    // Our own fault, not the endpoint's: one broken row must not stop the rest, and the owner sees it in the log.
    // A secret stored under an old SECRETS_KEY stays unreadable, so that is final; anything else is tried again
    // with the usual pauses. Only the code is logged.
    catch(e){
      hasil.gagal++;
      const kode=(e as {code?:string}).code,tetap=kode==='RAHASIA_TIDAK_TERBACA';
      console.error('webhook gagal',k.id,kode??(e as Error).name);
      const jeda=tetap||sekaliSaja(k)?undefined:JEDA_ULANG[k.percobaan-1];
      await db.query(`UPDATE kiriman_webhook SET status=$2,galat=$3,kode_http=NULL,durasi_ms=NULL,kirim_setelah=$4 WHERE id=$1 AND status='antre'`,
        [k.id,jeda===undefined?'gagal':'antre',tetap?kode:'GALAT_DALAM',new Date(now.getTime()+(jeda??0))]).catch(()=>{}); // database away: the lease runs out and it is tried again
    }
  }));
  return hasil;
}

/** One round: portions until nothing is due. The worker runs it in a loop of its own, so it may take long. */
export async function kirimSemuaWebhook(deps:DepsKirim&{db:Db;now:()=>Date},berhenti:()=>boolean=()=>false) {
  const jumlah={terkirim:0,gagal:0,batal:0};
  do {
    const h=await kirimWebhook(deps);
    if(!h.terkirim&&!h.gagal&&!h.batal)break;
    jumlah.terkirim+=h.terkirim;jumlah.gagal+=h.gagal;jumlah.batal+=h.batal;
  } while(!berhenti());
  return jumlah;
}

/** Test and resend are tried once: the owner is looking at the answer. */
const sekaliSaja=(k:Kiriman)=>k.ulang||k.jenis===PERISTIWA_UJI;

async function kirimSatu(deps:DepsKirim&{db:Db;now:()=>Date},k:Kiriman,now:Date):Promise<'terkirim'|'gagal'|'batal'> {
  const {db}=deps;
  const sekali=sekaliSaja(k);
  const batal=async(galat:string)=>{await db.query(`UPDATE kiriman_webhook SET status='batal',galat=$2 WHERE id=$1`,[k.id,galat]);return 'batal' as const;};
  if(!k.aktif&&!sekali)return batal('DIMATIKAN');
  // The same rule as a key: it works for as long as its maker is the owner and the plan includes the API.
  const ctx=await ctxAnggota(db,k.dibuat_oleh,k.lembaga_id,deps.now);
  if(!ctx||ctx.peran!=='owner')return batal('PEMILIK_BERGANTI');
  if(!await bolehApi(ctx,deps))return batal('PAKET_BERAKHIR');
  const isi=JSON.stringify({id:k.peristiwa_id,type:k.jenis,created_at:k.terjadi.toISOString(),institution_id:k.lembaga_id,data:k.data});
  const rahasia=wajibBrankas(deps.brankas).buka(k.sandi,konteks(k.lembaga_id,k.webhook_id));
  const mulai=Date.now();
  const h=await deps.kirim(k.url,isi,{'user-agent':'BimbelDesk-Webhook/1','bimbeldesk-event':k.jenis,'bimbeldesk-event-id':k.peristiwa_id,'bimbeldesk-delivery-id':k.id,
    'bimbeldesk-signature':tandaTangan(rahasia,Math.floor(now.getTime()/1000),isi)});
  const durasi=Date.now()-mulai;
  const status='status' in h?h.status:null;
  if(status!==null&&status>=200&&status<300){
    await db.query(`UPDATE kiriman_webhook SET status='terkirim',kode_http=$2,galat=NULL,durasi_ms=$3 WHERE id=$1`,[k.id,status,durasi]);
    await db.query('UPDATE webhook SET gagal_sejak=NULL,gagal_beruntun=0 WHERE id=$1 AND gagal_beruntun>0',[k.webhook_id]);
    return 'terkirim';
  }
  const galat='galat' in h?h.galat:status!>=300&&status!<400?'PENGALIHAN':'STATUS_HTTP';
  const jeda=sekali?undefined:JEDA_ULANG[k.percobaan-1];
  // status='antre' in the WHERE: if the owner switched the endpoint off meanwhile, the cancellation stands.
  await db.query(`UPDATE kiriman_webhook SET status=$2,kode_http=$3,galat=$4,durasi_ms=$5,kirim_setelah=$6 WHERE id=$1 AND status='antre'`,
    [k.id,jeda===undefined?'gagal':'antre',status,galat,durasi,new Date(now.getTime()+(jeda??0))]);
  if(sekali)return 'gagal';
  const w=await db.query<{sejak:Date;n:number}>('UPDATE webhook SET gagal_sejak=COALESCE(gagal_sejak,$2),gagal_beruntun=gagal_beruntun+1 WHERE id=$1 RETURNING gagal_sejak AS sejak,gagal_beruntun AS n',[k.webhook_id,now]);
  const s=w.rows[0];
  if(s&&s.n>=JEDA_OTOMATIS.minimal&&now.getTime()-s.sejak.getTime()>=JEDA_OTOMATIS.gagalSelamaMs)await withTransaction(db,async tx=>{
    const r=await tx.query('UPDATE webhook SET aktif=false,dijeda_pada=$2 WHERE id=$1 AND aktif',[k.webhook_id,now]);
    if(!r.rowCount)return;
    await batalkanAntrean(tx,k.webhook_id,'DIJEDA');
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,NULL,'webhook.dijeda',$2)`,[k.lembaga_id,JSON.stringify({id:k.webhook_id})]);
  });
  return 'gagal';
}

/** Events and their deliveries (by cascade) go after 30 days. Worker, hourly. */
export async function hapusPeristiwaLama(db:Db,now:Date):Promise<number> {
  return (await db.query('DELETE FROM peristiwa_webhook WHERE dibuat_pada<$1',[new Date(now.getTime()-SIMPAN_LOG_MS)])).rowCount??0;
}

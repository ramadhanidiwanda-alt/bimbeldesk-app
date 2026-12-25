import { randomBytes,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable,type Tx } from '../../database/src/client.js';
import { bacaNotifikasi,kodeMetode,MidtransError,type MidtransConfig,type MidtransGateway,type StatusRemote } from '../../midtrans/src/client.js';
import { tanggalLokal,type ZonaWaktu } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,wajibPengelola,type Ctx } from './context.js';
import { bukaSalinan,hapusRahasia,infoRahasia,simpanRahasia,wajibBrankas,type Brankas } from './rahasia.js';
import { paketEfektifLembaga } from './hak.js';
import { bacaTagihan,rekamPembayaran } from './tagihan.js';
import type { Bahasa } from './bahasa.js';

/*
 * Parents pay an invoice online through the institution's OWN Midtrans account (decision 0009).
 * The money never touches BimbelDesk. Payments TO BimbelDesk are a different flow with its own
 * account, tables and notification URL (langganan.ts); the two share only the Midtrans client.
 *
 * One attempt (pembayaran_online) and its states:
 *
 *   menunggu ──settlement / capture──▶ dibayar        recorded in `pembayaran`, receipt as usual
 *      │      └─ does not fit ───────▶ perlu_tinjau   paid, not recorded: a person decides
 *      ├──fraud_status challenge────▶ tertahan        held by Midtrans; becomes any other state later
 *      ├──deny / failure────────────▶ gagal           the parent may try again on the same page
 *      ├──cancel────────────────────▶ dibatalkan
 *      ├──expire, or never used─────▶ kedaluwarsa
 *      └──cannot be asked any more──▶ tak_terperiksa  keys refused or unreadable; still retried daily. A
 *                                      person is told only when something says the parent used the page
 *   perlu_tinjau ──money went back──▶ dikembalikan
 *
 * Only Midtrans' status API moves an attempt; a notification merely makes us ask. A success is
 * recorded from every state, also after expiry, after the plan ended, and after the gateway was
 * switched off: those only stop NEW attempts. An attempt that is `dibayar` keeps that state when
 * money goes back later; the news becomes an item in tinjau_online and the owner decides.
 *
 * Only production keys bring real money. An attempt made with sandbox keys is always a test payment
 * the owner started in Settings: it carries no invoice (`tagihan_id` NULL, a table constraint), ends in
 * `uji_berhasil` and never becomes a payment, a receipt, a message or a figure. The mode is stored on the
 * attempt, so a test page left open after a switch to production stays a test.
 *
 * Status meanings: https://docs.midtrans.com/docs/transaction-status-cycle and
 * https://docs.midtrans.com/reference/get-transaction-status
 */

export interface OpsiGateway {
  /** SECRETS_KEY; without it only the demo simulation works. */
  brankas?:Brankas|null;
  /** BILLING_ENABLED: the lifetime seat or Pro is needed to start payments. */
  berbayar?:boolean;
  publicAppUrl:string;
  /** Builds the client for one institution's keys. Tests return a fake. */
  gateway:(config:MidtransConfig)=>MidtransGateway;
}

/** Snap's own default lifetime too: https://docs.midtrans.com/docs/snap-advanced-feature */
const MASA_BAYAR_JAM=24;
const MENIT=60_000,JAM=3600_000,HARI=86_400_000;
/** The public status page asks Midtrans at most this often per attempt. */
const JEDA_CEK_MS=10_000;
/** After this long past its end without any answer from Midtrans, an attempt is shown to a person. */
const BATAS_TAK_TERJAWAB_MS=24*JAM;
/** Replaced or removed keys are wiped this long after the last page made with them closed. */
export const SIMPAN_KUNCI_LAMA_HARI=30;

type StatusOnline='uji_berhasil'|'menunggu'|'tertahan'|'dibayar'|'gagal'|'kedaluwarsa'|'dibatalkan'|'perlu_tinjau'|'tak_terperiksa'|'dikembalikan';
export type AlasanTinjau='TAGIHAN_LUNAS'|'MELEBIHI_SISA'|'TAGIHAN_BATAL'|'JUMLAH_BEDA'|'DITAHAN'|'DANA_KEMBALI'|'DANA_KEMBALI_SEBAGIAN'|'BERBALIK'|'TIDAK_TERPERIKSA'|'GAGAL_DICATAT'|'MUNGKIN_SUDAH_DICATAT';

interface BarisOnline {
  id:string;lembaga_id:string;tagihan_id:string|null;produksi:boolean;kode:string;kunci_versi:string|null;simulasi:boolean;simulasi_status:'settlement'|'deny'|null;
  jumlah:number;cicilan_ke:number|null;status:StatusOnline;snap_token:string|null;redirect_url:string|null;metode_bayar:string|null;status_midtrans:string|null;
  pembayaran_id:string|null;dibuat_pada:Date;kedaluwarsa_pada:Date;dibayar_pada:Date|null;dicek_pada:Date|null;dijawab_pada:Date|null;notif_pada:Date|null;notif_sah:boolean|null;cek_ke:number;cek_terapkan:number;
}
/** `signatureKey` only when it differs from the server key (see MidtransConfig). */
interface PasanganKunci { serverKey:string;clientKey:string;signatureKey?:string; }
interface PengaturanKunci { versi:string;produksi:boolean;petunjukClient:string;petunjukTandaTangan?:string; }

// ---------- Settings (owner) ----------

const kunciZ=z.string().trim().min(10).max(200).regex(/^[\x21-\x7e]+$/);
export const simpanKunciSchema=z.object({serverKey:kunciZ,clientKey:kunciZ,signatureKey:kunciZ.optional(),produksi:z.boolean()}).strict();
export const ubahGatewaySchema=z.object({aktif:z.boolean()}).strict();

/** The lifetime seat or Pro (decision 0009); everyone while billing is off, and demo institutions. */
async function paketMengizinkan(db:Queryable,l:{lembagaId:string;demo:boolean},now:Date,opsi:Pick<OpsiGateway,'berbayar'>):Promise<boolean> {
  return !opsi.berbayar||l.demo||(await paketEfektifLembaga(db,l.lembagaId,now)).jenis!=='gratis';
}

export async function infoGateway(ctx:Ctx,opsi:OpsiGateway) {
  wajibOwner(ctx);
  const [r,g,n,boleh,tt]=await Promise.all([
    infoRahasia<PengaturanKunci>(ctx.db,ctx.lembagaId,'midtrans'),
    ctx.db.query<{aktif:boolean;ditolak:'kunci'|'lain'|null;pada:Date|null}>('SELECT aktif,halaman_ditolak_alasan AS ditolak,halaman_ditolak_pada AS pada FROM gateway_lembaga WHERE lembaga_id=$1',[ctx.lembagaId]),
    ctx.db.query<{n:number}>(`SELECT count(*)::int AS n FROM pembayaran_online WHERE lembaga_id=$1 AND status IN ('menunggu','tertahan') AND snap_token IS NOT NULL AND tagihan_id IS NOT NULL`,[ctx.lembagaId]),
    paketMengizinkan(ctx.db,ctx,ctx.now(),opsi),
    // The latest notification for a payment made with the keys in force: did its signature match?
    ctx.db.query<{sah:boolean}>(`SELECT p.notif_sah AS sah FROM pembayaran_online p JOIN rahasia_lembaga r ON r.lembaga_id=p.lembaga_id AND r.jenis='midtrans' AND r.pengaturan->>'versi'=p.kunci_versi::text
      WHERE p.lembaga_id=$1 AND p.notif_sah IS NOT NULL ORDER BY p.notif_pada DESC LIMIT 1`,[ctx.lembagaId]),
  ]);
  return {tersedia:!!opsi.brankas||ctx.demo,demo:ctx.demo,boleh,aktif:ctx.demo||(!!r?.pengaturan.produksi&&g.rows[0]?.aktif===true),menunggu:n.rows[0]!.n,
    kunci:r?{server:r.petunjuk,client:r.pengaturan.petunjukClient,tandaTangan:r.pengaturan.petunjukTandaTangan??null,tandaTanganSalah:tt.rows[0]?.sah===false,
      halamanDitolak:g.rows[0]?.ditolak?{alasan:g.rows[0].ditolak,pada:g.rows[0].pada!}:null,produksi:r.pengaturan.produksi,diubahPada:r.diubahPada}:null};
}

const klienDari=(opsi:OpsiGateway,k:PasanganKunci,produksi:boolean)=>opsi.gateway({serverKey:k.serverKey,clientKey:k.clientKey,signatureKey:k.signatureKey,produksi,timeoutMs:10_000});

/** One writer at a time for an institution's keys; starting a payment holds it shared, so an attempt never points at keys that were just thrown away. */
const kunciGateway=(tx:Tx,lembagaId:string,bersama=false)=>tx.query(`SELECT pg_advisory_xact_lock${bersama?'_shared':''}(hashtext($1))`,[`gateway:${lembagaId}`]);

/** Keeps the current ciphertext for the attempts made with it. Copied as it is, never opened. */
async function arsipkanKunci(tx:Tx,lembagaId:string,now:Date) {
  await tx.query(`INSERT INTO gateway_kunci_lama(lembaga_id,versi,sandi,produksi,dicabut_pada)
    SELECT r.lembaga_id,(r.pengaturan->>'versi')::uuid,r.sandi,(r.pengaturan->>'produksi')::boolean,$2 FROM rahasia_lembaga r
     WHERE r.lembaga_id=$1 AND r.jenis='midtrans'
       AND EXISTS (SELECT 1 FROM pembayaran_online p WHERE p.lembaga_id=r.lembaga_id AND p.kunci_versi=(r.pengaturan->>'versi')::uuid)
    ON CONFLICT DO NOTHING`,[lembagaId,now]);
}

/**
 * Midtrans itself says whether the key works in this mode; the prefix alone cannot (see client.ts). It only
 * proves that the key may read a status: whether it may open a payment page shows at the first one (catatHalaman).
 */
async function ujiKunci(gateway:MidtransGateway) {
  let sah:boolean;
  try{sah=await gateway.cekKunci();}
  catch(error){if(error instanceof MidtransError)throw new AppError(503,'GATEWAY_TIDAK_TERHUBUNG');throw error;}
  if(!sah)throw new AppError(400,'GATEWAY_KUNCI_DITOLAK');
}

function kunciSama(opsi:OpsiGateway,lembagaId:string,sandi:Buffer,b:PasanganKunci):boolean {
  let a:PasanganKunci;
  try{a=bukaSalinan<PasanganKunci>(opsi.brankas,sandi,lembagaId,'midtrans');}
  catch(error){if(error instanceof AppError&&error.status===503)return false;throw error;}
  return a.serverKey===b.serverKey&&a.clientKey===b.clientKey&&a.signatureKey===b.signatureKey;
}

export async function simpanKunci(ctx:Ctx,input:z.infer<typeof simpanKunciSchema>,opsi:OpsiGateway) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  wajibBrankas(opsi.brankas);
  if(!await paketMengizinkan(ctx.db,ctx,ctx.now(),opsi))throw new AppError(403,'FITUR_PRO',{fitur:'bayar_online'});
  // The two keys pasted into each other's box: a client key would only fail later, and worse, a server key would count as public.
  if(/-client-/i.test(input.serverKey)||/-server-/i.test(input.clientKey)||input.signatureKey===input.clientKey)throw new AppError(400,'GATEWAY_KUNCI_TERTUKAR');
  if(input.produksi&&(input.serverKey.startsWith('SB-')||input.clientKey.startsWith('SB-')))throw new AppError(400,'GATEWAY_KUNCI_SANDBOX');
  await ujiKunci(klienDari(opsi,input,input.produksi));
  await withTransaction(ctx.db,async tx=>{
    await kunciGateway(tx,ctx.lembagaId);
    const lama=(await tx.query<{sandi:Buffer;pengaturan:PengaturanKunci}>(`SELECT sandi,pengaturan FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis='midtrans'`,[ctx.lembagaId])).rows[0];
    const baru=!lama;
    // The same keys typed again keep their version, so pages already open are still reused.
    const tetap=lama&&lama.pengaturan.produksi===input.produksi&&kunciSama(opsi,ctx.lembagaId,lama.sandi,input);
    if(!tetap)await arsipkanKunci(tx,ctx.lembagaId,ctx.now());
    const pengaturan:PengaturanKunci={versi:tetap?lama.pengaturan.versi:randomUUID(),produksi:input.produksi,petunjukClient:input.clientKey.slice(-4),...(input.signatureKey?{petunjukTandaTangan:input.signatureKey.slice(-4)}:{})};
    await simpanRahasia({...ctx,db:tx as unknown as Db},opsi.brankas,'midtrans',
      {nilai:{serverKey:input.serverKey,clientKey:input.clientKey,...(input.signatureKey?{signatureKey:input.signatureKey}:{})} satisfies PasanganKunci,petunjuk:input.serverKey,pengaturan:{...pengaturan}});
    // First keys switch it on; replacing keys leaves the switch as the owner had it.
    await tx.query(`INSERT INTO gateway_lembaga(lembaga_id,aktif,token_notif,diubah_pada) VALUES ($1,true,$2,$3)
      ON CONFLICT (lembaga_id) DO UPDATE SET aktif=gateway_lembaga.aktif OR $4,diubah_pada=$3,
        halaman_ditolak_pada=CASE WHEN $5 THEN gateway_lembaga.halaman_ditolak_pada END,halaman_ditolak_alasan=CASE WHEN $5 THEN gateway_lembaga.halaman_ditolak_alasan END`,
      [ctx.lembagaId,randomBytes(24).toString('base64url'),ctx.now(),baru,!!tetap]);
    // Payments we could not ask about may be readable with the new keys: ask at the next round.
    await tx.query(`UPDATE pembayaran_online SET dicek_pada=NULL WHERE lembaga_id=$1 AND produksi=$2 AND status IN ('tak_terperiksa','menunggu','tertahan')`,[ctx.lembagaId,input.produksi]);
  });
  return infoGateway(ctx,opsi);
}

export async function ujiSambungan(ctx:Ctx,opsi:OpsiGateway) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  const g=await gatewaySekarang(ctx.db,opsi,ctx.lembagaId);
  if(!g)throw new AppError(409,'GATEWAY_BELUM_ADA_KUNCI');
  await ujiKunci(g.gateway);
  return {ok:true};
}

export async function ubahGateway(ctx:Ctx,input:z.infer<typeof ubahGatewaySchema>,opsi:OpsiGateway) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  if(input.aktif&&!await paketMengizinkan(ctx.db,ctx,ctx.now(),opsi))throw new AppError(403,'FITUR_PRO',{fitur:'bayar_online'});
  if(input.aktif){
    const r=await infoRahasia<PengaturanKunci>(ctx.db,ctx.lembagaId,'midtrans');
    if(!r)throw new AppError(409,'GATEWAY_BELUM_ADA_KUNCI');
    if(!r.pengaturan.produksi)throw new AppError(409,'GATEWAY_MODE_UJI');
  }
  await withTransaction(ctx.db,async tx=>{
    const r=await tx.query('UPDATE gateway_lembaga SET aktif=$2,diubah_pada=$3 WHERE lembaga_id=$1 AND aktif<>$2',[ctx.lembagaId,input.aktif,ctx.now()]);
    if(r.rowCount)await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'gateway.diubah',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({aktif:input.aktif})]);
  });
  return infoGateway(ctx,opsi);
}

/** Always allowed, also after the plan ended. Attempts already made keep their own copy of the keys. */
export async function hapusKunci(ctx:Ctx,opsi:OpsiGateway) {
  wajibOwner(ctx);
  await withTransaction(ctx.db,async tx=>{
    await kunciGateway(tx,ctx.lembagaId);
    await arsipkanKunci(tx,ctx.lembagaId,ctx.now());
    await hapusRahasia({...ctx,db:tx as unknown as Db},'midtrans');
    await tx.query('UPDATE gateway_lembaga SET aktif=false,diubah_pada=$2,halaman_ditolak_pada=NULL,halaman_ditolak_alasan=NULL WHERE lembaga_id=$1',[ctx.lembagaId,ctx.now()]);
  });
  return infoGateway(ctx,opsi);
}

/** The client for the keys in force now, or null when there are none. */
async function gatewaySekarang(db:Queryable,opsi:OpsiGateway,lembagaId:string):Promise<{gateway:MidtransGateway;versi:string;produksi:boolean}|null> {
  const r=(await db.query<{sandi:Buffer;pengaturan:PengaturanKunci}>(`SELECT sandi,pengaturan FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis='midtrans'`,[lembagaId])).rows[0];
  return r?{gateway:klienDari(opsi,bukaSalinan<PasanganKunci>(opsi.brankas,r.sandi,lembagaId,'midtrans'),r.pengaturan.produksi),versi:r.pengaturan.versi,produksi:r.pengaturan.produksi}:null;
}

/** `asal`: the keys the attempt was made with (in force, or the kept copy). `kini`: newer keys of the same mode, which may be the same account after a rotation or another one. */
interface KunciPercobaan { asal?:MidtransGateway;kini?:MidtransGateway; }

async function kunciUntuk(db:Queryable,opsi:OpsiGateway,p:Pick<BarisOnline,'lembaga_id'|'kunci_versi'|'produksi'>):Promise<KunciPercobaan> {
  const r=await db.query<{sandi:Buffer;asal:boolean}>(`SELECT sandi,pengaturan->>'versi'=$2::text AS asal FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis='midtrans' AND (pengaturan->>'produksi')::boolean=$3
    UNION ALL SELECT sandi,true FROM gateway_kunci_lama WHERE lembaga_id=$1 AND versi=$2::uuid AND produksi=$3`,[p.lembaga_id,p.kunci_versi,p.produksi]);
  const k:KunciPercobaan={};let galat:unknown=new MidtransError(503,'GATEWAY_KUNCI_TIDAK_ADA');
  for(const x of r.rows){
    // One unreadable copy must not hide the other.
    try{k[x.asal?'asal':'kini']??=klienDari(opsi,bukaSalinan<PasanganKunci>(opsi.brankas,x.sandi,p.lembaga_id,'midtrans'),p.produksi);}
    catch(error){if(!(error instanceof AppError&&error.status===503))throw error;galat=error;}
  }
  if(!k.asal&&!k.kini)throw galat;
  return k;
}

/**
 * The status of one attempt. Its own keys answer for its own account, including "no such order". Once
 * they are refused (rotated and revoked: https://docs.midtrans.com/docs/access-keys) the keys in force
 * are asked, but they may belong to another account, so their "no such order" means nothing.
 */
async function tanyaStatus(k:KunciPercobaan,kode:string):Promise<StatusRemote|null> {
  let galat:unknown;
  if(k.asal){
    try{return await k.asal.status(kode);}
    catch(error){if(!k.kini||!(error instanceof MidtransError)||error.code!=='MIDTRANS_KUNCI_DITOLAK')throw error;galat=error;}
  }
  const r=await k.kini!.status(kode);
  if(r)return r;
  throw galat??new MidtransError(503,'GATEWAY_KUNCI_TIDAK_ADA');
}

// ---------- Guardian page ----------

/** Whether a parent can start a payment now: never with sandbox keys, whose money is not real. Checked for the page and again when a payment starts. */
export async function bisaBayarOnline(db:Queryable,lembagaId:string,now:Date,opsi:OpsiGateway):Promise<{bisa:boolean;demo:boolean}> {
  const l=(await db.query<{demo:boolean;siap:boolean}>(`SELECT l.demo,EXISTS (SELECT 1 FROM gateway_lembaga g JOIN rahasia_lembaga r ON r.lembaga_id=g.lembaga_id AND r.jenis='midtrans'
      WHERE g.lembaga_id=l.id AND g.aktif AND (r.pengaturan->>'produksi')::boolean) AS siap FROM lembaga l WHERE l.id=$1`,[lembagaId])).rows[0];
  if(!l)return {bisa:false,demo:false};
  if(l.demo)return {bisa:true,demo:true};
  return {bisa:l.siap&&!!opsi.brankas&&await paketMengizinkan(db,{lembagaId,demo:false},now,opsi),demo:false};
}

/** Per invoice: the latest attempt a parent should know about (a VA number still open, money being checked). */
export async function onlineBerjalan(db:Queryable,lembagaId:string,tagihanIds:string[],now:Date):Promise<Map<string,{id:string;jumlah:number;diperiksa:boolean}>> {
  if(!tagihanIds.length)return new Map();
  const r=await db.query<{id:string;tagihan_id:string;jumlah:number;diperiksa:boolean}>(`SELECT DISTINCT ON (p.tagihan_id) p.id,p.tagihan_id,p.jumlah,${SEDANG_DIPERIKSA} AS diperiksa
    FROM pembayaran_online p WHERE p.lembaga_id=$1 AND p.tagihan_id=ANY($2::uuid[])
      AND (${SEDANG_DIPERIKSA} OR (p.status='menunggu' AND p.status_midtrans='pending' AND p.kedaluwarsa_pada>$3))
    ORDER BY p.tagihan_id,${SEDANG_DIPERIKSA} DESC,p.dibuat_pada DESC`,[lembagaId,tagihanIds,now]);
  return new Map(r.rows.map(x=>[x.tagihan_id,{id:x.id,jumlah:x.jumlah,diperiksa:x.diperiksa}]));
}
/** Money that may already have been paid for this invoice: paying again now would likely be paying twice. Holds only while a person still has an open item about it. */
const SEDANG_DIPERIKSA=`(p.status IN ('tertahan','tak_terperiksa','perlu_tinjau') AND EXISTS (SELECT 1 FROM tinjau_online x WHERE x.pembayaran_online_id=p.id AND x.ditangani_pada IS NULL))`;

export const mulaiBayarSchema=z.object({pilihan:z.enum(['sisa','cicilan'])}).strict();

/** "2026-12-09 10:00:00 +0700", the format of expiry.start_time (https://docs.midtrans.com/reference/request-body-json-parameter). */
const waktuWib=(d:Date)=>`${new Date(d.getTime()+7*JAM).toISOString().slice(0,19).replace('T',' ')} +0700`;

/**
 * The parent presses "Pay online". The browser only says which of the two amounts; the amount itself
 * is computed here, with the invoice locked, so two taps at once end up with the same attempt.
 */
export async function mulaiBayar(db:Db,opsi:OpsiGateway,wali:{id:string;lembagaId:string;zona:ZonaWaktu;bahasa:Bahasa},tagihanId:string,input:z.infer<typeof mulaiBayarSchema>,now:Date):Promise<{id:string;url:string}> {
  const L=wali.lembagaId;
  const milik=await db.query('SELECT 1 FROM tagihan WHERE lembaga_id=$1 AND id=$2 AND wali_id=$3',[L,tagihanId,wali.id]);
  if(!milik.rowCount)throw notFound();
  const {bisa,demo}=await bisaBayarOnline(db,L,now,opsi);
  if(!bisa)throw new AppError(409,'BAYAR_ONLINE_TIDAK_AKTIF');

  // A parent who paid, closed the page and taps again: find that out before offering another payment.
  const terbuka=await db.query<{id:string}>(`SELECT id FROM pembayaran_online WHERE lembaga_id=$1 AND tagihan_id=$2 AND snap_token IS NOT NULL AND NOT simulasi
      AND status IN ('menunggu','gagal','tertahan') AND kedaluwarsa_pada>$3 AND COALESCE(dicek_pada,dibuat_pada)<$4 ORDER BY dibuat_pada DESC LIMIT 2`,
    [L,tagihanId,now,new Date(now.getTime()-JEDA_CEK_MS)]);
  for(const {id} of terbuka.rows)if(await klaimCek(db,id,now))await periksa(db,opsi,id,now).catch(galatGateway);

  const dibuat=await withTransaction(db,async tx=>{
    await kunciGateway(tx,L,true);
    await tx.query('SELECT 1 FROM tagihan WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[L,tagihanId]);
    const [t]=await bacaTagihan(tx,L,tanggalLokal(now,wali.zona),{id:tagihanId});
    if(!t)throw notFound();
    if(t.status==='batal')throw new AppError(409,'TAGIHAN_DIBATALKAN');
    if(t.sisa<=0)throw new AppError(409,'TAGIHAN_SUDAH_LUNAS');
    if((await tx.query(`SELECT 1 FROM pembayaran_online p WHERE p.lembaga_id=$1 AND p.tagihan_id=$2 AND ${SEDANG_DIPERIKSA}`,[L,tagihanId])).rowCount)
      throw new AppError(409,'PEMBAYARAN_ONLINE_DIPERIKSA');
    const c=input.pilihan==='cicilan'?t.cicilanBerikut:null;
    const jumlah=c?c.sisa:t.sisa;
    // Read under the lock: the keys may have been switched off, replaced or removed a moment ago.
    const kunci=demo?null:await gatewaySekarang(tx,opsi,L);
    if(!demo&&(!kunci?.produksi||!(await tx.query('SELECT 1 FROM gateway_lembaga WHERE lembaga_id=$1 AND aktif',[L])).rowCount))throw new AppError(409,'BAYAR_ONLINE_TIDAK_AKTIF');
    const lama=(await tx.query<BarisOnline>(`SELECT * FROM pembayaran_online WHERE lembaga_id=$1 AND tagihan_id=$2 AND jumlah=$3 AND kunci_versi IS NOT DISTINCT FROM $4::uuid
        AND ((status IN ('menunggu','gagal') AND snap_token IS NOT NULL AND kedaluwarsa_pada>$5) OR (status='menunggu' AND snap_token IS NULL AND dibuat_pada>$6))
      ORDER BY dibuat_pada DESC LIMIT 1`,[L,tagihanId,jumlah,kunci?.versi??null,new Date(now.getTime()+10*MENIT),new Date(now.getTime()-MENIT)])).rows[0];
    if(lama)return {lama};
    const baru=(await tx.query<BarisOnline>(`INSERT INTO pembayaran_online(lembaga_id,tagihan_id,kode,kunci_versi,simulasi,jumlah,cicilan_ke,dibuat_pada,kedaluwarsa_pada,produksi)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOT $5) RETURNING *`,
      [L,tagihanId,`inv-${randomBytes(16).toString('hex')}`,kunci?.versi??null,demo,jumlah,c?.ke??null,now,new Date(now.getTime()+MASA_BAYAR_JAM*JAM)])).rows[0]!;
    const notif=(await tx.query<{t:string}>('SELECT token_notif AS t FROM gateway_lembaga WHERE lembaga_id=$1',[L])).rows[0]?.t;
    return {baru,gateway:kunci?.gateway,notif,nomor:t.nomor};
  });

  if(dibuat.lama)return dibuat.lama.redirect_url?{id:dibuat.lama.id,url:dibuat.lama.redirect_url}:tungguDibuat(db,dibuat.lama.id);
  const p=dibuat.baru!;
  if(!dibuat.gateway){
    const url=new URL(`/bayar/${p.id}/simulasi`,opsi.publicAppUrl).toString();
    await simpanHalaman(db,p.id,{token:`simulasi-${p.id}`,redirectUrl:url});
    return {id:p.id,url};
  }
  // Nothing about the student or the guardian goes to Midtrans: no customer_details (optional, see
  // https://docs.midtrans.com/docs/technical-faq), no description (it can hold a child's name), and a
  // return address without the guardian's link token.
  return bukaHalaman(db,opsi,p,dibuat.gateway,dibuat.notif,{id:'invoice',nama:`${wali.bahasa==='en'?'Invoice':'Tagihan'} ${dibuat.nomor}`,kembali:`/bayar/${p.id}`},now);
}

const simpanHalaman=(db:Db,id:string,snap:{token:string;redirectUrl:string})=>db.query('UPDATE pembayaran_online SET snap_token=$2,redirect_url=$3 WHERE id=$1',[id,snap.token,snap.redirectUrl]);

/** Asks Midtrans for a payment page for an attempt that was just written. */
async function bukaHalaman(db:Db,opsi:OpsiGateway,p:BarisOnline,gateway:MidtransGateway,notif:string|undefined,o:{id:string;nama:string;kembali:string},now:Date):Promise<{id:string;url:string}> {
  const app=new URL(opsi.publicAppUrl);
  const permintaan={
    transaction_details:{order_id:p.kode,gross_amount:p.jumlah},
    item_details:[{id:o.id,price:p.jumlah,quantity:1,name:o.nama.slice(0,50)}],
    credit_card:{secure:true},
    callbacks:{finish:new URL(o.kembali,app).toString()},
    expiry:{start_time:waktuWib(now),unit:'hour',duration:MASA_BAYAR_JAM},
  };
  // X-Override-Notification replaces the dashboard's notification URL for this transaction only, so the
  // institution sets nothing there (https://docs.midtrans.com/docs/https-notification-webhooks).
  const urlNotifikasi=app.protocol==='https:'&&notif?new URL(`/api/publik/bayar-notifikasi/${notif}`,app).toString():undefined;
  let snap:{token:string;redirectUrl:string};
  try{snap=await gateway.buatTransaksi(permintaan,urlNotifikasi?{urlNotifikasi}:{});}
  catch(error){
    // No page reached anybody, so nobody can pay this one.
    await db.query(`UPDATE pembayaran_online SET status='gagal' WHERE id=$1 AND status='menunggu'`,[p.id]);
    if(!(error instanceof MidtransError))throw error;
    // No answer at all is no refusal: that passes by itself.
    if(error.code!=='MIDTRANS_TIDAK_TERHUBUNG')await catatHalaman(db,p,error.code==='MIDTRANS_KUNCI_DITOLAK'?'kunci':'lain',now);
    console.error('bukaHalaman',p.id,error.code);
    throw new AppError(503,'PEMBAYARAN_GAGAL_DIMULAI');
  }
  await simpanHalaman(db,p.id,snap);
  await catatHalaman(db,p,null,now);
  return {id:p.id,url:snap.redirectUrl};
}

/** Tells the owner (infoGateway) that Midtrans refuses to open pages, or that it does again. Only for the keys in force: an older key's answer says nothing about them. */
const catatHalaman=(db:Db,p:BarisOnline,alasan:'kunci'|'lain'|null,now:Date)=>db.query(`UPDATE gateway_lembaga g SET halaman_ditolak_alasan=$3,halaman_ditolak_pada=CASE WHEN $3::text IS NULL THEN NULL ELSE $4::timestamptz END
  WHERE g.lembaga_id=$1 AND ($3::text IS NOT NULL OR g.halaman_ditolak_pada IS NOT NULL)
    AND EXISTS (SELECT 1 FROM rahasia_lembaga r WHERE r.lembaga_id=g.lembaga_id AND r.jenis='midtrans' AND r.pengaturan->>'versi'=$2::text)`,[p.lembaga_id,p.kunci_versi,alasan,now]);

/** The other tap is talking to Midtrans right now: wait for its page instead of making a second one. */
async function tungguDibuat(db:Db,id:string):Promise<{id:string;url:string}> {
  for(let i=0;i<40;i++){
    await new Promise(r=>setTimeout(r,250));
    const p=(await db.query<{status:StatusOnline;redirect_url:string|null}>('SELECT status,redirect_url FROM pembayaran_online WHERE id=$1',[id])).rows[0];
    if(p?.redirect_url)return {id,url:p.redirect_url};
    if(p?.status!=='menunggu')throw new AppError(503,'PEMBAYARAN_GAGAL_DIMULAI');
  }
  throw new AppError(409,'PESANAN_SEDANG_DIBUAT');
}

export type StatusPublik='dikonfirmasi'|'menunggu'|'diperiksa'|'ditinjau'|'ditangani'|'gagal'|'kedaluwarsa'|'dikembalikan';
const PUBLIK:Record<StatusOnline,StatusPublik>={dibayar:'dikonfirmasi',menunggu:'menunggu',tertahan:'diperiksa',tak_terperiksa:'diperiksa',perlu_tinjau:'ditinjau',uji_berhasil:'menunggu',
  gagal:'gagal',dibatalkan:'gagal',kedaluwarsa:'kedaluwarsa',dikembalikan:'dikembalikan'};

/**
 * The return page. Its random id is all it takes to open it, and Midtrans knows the address, so it
 * says nothing personal: institution, invoice number, amount, status. Test payments have no such page.
 */
export async function lihatBayar(db:Db,opsi:OpsiGateway,id:string,now:Date) {
  const baca=async()=>(await db.query<BarisOnline&{nomor:string;lembaga:string;bahasa:Bahasa;balik:boolean;tinjau:'buka'|'tutup'|null}>(`SELECT p.*,t.nomor,l.nama AS lembaga,l.bahasa_wali AS bahasa,
      EXISTS (SELECT 1 FROM pembayaran b WHERE b.id=p.pembayaran_id AND b.dibatalkan_pada IS NOT NULL)
        OR EXISTS (SELECT 1 FROM tinjau_online x WHERE x.pembayaran_online_id=p.id AND x.alasan IN ('DANA_KEMBALI','BERBALIK')) AS balik,
      (SELECT CASE WHEN bool_or(x.ditangani_pada IS NULL) THEN 'buka' WHEN count(*)>0 THEN 'tutup' END FROM tinjau_online x WHERE x.pembayaran_online_id=p.id) AS tinjau
    FROM pembayaran_online p JOIN tagihan t ON t.lembaga_id=p.lembaga_id AND t.id=p.tagihan_id JOIN lembaga l ON l.id=p.lembaga_id WHERE p.id=$1`,[id])).rows[0];
  let p=await baca();
  if(!p)throw notFound();
  if(['menunggu','gagal','tertahan','dibatalkan','kedaluwarsa'].includes(p.status)&&p.kedaluwarsa_pada.getTime()>now.getTime()-HARI&&await klaimCek(db,id,now)){
    await periksa(db,opsi,id,now).catch(galatGateway);
    p=(await baca())!;
  }
  const status:StatusPublik=p.status==='dibayar'&&p.balik?'dikembalikan':p.status==='tak_terperiksa'&&!p.tinjau?'kedaluwarsa'
    // Closed by the institution: "do not pay again" no longer holds, and the invoice may be payable again.
    :['tertahan','tak_terperiksa','perlu_tinjau'].includes(p.status)&&p.tinjau!=='buka'?'ditangani':PUBLIK[p.status];
  return {status,jumlah:p.jumlah,nomorTagihan:p.nomor,lembagaNama:p.lembaga,bahasa:p.bahasa,metode:p.metode_bayar,simulasi:p.simulasi,
    url:(status==='menunggu'||status==='gagal')&&p.kedaluwarsa_pada>now?p.redirect_url:null};
}

// ---------- Test payment (owner, sandbox keys) ----------

const JUMLAH_UJI=10_000;

/** The whole round trip with sandbox keys: a page at Midtrans, its notification, the status API. No invoice is involved. */
export async function mulaiUji(ctx:Ctx,opsi:OpsiGateway):Promise<{id:string;url:string}> {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  const now=ctx.now(),L=ctx.lembagaId;
  if(!await paketMengizinkan(ctx.db,ctx,now,opsi))throw new AppError(403,'FITUR_PRO',{fitur:'bayar_online'});
  const d=await withTransaction(ctx.db,async tx=>{
    await kunciGateway(tx,L,true);
    const kunci=await gatewaySekarang(tx,opsi,L);
    if(!kunci)throw new AppError(409,'GATEWAY_BELUM_ADA_KUNCI');
    if(kunci.produksi)throw new AppError(409,'GATEWAY_BUKAN_MODE_UJI');
    // Two taps at once: the institution's row makes the second one see the first.
    const notif=(await tx.query<{t:string}>('SELECT token_notif AS t FROM gateway_lembaga WHERE lembaga_id=$1 FOR UPDATE',[L])).rows[0]?.t;
    const lama=(await tx.query<BarisOnline>(`SELECT * FROM pembayaran_online WHERE lembaga_id=$1 AND tagihan_id IS NULL AND kunci_versi=$2 AND status='menunggu'
      AND (kedaluwarsa_pada>$3 AND snap_token IS NOT NULL OR snap_token IS NULL AND dibuat_pada>$4) ORDER BY dibuat_pada DESC LIMIT 1`,[L,kunci.versi,new Date(now.getTime()+10*MENIT),new Date(now.getTime()-MENIT)])).rows[0];
    if(lama)return {lama};
    const baru=(await tx.query<BarisOnline>(`INSERT INTO pembayaran_online(lembaga_id,kode,kunci_versi,jumlah,dibuat_pada,kedaluwarsa_pada,produksi) VALUES ($1,$2,$3,$4,$5,$6,false) RETURNING *`,
      [L,`inv-${randomBytes(16).toString('hex')}`,kunci.versi,JUMLAH_UJI,now,new Date(now.getTime()+MASA_BAYAR_JAM*JAM)])).rows[0]!;
    return {baru,gateway:kunci.gateway,notif};
  });
  if(d.lama)return d.lama.redirect_url?{id:d.lama.id,url:d.lama.redirect_url}:tungguDibuat(ctx.db,d.lama.id);
  return bukaHalaman(ctx.db,opsi,d.baru!,d.gateway!,d.notif,{id:'test',nama:'Test payment',kembali:'/pengaturan?bagian=bayar'},now);
}

export type StatusUji='berhasil'|'jumlah_beda'|'menunggu'|'ditahan'|'gagal'|'kedaluwarsa'|'dikembalikan'|'tak_terperiksa';
const UJI:Record<StatusOnline,StatusUji>={uji_berhasil:'berhasil',dibayar:'berhasil',perlu_tinjau:'jumlah_beda',menunggu:'menunggu',tertahan:'ditahan',gagal:'gagal',dibatalkan:'gagal',
  kedaluwarsa:'kedaluwarsa',dikembalikan:'dikembalikan',tak_terperiksa:'tak_terperiksa'};

/** The latest test payment, null when there was none. `notifikasi`: whether Midtrans' own message arrived, and with a signature that matches. */
export async function lihatUji(ctx:Ctx,opsi:OpsiGateway) {
  wajibOwner(ctx);
  const baca=async()=>(await ctx.db.query<BarisOnline>('SELECT * FROM pembayaran_online WHERE lembaga_id=$1 AND tagihan_id IS NULL ORDER BY dibuat_pada DESC,id LIMIT 1',[ctx.lembagaId])).rows[0];
  let p=await baca();
  if(p&&['menunggu','gagal','tertahan'].includes(p.status)&&await klaimCek(ctx.db,p.id,ctx.now())){
    await periksa(ctx.db,opsi,p.id,ctx.now()).catch(galatGateway);
    p=await baca();
  }
  return {uji:p?{id:p.id,status:UJI[p.status],jumlah:p.jumlah,metode:p.metode_bayar,dibuatPada:p.dibuat_pada,notifikasi:p.notif_sah===null?'belum' as const:p.notif_sah?'sah' as const:'salah' as const,
    url:p.status==='menunggu'&&p.kedaluwarsa_pada>ctx.now()?p.redirect_url:null}:null};
}

export const simulasiSchema=z.object({hasil:z.enum(['berhasil','gagal'])}).strict();

/** The demo's pretend payment page. Only attempts made by a demo institution have one. */
export async function jawabSimulasi(db:Db,opsi:OpsiGateway,id:string,input:z.infer<typeof simulasiSchema>,now:Date) {
  const r=await db.query(`UPDATE pembayaran_online p SET simulasi_status=$2 FROM lembaga l WHERE p.id=$1 AND l.id=p.lembaga_id AND l.demo AND p.simulasi
      AND p.simulasi_status IS DISTINCT FROM 'settlement' AND p.kedaluwarsa_pada>$3`,[id,input.hasil==='berhasil'?'settlement':'deny',now]);
  if(!r.rowCount&&!(await db.query('SELECT 1 FROM pembayaran_online WHERE id=$1 AND simulasi',[id])).rowCount)throw notFound();
  await periksa(db,opsi,id,now);
  return lihatBayar(db,opsi,id,now);
}

// ---------- What Midtrans says ----------

/** Deadlock, serialization failure, lock timeout, cancelled statement: the same work succeeds a moment later. */
const SEMENTARA=new Set(['40P01','40001','55P03','57014']);
const sementara=(error:unknown)=>error instanceof Error&&'code' in error&&SEMENTARA.has(String(error.code));

/** Trouble reaching Midtrans, opening the keys or a passing database error: the attempt simply stays as it was. Anything else is a bug. */
function galatGateway(error:unknown) {
  if(!(error instanceof MidtransError)&&!(error instanceof AppError&&error.status===503)&&!sementara(error))throw error;
}

/** The right to ask Midtrans about an attempt now, for callers anybody can trigger. One statement, so of many at once only one gets it. */
const klaimCek=async(db:Db,id:string,now:Date)=>!!(await db.query('UPDATE pembayaran_online SET dicek_pada=$2 WHERE id=$1 AND (dicek_pada IS NULL OR dicek_pada<=$3)',
  [id,now,new Date(now.getTime()-JEDA_CEK_MS)])).rowCount;

const CATAT=['order_id','transaction_id','status_code','transaction_status','fraud_status','gross_amount','currency','payment_type','transaction_time','settlement_time','refund_amount','status_message'] as const;
/** What is kept of an answer: never VA numbers, card numbers or payer names. */
const ringkas=(isi:Record<string,unknown>)=>JSON.stringify(Object.fromEntries(CATAT.flatMap(k=>typeof isi[k]==='string'?[[k,(isi[k] as string).slice(0,200)]]:[])));
const CATATAN_TERAKHIR=`SELECT isi FROM catatan_gateway WHERE pembayaran_online_id=$1 AND sumber=$2 ORDER BY id DESC LIMIT 1`;
/** Keeps what Midtrans said, unless it is what it said last time. */
const catatIsi=(db:Queryable,p:BarisOnline,sumber:'notifikasi'|'status',isi:string,now:Date)=>db.query(`INSERT INTO catatan_gateway(pembayaran_online_id,sumber,isi,lembaga_id,diterima_pada) SELECT $1,$2,$3::jsonb,$4,$5
  WHERE NOT EXISTS (SELECT 1 FROM (${CATATAN_TERAKHIR}) x WHERE x.isi=$3::jsonb)`,[p.id,sumber,isi,p.lembaga_id,now]);

/**
 * POST /api/publik/bayar-notifikasi/:token. The signature is checked with the keys the attempt was made
 * with, then with those in force; the status API decides. A signature that does not match an order we
 * know is most likely a Signature Secret Key we were not given (https://docs.midtrans.com/docs/access-keys):
 * the body is ignored, but we ask the status API ourselves, at most every ten seconds per order. That is
 * safe because only its answer is ever acted on. Throws 401/400 for a body we do not trust, 404 for an unknown URL,
 * and MidtransError/503 when we could not finish, so Midtrans sends it again (it retries 503 four
 * times: https://docs.midtrans.com/docs/https-notification-webhooks).
 */
export async function terimaNotifikasiLembaga(db:Db,opsi:OpsiGateway,token:string,body:unknown,now:Date):Promise<{diterima:true}> {
  const g=/^[A-Za-z0-9_-]{32}$/.test(token)?(await db.query<{lembaga_id:string}>('SELECT lembaga_id FROM gateway_lembaga WHERE token_notif=$1',[token])).rows[0]:undefined;
  if(!g)throw notFound();
  const kode=body&&typeof body==='object'&&'order_id' in body&&typeof body.order_id==='string'?body.order_id.slice(0,100):'';
  // Looked up within this institution only: another institution's order is simply unknown here.
  const p=(await db.query<BarisOnline>('SELECT * FROM pembayaran_online WHERE lembaga_id=$1 AND kode=$2 AND NOT simulasi',[g.lembaga_id,kode])).rows[0];
  if(!p){
    const s=await gatewaySekarang(db,opsi,g.lembaga_id);
    if(!s)throw new MidtransError(401,'MIDTRANS_TANDA_TANGAN_SALAH');
    s.gateway.verifikasi(body);
    // Genuine, but not one of ours (a test from their dashboard, their own web shop): nothing to do.
    return {diterima:true};
  }
  const n=bacaNotifikasi(body);
  const k=await kunciUntuk(db,opsi,p).catch(()=>null);
  const sah=[k?.asal,k?.kini].some(g=>{
    if(!g)return false;
    try{g.verifikasi(body);return true;}catch(error){if(error instanceof MidtransError&&error.status===401)return false;throw error;}
  });
  const isi=ringkas(body as Record<string,unknown>);
  // Exactly what we stored last, and the status API has said the same since (or something later than
  // "pending"): a replay, nothing new. After a failure of ours, or while the status API does not agree yet,
  // it goes on.
  const ts=n.transaction_status?.toLowerCase(),sepakat=p.status_midtrans!==null&&(ts===p.status_midtrans||ts==='pending');
  if(sah&&sepakat&&p.notif_pada&&p.dijawab_pada&&p.dijawab_pada>=p.notif_pada
    &&(await db.query(`SELECT 1 FROM (${CATATAN_TERAKHIR}) x WHERE x.isi=$3::jsonb`,[p.id,'notifikasi',isi])).rowCount)return {diterima:true};
  await db.query('UPDATE pembayaran_online SET notif_pada=$2,notif_sah=$3 OR COALESCE(notif_sah,false) WHERE id=$1',[p.id,now,sah]);
  if(!sah){
    if(!await klaimCek(db,p.id,now))throw new MidtransError(503,'MIDTRANS_CEK_DIBATASI');
    await periksa(db,opsi,p.id,now);
    return {diterima:true};
  }
  await catatIsi(db,p,'notifikasi',isi,now);
  await periksa(db,opsi,p.id,now);
  return {diterima:true};
}

/**
 * Asks Midtrans about one attempt and applies the answer. The question is asked without holding a
 * transaction, so one institution's slow gateway cannot tie up the database pool. Questions are
 * numbered instead: an answer that arrives after a later question was already applied may be older
 * news, so it is dropped and asked again, as after a passing database error.
 */
export const periksa=async(db:Db,opsi:OpsiGateway,id:string,now:Date):Promise<StatusOnline>=>(await tanyaDanTerapkan(db,opsi,id,now)).status;

async function tanyaDanTerapkan(db:Db,opsi:OpsiGateway,id:string,now:Date):Promise<{status:StatusOnline;remote:StatusRemote|null}> {
  for(let i=0;i<4;i++){
    const p=(await db.query<BarisOnline>('UPDATE pembayaran_online SET cek_ke=cek_ke+1,dicek_pada=$2 WHERE id=$1 RETURNING *',[id,now])).rows[0];
    if(!p)throw notFound();
    const remote=p.simulasi?dariSimulasi(p):await tanyaStatus(await kunciUntuk(db,opsi,p),p.kode);
    const hasil=await withTransaction(db,async tx=>{
      const b=(await tx.query<BarisOnline>('SELECT * FROM pembayaran_online WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!b)throw notFound();
      if(b.cek_terapkan>p.cek_ke)return null;
      // The invoice next, before any write: a second UPDATE of the attempt re-checks its foreign key and
      // takes a share lock on the invoice, and two attempts holding that would deadlock in rekamPembayaran.
      if(b.tagihan_id)await tx.query('SELECT 1 FROM tagihan WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[b.lembaga_id,b.tagihan_id]);
      await tx.query('UPDATE pembayaran_online SET cek_terapkan=$2,dijawab_pada=$3 WHERE id=$1',[id,p.cek_ke,now]);
      return terapkan(tx,b,remote,now);
    }).catch(error=>{if(i<3&&sementara(error))return null;throw error;});
    if(hasil)return {status:hasil,remote};
  }
  throw new MidtransError(503,'MIDTRANS_STATUS_TIDAK_TERSEDIA');
}

const dariSimulasi=(p:BarisOnline):StatusRemote|null=>p.simulasi_status?{order_id:p.kode,status_code:p.simulasi_status==='settlement'?'200':'202',gross_amount:`${p.jumlah}.00`,
  transaction_status:p.simulasi_status,fraud_status:undefined,payment_type:'simulasi'}:null;

/** Success: status_code 200, settlement or capture, and fraud_status accept when present (webhook documentation, best practices). */
const BERHASIL=(r:StatusRemote)=>r.status_code==='200'&&(r.transaction_status==='settlement'||r.transaction_status==='capture')&&(r.fraud_status===undefined||r.fraud_status==='accept');
/** The amount and currency we asked for. */
const cocokJumlah=(r:StatusRemote,p:BarisOnline)=>Number(r.gross_amount)===p.jumlah&&(r.currency??'IDR').toUpperCase()==='IDR';
const KEMBALI_PENUH=new Set(['refund','chargeback']);
const KEMBALI_SEBAGIAN=new Set(['partial_refund','partial_chargeback']);
const rupiahDari=(gross:string|undefined)=>gross===undefined?0:Math.round(Number(gross));

/** The state machine at the top of this file. Runs with the attempt's row locked. */
async function terapkan(tx:Tx,p:BarisOnline,remote:StatusRemote|null,now:Date):Promise<StatusOnline> {
  const pindah=async(status:StatusOnline)=>{if(status!==p.status)await tx.query('UPDATE pembayaran_online SET status=$2 WHERE id=$1',[p.id,status]);return status;};
  /** Midtrans repeats itself, so an item a person handled stays handled unless this is news (`baru`). */
  const tinjau=(alasan:AlasanTinjau,jumlah=p.jumlah,baru=true)=>tx.query(`INSERT INTO tinjau_online(lembaga_id,pembayaran_online_id,alasan,jumlah,dibuat_pada) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (pembayaran_online_id,alasan,jumlah) DO UPDATE SET ditangani_pada=NULL,ditangani_oleh=NULL,dibuat_pada=EXCLUDED.dibuat_pada
      WHERE $6 AND tinjau_online.ditangani_pada IS NOT NULL`,[p.lembaga_id,p.id,alasan,jumlah,now,baru]);
  /** Items that were only about not knowing yet, now that Midtrans has decided. */
  const selesaiSendiri=(alasan:AlasanTinjau[])=>tx.query('UPDATE tinjau_online SET ditangani_pada=$3 WHERE pembayaran_online_id=$1 AND alasan=ANY($2) AND ditangani_pada IS NULL',[p.id,alasan,now]);

  if(!remote){
    // 404 is normal until the parent picks a method on the Snap page (transaction-status-cycle).
    // An hour after the page closed nobody can pay it any more.
    if((p.status==='menunggu'||p.status==='tak_terperiksa')&&now.getTime()>p.kedaluwarsa_pada.getTime()+JAM){await selesaiSendiri(['TIDAK_TERPERIKSA']);return pindah('kedaluwarsa');}
    return p.status;
  }
  if(remote.order_id!==p.kode)throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');
  if(!p.simulasi)await catatIsi(tx,p,'status',ringkas(remote),now);
  await tx.query('UPDATE pembayaran_online SET status_midtrans=$2,transaksi_id=COALESCE($3,transaksi_id),metode_bayar=COALESCE($4,metode_bayar) WHERE id=$1',
    [p.id,remote.transaction_status,remote.transaction_id??null,kodeMetode(remote)]);

  const ts=remote.transaction_status,berubah=ts!==p.status_midtrans;
  const cocok=cocokJumlah(remote,p);
  if(!p.tagihan_id){
    // A test payment: the outcome is all there is. Nothing to record, nobody to ask.
    if(BERHASIL(remote))return pindah(cocok?'uji_berhasil':'perlu_tinjau');
    if(KEMBALI_PENUH.has(ts)||KEMBALI_SEBAGIAN.has(ts))return pindah('dikembalikan');
    if(ts==='expire')return pindah('kedaluwarsa');
    if(ts==='deny'||ts==='failure'||ts==='cancel'||remote.fraud_status==='deny')return pindah('gagal');
    return pindah(remote.fraud_status==='challenge'?'tertahan':'menunggu');
  }
  if(BERHASIL(remote)){
    if(p.status==='dibayar'||p.status==='perlu_tinjau')return p.status;
    await selesaiSendiri(['DITAHAN','TIDAK_TERPERIKSA']);
    const waktu=waktuBayar(remote,p,now);
    await tx.query('UPDATE pembayaran_online SET dibayar_pada=$2 WHERE id=$1',[p.id,waktu]);
    if(!cocok){await tinjau('JUMLAH_BEDA',rupiahDari(remote.gross_amount));return pindah('perlu_tinjau');}
    if(await mungkinSudahDicatat(tx,p)){await tinjau('MUNGKIN_SUDAH_DICATAT');return pindah('perlu_tinjau');}
    const gagal=await catatkan(tx,{...p,dibayar_pada:waktu,metode_bayar:kodeMetode(remote)??p.metode_bayar},now);
    if(!gagal)return 'dibayar';
    await tinjau(gagal);
    return pindah('perlu_tinjau');
  }
  if(KEMBALI_SEBAGIAN.has(ts)){
    await selesaiSendiri(['DITAHAN','TIDAK_TERPERIKSA']);
    await tinjau('DANA_KEMBALI_SEBAGIAN',rupiahDari(remote.refund_amount),berubah);
    return p.status==='dibayar'?p.status:pindah('perlu_tinjau');
  }
  // After settlement a few methods can still turn into deny within minutes; the documentation says to
  // treat that order as not paid (transaction-status-cycle).
  const batal=ts==='deny'||ts==='failure'||ts==='cancel'||ts==='expire'||remote.fraud_status==='deny';
  if(KEMBALI_PENUH.has(ts)||(batal&&(p.status==='dibayar'||p.status==='perlu_tinjau'||p.status==='dikembalikan'))){
    if(p.status==='dibayar'){await tinjau(batal?'BERBALIK':'DANA_KEMBALI',p.jumlah,berubah);return p.status;}
    // Never recorded and gone again: nothing left to decide, unless it may be on the invoice as a payment typed in by hand.
    const manual=(await tx.query(`SELECT 1 FROM tinjau_online WHERE pembayaran_online_id=$1 AND alasan='MUNGKIN_SUDAH_DICATAT'`,[p.id])).rowCount;
    if(p.status!=='dikembalikan'){
      await tx.query('UPDATE tinjau_online SET ditangani_pada=$2 WHERE pembayaran_online_id=$1 AND ditangani_pada IS NULL',[p.id,now]);
      if(manual)await tinjau(batal?'BERBALIK':'DANA_KEMBALI');
    }
    return pindah('dikembalikan');
  }
  if(batal){
    await selesaiSendiri(['DITAHAN','TIDAK_TERPERIKSA']);
    // A denied attempt is not the end: the Snap page lets the parent try another method on the same order.
    return pindah(ts==='expire'?'kedaluwarsa':ts==='cancel'?'dibatalkan':'gagal');
  }
  if(p.status==='dibayar'||p.status==='perlu_tinjau'||p.status==='dikembalikan')return p.status;
  if(remote.fraud_status==='challenge'){
    // "Approve transaction to accept it or transaction gets automatically canceled during settlement"
    // (get-transaction-status): only the institution can do that, in its dashboard.
    await selesaiSendiri(['TIDAK_TERPERIKSA']);
    await tinjau('DITAHAN',p.jumlah,p.status!=='tertahan');
    return pindah('tertahan');
  }
  // pending, authorize: a method was chosen, the money has not moved.
  await selesaiSendiri(['TIDAK_TERPERIKSA']);
  return pindah('menunggu');
}

/**
 * Was this attempt ever put to a person, and was a payment typed in on the same invoice since it began, as
 * the item itself advises? Open or closed makes no difference: people forget to mark an item as handled.
 */
async function mungkinSudahDicatat(tx:Tx,p:BarisOnline):Promise<boolean> {
  const r=await tx.query(`SELECT 1 WHERE EXISTS (SELECT 1 FROM tinjau_online x WHERE x.lembaga_id=$1 AND x.pembayaran_online_id=$2 AND x.alasan IN ('TIDAK_TERPERIKSA','DITAHAN'))
    AND EXISTS (SELECT 1 FROM pembayaran b WHERE b.lembaga_id=$1 AND b.tagihan_id=$3 AND b.metode<>'online'
      AND b.dibatalkan_pada IS NULL AND b.dibuat_pada>=$4)`,[p.lembaga_id,p.id,p.tagihan_id,p.dibuat_pada]);
  return !!r.rowCount;
}

/** When the parent paid, by Midtrans' clock (GMT+7), kept between the start of the attempt and now. */
function waktuBayar(r:StatusRemote,p:BarisOnline,now:Date):Date {
  const s=r.settlement_time??r.transaction_time;
  const t=s&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)?Date.parse(`${s.replace(' ','T')}+07:00`):NaN;
  return Number.isNaN(t)?now:new Date(Math.min(now.getTime(),Math.max(p.dibuat_pada.getTime(),t)));
}

const TIDAK_MUAT:Record<string,AlasanTinjau>={TAGIHAN_DIBATALKAN:'TAGIHAN_BATAL',TAGIHAN_SUDAH_LUNAS:'TAGIHAN_LUNAS',MELEBIHI_SISA_TAGIHAN:'MELEBIHI_SISA'};

/**
 * Records a paid attempt on its invoice. Returns why it could not, with nothing written. The amount is
 * the gross amount the parent paid; Midtrans' fee is between Midtrans and the institution.
 */
async function catatkan(tx:Tx,p:BarisOnline,now:Date):Promise<AlasanTinjau|null> {
  // The table forbids it too: only production money, or a demo's simulation, becomes a payment.
  if(!p.tagihan_id||!(p.produksi||p.simulasi))throw new Error('catatkan: not a real payment');
  await tx.query('SAVEPOINT catatkan');
  try{
    const zona=(await tx.query<{z:ZonaWaktu}>('SELECT zona_waktu AS z FROM lembaga WHERE id=$1',[p.lembaga_id])).rows[0]!.z;
    const b=await rekamPembayaran(tx,{lembagaId:p.lembaga_id,tagihanId:p.tagihan_id,jumlah:p.jumlah,metode:'online',kanal:p.metode_bayar,
      dibayarPada:tanggalLokal(p.dibayar_pada??now,zona),hariIni:tanggalLokal(now,zona),dicatatOleh:null,now});
    await tx.query(`UPDATE pembayaran_online SET status='dibayar',pembayaran_id=$2 WHERE id=$1`,[p.id,b.id]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,aksi,data) VALUES ($1,'pembayaran.online',$2)`,[p.lembaga_id,JSON.stringify({id:b.id,online:p.id,jumlah:p.jumlah})]);
    await tx.query('RELEASE SAVEPOINT catatkan');
    return null;
  }catch(error){
    await tx.query('ROLLBACK TO SAVEPOINT catatkan');
    if(sementara(error))throw error;
    if(error instanceof AppError&&TIDAK_MUAT[error.code])return TIDAK_MUAT[error.code]!;
    // Paid is paid: whatever went wrong here, a person gets to see the money and can record it again.
    console.error('catatkan',p.id,error);
    return 'GAGAL_DICATAT';
  }
}

// ---------- Worker ----------

/**
 * Finds payments whose notification never arrived, notices money that went back, expires old attempts
 * and wipes keys nothing needs any more. Each attempt is asked about every five minutes while its page
 * is open, hourly just after or while held, and daily for two weeks once paid or as long as a person still
 * has to look at it. A quarter of a round is kept for the daily ones: they notice money that went back, and
 * a long queue of open payments must not push them out.
 */
export async function sapuBayarOnline(db:Db,opsi:OpsiGateway,now:Date,batas=40,berhenti?:()=>boolean):Promise<number> {
  const r=await db.query<{id:string;status:StatusOnline;kedaluwarsa_pada:Date}>(`SELECT id,status,kedaluwarsa_pada FROM (
    SELECT id,status,kedaluwarsa_pada,status IN ('dibayar','perlu_tinjau') AS harian,row_number() OVER (PARTITION BY status IN ('dibayar','perlu_tinjau') ORDER BY dicek_pada NULLS FIRST,dibuat_pada) AS ke
    FROM pembayaran_online
    WHERE dibuat_pada<$1::timestamptz-interval '2 minutes' AND (
        status='menunggu' OR status='tertahan'
        OR (status IN ('gagal','dibatalkan','kedaluwarsa') AND snap_token IS NOT NULL AND kedaluwarsa_pada>$1::timestamptz-interval '26 hours')
        OR (status IN ('gagal','dibatalkan','kedaluwarsa') AND snap_token IS NOT NULL AND notif_pada>COALESCE(dijawab_pada,'-infinity') AND kedaluwarsa_pada>$1::timestamptz-interval '30 days')
        OR (status='tak_terperiksa' AND kedaluwarsa_pada>$1::timestamptz-interval '30 days')
        OR (status='perlu_tinjau' AND NOT simulasi AND EXISTS (SELECT 1 FROM tinjau_online x WHERE x.pembayaran_online_id=pembayaran_online.id AND x.ditangani_pada IS NULL))
        OR (status='perlu_tinjau' AND NOT simulasi AND dibayar_pada>$1::timestamptz-interval '14 days'
          AND EXISTS (SELECT 1 FROM tinjau_online x WHERE x.pembayaran_online_id=pembayaran_online.id AND x.alasan='MUNGKIN_SUDAH_DICATAT'))
        OR (status='dibayar' AND NOT simulasi AND dibayar_pada>$1::timestamptz-interval '14 days'))
      AND (dicek_pada IS NULL OR dicek_pada<$1::timestamptz-CASE WHEN status IN ('dibayar','perlu_tinjau','tak_terperiksa') THEN interval '1 day'
        WHEN status IN ('tertahan','kedaluwarsa') OR kedaluwarsa_pada<$1 THEN interval '1 hour' ELSE interval '5 minutes' END)) x
    ORDER BY CASE WHEN harian AND ke<=$3 THEN 0 WHEN NOT harian THEN 1 ELSE 2 END,ke LIMIT $2`,[now,batas,Math.ceil(batas/4)]);
  let n=0;
  const satu=async(p:(typeof r.rows)[number])=>{
    try{await periksa(db,opsi,p.id,now);n++;}
    catch(error){
      try{galatGateway(error);}catch{console.error('sapuBayarOnline',p.id,error);return;}
      if(sementara(error)){console.error('sapuBayarOnline',p.id,error);return;}
      if(p.status!=='dibayar'&&now.getTime()>p.kedaluwarsa_pada.getTime()+BATAS_TAK_TERJAWAB_MS)await takTerjawab(db,p.id,now);
    }
  };
  // A few at a time, so a gateway that hangs until its timeout costs less.
  for(let i=0;i<r.rows.length&&!berhenti?.();i+=5)await Promise.all(r.rows.slice(i,i+5).map(satu));
  await db.query(`DELETE FROM gateway_kunci_lama k WHERE NOT EXISTS (SELECT 1 FROM pembayaran_online p WHERE p.lembaga_id=k.lembaga_id AND p.kunci_versi=k.versi
    AND (p.status='tertahan' OR p.kedaluwarsa_pada>$1::timestamptz-make_interval(days=>$2)))`,[now,SIMPAN_KUNCI_LAMA_HARI]);
  return n;
}

/**
 * Keys refused, unreadable or gone, and the page closed a day ago: stop waiting. A person is asked to look
 * only when there is a sign that the parent used the page: Midtrans told us a method was chosen or the
 * money was held, or sent a notification that we could not follow up. An unused page just ends, and like
 * the others it is still asked about daily.
 */
async function takTerjawab(db:Db,id:string,now:Date) {
  await withTransaction(db,async tx=>{
    const p=(await tx.query<BarisOnline>('SELECT * FROM pembayaran_online WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!p||!['menunggu','tertahan','tak_terperiksa','gagal','dibatalkan','kedaluwarsa'].includes(p.status))return;
    const kabar=p.notif_pada!==null&&(p.dijawab_pada===null||p.notif_pada>p.dijawab_pada);
    if(['gagal','dibatalkan','kedaluwarsa'].includes(p.status)&&!kabar)return;
    const baru=p.status!=='tak_terperiksa';
    if(baru)await tx.query(`UPDATE pembayaran_online SET status='tak_terperiksa' WHERE id=$1`,[id]);
    if(p.tagihan_id&&(kabar||(baru&&p.status_midtrans!==null)))
      await tx.query(`INSERT INTO tinjau_online(lembaga_id,pembayaran_online_id,alasan,jumlah,dibuat_pada) VALUES ($1,$2,'TIDAK_TERPERIKSA',$3,$4)
        ON CONFLICT (pembayaran_online_id,alasan,jumlah) DO UPDATE SET ditangani_pada=NULL,ditangani_oleh=NULL,dibuat_pada=EXCLUDED.dibuat_pada WHERE $5 AND tinjau_online.ditangani_pada IS NOT NULL`,[p.lembaga_id,id,p.jumlah,now,baru]);
  });
}

// ---------- Needs review (owner and admin) ----------

/** The reasons where the money is there and only the invoice was in the way, so recording may be tried again. */
const BISA_DICATAT:AlasanTinjau[]=['TAGIHAN_LUNAS','MELEBIHI_SISA','GAGAL_DICATAT','MUNGKIN_SUDAH_DICATAT'];

/** Open items first, then the latest handled ones, each with what Midtrans said. */
export async function daftarTinjau(ctx:Ctx) {
  wajibPengelola(ctx);
  const r=await ctx.db.query<{alasan:AlasanTinjau;status:StatusOnline}&Record<string,unknown>>(`SELECT x.id,x.alasan,x.jumlah,x.dibuat_pada AS "dibuatPada",x.ditangani_pada AS "ditanganiPada",u.nama AS "ditanganiOleh",x.catatan,
      p.status,p.jumlah AS "jumlahBayar",p.kode,p.metode_bayar AS kanal,p.dibayar_pada AS "dibayarPada",p.pembayaran_id AS "pembayaranId",
      b.nomor AS "nomorKuitansi",b.dibatalkan_pada IS NOT NULL AS "pembayaranBatal",
      t.id AS "tagihanId",t.nomor AS "nomorTagihan",t.deskripsi,m.nama AS "muridNama",w.nama AS "waliNama",
      (SELECT COALESCE(json_agg(json_build_object('pada',c.diterima_pada,'sumber',c.sumber,'status',c.isi->>'transaction_status','fraud',c.isi->>'fraud_status','jumlah',c.isi->>'gross_amount') ORDER BY c.id),'[]'::json)
         FROM (SELECT * FROM catatan_gateway c WHERE c.pembayaran_online_id=p.id ORDER BY c.id DESC LIMIT 20) c) AS riwayat
    FROM tinjau_online x JOIN pembayaran_online p ON p.lembaga_id=x.lembaga_id AND p.id=x.pembayaran_online_id
    JOIN tagihan t ON t.lembaga_id=p.lembaga_id AND t.id=p.tagihan_id JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
    LEFT JOIN pembayaran b ON b.lembaga_id=p.lembaga_id AND b.id=p.pembayaran_id LEFT JOIN pengguna u ON u.id=x.ditangani_oleh
    WHERE x.lembaga_id=$1 ORDER BY x.ditangani_pada IS NOT NULL,x.dibuat_pada DESC LIMIT 200`,[ctx.lembagaId]);
  return r.rows.map(x=>({...x,bisaDicatat:x.status==='perlu_tinjau'&&BISA_DICATAT.includes(x.alasan)}));
}

export const selesaiTinjauSchema=z.object({catatan:z.string().trim().max(300).optional()}).strict();

export async function selesaiTinjau(ctx:Ctx,id:string,input:z.infer<typeof selesaiTinjauSchema>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query('UPDATE tinjau_online SET ditangani_pada=$3,ditangani_oleh=$4,catatan=$5 WHERE lembaga_id=$1 AND id=$2 AND ditangani_pada IS NULL',
      [ctx.lembagaId,id,ctx.now(),ctx.penggunaId,input.catatan||null]);
    if(!r.rowCount){
      if(!(await tx.query('SELECT 1 FROM tinjau_online WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id])).rowCount)throw notFound();
      return {ok:true};
    }
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tinjau_online.selesai',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id})]);
    return {ok:true};
  });
}

/** No key can answer for this payment: gone, refused by Midtrans, or not readable with our vault. */
const TANPA_KUNCI=new Set(['GATEWAY_KUNCI_TIDAK_ADA','MIDTRANS_KUNCI_DITOLAK','RAHASIA_TIDAK_TERBACA','BRANKAS_MATI']);

/** "Record it now", after the owner made room (e.g. cancelled a payment typed in by mistake). Midtrans has to confirm first, now, that the money is there. */
export async function catatTinjau(ctx:Ctx,id:string,opsi:OpsiGateway) {
  wajibPengelola(ctx);
  const x=(await ctx.db.query<{online:string;alasan:AlasanTinjau;buka:boolean}>('SELECT pembayaran_online_id AS online,alasan,ditangani_pada IS NULL AS buka FROM tinjau_online WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id])).rows[0];
  if(!x)throw notFound();
  if(!x.buka)throw new AppError(409,'TINJAU_SUDAH_DITANGANI');
  if(!BISA_DICATAT.includes(x.alasan))throw new AppError(409,'TINJAU_TIDAK_BISA_DICATAT');
  let remote:StatusRemote|null;
  try{({remote}=await tanyaDanTerapkan(ctx.db,opsi,x.online,ctx.now()));}
  catch(error){
    // Trying again later cannot help here: the person has to look in the dashboard and record it by hand.
    if((error instanceof MidtransError||error instanceof AppError)&&TANPA_KUNCI.has(error.code))throw new AppError(409,'TINJAU_TANPA_KUNCI');
    if(error instanceof MidtransError)throw new AppError(503,'GATEWAY_TIDAK_TERHUBUNG');
    throw error;
  }
  return withTransaction(ctx.db,async tx=>{
    const p=(await tx.query<BarisOnline>('SELECT * FROM pembayaran_online WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,x.online])).rows[0]!;
    // Again under the lock: somebody may have closed it while we asked Midtrans.
    if(!(await tx.query('SELECT 1 FROM tinjau_online WHERE id=$1 AND ditangani_pada IS NULL FOR UPDATE',[id])).rowCount)throw new AppError(409,'TINJAU_SUDAH_DITANGANI');
    if(p.status!=='perlu_tinjau'||(await tx.query(`SELECT 1 FROM tinjau_online WHERE pembayaran_online_id=$1 AND alasan='DANA_KEMBALI_SEBAGIAN'`,[p.id])).rowCount)throw new AppError(409,'TINJAU_TIDAK_BISA_DICATAT');
    if(!remote||!BERHASIL(remote)||!cocokJumlah(remote,p))throw new AppError(409,'TINJAU_TIDAK_DIKONFIRMASI');
    const gagal=await catatkan(tx,p,ctx.now());
    if(gagal)throw new AppError(409,'TINJAU_MASIH_TIDAK_MUAT',{alasan:gagal});
    await tx.query('UPDATE tinjau_online SET ditangani_pada=$2,ditangani_oleh=$3 WHERE pembayaran_online_id=$1 AND ditangani_pada IS NULL',[p.id,ctx.now(),ctx.penggunaId]);
    return {ok:true};
  });
}

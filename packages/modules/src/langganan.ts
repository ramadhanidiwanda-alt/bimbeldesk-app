import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable,type Tx } from '../../database/src/client.js';
import { kodeMetode,MidtransError,urlSnapJs,type MidtransGateway,type StatusRemote } from '../../midtrans/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { tambahKredit } from './kredit.js';
import { BATAS_PAKET,MASA_TENGGANG_HARI,paketEfektifPemilik,penyimpananTerpakai } from './hak.js';
import { antreEmail,tataLetak } from './email.js';
import type { Bahasa } from './bahasa.js';
import { tanggalLokal,tanggalPanjang,type ZonaWaktu } from '../../shared/src/time.js';
import { FITUR_PRO,FITUR_SEGERA,ID_PRODUK,KATALOG,KURSI_SEUMUR_HIDUP,LEMBAGA_GRATIS,produk as cariProduk,type IdProduk } from './katalog.js';

/*
 * Paying BimbelDesk: plans, orders and Midtrans (decision 0006).
 * Everything reachable from a route is behind BILLING_ENABLED (ApiOptions.berbayar); the webhook
 * is not, so a payment made while billing was on is never lost.
 *
 * Who owns an entitlement. The OWNER ACCOUNT (pengguna), not an institution: the
 * lifetime seat belongs to one owner account and is not transferable, and what Pro buys first is more
 * branches, which are separate institutions owned by that one account (decision 0004). Tying Pro
 * to one institution would make the owner pay again per branch for the very thing Pro is for.
 * An institution's plan is its owner's plan (paketLembaga). These queries are keyed by
 * ctx.penggunaId, the signed-in account itself; no id comes from user input. Orders are read by
 * both their account and ctx.lembagaId, like every other business row.
 *
 * Order states (pesanan.status):
 *
 *   menunggu ──settlement / capture+accept──▶ dibayar ──refund, chargeback, reversal──▶ perlu_tinjau
 *     │  ├──deny / failure──▶ gagal ────────┐    ▲
 *     │  ├──cancel──────────▶ dibatalkan ───┤    │ a payment that settles later is still fulfilled
 *     │  └──expire──────────▶ kedaluwarsa ──┴────┘ (Snap lets a buyer retry on the same order)
 *     └──paid but not deliverable (seat cap reached, account already lifetime, delivery failed:
 *        PEMENUHAN_GAGAL), amounts disagree, or money refunded before delivery──▶ perlu_tinjau
 *
 * perlu_tinjau is for a person: the operator refunds in the Midtrans dashboard or settles it by
 * hand. Nothing moves an order out of it automatically.
 *
 * gagal and dibatalkan orders are still reconciled until their Snap page closes, by the return page
 * and by the worker's sweep (sapuPesanan), which also catches payments whose notification never came.
 *
 * Without Midtrans (no keys configured) an order is MANUAL (pesanan.metode='manual', migration 0021):
 * the buyer is sent to WhatsApp or email with a short reference code (pesanan.referensi, "BD-7K3QX9"),
 * transfers the money, and the operator confirms it with `scripts/paket.ts tandai-dibayar <ref>`
 * (tandaiDibayar below), which delivers through the same penuhi/serahkan as a Midtrans payment. A
 * manual order stays menunggu until then; nothing expires or reconciles it automatically, and the
 * Midtrans webhook, the return page and the worker's sweep never touch it. The operator may cancel it.
 *
 * A notification is only a nudge: after its signature is checked it is logged, and the order is
 * reconciled with Midtrans' status API (rekonsiliasi), whose answer is what counts. Fulfilment
 * runs once per order, in the same transaction that marks it paid, with the order row locked; a
 * repeated or concurrent notification finds it paid and does nothing. The grant tables back that
 * up with unique keys (hak_paket.pesanan_id, mutasi_kredit.referensi).
 */

export type Paket={jenis:'gratis'}|{jenis:'pro';sampai:string}|{jenis:'seumur_hidup'};
export type StatusPesanan='menunggu'|'dibayar'|'kedaluwarsa'|'dibatalkan'|'gagal'|'perlu_tinjau';
export type MetodePesanan='midtrans'|'manual';
/** How the web takes payment: Midtrans Snap when its keys are set, else a message to the team. */
export type ModePembayaran='midtrans'|'whatsapp'|'email';

/** How long a Snap page takes payment (virtual accounts and convenience stores need hours). */
export const MASA_BAYAR_JAM=24;
/**
 * A manual order is offered again (same reference) for this long, so tapping "buy" twice does not
 * make two. It still waits for the operator after that; this only decides when a new one is made.
 */
export const MASA_PESANAN_MANUAL_HARI=7;
/** Polling the return page asks Midtrans at most this often per order. */
const JEDA_CEK_MS=10_000;
const KUNCI_KURSI='hak_paket:seumur_hidup';

/** Midtrans' order_id for an order. The prefix tells our orders apart in a shared Midtrans account. */
export const kodeMidtrans=(id:string)=>`bd-${id}`;
const uuidPola=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const idDariKode=(kode:string)=>{const id=kode.startsWith('bd-')?kode.slice(3):'';return uuidPola.test(id)?id.toLowerCase():null;};

/** Letters and digits that cannot be misread for each other (no 0/O, 1/I/L, 5/S, 2/Z, 8/B, U/V). */
const HURUF_REFERENSI='34679ACDEFGHJKMNPQRTWXY';
export const POLA_REFERENSI=/^BD-[0-9A-Z]{6}$/;
/** A manual order's reference: "BD-" and six unambiguous characters, typed by the buyer in a transfer note. */
export const buatReferensi=()=>`BD-${Array.from({length:6},()=>HURUF_REFERENSI[randomInt(HURUF_REFERENSI.length)]).join('')}`;
/** Accepts "bd-7k3qx9", " BD 7K3QX9 " and the like, as an operator might paste it. */
export const rapikanReferensi=(s:string)=>{const t=s.trim().toUpperCase().replace(/^BD[-\s]?/,'BD-');return POLA_REFERENSI.test(t)?t:null;};

// ---------- Plans ----------

/**
 * The account's purchases now, derived from hak_paket: what the shop needs to know (a lifetime
 * holder is not sold Pro or a second seat), so the lifetime seat comes first here. Pro counts
 * until its last end plus the grace period (MASA_TENGGANG_HARI, hak.ts). For what the account
 * may DO, use paketEfektifPemilik in hak.ts, where a running Pro outranks the lifetime seat.
 */
export async function paketPengguna(db:Queryable,penggunaId:string,now:Date):Promise<Paket> {
  const r=await db.query<{seumur:boolean;sampai:Date|null}>(`SELECT bool_or(jenis='seumur_hidup') AS seumur,max(sampai) FILTER (WHERE jenis='pro') AS sampai
    FROM hak_paket WHERE pengguna_id=$1`,[penggunaId]);
  const b=r.rows[0];
  if(b?.seumur)return {jenis:'seumur_hidup'};
  if(b?.sampai&&now.getTime()<b.sampai.getTime()+MASA_TENGGANG_HARI*86_400_000)return {jenis:'pro',sampai:b.sampai.toISOString()};
  return {jenis:'gratis'};
}

/** An institution's plan is its owner's. For future Pro features shown per institution (own logo). */
export async function paketLembaga(ctx:Ctx):Promise<Paket> {
  const r=await ctx.db.query<{pengguna_id:string}>(`SELECT pengguna_id FROM keanggotaan WHERE lembaga_id=$1 AND peran='owner'`,[ctx.lembagaId]);
  return r.rows[0]?paketPengguna(ctx.db,r.rows[0].pengguna_id,ctx.now()):{jenis:'gratis'};
}

export const berbayar=(p:Paket)=>p.jenis!=='gratis';

/** Lifetime seats already granted. */
export async function kursiTerjual(db:Queryable):Promise<number> {
  const r=await db.query<{n:number}>(`SELECT count(*)::int AS n FROM hak_paket WHERE jenis='seumur_hidup'`);
  return r.rows[0]!.n;
}

/**
 * Called by buatCabang (inside its transaction, with the account row locked) when billing is on:
 * the plan sets how many institutions the account may own (BATAS_PAKET[..].lembaga in hak.ts).
 * Institutions the owner already has are never taken away when Pro ends; only new ones are
 * refused: 403 PERLU_PRO {batas, paket} on the free and lifetime plans, BATAS_CABANG on Pro.
 */
export async function wajibBolehTambahLembaga(tx:Queryable,penggunaId:string,dimiliki:number,now:Date) {
  const p=await paketEfektifPemilik(tx,penggunaId,now);
  if(dimiliki<p.batas.lembaga)return;
  // Pro is the largest plan: nothing to upgrade to.
  throw new AppError(403,p.jenis==='pro'?'BATAS_CABANG':'PERLU_PRO',{batas:p.batas.lembaga,paket:p.jenis});
}

/** Where buyers write when there is no Midtrans: the team's WhatsApp (SALES_WHATSAPP) or support email. */
export interface KontakPenjualan { whatsapp:string|null; email:string; }
/** Used when neither SALES_WHATSAPP nor MAILKETING_SUPPORT_EMAIL is set. */
export const EMAIL_PENJUALAN_BAWAAN='support@bimbeldesk.com';

export interface OpsiLangganan { midtrans:MidtransGateway|null; publicAppUrl:string; kontak?:KontakPenjualan; }

export const modePembayaran=(o:OpsiLangganan):ModePembayaran=>o.midtrans?'midtrans':o.kontak?.whatsapp?'whatsapp':'email';

/**
 * Reads SALES_WHATSAPP and MAILKETING_SUPPORT_EMAIL. The WhatsApp number must be digits in the
 * international form without "+" (62812...): a wrong number would send every buyer nowhere, so a
 * malformed one refuses to start instead.
 */
export function bacaKontakPenjualan(env:NodeJS.ProcessEnv):KontakPenjualan {
  const wa=env.SALES_WHATSAPP?.trim()||null;
  if(wa!==null&&!/^62[1-9]\d{7,12}$/.test(wa))throw new Error('SALES_WHATSAPP must be digits in the 62... form, for example 6281234567890');
  const email=env.MAILKETING_SUPPORT_EMAIL?.trim()||EMAIL_PENJUALAN_BAWAAN;
  if(!z.email().safeParse(email).success)throw new Error('MAILKETING_SUPPORT_EMAIL is not a valid email address');
  return {whatsapp:wa,email};
}

/** GET /api/langganan: the owner's plan, the catalogue, seats left and what the browser needs for Snap. */
export async function infoLangganan(ctx:Ctx,opsi:OpsiLangganan) {
  wajibOwner(ctx);
  const now=ctx.now();
  const [paket,efektif,terjual,dimiliki,terpakai,menunggu]=await Promise.all([paketPengguna(ctx.db,ctx.penggunaId,now),paketEfektifPemilik(ctx.db,ctx.penggunaId,now),kursiTerjual(ctx.db),
    ctx.db.query<{n:number}>(`SELECT count(*)::int AS n FROM keanggotaan WHERE pengguna_id=$1 AND peran='owner'`,[ctx.penggunaId]),
    penyimpananTerpakai(ctx.db,ctx.penggunaId),
    // Manual orders still waiting for a transfer, so the owner can find their reference again.
    ctx.db.query<BarisPesanan>(`SELECT * FROM pesanan WHERE pengguna_id=$1 AND metode='manual' AND status='menunggu' AND dibuat_pada>$2
      ORDER BY dibuat_pada DESC LIMIT 10`,[ctx.penggunaId,new Date(now.getTime()-30*86400_000)])]);
  const mode=modePembayaran(opsi);
  const kontak=opsi.kontak??{whatsapp:null,email:EMAIL_PENJUALAN_BAWAAN};
  return {
    paket,
    // Pro can run on top of the lifetime seat (it adds the premium services), so the page needs both.
    proSampai:efektif.jenis==='pro'?efektif.sampai:null,
    katalog:ID_PRODUK.map(id=>KATALOG[id]),
    kursi:{total:KURSI_SEUMUR_HIDUP,sisa:Math.max(0,KURSI_SEUMUR_HIDUP-terjual)},
    lembaga:{dimiliki:dimiliki.rows[0]!.n,gratis:LEMBAGA_GRATIS},
    // Bytes of uploads over all the owner's institutions; the cap is batasPaket[plan].penyimpanan.
    penyimpananTerpakai:terpakai,
    fiturPro:FITUR_PRO,
    fiturSegera:FITUR_SEGERA,
    // What each plan allows, so the pricing page reads the same numbers the API enforces.
    batasPaket:BATAS_PAKET,
    masaTenggangHari:MASA_TENGGANG_HARI,
    // Without Midtrans a buyer can always order by message.
    bisaBeli:!ctx.demo,
    pembayaran:{mode,whatsapp:mode==='whatsapp'?kontak.whatsapp:null,email:kontak.email},
    menunggu:menunggu.rows.map(tampil),
    midtrans:opsi.midtrans?{clientKey:opsi.midtrans.clientKey,produksi:opsi.midtrans.produksi,snapJs:urlSnapJs(opsi.midtrans.produksi)}:null,
  };
}

// ---------- Orders ----------

interface BarisPesanan {
  id:string;pengguna_id:string;lembaga_id:string|null;produk:IdProduk;jumlah:number;isi:{bulan?:number;kredit?:number};status:StatusPesanan;
  alasan_tinjau:string|null;snap_token:string|null;redirect_url:string|null;midtrans_transaksi_id:string|null;metode_bayar:string|null;
  status_midtrans:string|null;dibuat_pada:Date;kedaluwarsa_pada:Date;dibayar_pada:Date|null;dicek_pada:Date|null;
  metode:MetodePesanan;referensi:string|null;dikonfirmasi_oleh:string|null;catatan_konfirmasi:string|null;
}

const tampil=(p:BarisPesanan)=>({id:p.id,produk:p.produk,jumlah:Number(p.jumlah),bulan:p.isi.bulan??null,kredit:p.isi.kredit??null,status:p.status,alasanTinjau:p.alasan_tinjau,metodeBayar:p.metode_bayar,
  metode:p.metode,referensi:p.referensi,
  dibuatPada:p.dibuat_pada.toISOString(),kedaluwarsaPada:p.kedaluwarsa_pada.toISOString(),dibayarPada:p.dibayar_pada?.toISOString()??null});

export const buatPesananSchema=z.object({produk:z.enum(ID_PRODUK)}).strict();

/** "2026-12-09 10:00:00 +0700": Midtrans' expiry start time, in WIB. */
const waktuWib=(d:Date)=>`${new Date(d.getTime()+7*3600_000).toISOString().slice(0,19).replace('T',' ')} +0700`;

/**
 * POST /api/langganan/pesanan: the owner starts paying for a product. The order and its price are
 * stored first, then the Snap transaction is created (outside any database transaction: it is a
 * network call). An unpaid order for the same product in the same institution that can still be
 * paid is handed back instead of making a second one (a double tap, a back button).
 */
export async function buatPesanan(ctx:Ctx,input:z.infer<typeof buatPesananSchema>,opsi:OpsiLangganan) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_BELI');
  const mt=opsi.midtrans;
  const p=cariProduk(input.produk)!;
  const now=ctx.now();
  const paket=await paketPengguna(ctx.db,ctx.penggunaId,now);
  // The lifetime seat is the paid basics for life; Pro adds the premium services on top,
  // so a lifetime holder may still buy Pro. Only a second lifetime seat is refused.
  if(p.jenis==='seumur_hidup'&&paket.jenis==='seumur_hidup')throw new AppError(409,'SUDAH_SEUMUR_HIDUP');
  if(p.jenis==='seumur_hidup'&&await kursiTerjual(ctx.db)>=KURSI_SEUMUR_HIDUP)throw new AppError(409,'KURSI_HABIS');
  if(!mt)return buatPesananManual(ctx,p,now);

  // One order at a time per account, institution and product, so two taps cannot open two payable
  // orders (two paid Pro orders would both extend).
  const dibuat=await withTransaction(ctx.db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`pesanan:${ctx.penggunaId}:${ctx.lembagaId}:${p.id}`]);
    const lama=(await tx.query<BarisPesanan>(`SELECT * FROM pesanan WHERE lembaga_id=$1 AND pengguna_id=$2 AND produk=$3 AND status='menunggu'
      AND metode='midtrans' AND kedaluwarsa_pada>$4 AND jumlah=$5 ORDER BY dibuat_pada DESC LIMIT 1`,
      [ctx.lembagaId,ctx.penggunaId,p.id,new Date(now.getTime()+30*60_000),p.harga])).rows[0];
    if(lama?.snap_token)return {lama};
    // Another request is talking to Midtrans for this very order right now.
    if(lama&&now.getTime()-lama.dibuat_pada.getTime()<60_000)throw new AppError(409,'PESANAN_SEDANG_DIBUAT');
    const isi=p.jenis==='pro'?{bulan:p.bulan}:{kredit:p.kredit??0};
    const kedaluwarsa=new Date(now.getTime()+MASA_BAYAR_JAM*3600_000);
    const baru=(await tx.query<BarisPesanan>(`INSERT INTO pesanan(pengguna_id,lembaga_id,produk,jumlah,isi,dibuat_pada,kedaluwarsa_pada,diperbarui_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$6) RETURNING *`,[ctx.penggunaId,ctx.lembagaId,p.id,p.harga,JSON.stringify(isi),now,kedaluwarsa])).rows[0]!;
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'pesanan.dibuat',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({pesanan:baru.id,produk:p.id,jumlah:p.harga})]);
    return {baru};
  });
  if(dibuat.lama)return {...tampil(dibuat.lama),token:dibuat.lama.snap_token!,redirectUrl:dibuat.lama.redirect_url!};
  const pesanan=dibuat.baru!;

  const orang=(await ctx.db.query<{nama:string;email:string;lembaga:string}>(`SELECT p.nama,p.email,l.nama AS lembaga FROM pengguna p, lembaga l WHERE p.id=$1 AND l.id=$2`,
    [ctx.penggunaId,ctx.lembagaId])).rows[0]!;
  const app=new URL(opsi.publicAppUrl);
  const permintaan={
    transaction_details:{order_id:kodeMidtrans(pesanan.id),gross_amount:p.harga},
    item_details:[{id:p.id,price:p.harga,quantity:1,name:namaItem(p.id)}],
    customer_details:{first_name:orang.nama.slice(0,50),email:orang.email},
    credit_card:{secure:true},
    callbacks:{finish:new URL(`/checkout/selesai?pesanan=${pesanan.id}`,app).toString()},
    expiry:{start_time:waktuWib(now),unit:'hour',duration:MASA_BAYAR_JAM},
    custom_field1:orang.lembaga.slice(0,255),
  };
  // Midtrans only calls HTTPS endpoints; in local development the dashboard setting (if any) is used.
  const urlNotifikasi=app.protocol==='https:'?new URL('/api/publik/midtrans/notifikasi',app).toString():undefined;
  let snap:{token:string;redirectUrl:string};
  try{snap=await mt.buatTransaksi(permintaan,urlNotifikasi?{urlNotifikasi}:{});}
  catch(error){
    // No token reached the buyer, so nobody can pay this order. If Midtrans did create it after all,
    // a later notification still reconciles it (a paid gagal order is fulfilled).
    await ctx.db.query(`UPDATE pesanan SET status='gagal',diperbarui_pada=$2 WHERE id=$1 AND pengguna_id=$3 AND status='menunggu'`,[pesanan.id,now,ctx.penggunaId]);
    if(error instanceof MidtransError)throw new AppError(503,'PEMBAYARAN_GAGAL_DIMULAI');
    throw error;
  }
  await ctx.db.query(`UPDATE pesanan SET snap_token=$2,redirect_url=$3,diperbarui_pada=$4 WHERE id=$1 AND pengguna_id=$5`,[pesanan.id,snap.token,snap.redirectUrl,now,ctx.penggunaId]);
  return {...tampil(pesanan),token:snap.token,redirectUrl:snap.redirectUrl};
}

/**
 * The order behind a "buy through WhatsApp/email" button. Like a Snap order it freezes the price, but
 * it gets a reference code instead of a Snap token, and the browser builds the message (in the
 * buyer's language) around it. An open manual order for the same product is handed back.
 */
async function buatPesananManual(ctx:Ctx,p:NonNullable<ReturnType<typeof cariProduk>>,now:Date) {
  const pesanan=await withTransaction(ctx.db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`pesanan:${ctx.penggunaId}:${ctx.lembagaId}:${p.id}`]);
    const lama=(await tx.query<BarisPesanan>(`SELECT * FROM pesanan WHERE lembaga_id=$1 AND pengguna_id=$2 AND produk=$3 AND status='menunggu'
      AND metode='manual' AND kedaluwarsa_pada>$4 AND jumlah=$5 ORDER BY dibuat_pada DESC LIMIT 1`,[ctx.lembagaId,ctx.penggunaId,p.id,now,p.harga])).rows[0];
    if(lama)return lama;
    const isi=p.jenis==='pro'?{bulan:p.bulan}:{kredit:p.kredit??0};
    const kedaluwarsa=new Date(now.getTime()+MASA_PESANAN_MANUAL_HARI*86400_000);
    // 23^6 codes: a clash is very unlikely. Two accounts drawing the same code at the same moment get past
    // any check, so the unique index decides: on a clash, roll back to the savepoint and draw again.
    let baru:BarisPesanan|undefined,referensi='';
    for(let i=0;!baru;i++){
      referensi=buatReferensi();
      await tx.query('SAVEPOINT referensi');
      try {
        baru=(await tx.query<BarisPesanan>(`INSERT INTO pesanan(pengguna_id,lembaga_id,produk,jumlah,isi,dibuat_pada,kedaluwarsa_pada,diperbarui_pada,metode,referensi)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$6,'manual',$8) RETURNING *`,[ctx.penggunaId,ctx.lembagaId,p.id,p.harga,JSON.stringify(isi),now,kedaluwarsa,referensi])).rows[0]!;
      } catch(error){
        await tx.query('ROLLBACK TO SAVEPOINT referensi');
        if((error as {code?:string}).code!=='23505'||i>=5)throw error;
      }
    }
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'pesanan.dibuat',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({pesanan:baru.id,produk:p.id,jumlah:p.harga,metode:'manual',referensi})]);
    return baru;
  });
  return {...tampil(pesanan),token:null,redirectUrl:null};
}

/** Item name on Midtrans' page and receipt (max 50 characters). English, like the brand. */
function namaItem(id:IdProduk):string {
  const p=KATALOG[id];
  if(p.jenis==='pro')return p.bulan===1?'BimbelDesk Pro, 1 month':`BimbelDesk Pro, ${p.bulan} months`;
  if(p.jenis==='seumur_hidup')return "BimbelDesk founders' lifetime seat";
  return `BimbelDesk AI credit, ${p.kredit} credits`;
}

/** Orders Midtrans may still take money for: waiting, or failed/cancelled while the Snap page is open. */
const masihBisaDibayar=(p:Pick<BarisPesanan,'status'|'kedaluwarsa_pada'>,now:Date)=>
  p.status==='menunggu'||((p.status==='gagal'||p.status==='dibatalkan')&&p.kedaluwarsa_pada>now);

/**
 * GET /api/langganan/pesanan/:id, polled by the return page. While the order can still be paid,
 * Midtrans' status API is asked (at most every 10 seconds), so the page settles even when a
 * notification is late or cannot reach a development machine.
 *
 * Read by the paying account, not by the institution open in the session: an order belongs to the
 * account like the plan it buys, and the owner may switch branch while paying.
 */
export async function lihatPesanan(ctx:Ctx,id:string,opsi:OpsiLangganan) {
  wajibOwner(ctx);
  const baca=async()=>(await ctx.db.query<BarisPesanan>('SELECT * FROM pesanan WHERE id=$1 AND pengguna_id=$2',[id,ctx.penggunaId])).rows[0];
  let p=await baca();
  if(!p)throw notFound();
  const now=ctx.now();
  if(p.metode==='midtrans'&&masihBisaDibayar(p,now)&&opsi.midtrans&&(!p.dicek_pada||now.getTime()-p.dicek_pada.getTime()>=JEDA_CEK_MS)){
    try{await rekonsiliasi(ctx.db,opsi.midtrans,p.id,now);p=(await baca())!;}
    catch(error){if(!(error instanceof MidtransError))throw error;}
  }
  return {...tampil(p),paket:await paketPengguna(ctx.db,ctx.penggunaId,now)};
}

// ---------- Midtrans ----------

/**
 * POST /api/publik/midtrans/notifikasi. Checks the signature (throws 400/401), logs the
 * notification, then reconciles the order with the status API. Answers normally for an order
 * that is not ours (a test from the Midtrans dashboard), so Midtrans does not retry it forever.
 */
export async function terimaNotifikasi(db:Db,mt:MidtransGateway,body:unknown,now:Date) {
  const n=mt.verifikasi(body);
  const id=idDariKode(n.orderId);
  // A manual order is never Midtrans' business, even if a notification names it.
  const ada=id?(await db.query<{id:string}>(`SELECT id FROM pesanan WHERE id=$1 AND metode='midtrans'`,[id])).rows[0]:undefined;
  await db.query(`INSERT INTO notifikasi_midtrans(order_id,pesanan_id,status_code,status_dilaporkan,isi,diterima_pada) VALUES ($1,$2,$3,$4,$5,$6)`,
    [n.orderId,ada?.id??null,n.statusCode,n.statusDilaporkan,JSON.stringify(body),now]);
  if(!ada)return {diterima:true,pesanan:null};
  const status=await rekonsiliasi(db,mt,ada.id,now);
  return {diterima:true,pesanan:ada.id,status};
}

const BERHASIL=(r:StatusRemote)=>r.status_code==='200'&&(r.transaction_status==='settlement'||(r.transaction_status==='capture'&&r.fraud_status==='accept'));
const DIKEMBALIKAN=new Set(['refund','partial_refund','chargeback','partial_chargeback']);
/** Midtrans' "150000.00" against our whole rupiah. */
const jumlahSama=(gross:string,jumlah:number)=>{const [utuh,sen='0']=gross.split('.');return Number(utuh)===jumlah&&Number(sen)===0;};

/**
 * Asks Midtrans for the order's status and applies the answer. Returns the order's status afterwards.
 * The question is asked while the order row is locked (a short network call, bounded by the client's
 * timeout), so two reconciliations can never apply an older answer after a newer one.
 */
export async function rekonsiliasi(db:Db,mt:MidtransGateway,id:string,now:Date):Promise<StatusPesanan> {
  return withTransaction(db,async tx=>{
    const p=(await tx.query<BarisPesanan>('SELECT * FROM pesanan WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!p)throw notFound();
    if(p.metode!=='midtrans')return p.status;
    const remote=await mt.status(kodeMidtrans(id));
    return terapkanStatus(tx,p,remote,now);
  });
}

/**
 * Worker sweep: reconciles orders that may have been paid without a notification reaching us
 * (every retry failed, or the buyer never came back), and expires the rest. At most `batas` per run,
 * each order at most every five minutes.
 */
export async function sapuPesanan(db:Db,mt:MidtransGateway,now:Date,batas=20):Promise<number> {
  const r=await db.query<{id:string}>(`SELECT id FROM pesanan
    WHERE metode='midtrans' AND (status='menunggu' OR (status IN ('gagal','dibatalkan') AND kedaluwarsa_pada>$1))
      AND dibuat_pada<$1::timestamptz-interval '5 minutes' AND (dicek_pada IS NULL OR dicek_pada<$1::timestamptz-interval '5 minutes')
    ORDER BY dicek_pada NULLS FIRST,dibuat_pada LIMIT $2`,[now,batas]);
  let n=0;
  for(const {id} of r.rows){
    try{await rekonsiliasi(db,mt,id,now);n++;}
    catch(error){if(!(error instanceof MidtransError))console.error('sapuPesanan',id,error);}
  }
  return n;
}

async function ubahStatus(tx:Tx,p:BarisPesanan,status:StatusPesanan,now:Date,lain:{alasan?:string;dibayar?:boolean}={}):Promise<StatusPesanan> {
  await tx.query(`UPDATE pesanan SET status=$2,alasan_tinjau=$3,dibayar_pada=CASE WHEN $4 THEN $5::timestamptz ELSE dibayar_pada END,diperbarui_pada=$5 WHERE id=$1`,
    [p.id,status,status==='perlu_tinjau'?(lain.alasan??p.alasan_tinjau??'PERLU_TINJAU'):null,lain.dibayar===true,now]);
  if(status!==p.status)await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'pesanan.status',$3)`,
    [p.lembaga_id,p.pengguna_id,JSON.stringify({pesanan:p.id,dari:p.status,ke:status,...lain.alasan?{alasan:lain.alasan}:{}})]);
  return status;
}

/** The state machine at the top of this file. Runs with the order row locked. */
export async function terapkanStatus(tx:Tx,p:BarisPesanan,remote:StatusRemote|null,now:Date):Promise<StatusPesanan> {
  if(!remote){
    await tx.query('UPDATE pesanan SET dicek_pada=$2 WHERE id=$1',[p.id,now]);
    // Midtrans never heard of it and the page has long closed: nobody can pay it any more.
    if(p.status==='menunggu'&&now.getTime()>p.kedaluwarsa_pada.getTime()+3600_000)return ubahStatus(tx,p,'kedaluwarsa',now);
    return p.status;
  }
  await tx.query(`UPDATE pesanan SET dicek_pada=$2,status_midtrans=$3,midtrans_transaksi_id=COALESCE($4,midtrans_transaksi_id),metode_bayar=COALESCE($5,metode_bayar) WHERE id=$1`,
    [p.id,now,remote.transaction_status,remote.transaction_id??null,kodeMetode(remote)]);
  if(p.status==='perlu_tinjau')return p.status;
  if(remote.order_id!==kodeMidtrans(p.id)||!jumlahSama(remote.gross_amount,p.jumlah)||(remote.currency!==undefined&&remote.currency.toUpperCase()!=='IDR'))return ubahStatus(tx,p,'perlu_tinjau',now,{alasan:'MIDTRANS_TIDAK_COCOK'});
  const ts=remote.transaction_status;
  if(BERHASIL(remote)){
    if(p.status==='dibayar')return p.status;
    return penuhi(tx,p,now);
  }
  if(p.status==='dibayar'){
    // Money that left again, or a "paid" Midtrans now calls failed: a person decides. The grant stays
    // (facts are append-only); the operator records a correction if it must go.
    if(DIKEMBALIKAN.has(ts))return ubahStatus(tx,p,'perlu_tinjau',now,{alasan:'MIDTRANS_DANA_KEMBALI'});
    if(['deny','failure','cancel','expire'].includes(ts))return ubahStatus(tx,p,'perlu_tinjau',now,{alasan:'MIDTRANS_BAYAR_BERBALIK'});
    return p.status;
  }
  if(DIKEMBALIKAN.has(ts))return ubahStatus(tx,p,'perlu_tinjau',now,{alasan:'MIDTRANS_DANA_KEMBALI'});
  if(ts==='expire')return ubahStatus(tx,p,'kedaluwarsa',now);
  if(ts==='cancel')return ubahStatus(tx,p,'dibatalkan',now);
  // A denied attempt is not the end: Snap lets the buyer try another method on the same order.
  if(ts==='deny'||ts==='failure')return p.status==='menunggu'?ubahStatus(tx,p,'gagal',now):p.status;
  // pending, authorize, capture under fraud review: still waiting.
  return p.status;
}

/**
 * Delivers what was paid for and marks the order paid, in the caller's transaction.
 *
 * The lifetime seat is checked against KURSI_SEUMUR_HIDUP at payment time, under a lock, because
 * several orders can be open at once while one seat is left. A payment past the cap is NOT granted:
 * the cap is a promise to the buyers, and granting quietly would
 * break it. Refusing quietly would keep money for nothing. So the order goes to perlu_tinjau
 * (KURSI_HABIS) and the operator refunds it, or decides to honour it by hand.
 */
async function penuhi(tx:Tx,p:BarisPesanan,now:Date,asal:AsalHak={}):Promise<StatusPesanan> {
  // Paid is paid: if delivering fails for a reason a retry will not fix (the institution became a demo,
  // a constraint), the order is kept for a person instead of rolling back to "waiting" forever.
  await tx.query('SAVEPOINT penuhi');
  try{
    const hasil=await serahkan(tx,p,now,asal);
    await tx.query('RELEASE SAVEPOINT penuhi');
    return hasil;
  }catch(error){
    await tx.query('ROLLBACK TO SAVEPOINT penuhi');
    console.error('penuhi',p.id,error);
    return ubahStatus(tx,p,'perlu_tinjau',now,{alasan:'PEMENUHAN_GAGAL',dibayar:true});
  }
}

async function serahkan(tx:Tx,p:BarisPesanan,now:Date,asal:AsalHak):Promise<StatusPesanan> {
  const produk=KATALOG[p.produk];
  const tinjau=(alasan:string)=>ubahStatus(tx,p,'perlu_tinjau',now,{alasan,dibayar:true});
  const sumber={...asal,pesananId:p.id};
  if(produk.jenis==='pro'){
    await hakPro(tx,p.pengguna_id,p.isi.bulan??produk.bulan??1,sumber,now);
  }else if(produk.jenis==='seumur_hidup'){
    const h=await hakSeumurHidup(tx,p.pengguna_id,sumber,{lembagaId:p.lembaga_id,kredit:p.isi.kredit??0},now);
    if(h!=='ok')return tinjau(h);
  }else{
    if(!p.lembaga_id)return tinjau('LEMBAGA_TIDAK_ADA');
    await tambahKredit(tx,{lembagaId:p.lembaga_id,jumlah:p.isi.kredit??produk.kredit??0,jenis:'beli',referensi:kodeMidtrans(p.id),
      catatan:`credit pack ${p.produk}${p.referensi?` (${p.referensi})`:''}`,dicatatOleh:asal.oleh??null,now});
  }
  return ubahStatus(tx,p,'dibayar',now,{dibayar:true});
}

// ---------- Grants (shared by Midtrans, manual orders and the operator's direct grants) ----------

/** Where a grant came from: the order it fulfils, and for anything done by hand who did it and why. */
export interface AsalHak { pesananId?:string|null; catatan?:string|null; oleh?:string|null; referensi?:string|null; }

/** The lifetime bonus credit is keyed by account, so it is added once whatever path granted the seat. */
export const referensiBonusSeumurHidup=(penggunaId:string)=>`seumur-hidup-bonus-${penggunaId}`;

/**
 * Appends a Pro grant of `bulan` months. It starts where the account's latest Pro ends when that end
 * is in the future or within the grace period (MASA_TENGGANG_HARI, hak.ts), otherwise now: renewing
 * during the grace continues from the old end, so the grace days are not given twice. A lifetime holder
 * can hold Pro too: while it runs, Pro's limits apply (hak.ts). One grant at a time per account (row lock), so two
 * payments extend one after the other. Runs in the caller's transaction.
 */
export async function hakPro(tx:Queryable,penggunaId:string,bulan:number,asal:AsalHak,now:Date):Promise<{mulai:Date;sampai:Date}> {
  await tx.query('SELECT 1 FROM pengguna WHERE id=$1 FOR NO KEY UPDATE',[penggunaId]);
  const r=await tx.query<{mulai:Date;sampai:Date}>(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,pesanan_id,catatan,dicatat_oleh,referensi,pada)
    SELECT $1,'pro',m.mulai,m.mulai+make_interval(months=>$2),$3,$5,$6,$7,$4
      FROM (SELECT CASE WHEN max(sampai)+make_interval(days=>$8)>=$4::timestamptz THEN max(sampai) ELSE $4::timestamptz END AS mulai
              FROM hak_paket WHERE pengguna_id=$1 AND jenis='pro') m
    RETURNING mulai,sampai`,
    [penggunaId,bulan,asal.pesananId??null,now,asal.catatan?.trim()||null,asal.oleh?.trim()||null,asal.referensi?.trim()||null,MASA_TENGGANG_HARI]);
  return r.rows[0]!;
}

/**
 * Appends the lifetime seat and adds its one-off bonus credit to `bonus.lembagaId`. The seat cap
 * (KURSI_SEUMUR_HIDUP) is checked here, under a lock, because several payments can arrive while one
 * seat is left: past it nothing is granted and the caller decides (an order goes to perlu_tinjau).
 */
export async function hakSeumurHidup(tx:Queryable,penggunaId:string,asal:AsalHak,bonus:{lembagaId:string|null;kredit:number},now:Date)
  :Promise<'ok'|'SUDAH_SEUMUR_HIDUP'|'KURSI_HABIS'> {
  await tx.query('SELECT 1 FROM pengguna WHERE id=$1 FOR NO KEY UPDATE',[penggunaId]);
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[KUNCI_KURSI]);
  if((await paketPengguna(tx,penggunaId,now)).jenis==='seumur_hidup')return 'SUDAH_SEUMUR_HIDUP';
  if(await kursiTerjual(tx)>=KURSI_SEUMUR_HIDUP)return 'KURSI_HABIS';
  await tx.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,pesanan_id,catatan,dicatat_oleh,referensi,pada) VALUES ($1,'seumur_hidup',$2,NULL,$3,$4,$5,$6,$2)`,
    [penggunaId,now,asal.pesananId??null,asal.catatan?.trim()||null,asal.oleh?.trim()||null,asal.referensi?.trim()||null]);
  if(bonus.kredit>0&&bonus.lembagaId)await tambahKredit(tx,{lembagaId:bonus.lembagaId,jumlah:bonus.kredit,jenis:'beli',
    referensi:referensiBonusSeumurHidup(penggunaId),catatan:'lifetime seat bonus',dicatatOleh:asal.oleh??null,now});
  return 'ok';
}

// ---------- Manual orders (operator) ----------

export const konfirmasiSchema=z.object({
  catatan:z.string().trim().min(3).max(300),
  oleh:z.string().trim().min(1).max(80),
}).strict();

async function pesananManualTerkunci(tx:Tx,referensi:string) {
  const ref=rapikanReferensi(referensi);
  if(!ref)throw new AppError(400,'REFERENSI_TIDAK_VALID');
  const p=(await tx.query<BarisPesanan>('SELECT * FROM pesanan WHERE referensi=$1 FOR UPDATE',[ref])).rows[0];
  if(!p||p.metode!=='manual')throw notFound();
  return p;
}

/**
 * Operator: the transfer for a manual order arrived. Delivers exactly what the order was for, through
 * the same fulfilment as a Midtrans payment (seat cap, Pro extension, credit once). Idempotent: an
 * order already paid is reported, not granted again. Only a waiting order can be confirmed; one that
 * needs review or was cancelled is refused (409) for a person to look at.
 */
export async function tandaiDibayar(db:Db,referensi:string,input:z.input<typeof konfirmasiSchema>,now:Date) {
  const i=konfirmasiSchema.parse(input);
  return withTransaction(db,async tx=>{
    const p=await pesananManualTerkunci(tx,referensi);
    if(p.status==='dibayar')return {pesanan:tampil(p),sudah:true};
    if(p.status!=='menunggu')throw new AppError(409,'PESANAN_TIDAK_MENUNGGU',{status:p.status});
    await tx.query('UPDATE pesanan SET dikonfirmasi_oleh=$2,catatan_konfirmasi=$3 WHERE id=$1',[p.id,i.oleh,i.catatan]);
    await penuhi(tx,p,now,{catatan:`${i.catatan} (${p.referensi})`.slice(0,300),oleh:i.oleh});
    const baru=(await tx.query<BarisPesanan>('SELECT * FROM pesanan WHERE id=$1',[p.id])).rows[0]!;
    return {pesanan:tampil(baru),sudah:false};
  });
}

/** Operator: a manual order that will not be paid (the buyer changed their mind). Waiting orders only. */
export async function batalkanPesananManual(db:Db,referensi:string,input:z.input<typeof konfirmasiSchema>,now:Date) {
  const i=konfirmasiSchema.parse(input);
  return withTransaction(db,async tx=>{
    const p=await pesananManualTerkunci(tx,referensi);
    if(p.status==='dibatalkan')return {pesanan:tampil(p),sudah:true};
    if(p.status!=='menunggu')throw new AppError(409,'PESANAN_TIDAK_MENUNGGU',{status:p.status});
    await tx.query('UPDATE pesanan SET dikonfirmasi_oleh=$2,catatan_konfirmasi=$3 WHERE id=$1',[p.id,i.oleh,i.catatan]);
    await ubahStatus(tx,p,'dibatalkan',now);
    return {pesanan:tampil((await tx.query<BarisPesanan>('SELECT * FROM pesanan WHERE id=$1',[p.id])).rows[0]!),sudah:false};
  });
}

/** Operator: manual orders, newest first, with who placed them. */
export async function daftarPesananManual(db:Queryable,o:{status?:StatusPesanan;batas?:number}={}) {
  const r=await db.query<BarisPesanan&{email:string;nama_lembaga:string|null}>(`SELECT o.*,u.email,l.nama AS nama_lembaga FROM pesanan o
      JOIN pengguna u ON u.id=o.pengguna_id LEFT JOIN lembaga l ON l.id=o.lembaga_id
    WHERE o.metode='manual' AND ($1::text IS NULL OR o.status=$1) ORDER BY o.dibuat_pada DESC LIMIT $2`,[o.status??null,o.batas??50]);
  return r.rows.map(p=>({...tampil(p),email:p.email,lembaga:p.nama_lembaga,dikonfirmasiOleh:p.dikonfirmasi_oleh,catatanKonfirmasi:p.catatan_konfirmasi}));
}

// ---------- Pro renewal reminders ----------

type TahapPengingat='h7'|'h1'|'h0';

/**
 * Worker, billing on and email configured: tells the owner by email (sender support@, the
 * owner's language) that Pro is about to end, 7 days and 1 day before its end, and on the end
 * itself, mentioning the grace period. Only the stage `now` is in is queued, so a worker that was
 * down does not send a pile of late reminders. The key holds the account and the end date, so
 * each reminder goes once per Pro period, and a renewal (a new end date) starts afresh. A lifetime
 * holder is reminded too, with what they actually lose: they fall back to the lifetime plan, not to free.
 */
export async function ingatkanAkhirPro(db:Queryable,now:Date,o:{publicAppUrl:string;alamatBalas:string}):Promise<number> {
  const tenggang=MASA_TENGGANG_HARI*86_400_000,hari=86_400_000;
  const r=await db.query<{id:string;email:string;nama:string;bahasa:Bahasa;sampai:Date;zona:ZonaWaktu|null;seumur:boolean}>(`SELECT p.id,p.email,p.nama,p.bahasa,h.sampai,
      EXISTS (SELECT 1 FROM hak_paket s WHERE s.pengguna_id=p.id AND s.jenis='seumur_hidup') AS seumur,
      (SELECT l.zona_waktu FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id WHERE k.pengguna_id=p.id AND k.peran='owner' ORDER BY l.dibuat_pada LIMIT 1) AS zona
    FROM (SELECT pengguna_id,max(sampai) AS sampai FROM hak_paket WHERE jenis='pro' GROUP BY pengguna_id) h JOIN pengguna p ON p.id=h.pengguna_id
    WHERE h.sampai-interval '7 days'<=$1 AND h.sampai+make_interval(days=>$2)>$1
      AND EXISTS (SELECT 1 FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id WHERE k.pengguna_id=p.id AND k.peran='owner' AND NOT l.demo)`,
    [now,MASA_TENGGANG_HARI]);
  let n=0;
  for(const a of r.rows){
    const akhir=a.sampai.getTime();
    const tahap:TahapPengingat=now.getTime()>=akhir?'h0':now.getTime()>=akhir-hari?'h1':'h7';
    const batasKirim=new Date(tahap==='h0'?akhir+tenggang:tahap==='h1'?akhir:akhir-hari);
    const zona=a.zona??'Asia/Jakarta';
    const tgl=(d:Date)=>tanggalPanjang(tanggalLokal(d,zona),a.bahasa);
    const surat=suratAkhirPro(tahap,a.bahasa,{nama:a.nama,sampai:tgl(a.sampai),tenggang:tgl(new Date(akhir+tenggang)),
      url:`${o.publicAppUrl.replace(/\/$/,'')}/harga`,alamatBalas:o.alamatBalas,seumur:a.seumur});
    if(await antreEmail(db,{lembagaId:null,penggunaId:a.id,kunci:`pro_berakhir:${a.id}:${a.sampai.toISOString()}:${tahap}`,pemicu:'pro_berakhir',objekId:null,
      pengirim:'support',tujuan:a.email,subjek:surat.subjek,html:surat.html,now,batasKirim}))n++;
  }
  return n;
}

function suratAkhirPro(tahap:TahapPengingat,bahasa:Bahasa,v:{nama:string;sampai:string;tenggang:string;url:string;alamatBalas:string;seumur:boolean}) {
  const en=bahasa==='en';
  const subjek=en
    ?{h7:'Your BimbelDesk Pro ends in 7 days',h1:'Your BimbelDesk Pro ends tomorrow',h0:'Your BimbelDesk Pro has ended'}[tahap]
    :{h7:'Pro BimbelDesk Anda berakhir 7 hari lagi',h1:'Pro BimbelDesk Anda berakhir besok',h0:'Pro BimbelDesk Anda sudah berakhir'}[tahap];
  const pembuka=tahap==='h0'
    ?(en?`Your Pro plan ended on ${v.sampai}. Everything keeps working as Pro for ${MASA_TENGGANG_HARI} more days, until ${v.tenggang}.`
      :`Paket Pro Anda berakhir pada ${v.sampai}. Semua fitur Pro tetap berjalan ${MASA_TENGGANG_HARI} hari lagi, sampai ${v.tenggang}.`)
    :(en?`Your Pro plan ends on ${v.sampai}. After that, Pro keeps working for ${MASA_TENGGANG_HARI} more days, until ${v.tenggang}.`
      :`Paket Pro Anda berakhir pada ${v.sampai}. Setelah itu Pro masih berjalan ${MASA_TENGGANG_HARI} hari lagi, sampai ${v.tenggang}.`);
  const html=tataLetak({bahasa,judul:subjek,alamatBalas:v.alamatBalas,
    paragraf:[en?`Hi ${v.nama},`:`Halo ${v.nama},`,pembuka,
      v.seumur?(en?`Then your account goes back to your founders' lifetime seat. Automatic WhatsApp and unlimited students and team stay, but the Pro extras stop: you may have up to ${BATAS_PAKET.seumur_hidup.lembaga} institutions instead of ${BATAS_PAKET.pro.lembaga}, uploads share ${BATAS_PAKET.seumur_hidup.penyimpanan/1024**3} GB, and you no longer get the free monthly AI allowance or the premium features.`
        :`Setelah itu akun Anda kembali ke kursi pendiri seumur hidup. WhatsApp otomatis serta murid dan tim tanpa batas tetap ada, tetapi tambahan Pro berhenti: maksimal ${BATAS_PAKET.seumur_hidup.lembaga} lembaga (bukan ${BATAS_PAKET.pro.lembaga}), penyimpanan foto dan gambar ${BATAS_PAKET.seumur_hidup.penyimpanan/1024**3} GB, serta tanpa jatah AI gratis bulanan dan fitur premium.`):
      en?'Then your account moves to the free plan. Your data stays and everything for your current students keeps working, but automatic WhatsApp messages stop and adding students, team members, branches or uploads is limited.'
        :'Setelah itu akun Anda pindah ke paket gratis. Data tetap aman dan semua untuk murid yang ada tetap berjalan, tetapi pesan WhatsApp otomatis berhenti dan penambahan murid, tim, cabang, atau unggahan dibatasi.'],
    tombol:{label:en?'Renew Pro':'Perpanjang Pro',url:v.url}});
  return {subjek,html};
}

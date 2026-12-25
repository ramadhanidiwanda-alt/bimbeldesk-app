import { createHash,randomUUID,timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/*
 * Midtrans Snap. Two separate users, never sharing keys, tables or notification URLs:
 * - payments to BimbelDesk itself (Pro, the founders' lifetime seat, AI credit packs; decision
 *   0006 §6): langganan.ts, with our own account from the environment (readMidtransConfig);
 * - an institution's invoices to parents, through the institution's own account (decision 0009):
 *   gateway-lembaga.ts, with keys from the vault.
 *
 * Patterns taken from Satupod's integration:
 * - a notification is trusted only after its signature checks out:
 *   sha512(order_id + status_code + gross_amount + Signature Secret Key), see MidtransConfig;
 * - even then, transaction_status in the notification is only a hint (it is not signed): every
 *   fulfilment asks the status API (GET /v2/:order_id/status) and acts on that answer;
 * - sandbox and production use different hosts, chosen by MIDTRANS_PRODUCTION.
 */

export class MidtransError extends Error {
  constructor(public readonly status:number,public readonly code:string){super(code);this.name='MidtransError';}
}

export interface MidtransConfig {
  serverKey:string;
  clientKey:string;
  /**
   * The Signature Secret Key, when it differs from the server key. Since 28 October 2026 Midtrans signs
   * notifications with this separate key. Its value equals the server key an account had then, until a new
   * server key is made or this one is regenerated (https://docs.midtrans.com/docs/access-keys).
   */
  signatureKey?:string;
  /** false = sandbox (the default). */
  produksi:boolean;
  timeoutMs:number;
}

const kunci=z.string().trim().min(10).max(200).refine(s=>!/[\s\x00]/.test(s));

/**
 * Reads MIDTRANS_SERVER_KEY, MIDTRANS_CLIENT_KEY, MIDTRANS_PRODUCTION and the optional
 * MIDTRANS_SIGNATURE_KEY (see MidtransConfig). Returns null when no key
 * is set (Midtrans off). One key without the other, or a sandbox key (SB-Mid-…) in production mode,
 * refuses to start: both would fail only at the first real payment.
 */
export function readMidtransConfig(env:NodeJS.ProcessEnv=process.env):MidtransConfig|null {
  const serverKey=env.MIDTRANS_SERVER_KEY?.trim(),clientKey=env.MIDTRANS_CLIENT_KEY?.trim(),signatureKey=env.MIDTRANS_SIGNATURE_KEY?.trim()||undefined;
  if(!serverKey&&!clientKey)return null;
  if(!serverKey||!clientKey)throw new MidtransError(503,'MIDTRANS_KEYS_INCOMPLETE');
  if(!kunci.safeParse(serverKey).success||!kunci.safeParse(clientKey).success||(signatureKey&&!kunci.safeParse(signatureKey).success))throw new MidtransError(503,'MIDTRANS_CONFIGURATION_INVALID');
  const produksi=env.MIDTRANS_PRODUCTION?.trim()==='true';
  // "SB-Mid-" is always sandbox. A key without it may be either (Satupod found sandbox accounts
  // issuing bare "Mid-" keys), so only this one direction can be refused.
  if(produksi&&(serverKey.startsWith('SB-')||clientKey.startsWith('SB-')||signatureKey?.startsWith('SB-')))throw new MidtransError(503,'MIDTRANS_KEY_MODE_MISMATCH');
  const timeoutMs=Number(env.MIDTRANS_TIMEOUT_MS??10000);
  return {serverKey,clientKey,...(signatureKey?{signatureKey}:{}),produksi,timeoutMs:Number.isFinite(timeoutMs)&&timeoutMs>=100&&timeoutMs<=15000?timeoutMs:10000};
}

export const hostSnap=(produksi:boolean)=>produksi?'https://app.midtrans.com':'https://app.sandbox.midtrans.com';
export const hostApi=(produksi:boolean)=>produksi?'https://api.midtrans.com':'https://api.sandbox.midtrans.com';
/** The Snap.js script the browser loads (with data-client-key). */
export const urlSnapJs=(produksi:boolean)=>`${hostSnap(produksi)}/snap/snap.js`;

/** Midtrans' gross_amount: "150000.00". */
const nominal=z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);

export const statusRemoteSchema=z.object({
  order_id:z.string().min(1).max(100),
  status_code:z.string().regex(/^\d{3}$/),
  gross_amount:nominal,
  transaction_status:z.string().min(1).max(50).transform(s=>s.toLowerCase()),
  fraud_status:z.string().max(50).optional().transform(s=>s?.toLowerCase()),
  // Midtrans reports IDR; anything else is a mismatch (checked in terapkanStatus). Absent = IDR.
  currency:z.string().max(10).optional().catch(undefined),
  // Everything below is detail for the record. Its shape is Midtrans' and differs per method, so an
  // unexpected value is dropped rather than refusing a valid payment.
  transaction_id:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional().catch(undefined),
  payment_type:z.string().max(100).optional().catch(undefined),
  transaction_time:z.string().max(40).optional().catch(undefined),
  settlement_time:z.string().max(40).optional().catch(undefined),
  va_numbers:z.array(z.object({bank:z.string().max(50).optional()}).loose()).optional().catch(undefined),
  permata_va_number:z.string().max(50).optional().catch(undefined),
  store:z.string().max(50).optional().catch(undefined),
  // Cumulative refunded amount (https://docs.midtrans.com/reference/get-transaction-status).
  refund_amount:nominal.optional().catch(undefined),
}).loose();
export type StatusRemote=z.infer<typeof statusRemoteSchema>;

/** The payment method as a stable short code: va_bca, qris, gopay, indomaret... */
export function kodeMetode(r:Pick<StatusRemote,'payment_type'|'va_numbers'|'permata_va_number'|'store'>):string|null {
  const t=r.payment_type?.toLowerCase();
  if(!t)return null;
  const kode=t==='bank_transfer'?((b:string|null)=>b?`va_${b}`:'va')(r.va_numbers?.[0]?.bank?.toLowerCase()??(r.permata_va_number?'permata':null))
    :t==='echannel'?'va_mandiri':t==='cstore'?(r.store?.toLowerCase()??'cstore'):t;
  return kode.slice(0,40);
}

/** A method code as people know it: "QRIS", "GoPay", "Virtual account BCA". Mirrored in apps/web/src/kanal.ts. */
export function namaKanal(kode:string):string {
  if(kode==='va'||kode.startsWith('va_'))return `Virtual account ${kode.slice(3).toUpperCase()}`.trim();
  const nama:Record<string,string>={qris:'QRIS',gopay:'GoPay',shopeepay:'ShopeePay',dana:'DANA',ovo:'OVO',credit_card:'Card',indomaret:'Indomaret',alfamart:'Alfamart',akulaku:'Akulaku',kredivo:'Kredivo',simulasi:'Demo'};
  return nama[kode]??kode.replaceAll('_',' ');
}

export const notifikasiSchema=z.object({
  order_id:z.string().min(1).max(100),
  status_code:z.string().regex(/^\d{3}$/),
  gross_amount:nominal,
  signature_key:z.string().regex(/^[a-fA-F0-9]{128}$/),
  transaction_id:z.string().max(100).optional(),
  transaction_status:z.string().max(50).optional(),
  fraud_status:z.string().max(50).optional(),
  payment_type:z.string().max(100).optional(),
}).loose();

export interface NotifikasiSah {
  orderId:string;statusCode:string;grossAmount:string;
  /** Not covered by the signature: a hint for the log, never acted on. */
  transaksiId:string|null;statusDilaporkan:string|null;
}

/** sha512(order_id + status_code + gross_amount + Signature Secret Key), compared in constant time. */
export function tandaTangan(orderId:string,statusCode:string,grossAmount:string,kunci:string):string {
  return createHash('sha512').update(orderId+statusCode+grossAmount+kunci).digest('hex');
}

/** The shape only; throws 400. Nothing in it is trusted yet. */
export function bacaNotifikasi(body:unknown) {
  const p=notifikasiSchema.safeParse(body);
  if(!p.success)throw new MidtransError(400,'MIDTRANS_NOTIFIKASI_TIDAK_SAH');
  return p.data;
}

/** Checks a notification body. Throws 400 for a malformed body, 401 for a wrong signature. */
export function verifikasiNotifikasi(body:unknown,kunci:string):NotifikasiSah {
  const n=bacaNotifikasi(body);
  const harap=Buffer.from(tandaTangan(n.order_id,n.status_code,n.gross_amount,kunci),'hex');
  if(!timingSafeEqual(harap,Buffer.from(n.signature_key,'hex')))throw new MidtransError(401,'MIDTRANS_TANDA_TANGAN_SALAH');
  return {orderId:n.order_id,statusCode:n.status_code,grossAmount:n.gross_amount,transaksiId:n.transaction_id??null,statusDilaporkan:n.transaction_status?.toLowerCase()??null};
}

/** What the API needs from Midtrans. Tests inject a fake (packages/midtrans/src/fake.ts); nothing touches the network there. */
export interface MidtransGateway {
  readonly produksi:boolean;
  readonly clientKey:string;
  /** Checks a notification's signature against this account's Signature Secret Key. */
  verifikasi(body:unknown):NotifikasiSah;
  /** POST /snap/v1/transactions. */
  buatTransaksi(permintaan:Record<string,unknown>,opsi?:{urlNotifikasi?:string}):Promise<{token:string;redirectUrl:string}>;
  /** GET /v2/:order_id/status; null when Midtrans has no transaction for it (yet). */
  status(orderId:string):Promise<StatusRemote|null>;
  /** Whether Midtrans accepts the server key in this mode. Throws MidtransError when it cannot be reached. */
  cekKunci():Promise<boolean>;
}

async function bacaJson(res:Response):Promise<unknown> {
  if(!res.body)throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');
  const reader=res.body.getReader();let ukuran=0;const potongan:Uint8Array[]=[];
  try{
    while(true){const {done,value}=await reader.read();if(done)break;ukuran+=value.length;if(ukuran>65536)throw new Error('too large');potongan.push(value);}
    return JSON.parse(Buffer.concat(potongan).toString('utf8')) as unknown;
  }catch{await reader.cancel().catch(()=>{});throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');}
}

export class MidtransClient implements MidtransGateway {
  constructor(private readonly config:MidtransConfig){}
  get produksi(){return this.config.produksi;}
  get clientKey(){return this.config.clientKey;}
  verifikasi(body:unknown){return verifikasiNotifikasi(body,this.config.signatureKey??this.config.serverKey);}

  private async panggil(url:string,method:'GET'|'POST',body?:unknown,headers:Record<string,string>={}){
    try{
      return await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(this.config.timeoutMs),
        headers:{accept:'application/json','content-type':'application/json',authorization:`Basic ${Buffer.from(`${this.config.serverKey}:`).toString('base64')}`,...headers},
        ...(body!==undefined?{body:JSON.stringify(body)}:{})});
    }catch{throw new MidtransError(503,'MIDTRANS_TIDAK_TERHUBUNG');}
  }

  async buatTransaksi(permintaan:Record<string,unknown>,opsi:{urlNotifikasi?:string}={}){
    const r=await this.panggil(`${hostSnap(this.produksi)}/snap/v1/transactions`,'POST',permintaan,
      opsi.urlNotifikasi?{'X-Override-Notification':opsi.urlNotifikasi}:{});
    if(r.status!==200&&r.status!==201){await r.body?.cancel().catch(()=>{});throw new MidtransError(503,r.status===401||r.status===403?'MIDTRANS_KUNCI_DITOLAK':'MIDTRANS_GAGAL_MEMBUAT');}
    const p=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{1,255}$/),redirect_url:z.url()}).safeParse(await bacaJson(r));
    if(!p.success)throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');
    // Only a Midtrans page on the expected host, with the token as its last segment, is handed to
    // the browser (the version segment changes over time, so it is matched by shape).
    const u=new URL(p.data.redirect_url);
    if(u.protocol!=='https:'||u.origin!==hostSnap(this.produksi)||u.username||u.password||u.search||u.hash
      ||!new RegExp(`^/snap/v\\d{1,2}/[a-z-]{1,32}/${p.data.token}$`).test(u.pathname))throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');
    return {token:p.data.token,redirectUrl:u.toString()};
  }

  async status(orderId:string){
    if(!/^[A-Za-z0-9_-]{1,100}$/.test(orderId))throw new MidtransError(400,'MIDTRANS_ID_TIDAK_SAH');
    const r=await this.panggil(`${hostApi(this.produksi)}/v2/${encodeURIComponent(orderId)}/status`,'GET');
    if(r.status===404){await r.body?.cancel().catch(()=>{});return null;}
    if(r.status!==200){await r.body?.cancel().catch(()=>{});throw new MidtransError(503,r.status===401||r.status===403?'MIDTRANS_KUNCI_DITOLAK':'MIDTRANS_STATUS_TIDAK_TERSEDIA');}
    const raw=await bacaJson(r);
    // 401 = wrong key, or the key of the other mode; seen as an HTTP status or inside a 200 body.
    if(raw&&typeof raw==='object'&&'status_code' in raw&&raw.status_code==='401')throw new MidtransError(503,'MIDTRANS_KUNCI_DITOLAK');
    // Midtrans answers HTTP 200 with status_code "404" in the body for an unknown order.
    if(raw&&typeof raw==='object'&&'status_code' in raw&&raw.status_code==='404')return null;
    const p=statusRemoteSchema.safeParse(raw);
    if(!p.success)throw new MidtransError(503,'MIDTRANS_JAWABAN_TIDAK_SAH');
    return p.data;
  }

  // Asks for an order that cannot exist: an accepted key gets 404, a refused one 401
  // (https://docs.midtrans.com/docs/get-status-api-requests). Creates nothing at Midtrans.
  async cekKunci(){
    try{await this.status(`cek-${randomUUID()}`);return true;}
    catch(error){if(error instanceof MidtransError&&error.code==='MIDTRANS_KUNCI_DITOLAK')return false;throw error;}
  }
}

import { z } from 'zod';
import { msisdnPattern } from '../../shared/src/msisdn.js';

/*
 * GoWA client (go-whatsapp-web-multidevice). Adapted from Satupod
 * (packages/integrations/src/gowa) — the three send outcomes pattern is kept:
 *
 *   not_sent  definitely hasn't arrived     -> may retry
 *   rejected  wrong number/content/credentials -> don't retry
 *   unknown   may have arrived              -> DO NOT retry (the guardian would receive it twice)
 *
 * Device management endpoints (QR login, status, logout) are written from the
 * GoWA documentation, NOT from running it. Run `npm run spike:gowa`
 * against a test instance and reconcile before WHATSAPP_ENABLED is switched on —
 * see docs/decisions/0002-whatsapp-lewat-gowa.md.
 */
export class GowaError extends Error {
  constructor(public readonly code:string,public readonly outcome:'not_sent'|'rejected'|'unknown') {super(code);this.name='GowaError';}
}

export interface StatusPerangkat { terhubung:boolean; masuk:boolean; }
export interface QrLogin { qrLink:string; berlakuDetik:number; }

/** Everything the app needs from WhatsApp. The local fake uses the same shape. */
export interface WhatsappGateway {
  kirim(deviceId:string,msisdn:string,teks:string):Promise<{messageId:string}>;
  status(deviceId:string):Promise<StatusPerangkat>;
  loginQr(deviceId:string):Promise<QrLogin>;
  logout(deviceId:string):Promise<void>;
}

const baseUrl=z.url().refine(x=>{
  const u=new URL(x);
  const privat=u.hostname==='127.0.0.1'||u.hostname==='localhost'||!u.hostname.includes('.');
  return !u.username&&!u.password&&(u.protocol==='https:'||(u.protocol==='http:'&&privat));
});
export const gowaConfigSchema=z.object({
  baseUrl,
  username:z.string().min(1).max(128),
  password:z.string().min(16).max(256),
  timeoutMs:z.coerce.number().int().min(1).max(30000).default(10000),
}).strict();
export type GowaConfig=z.infer<typeof gowaConfigSchema>;

export function whatsappEnabled(env:NodeJS.ProcessEnv=process.env):boolean {
  return env.WHATSAPP_ENABLED?.trim().toLowerCase()==='true';
}

/** null when off. Switched on but with a half-finished configuration = throws, not silent. */
export function readGowaConfig(env:NodeJS.ProcessEnv=process.env):GowaConfig|null {
  if(!whatsappEnabled(env))return null;
  const parsed=gowaConfigSchema.safeParse({baseUrl:env.GOWA_BASE_URL,username:env.GOWA_USERNAME,password:env.GOWA_PASSWORD,timeoutMs:env.GOWA_TIMEOUT_MS});
  if(!parsed.success)throw new GowaError('GOWA_CONFIGURATION_INVALID','not_sent');
  return parsed.data;
}

export const deviceIdPattern=/^[A-Za-z0-9_-]{1,64}$/;
const MAX_TEKS=1500;

async function bacaTerbatas(response:Response):Promise<string> {
  if(!response.body)throw new Error('empty');
  const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw new Error('large');chunks.push(value);}
  } catch(error){await reader.cancel().catch(()=>{});throw error;}
  return Buffer.concat(chunks).toString('utf8');
}

export class GowaClient implements WhatsappGateway {
  constructor(private readonly config:GowaConfig,private readonly options:{fetch?:typeof fetch}={}) {}

  private headers(deviceId:string,json=false):Record<string,string> {
    if(!deviceIdPattern.test(deviceId))throw new GowaError('GOWA_DEVICE_INVALID','rejected');
    const auth=Buffer.from(`${this.config.username}:${this.config.password}`).toString('base64');
    return {Authorization:`Basic ${auth}`,'X-Device-Id':deviceId,...(json?{'Content-Type':'application/json'}:{})};
  }

  private async request(path:string,init:RequestInit):Promise<Response> {
    // Keep any path prefix in GOWA_BASE_URL (e.g. https://host/gowa).
    const base=this.config.baseUrl.endsWith('/')?this.config.baseUrl:`${this.config.baseUrl}/`;
    return (this.options.fetch??fetch)(new URL(path.replace(/^\//,''),base),{...init,signal:AbortSignal.timeout(this.config.timeoutMs),redirect:'error'});
  }

  private async json(response:Response,code:string):Promise<unknown> {
    try {return JSON.parse(await bacaTerbatas(response));}
    catch {throw new GowaError(code,'not_sent');}
  }

  async kirim(deviceId:string,msisdn:string,teks:string):Promise<{messageId:string}> {
    if(!msisdnPattern.test(msisdn))throw new GowaError('GOWA_RECIPIENT_INVALID','rejected');
    if(!teks.trim()||teks.length>MAX_TEKS)throw new GowaError('GOWA_MESSAGE_INVALID','rejected');
    const headers=this.headers(deviceId,true);
    let response:Response;
    try {
      response=await this.request('/send/message',{method:'POST',headers,body:JSON.stringify({phone:`${msisdn}@s.whatsapp.net`,message:teks})});
    } catch {throw new GowaError('GOWA_SEND_OUTCOME_UNKNOWN','unknown');}
    if(response.status===429){await response.body?.cancel().catch(()=>{});throw new GowaError('GOWA_RATE_LIMITED','not_sent');}
    // 4xx other than 408/429: the request was rejected before being forwarded; retrying is pointless.
    if(response.status>=400&&response.status<500&&response.status!==408){
      await response.body?.cancel().catch(()=>{});
      throw new GowaError(`GOWA_REJECTED_${response.status}`,'rejected');
    }
    if(response.status!==200){await response.body?.cancel().catch(()=>{});throw new GowaError('GOWA_SEND_OUTCOME_UNKNOWN','unknown');}
    let body:unknown;
    try {body=JSON.parse(await bacaTerbatas(response));}
    catch {throw new GowaError('GOWA_SEND_OUTCOME_UNKNOWN','unknown');}
    const parsed=z.object({code:z.literal('SUCCESS'),results:z.object({message_id:z.string().min(1).max(128)}).loose()}).loose().safeParse(body);
    if(!parsed.success)throw new GowaError('GOWA_SEND_OUTCOME_UNKNOWN','unknown');
    return {messageId:parsed.data.results.message_id};
  }

  // Verified against GoWA v9.8 (9 Dec 2026): GET /app/status with X-Device-Id.
  // A device that hasn't been created gets 404 DEVICE_NOT_FOUND: meaning it has never connected.
  async status(deviceId:string):Promise<StatusPerangkat> {
    let response:Response;
    try {response=await this.request('/app/status',{method:'GET',headers:this.headers(deviceId)});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    if(response.status===404){await response.body?.cancel().catch(()=>{});return {terhubung:false,masuk:false};}
    if(response.status!==200){await response.body?.cancel().catch(()=>{});throw new GowaError(`GOWA_STATUS_${response.status}`,'not_sent');}
    const body=z.object({results:z.object({is_connected:z.boolean().optional(),is_logged_in:z.boolean().optional()}).loose()}).loose()
      .safeParse(await this.json(response,'GOWA_STATUS_UNREADABLE'));
    if(!body.success)throw new GowaError('GOWA_STATUS_UNREADABLE','not_sent');
    return {terhubung:body.data.results.is_connected===true,masuk:body.data.results.is_logged_in===true};
  }

  // Multi-device GoWA (v9+) requires the device slot to be created first via POST /devices.
  // GET /devices/{id} is checked first because POST for an existing id gets 500.
  private async pastikanPerangkat(deviceId:string):Promise<void> {
    const headers=this.headers(deviceId,true);
    let cek:Response;
    try {cek=await this.request(`/devices/${encodeURIComponent(deviceId)}`,{method:'GET',headers});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    const isiCek=await cek.text().catch(()=>'');
    if(cek.status===200)return;
    // v9.8 answers a non-existent id with 500 "device ... not found" (not 404).
    if(cek.status!==404&&!/not found/i.test(isiCek))throw new GowaError(`GOWA_DEVICE_${cek.status}`,'not_sent');
    let buat:Response;
    try {buat=await this.request('/devices',{method:'POST',headers,body:JSON.stringify({device_id:deviceId})});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    const teks=await buat.text().catch(()=>'');
    if(buat.status!==200&&!/already exists/i.test(teks))throw new GowaError(`GOWA_DEVICE_${buat.status}`,'not_sent');
  }

  // Verified against GoWA v9.8: GET /app/login returns {qr_link, qr_duration}.
  async loginQr(deviceId:string):Promise<QrLogin> {
    await this.pastikanPerangkat(deviceId);
    let response:Response;
    try {response=await this.request('/app/login',{method:'GET',headers:this.headers(deviceId)});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    if(response.status!==200){await response.body?.cancel().catch(()=>{});throw new GowaError(`GOWA_LOGIN_${response.status}`,'not_sent');}
    const body=z.object({results:z.object({qr_link:z.string().min(1),qr_duration:z.number().optional()}).loose()}).loose()
      .safeParse(await this.json(response,'GOWA_LOGIN_UNREADABLE'));
    if(!body.success)throw new GowaError('GOWA_LOGIN_UNREADABLE','not_sent');
    return {qrLink:await this.qrSebagaiDataUrl(body.data.results.qr_link,deviceId),berlakuDetik:body.data.results.qr_duration??30};
  }

  // The QR image is fetched on the server then sent as a data URL: the browser doesn't need to (and must not)
  // reach the GoWA host. Credentials are only sent if the link is on the GoWA host itself.
  private async qrSebagaiDataUrl(link:string,deviceId:string):Promise<string> {
    const base=new URL(this.config.baseUrl.endsWith('/')?this.config.baseUrl:`${this.config.baseUrl}/`);
    let url:URL;
    try {url=new URL(link,base);} catch {throw new GowaError('GOWA_LOGIN_UNREADABLE','not_sent');}
    if(url.origin!==base.origin)throw new GowaError('GOWA_QR_HOST_ASING','not_sent');
    let response:Response;
    try {response=await (this.options.fetch??fetch)(url,{method:'GET',headers:this.headers(deviceId),signal:AbortSignal.timeout(this.config.timeoutMs),redirect:'error'});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    const jenis=(response.headers.get('content-type')??'').split(';')[0]!.trim();
    if(response.status!==200||!/^image\/(png|jpeg|svg\+xml|webp)$/.test(jenis)){await response.body?.cancel().catch(()=>{});throw new GowaError(`GOWA_QR_${response.status}`,'not_sent');}
    const isi=Buffer.from(await response.arrayBuffer());
    if(isi.length>512_000)throw new GowaError('GOWA_QR_TERLALU_BESAR','not_sent');
    return `data:${jenis};base64,${isi.toString('base64')}`;
  }

  // GET /app/logout. A device that doesn't exist (404) is treated as already released.
  async logout(deviceId:string):Promise<void> {
    let response:Response;
    try {response=await this.request('/app/logout',{method:'GET',headers:this.headers(deviceId)});}
    catch {throw new GowaError('GOWA_UNREACHABLE','not_sent');}
    await response.body?.cancel().catch(()=>{});
    if(response.status!==200&&response.status!==404)throw new GowaError(`GOWA_LOGOUT_${response.status}`,'not_sent');
  }
}

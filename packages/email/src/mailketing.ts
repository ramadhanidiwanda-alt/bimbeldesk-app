import { z } from 'zod';

/*
 * Mailketing client (transactional email). Adapted from Satupod
 * (packages/integrations/src/mailketing/client.ts): same REST API v2 call and the
 * same three send outcomes as the GoWA client:
 *
 *   not_sent  definitely hasn't left           -> may retry
 *   rejected  Mailketing refused it (4xx)       -> don't retry
 *   unknown   may have left (timeout, 5xx, ...) -> DO NOT retry (the person would get it twice)
 *
 * Three senders on the verified bimbeldesk.com domain, each for its own kind of mail:
 * support@ for accounts and general notices, finance@ for invoices and payments,
 * promo@ for marketing. Mailketing only sends: replies to these addresses are
 * received through Cloudflare Email Routing, not here.
 */
export class MailketingError extends Error {
  constructor(public readonly code:string,public readonly outcome:'not_sent'|'rejected'|'unknown') {super(code);this.name='MailketingError';}
}

export type Pengirim='support'|'finance'|'promo';
export const PENGIRIM:readonly Pengirim[]=['support','finance','promo'];

const satuBaris=(maks:number)=>z.string().trim().min(1).max(maks).refine(x=>!/[\r\n]/.test(x));
export const emailEnvelopeSchema=z.object({
  pengirim:z.enum(['support','finance','promo']),
  recipient:z.email().max(254),
  subject:satuBaris(998),
  html:z.string().min(1).max(300_000),
}).strict();
export type EmailEnvelope=z.infer<typeof emailEnvelopeSchema>;

/** Everything the app needs from an email service. The local fake uses the same shape. */
export interface EmailTransport {
  kirim(envelope:EmailEnvelope):Promise<{messageId:string}>;
}

export const mailketingConfigSchema=z.object({
  apiToken:z.string().min(8).max(512).regex(/^[\x21-\x7e]+$/).refine(x=>x!=='CHANGE_ME'),
  fromName:satuBaris(255),
  alamat:z.object({support:z.email().max(254),finance:z.email().max(254),promo:z.email().max(254)}).strict(),
  timeoutMs:z.coerce.number().int().min(1).max(30000).default(10000),
}).strict();
export type MailketingConfig=z.infer<typeof mailketingConfigSchema>;

/** null when off (no token). A token with a half-finished configuration = throws, not silent. */
export function readMailketingConfig(env:NodeJS.ProcessEnv=process.env):MailketingConfig|null {
  const token=env.MAILKETING_API_TOKEN?.trim();
  if(!token)return null;
  const kosong=(x:string|undefined)=>x?.trim()?x.trim():undefined;
  const parsed=mailketingConfigSchema.safeParse({
    apiToken:token,
    fromName:kosong(env.MAILKETING_FROM_NAME)??'BimbelDesk',
    alamat:{
      support:kosong(env.MAILKETING_SUPPORT_EMAIL)??'support@bimbeldesk.com',
      finance:kosong(env.MAILKETING_FINANCE_EMAIL)??'finance@bimbeldesk.com',
      promo:kosong(env.MAILKETING_PROMO_EMAIL)??'promo@bimbeldesk.com',
    },
    timeoutMs:kosong(env.MAILKETING_TIMEOUT_MS),
  });
  if(!parsed.success)throw new MailketingError('MAILKETING_CONFIGURATION_INVALID','not_sent');
  return parsed.data;
}

export function canonicalMessageId(raw:string):string {
  const result=raw.startsWith('<')&&raw.endsWith('>')?raw.slice(1,-1):raw;
  if(!result||result.length>255||/[\s<>\x00-\x1f]/.test(result))throw new MailketingError('MAILKETING_MESSAGE_ID_INVALID','unknown');
  return result;
}

async function bacaTerbatas(response:Response):Promise<string> {
  if(!response.body)throw new Error('empty');
  const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw new Error('large');chunks.push(value);}
  } catch(error){await reader.cancel().catch(()=>{});throw error;}
  return Buffer.concat(chunks).toString('utf8');
}

const DITOLAK=[400,401,402,403,404,422,429];

export class MailketingClient implements EmailTransport {
  constructor(private readonly config:MailketingConfig,private readonly options:{baseUrl?:string;fetch?:typeof fetch}={}) {
    // The override is for local stub tests only: the API token can never be sent to an arbitrary endpoint.
    if(options.baseUrl){const u=new URL(options.baseUrl);if(!['127.0.0.1','localhost'].includes(u.hostname)||u.protocol!=='http:')throw new Error('TEST_ENDPOINT_INVALID');}
  }

  /** Sender address for a kind of mail. */
  alamat(pengirim:Pengirim):string { return this.config.alamat[pengirim]; }

  async kirim(raw:EmailEnvelope):Promise<{messageId:string}> {
    const v=emailEnvelopeSchema.safeParse(raw);
    if(!v.success)throw new MailketingError('MAILKETING_ENVELOPE_INVALID','not_sent');
    const e=v.data;
    let response:Response;
    try {
      response=await (this.options.fetch??fetch)(`${this.options.baseUrl??'https://api.mailketing.co.id/api/v2'}/send`,{
        method:'POST',headers:{'Content-Type':'application/json','X-Api-Token':this.config.apiToken},
        body:JSON.stringify({from_name:this.config.fromName,from_email:this.config.alamat[e.pengirim],recipient:e.recipient,subject:e.subject,content:e.html}),
        signal:AbortSignal.timeout(this.config.timeoutMs),redirect:'error',
      });
    } catch {throw new MailketingError('MAILKETING_SEND_OUTCOME_UNKNOWN','unknown');}
    // Never repeat a send automatically after a transport error, 5xx, 408, a malformed
    // success, or a missing message ID: the mail may already be on its way.
    if(DITOLAK.includes(response.status)){
      await response.body?.cancel().catch(()=>{});
      throw new MailketingError(`MAILKETING_REJECTED_${response.status}`,'rejected');
    }
    if(response.status!==200){await response.body?.cancel().catch(()=>{});throw new MailketingError('MAILKETING_SEND_OUTCOME_UNKNOWN','unknown');}
    let body:unknown;
    try {body=JSON.parse(await bacaTerbatas(response));}
    catch {throw new MailketingError('MAILKETING_SEND_OUTCOME_UNKNOWN','unknown');}
    const parsed=z.object({success:z.literal(true),data:z.object({message_id:z.string().min(1).max(257)})}).safeParse(body);
    if(!parsed.success)throw new MailketingError('MAILKETING_SEND_OUTCOME_UNKNOWN','unknown');
    return {messageId:canonicalMessageId(parsed.data.data.message_id)};
  }
}

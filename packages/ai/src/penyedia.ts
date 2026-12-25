import { z } from 'zod';

/*
 * Calls to an AI provider with an institution's own key (BYOK, decision 0008).
 *
 * - The hosts below are the only ones ever called. There is no free URL: that would let a customer
 *   point our server at our own network. Redirects are refused for the same reason.
 * - Every call has a time limit and a cap on the size of the answer.
 * - A provider's error text can repeat the key or the prompt. It is read only to pick one of our own
 *   codes (GalatKunci); the text itself, and network errors, never leave this file.
 *
 * Checked against the official documentation on 25 December 2026:
 * - OpenAI      https://developers.openai.com/api/reference (max_tokens is deprecated and refused by some
 *               models: max_completion_tokens; errors: /api/docs/guides/error-codes)
 * - Anthropic   https://platform.claude.com/docs/en/api/overview (native Messages API; API version
 *               2026-10-21 refuses temperature on every model). A key scoped to the whole organization needs an
 *               anthropic-workspace-id header (docs/en/manage-claude/api-keys): the form asks for a key of one workspace.
 * - Gemini      https://aistudio.google.com/docs/openai and /docs/api-errors
 * - OpenRouter  https://openrouter.ai/docs/api/reference/overview, /parameters and /errors-and-debugging
 * - Satupod     https://docs.satupod.com/api/chat-completions/ and /api/error-dan-batas-laju/
 *
 * No temperature is sent to anyone: newer models refuse any value but their default.
 */

/** One request to a model. Resolves to null when it answered without usable text. */
export type PanggilAi=(p:{system:string;user:string;maxTokens:number;json:boolean;/** time limit; each caller has its own default */batasMs?:number})=>Promise<string|null>;

/** The part of `fetch` used here; tests pass a fake. */
export type Transport=(url:string,init:RequestInit)=>Promise<Response>;

/**
 * GEMINI IS OFF. Its terms (https://aistudio.google.com/docs/terms, read 25 December 2026) say the API may
 * not be used in apps directed at, or likely to be accessed by, people under 18, and we send data about
 * children. The question is open; the code stays, tested, so that turning it on is this one line.
 * Before that: settle the terms with the owner, warn in Settings that Google may use text sent with an
 * unpaid key, and name Google again on the privacy page. While off it cannot be chosen, and a key already
 * stored for it is not used (AI_KUNCI_TIDAK_DIDUKUNG).
 */
const GEMINI_AKTIF:boolean=false;

interface Penyedia {
  nama:string; base:string; gaya:'openai'|'anthropic';
  maks:'max_tokens'|'max_completion_tokens';
  /** Documented support for response_format json_object. Without it the prompt alone asks for JSON. */ modeJson:boolean;
  tambahan?:Record<string,unknown>;
  /** Query for GET /models. */ daftar?:string;
  /** Examples only, cheapest first: the owner may type or fetch any model name. */ saran:readonly string[];
  /** Where the owner makes a key. */ halamanKunci:string;
}
export const PENYEDIA={
  // store:false: do not keep the exchange in the owner's OpenAI logs, whatever their project's default is.
  openai:{nama:'OpenAI',base:'https://api.openai.com/v1',gaya:'openai',maks:'max_completion_tokens',modeJson:true,tambahan:{store:false},
    saran:['gpt-6-luna','gpt-6.2-sol'],halamanKunci:'https://platform.openai.com/api-keys'},
  anthropic:{nama:'Anthropic (Claude)',base:'https://api.anthropic.com/v1',gaya:'anthropic',maks:'max_tokens',modeJson:false,daftar:'?limit=1000',
    saran:['claude-haiku-5-5','claude-sonnet-5-6','claude-opus-5-6'],halamanKunci:'https://platform.claude.com/keys/api-keys'},
  gemini:{nama:'Google Gemini',base:'https://generativelanguage.googleapis.com/v1beta/openai',gaya:'openai',maks:'max_tokens',modeJson:false,
    saran:['gemini-3.5-flash-lite','gemini-3.8-flash'],halamanKunci:'https://aistudio.google.com/apikey'},
  openrouter:{nama:'OpenRouter',base:'https://openrouter.ai/api/v1',gaya:'openai',maks:'max_tokens',modeJson:true,
    saran:['openai/gpt-6-luna','anthropic/claude-haiku-5.5'],halamanKunci:'https://openrouter.ai/settings/keys'},
  // Its documentation names no models: the catalogue differs per key, so the owner fetches the list.
  satupod:{nama:'Satupod',base:'https://api.satupod.com/v1',gaya:'openai',maks:'max_tokens',modeJson:true,
    saran:[],halamanKunci:'https://app.satupod.com'},
} as const satisfies Record<string,Penyedia>;
export type KodePenyedia=keyof typeof PENYEDIA;
export const bolehDipakai=(kode:KodePenyedia)=>kode in PENYEDIA&&(kode!=='gemini'||GEMINI_AKTIF);
/** The providers an owner can choose. */
export const KODE_PENYEDIA=(Object.keys(PENYEDIA) as KodePenyedia[]).filter(bolehDipakai) as [KodePenyedia,...KodePenyedia[]];
const aturan=(k:KodePenyedia):Penyedia=>PENYEDIA[k];

/** Printable ASCII without spaces: the key goes into a header. */
export const polaKunci=/^[\x21-\x7e]{16,400}$/;
export const polaModel=/^[~A-Za-z0-9][A-Za-z0-9._:/@+~-]{0,149}$/;

/** What went wrong with the institution's own key, as a code the web app translates. */
export type GalatKunci='AI_KUNCI_DITOLAK'|'AI_KUNCI_KUOTA'|'AI_KUNCI_LAJU'|'AI_KUNCI_MODEL'|'AI_KUNCI_PERMINTAAN'|'AI_KUNCI_PENYEDIA';
/** Carries the code only: no provider text, no `cause`. */
export class PenyediaGagal extends Error {
  constructor(public readonly kode:GalatKunci){super(kode);this.name='PenyediaGagal';}
}

const BATAS_MS=60_000,BATAS_DAFTAR_MS=15_000;
const BATAS_BYTE=1024*1024;
/** OpenRouter's catalogue alone is about 1 MB. */
const BATAS_DAFTAR_BYTE=6*1024*1024;
/**
 * Reasoning models count their thinking against the output limit. Our limits are sized for the visible
 * answer, so the model gets this much on top; tokens that are not used are not billed.
 */
const RUANG_PIKIR=4000;

async function bacaTerbatas(res:Response,maks:number):Promise<string> {
  if(!res.body)return '';
  const pembaca=res.body.getReader(),potongan:Uint8Array[]=[];
  let n=0;
  for(;;){
    const {done,value}=await pembaca.read();
    if(done)break;
    n+=value.byteLength;
    if(n>maks){await pembaca.cancel().catch(()=>{});throw new PenyediaGagal('AI_KUNCI_PENYEDIA');}
    potongan.push(value);
  }
  return Buffer.concat(potongan).toString('utf8');
}

const QUOTA=/^(insufficient_(quota|credits?)|credit_balance_exhausted|\w+_(spend|usage)_limit_exceeded|quota_exceeded|enforced_spend_limit_reached|billing_error|payment_required|key_spend_cap_exceeded|llm_free_quota_exhausted)$/;
const MODEL=/^(model_not_found|model_not_allowed|llm_chat_unsupported)$/;
const KUNCI=/^(invalid_api_key|api_key_invalid|key_expired|authentication(_error)?)$/;

/** The provider's machine-readable codes, never its message. */
function kodeGalat(isi:unknown):{kode:string[];angka:number|null}|null {
  const akar=Array.isArray(isi)?isi[0]:isi; // Gemini may wrap the error in a list
  const e=akar&&typeof akar==='object'?(akar as Record<string,any>).error:null;
  if(!e)return null;
  if(typeof e!=='object')return {kode:[],angka:null};
  const rinci=Array.isArray(e.details)?e.details.map((d:any)=>d?.reason):[e.details?.error_code];
  return {kode:[e.code,e.type,e.status,...rinci].filter((x):x is string=>typeof x==='string').map(x=>x.toLowerCase()),angka:typeof e.code==='number'?e.code:null};
}

function golongkan(status:number,kode:string[]):GalatKunci {
  const ada=(r:RegExp)=>kode.some(k=>r.test(k));
  if(status===402||ada(QUOTA))return 'AI_KUNCI_KUOTA';
  if(status===404||ada(MODEL))return 'AI_KUNCI_MODEL';
  if(status===401||status===403||ada(KUNCI))return 'AI_KUNCI_DITOLAK';
  if(status===429)return 'AI_KUNCI_LAJU';
  if(status===408||status>=500||status<400)return 'AI_KUNCI_PENYEDIA';
  return 'AI_KUNCI_PERMINTAAN';
}

async function minta(kode:KodePenyedia,kunci:string,jalur:string,o:{transport:Transport;isi?:unknown;batasMs:number;batasByte:number}):Promise<unknown> {
  const p=aturan(kode);
  try {
    const res=await o.transport(`${p.base}${jalur}`,{method:o.isi===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(o.batasMs),
      headers:{Authorization:`Bearer ${kunci}`,Accept:'application/json',...o.isi===undefined?{}:{'Content-Type':'application/json'},...p.gaya==='anthropic'?{'anthropic-version':'2026-10-21'}:{}},
      ...o.isi===undefined?{}:{body:JSON.stringify(o.isi)}});
    const teks=await bacaTerbatas(res,o.batasByte);
    let isi:unknown=null;
    try {isi=JSON.parse(teks);} catch {if(res.ok)throw new PenyediaGagal('AI_KUNCI_PENYEDIA');}
    const g=kodeGalat(isi);
    // OpenRouter can put an error in the body of a 200.
    if(!res.ok||g)throw new PenyediaGagal(golongkan(res.ok?g?.angka??500:res.status,g?.kode??[]));
    return isi;
  } catch(e) {throw e instanceof PenyediaGagal?e:new PenyediaGagal('AI_KUNCI_PENYEDIA');}
}

const jawabOpenai=z.object({choices:z.array(z.object({error:z.unknown().optional(),message:z.object({content:z.string().nullish()}).optional()})).min(1)});
const jawabAnthropic=z.object({stop_reason:z.string().nullish(),content:z.array(z.object({type:z.string(),text:z.string().optional()}))});

/** A PanggilAi on the institution's own key. Throws PenyediaGagal, and nothing else, when the provider fails. */
export function panggilPenyedia(kode:KodePenyedia,kunci:string,model:string,transport:Transport=fetch):PanggilAi {
  const p=aturan(kode);
  return async ({system,user,maxTokens,json,batasMs=BATAS_MS})=>{
    const maks={[p.maks]:maxTokens+RUANG_PIKIR};
    const opsi={transport,batasMs,batasByte:BATAS_BYTE};
    if(p.gaya==='anthropic'){
      const r=jawabAnthropic.safeParse(await minta(kode,kunci,'/messages',{...opsi,isi:{model,...maks,system,messages:[{role:'user',content:user}]}}));
      if(!r.success)throw new PenyediaGagal('AI_KUNCI_PENYEDIA');
      if(r.data.stop_reason==='refusal')return null;
      return r.data.content.map(b=>b.type==='text'?b.text??'':'').join('').trim()||null;
    }
    const r=jawabOpenai.safeParse(await minta(kode,kunci,'/chat/completions',{...opsi,isi:{model,...maks,...p.tambahan,...json&&p.modeJson?{response_format:{type:'json_object'}}:{},
      messages:[{role:'system',content:system},{role:'user',content:user}]}}));
    if(!r.success||r.data.choices[0]!.error)throw new PenyediaGagal('AI_KUNCI_PENYEDIA');
    return r.data.choices[0]!.message?.content?.trim()||null;
  };
}

const jawabDaftar=z.object({data:z.array(z.object({id:z.string(),capabilities:z.object({chat:z.boolean().optional()}).nullish().catch(null)}))});
/** Models that cannot write text; the list is only a help for typing, so a miss does no harm. */
const BUKAN_TEKS=/embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcri|sora|veo|imagen/i;

/** Model names this key may use, as the provider lists them. */
export async function daftarModel(kode:KodePenyedia,kunci:string,transport:Transport=fetch):Promise<string[]> {
  const r=jawabDaftar.safeParse(await minta(kode,kunci,`/models${aturan(kode).daftar??''}`,{transport,batasMs:BATAS_DAFTAR_MS,batasByte:BATAS_DAFTAR_BYTE}));
  if(!r.success)throw new PenyediaGagal('AI_KUNCI_PENYEDIA');
  const id=r.data.data.filter(m=>m.capabilities?.chat!==false).map(m=>m.id.replace(/^models\//,'')).filter(m=>polaModel.test(m)&&!BUKAN_TEKS.test(m));
  return [...new Set(id)].sort().slice(0,1000);
}

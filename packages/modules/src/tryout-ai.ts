import { z } from 'zod';
import type { Ctx } from './context.js';
import * as kredit from './kredit.js';
import { kunciDipakai,pakaiAi,type AksesKunci,type PanggilAi } from './ai.js';

/*
 * AI help for teachers writing tryout questions, through the institution's own AI key (ai.ts) or our
 * OpenAI-compatible gateway (Satupod: https://api.satupod.com/v1). Three operations: write new
 * questions, tidy pasted raw questions, write one explanation. Results are only
 * drafts: the teacher reviews them before saving. Only question text and topics
 * leave the server, never student data. Our key is shared by every institution,
 * so each institution has a daily ceiling; with billing on, uses beyond the monthly free
 * allowance are paid with credit (kredit.ts).
 */
export type PenulisSoal=PanggilAi;

export function penulisDariEnv(env:NodeJS.ProcessEnv=process.env):PenulisSoal|null {
  const base=env.LLM_BASE_URL?.trim(),key=env.LLM_API_KEY?.trim(),model=(env.LLM_MODEL_SOAL?.trim()||env.LLM_MODEL?.trim());
  if(!base||!key||!model)return null;
  return async ({system,user,maxTokens,json})=>{
    try {
      const res=await fetch(new URL('chat/completions',base.endsWith('/')?base:`${base}/`),{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(60_000),
        body:JSON.stringify({model,temperature:0.5,max_tokens:maxTokens,...json?{response_format:{type:'json_object'}}:{},
          messages:[{role:'system',content:system},{role:'user',content:user}]})});
      if(!res.ok)return null;
      const body=z.object({choices:z.array(z.object({message:z.object({content:z.string().nullable()})})).min(1)}).safeParse(await res.json());
      return body.success?body.data.choices[0]!.message.content?.trim()||null:null;
    } catch {return null;}
  };
}

export { BATAS_HARIAN,BATAS_DEMO } from './kredit.js';
type Jenis='buat'|'rapikan'|'pembahasan';
const JENIS:Jenis[]=['buat','rapikan','pembahasan'];

/**
 * What the AI buttons need: availability, the daily ceiling and, with billing on, the free
 * uses left this month, the costs and whether each action can be paid for now. Tutors do
 * not see the balance (null), only whether they can go ahead.
 */
export interface StatusAi {
  tersedia:boolean; sisaHariIni:number; batasHarian:number; berbayar:boolean; bisa:Record<Jenis,boolean>;
  /** Billing on only. */ gratis?:{batas:number;terpakai:number;sisa:number}; saldo?:number|null; biaya?:Record<Jenis,number>;
  /** Set when the institution's own key is used: the provider's name. Then there is no allowance, balance or cost. */ kunciSendiri?:string;
}
export async function statusAi(ctx:Ctx,penulis:PenulisSoal|null,berbayar=false):Promise<StatusAi> {
  const now=ctx.now();
  const sendiri=await kunciDipakai(ctx.db,ctx.lembagaId);
  if(sendiri){
    const batasHarian=kredit.BATAS_SENDIRI.soal,sisa=Math.max(0,batasHarian-await kredit.sendiriHariIni(ctx.db,ctx.lembagaId,ctx.zona,now));
    return {tersedia:true,sisaHariIni:sisa,batasHarian,berbayar,bisa:Object.fromEntries(JENIS.map(j=>[j,sisa>0])) as Record<Jenis,boolean>,kunciSendiri:sendiri.penyedia};
  }
  const batas=(await kredit.aturanAi(ctx.db,ctx.lembagaId,ctx.demo,now,berbayar)).harian;
  const sisaHariIni=Math.max(0,batas-await kredit.soalHariIni(ctx.db,ctx.lembagaId,ctx.zona,now));
  const dasar={tersedia:!!penulis,sisaHariIni,batasHarian:batas,berbayar};
  if(!berbayar)return {...dasar,bisa:Object.fromEntries(JENIS.map(j=>[j,sisaHariIni>0])) as Record<Jenis,boolean>};
  const k=await kredit.keadaanKredit(ctx.db,ctx.lembagaId,ctx.zona,ctx.demo,now);
  const bisa=Object.fromEntries(JENIS.map(j=>[j,sisaHariIni>0&&(k.gratis.sisa>0||k.saldo>=kredit.BIAYA[j])])) as Record<Jenis,boolean>;
  return {...dasar,bisa,gratis:k.gratis,saldo:ctx.peran==='tutor'?null:k.saldo,
    biaya:{buat:kredit.BIAYA.buat,rapikan:kredit.BIAYA.rapikan,pembahasan:kredit.BIAYA.pembahasan}};
}

/** One use through the institution's AI: its own key or ours (ai.ts). */
const jalankan=<T>(ctx:Ctx,penulis:PenulisSoal|null,berbayar:boolean,akses:AksesKunci,jenis:Jenis,p:Parameters<PenulisSoal>[0],olah:(teks:string)=>T|null):Promise<T>=>
  // 90 seconds: twenty questions from a reasoning model take a while, and the proxy in front of us gives up at 100.
  pakaiAi(ctx.db,kredit.pemakaiDari(ctx),{kami:penulis,berbayar,akses,jenis},{...p,batasMs:90_000},olah);

// ---------- Parsing ----------
/** The first JSON value in the model's text: code fences and surrounding prose are ignored. */
export function ambilJson(teks:string):unknown {
  const tanpaPagar=teks.replace(/```(?:json)?/gi,'').trim();
  try {return JSON.parse(tanpaPagar);} catch {}
  for(const [buka,tutup] of [['{','}'],['[',']']] as const){
    const a=tanpaPagar.indexOf(buka),b=tanpaPagar.lastIndexOf(tutup);
    if(a>=0&&b>a){try {return JSON.parse(tanpaPagar.slice(a,b+1));} catch {}}
  }
  return null;
}

export interface Draf { teks:string; opsi:string[]; kunci:number|null; pembahasan:string|null; }

/** The key as the model wrote it: a letter A–E, the option text, or a 0-based index. */
function kunciDari(v:unknown,opsi:string[]):number|null {
  if(typeof v==='number'&&Number.isInteger(v))return v>=0&&v<opsi.length?v:null;
  if(typeof v!=='string')return null;
  const s=v.trim().replace(/[.)]$/,'');
  if(/^[A-Ea-e]$/.test(s)){const i=s.toUpperCase().charCodeAt(0)-65;return i<opsi.length?i:null;}
  const i=opsi.findIndex(o=>o.trim().toLowerCase()===s.toLowerCase());
  return i>=0?i:null;
}

const opsiMentah=z.union([z.string(),z.object({teks:z.string()}).transform(o=>o.teks),z.object({text:z.string()}).transform(o=>o.text)]);
const itemMentah=z.object({
  teks:z.string().optional(),soal:z.string().optional(),pertanyaan:z.string().optional(),question:z.string().optional(),
  opsi:z.array(opsiMentah).optional(),pilihan:z.array(opsiMentah).optional(),options:z.array(opsiMentah).optional(),
  kunci:z.unknown().optional(),jawaban:z.unknown().optional(),answer:z.unknown().optional(),
  pembahasan:z.string().nullish(),explanation:z.string().nullish(),
});

/** Strips a leading "A." / "b)" label the model may have left on an option. */
const bersihOpsi=(o:string)=>o.trim().replace(/^[A-Ea-e][.)]\s+/,'').trim();

/** Validated drafts; items outside the contract limits are dropped. `wajibKunci`: drop items without a valid key. */
export function olahDaftarSoal(teks:string,wajibKunci:boolean):Draf[]|null {
  const json=ambilJson(teks);
  const daftar=Array.isArray(json)?json:json&&typeof json==='object'?((json as any).soal??(json as any).questions??null):null;
  if(!Array.isArray(daftar))return null;
  const hasil:Draf[]=[];
  for(const x of daftar){
    const r=itemMentah.safeParse(x);
    if(!r.success)continue;
    const i=r.data;
    const soal=(i.teks??i.soal??i.pertanyaan??i.question??'').trim();
    const opsi=(i.opsi??i.pilihan??i.options??[]).map(bersihOpsi);
    const kunciAsli=i.kunci??i.jawaban??i.answer;
    const kunci=kunciAsli===null||kunciAsli===undefined||kunciAsli===''?null:kunciDari(kunciAsli,opsi);
    const pembahasan=(i.pembahasan??i.explanation??'').trim()||null;
    if(!soal||soal.length>4000)continue;
    if(opsi.length<2||opsi.length>5||opsi.some(o=>!o||o.length>1000))continue;
    if(kunciAsli!==null&&kunciAsli!==undefined&&kunciAsli!==''&&kunci===null)continue; // a key that matches no option is a broken item
    if(wajibKunci&&kunci===null)continue;
    if(pembahasan&&pembahasan.length>4000)continue;
    hasil.push({teks:soal,opsi,kunci,pembahasan});
  }
  return hasil.length?hasil:null;
}

// ---------- Prompts ----------
const bahasaZ=z.enum(['id','en']).default('id');
const FORMAT='Balas HANYA dengan JSON: {"soal":[{"teks":"...","opsi":["...","..."],"kunci":"A","pembahasan":"..."}]}. Opsi tanpa label huruf. Garis miring terbalik LaTeX ditulis ganda di JSON (\\\\frac).';
const FORMAT_EN='Reply ONLY with JSON: {"soal":[{"teks":"...","opsi":["...","..."],"kunci":"A","pembahasan":"..."}]}. Options without letter labels. Escape LaTeX backslashes in JSON (\\\\frac).';

const PERINTAH_BUAT={
  id:`Anda guru berpengalaman yang menyusun soal pilihan ganda untuk tryout siswa sekolah di Indonesia, dalam bahasa Indonesia yang baku dan jelas. Setiap soal punya tepat satu jawaban benar; pengecoh masuk akal dan mencerminkan kesalahan umum siswa, tidak ada opsi "semua benar"/"semua salah". Sesuaikan dengan jenjang dan kurikulum Indonesia. Tulis rumus matematika dan fisika sebagai LaTeX di antara tanda dolar (mis. $\\frac{3}{4}$, $x^{2}+\\sqrt{9}$, $v = \\frac{s}{t}$) dan reaksi kimia dengan $\\ce{...}$ (mis. $\\ce{2H2 + O2 -> 2H2O}$); teks biasa tanpa rumus tidak perlu tanda dolar. Tulis nilai uang sebagai Rp tanpa tanda dolar. Pembahasan singkat (1–3 kalimat) menjelaskan mengapa jawabannya benar. ${FORMAT}`,
  en:`You are an experienced teacher writing multiple-choice questions for a school tryout, in clear English. Each question has exactly one correct answer; distractors are plausible and reflect common student mistakes, with no "all/none of the above". Match the given level. Write maths and physics formulas as LaTeX between dollar signs (e.g. $\\frac{3}{4}$, $x^{2}+\\sqrt{9}$, $v = \\frac{s}{t}$) and chemical equations with $\\ce{...}$ (e.g. $\\ce{2H2 + O2 -> 2H2O}$); plain text needs no dollar signs. Write a literal dollar amount as \\$. The explanation is short (1-3 sentences) and says why the answer is right. ${FORMAT_EN}`,
};
const PERINTAH_RAPIKAN={
  id:`Anda membantu guru memindahkan soal pilihan ganda yang ditempel dari Word, PDF, atau WhatsApp ke dalam format terstruktur. JANGAN mengubah, memperbaiki, atau menambah isi soal dan opsi: salin kata per kata, hanya buang nomor soal dan label huruf opsi. Rumus yang jelas boleh ditulis ulang sebagai LaTeX di antara tanda dolar (mis. x² menjadi $x^{2}$, reaksi kimia dengan $\\ce{...}$) tanpa mengubah maknanya. Jika kunci jawaban tercantum (mis. "Kunci: B" atau daftar kunci di akhir), isi "kunci" dengan hurufnya; jika tidak ada, isi null. Isi "pembahasan" hanya bila tertulis di teks, selain itu null. Abaikan teks yang bukan soal. ${FORMAT}`,
  en:`You help a teacher move multiple-choice questions pasted from Word, PDF or WhatsApp into a structured format. Do NOT change, fix or add to the questions or options: copy them word for word, only remove question numbers and option letter labels. Clear formulas may be rewritten as LaTeX between dollar signs (e.g. x² becomes $x^{2}$, chemistry with $\\ce{...}$) without changing their meaning. If an answer key is given (e.g. "Answer: B" or a key list at the end), put the letter in "kunci"; otherwise null. Fill "pembahasan" only when written in the text, otherwise null. Ignore text that is not a question. ${FORMAT_EN}`,
};
const PERINTAH_PEMBAHASAN={
  id:'Anda guru yang menulis pembahasan soal pilihan ganda untuk siswa, dalam bahasa Indonesia yang jelas dan ramah. Jelaskan langkah atau alasan mengapa kunci jawaban benar, dan bila perlu mengapa pengecoh utama salah. 2–5 kalimat, tanpa salam. Tulis rumus sebagai LaTeX di antara tanda dolar dan reaksi kimia dengan $\\ce{...}$, sama seperti di soal; garis miring terbalik ditulis ganda di JSON. Balas HANYA dengan JSON: {"pembahasan":"..."}',
  en:'You are a teacher writing an explanation of a multiple-choice question for students, in clear, friendly English. Explain the steps or reasoning that make the key correct and, if useful, why the main distractor is wrong. 2-5 sentences, no greeting. Write formulas as LaTeX between dollar signs and chemistry with $\\ce{...}$, as in the question; escape backslashes in JSON. Reply ONLY with JSON: {"pembahasan":"..."}',
};

// ---------- Operations ----------
export const buatInput=z.object({
  mapel:z.string().trim().min(1).max(80),
  jenjang:z.string().trim().max(40).optional(),
  topik:z.string().trim().min(1).max(200),
  jumlah:z.number().int().min(1).max(20),
  kesulitan:z.enum(['mudah','sedang','sulit']),
  jumlahOpsi:z.union([z.literal(4),z.literal(5)]).default(5),
  bahasa:bahasaZ,
  catatan:z.string().trim().max(500).optional(),
}).strict();

export async function buatSoal(ctx:Ctx,penulis:PenulisSoal|null,input:z.infer<typeof buatInput>,berbayar=false,akses:AksesKunci={}) {
  const user=JSON.stringify({mapel:input.mapel,jenjang:input.jenjang??null,topik:input.topik,jumlah_soal:input.jumlah,tingkat_kesulitan:input.kesulitan,
    jumlah_opsi:input.jumlahOpsi,catatan_guru:input.catatan??null});
  const soal=await jalankan(ctx,penulis,berbayar,akses,'buat',{system:PERINTAH_BUAT[input.bahasa],user,maxTokens:Math.min(8000,600+input.jumlah*450),json:true},
    t=>olahDaftarSoal(t,true)?.slice(0,input.jumlah)??null);
  return {soal};
}

export const rapikanInput=z.object({teks:z.string().trim().min(1).max(20000),bahasa:bahasaZ}).strict();

export async function rapikanSoal(ctx:Ctx,penulis:PenulisSoal|null,input:z.infer<typeof rapikanInput>,berbayar=false,akses:AksesKunci={}) {
  const soal=await jalankan(ctx,penulis,berbayar,akses,'rapikan',{system:PERINTAH_RAPIKAN[input.bahasa],user:input.teks,maxTokens:Math.min(12000,1000+Math.ceil(input.teks.length*0.8)),json:true},
    t=>olahDaftarSoal(t,false)?.slice(0,100)??null);
  return {soal};
}

export const pembahasanInput=z.object({
  teks:z.string().trim().min(1).max(4000),
  opsi:z.array(z.string().trim().min(1).max(1000)).min(2).max(5),
  kunci:z.number().int().min(0).max(4),
  bahasa:bahasaZ,
}).strict().refine(s=>s.kunci<s.opsi.length,{message:'KUNCI_TIDAK_SAH',path:['kunci']});

export async function buatPembahasan(ctx:Ctx,penulis:PenulisSoal|null,input:z.infer<typeof pembahasanInput>,berbayar=false,akses:AksesKunci={}) {
  const huruf='ABCDE';
  const user=JSON.stringify({soal:input.teks,opsi:Object.fromEntries(input.opsi.map((o,i)=>[huruf[i],o])),kunci:huruf[input.kunci]});
  const pembahasan=await jalankan(ctx,penulis,berbayar,akses,'pembahasan',{system:PERINTAH_PEMBAHASAN[input.bahasa],user,maxTokens:700,json:true},t=>{
    const j=ambilJson(t);
    const p=j&&typeof j==='object'&&!Array.isArray(j)?(j as any).pembahasan??(j as any).explanation:null;
    const s=(typeof p==='string'?p:j===null?t.replace(/```(?:json)?/gi,''):'').trim();
    return s&&s.length<=4000?s:null;
  });
  return {pembahasan};
}

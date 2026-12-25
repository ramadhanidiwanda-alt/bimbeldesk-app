import { z } from 'zod';
import type { Db } from '../../database/src/client.js';
import { namaPeriode,type ZonaWaktu } from '../../shared/src/time.js';
import { naratorTemplat,type DataLaporan,type Narator } from './laporan.js';
import type { Bahasa } from './bahasa.js';
import { AppError } from './errors.js';
import { pakaiAi,pilihAi,type AiLembaga,type AksesKunci } from './ai.js';

/*
 * Evaluation paragraph through the institution's own AI key (ai.ts), or our OpenAI-compatible LLM
 * gateway (e.g. the Satupod gateway). The data sent is minimized: the student's first name and learning facts,
 * without phone numbers, guardian names, or the institution name. Any failure -> template.
 */
export function naratorDariEnv(env:NodeJS.ProcessEnv=process.env):Narator {
  const base=env.LLM_BASE_URL?.trim(),key=env.LLM_API_KEY?.trim(),model=env.LLM_MODEL?.trim();
  if(!base||!key||!model)return naratorTemplat;
  return async (data,bahasa='id')=>{
    try {
      const teks=await panggil(base,key,model,data,bahasa);
      return teks?{teks,sumber:'ai'}:await naratorTemplat(data,bahasa);
    } catch {return naratorTemplat(data,bahasa);}
  };
}

/**
 * The paragraph on the institution's own key: recorded, no credit. Null = it has no key of its own.
 * Any failure ends in the template; the reason is kept on the key, where the owner sees it.
 */
export async function naratorKunciSendiri(db:Db,l:{lembagaId:string;zona:ZonaWaktu;demo:boolean},jam:()=>Date,akses:AksesKunci):Promise<Narator|null> {
  let ai:AiLembaga;
  try {ai=await pilihAi(db,l.lembagaId,null,akses,jam());}
  catch(e) {if(e instanceof AppError)return naratorTemplat;throw e;}
  if(ai.sumber==='kami')return null;
  const sendiri=ai;
  return async (data,bahasa='id')=>{
    try {
      const teks=await pakaiAi(db,{...l,penggunaId:null,now:jam()},{kami:null,berbayar:false,jenis:'laporan',ai:sendiri},
        {system:PERINTAH[bahasa],user:JSON.stringify(ringkas(data,bahasa)),maxTokens:400,json:false,batasMs:45_000},t=>sah(t.trim(),data,bahasa));
      return {teks,sumber:'ai'};
    } catch(e) {
      if(e instanceof AppError&&e.code==='KUOTA_AI_HABIS')await sendiri.catat(e.code,jam());
      return naratorTemplat(data,bahasa);
    }
  };
}

/** Tutor free-text notes may contain phone numbers/emails: removed before leaving for a third party. */
export function bersihkan(t:string|null):string|null {
  if(!t)return t;
  return t.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,'[email]').replace(/(\+?\d[\d\s.-]{5,}\d)/g,'[nomor]');
}

/** Numbers in the output must exist in the facts; invented numbers = reject, use the template. */
export function angkaSah(teks:string,fakta:unknown):boolean {
  const sumber=JSON.stringify(fakta);
  return (teks.match(/\d+/g)??[]).every(n=>sumber.includes(n));
}

function ringkas(d:DataLaporan,bahasa:Bahasa='id') {
  return {
    nama:d.murid.nama.split(' ')[0],jenjang:d.murid.jenjang,bulan:namaPeriode(d.periode,bahasa),kehadiran:d.kehadiran,
    pertemuan:d.sesi.filter(s=>s.status).map(s=>({tanggal:s.tanggal,status:s.status,materi:s.materi,capaian:s.capaian,nilai:s.nilai,catatan:bersihkan(s.catatan)})),
    perluDilatih:d.perluDilatih,
  };
}

/** System prompt per guardian language: the paragraph is written in the language the parents read. */
export const PERINTAH:Record<Bahasa,string>={
  id:'Anda guru les yang menulis evaluasi bulanan untuk orang tua murid, dalam bahasa Indonesia yang hangat, jujur, dan singkat (3–5 kalimat, satu paragraf). Hanya pakai fakta yang diberikan; jangan mengarang materi, nilai, atau kejadian. Sebut kemajuan, hal yang perlu dilatih, dan satu saran konkret di rumah. Tanpa salam pembuka/penutup, tanpa emoji.',
  en:'You are a tutor writing a monthly evaluation for a student\'s parents, in warm, honest, concise English (3-5 sentences, one paragraph). Use only the facts provided; do not invent topics, scores, or events. Mention progress, what needs more practice, and one concrete suggestion for home. No greeting or sign-off, no emoji.',
};

const sah=(teks:string,d:DataLaporan,bahasa:Bahasa)=>teks&&teks.length<=3000&&angkaSah(teks,ringkas(d,bahasa))?teks:null;

async function panggil(base:string,key:string,model:string,d:DataLaporan,bahasa:Bahasa):Promise<string|null> {
  const res=await fetch(new URL('chat/completions',base.endsWith('/')?base:`${base}/`),{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(30_000),
    body:JSON.stringify({model,temperature:0.4,max_tokens:400,messages:[
      {role:'system',content:PERINTAH[bahasa]},
      {role:'user',content:JSON.stringify(ringkas(d,bahasa))},
    ]})});
  if(!res.ok)return null;
  const body=z.object({choices:z.array(z.object({message:z.object({content:z.string()})})).min(1)}).safeParse(await res.json());
  const teks=body.success?body.data.choices[0]!.message.content.trim():'';
  return sah(teks,d,bahasa);
}

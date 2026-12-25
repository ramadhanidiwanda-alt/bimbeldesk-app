import { z } from 'zod';
import type { Db,Queryable } from '../../database/src/client.js';
import { daftarModel,KODE_PENYEDIA,bolehDipakai,panggilPenyedia,PENYEDIA,PenyediaGagal,polaKunci,polaModel,type GalatKunci,type KodePenyedia,type PanggilAi,type Transport } from '../../ai/src/penyedia.js';
import { AppError } from './errors.js';
import { wajibOwner,wajibPengelola,type Ctx } from './context.js';
import * as kredit from './kredit.js';
import { bukaRahasia,hapusRahasia,infoRahasia,simpanRahasia,wajibBrankas,type Brankas } from './rahasia.js';

/*
 * Which AI an institution uses, and the one way to use it (decision 0008).
 *
 * Every AI feature goes through `pakaiAi`. It picks the institution's own key when it stored one, else
 * our gateway; records the use; takes and refunds credit (ours only); and turns failures into errors the
 * user can act on. A new feature needs nothing else:
 *
 *   const teks = await pakaiAi(ctx.db, pemakaiDari(ctx), { kami: penulis, berbayar, akses, jenis: 'pembahasan' },
 *     { system, user, maxTokens: 700, json: true },
 *     t => olah(t));          // null = unusable answer: 502 AI_GAGAL, and the use costs nothing
 *
 * `kami` is our gateway (null when LLM_* is unset) and `akses` the vault, both from ApiOptions/WorkerDeps.
 * Do not call `kami` directly, and do not check `kami===null` first: an institution with its own key has
 * AI even when we have none. A job nobody watches (the worker) catches the error and uses its template;
 * the owner sees the reason, because a failure of the own key is kept on the key (`galat`, migration 0034).
 *
 * When the own key fails there is no fallback to our key: that would spend credit, or our money, unasked.
 * Callers still minimise what they send: first name and learning facts only (laporan-ai.ts).
 */
export type { PanggilAi } from '../../ai/src/penyedia.js';

/** What is needed to reach own keys. `transport` is for tests. */
export interface AksesKunci { brankas?:Brankas|null; transport?:Transport; }
interface Pengaturan { penyedia:KodePenyedia; model:string; }

export type AiLembaga=
  |{sumber:'sendiri';panggil:PanggilAi;/** null = it worked */catat:(galat:string|null,now:Date)=>Promise<void>}
  |{sumber:'kami';panggil:PanggilAi|null};

/**
 * What kind of trouble a failure is, so that the screens say something true:
 * - `menetap`: the key does not work until somebody does something;
 * - `periksa`: the provider did not accept a request (400). Often the key or the model does not fit (an
 *   Anthropic key for the whole organization, a model that refuses a parameter) and it will not pass by
 *   itself, but one odd text can cause it too, so it is not called "not working";
 * - `sementara`: busy, provider down, our daily ceiling. Passes by itself.
 */
export type SifatGalat='menetap'|'periksa'|'sementara';
const sifat=(galat:string|null):SifatGalat|null=>galat===null?null:MENETAP.has(galat)?'menetap':galat==='AI_KUNCI_PERMINTAAN'?'periksa':'sementara';
const MENETAP:ReadonlySet<string>=new Set(['AI_KUNCI_DITOLAK','AI_KUNCI_KUOTA','AI_KUNCI_MODEL','AI_KUNCI_TIDAK_DIDUKUNG','BRANKAS_MATI','RAHASIA_TIDAK_TERBACA']);

/** A passing failure does not replace one that needs somebody: only a use that works, or a saved key, proves that one solved. */
const catatGalat=(db:Queryable,lembagaId:string,galat:string|null,now:Date,versi:Date|null)=>db.query(`UPDATE rahasia_lembaga SET galat=$2::text,galat_pada=CASE WHEN $2::text IS NULL THEN NULL ELSE $3::timestamptz END
  WHERE lembaga_id=$1 AND jenis='ai' AND ($4::timestamptz IS NULL OR diubah_pada=$4) AND NOT (galat IS NULL AND $2::text IS NULL)
    AND NOT ($2::text IS NOT NULL AND $5 AND COALESCE(galat=ANY($6),false))`,[lembagaId,galat,now,versi,sifat(galat)==='sementara',[...MENETAP,'AI_KUNCI_PERMINTAAN']]);

/**
 * The institution's own key when it has one, else ours. Throws, rather than using ours, when a key is
 * stored but cannot be opened (BRANKAS_MATI, RAHASIA_TIDAK_TERBACA).
 */
export async function pilihAi(db:Queryable,lembagaId:string,kami:PanggilAi|null,akses:AksesKunci,now:Date):Promise<AiLembaga> {
  let r:Awaited<ReturnType<typeof bukaRahasia<string,Pengaturan>>>;
  try {r=await bukaRahasia<string,Pengaturan>(db,akses.brankas,lembagaId,'ai');}
  catch(e) {if(e instanceof AppError)await catatGalat(db,lembagaId,e.code,now,null);throw e;}
  if(!r)return {sumber:'kami',panggil:kami};
  const versi=r.diubahPada;
  if(!bolehDipakai(r.pengaturan.penyedia)){
    await catatGalat(db,lembagaId,'AI_KUNCI_TIDAK_DIDUKUNG',now,versi);
    throw new AppError(422,'AI_KUNCI_TIDAK_DIDUKUNG');
  }
  return {sumber:'sendiri',panggil:panggilPenyedia(r.pengaturan.penyedia,r.nilai,r.pengaturan.model,akses.transport),
    // Only on the key that was used: a late answer must not mark a key saved in the meantime.
    catat:async(galat,pada)=>{await catatGalat(db,lembagaId,galat,pada,versi);}};
}

const galatApp=(kode:GalatKunci)=>new AppError(kode==='AI_KUNCI_PENYEDIA'||kode==='AI_KUNCI_LAJU'?503:422,kode);

export interface PakaiAi { kami:PanggilAi|null; berbayar:boolean; akses?:AksesKunci; jenis:kredit.JenisAi; /** already chosen with pilihAi, for many calls in a row */ ai?:AiLembaga; }

/**
 * One AI use from start to end; see the top of this file. The use is reserved under a per-institution
 * lock before the (slow) model call, so parallel requests can never pass a ceiling or overspend.
 * Throws 503 AI_TIDAK_TERSEDIA, 402 KREDIT_HABIS, 429 KUOTA_AI_HABIS, 502 AI_GAGAL or an AI_KUNCI_* error.
 */
export async function pakaiAi<T>(db:Db,p:kredit.Pemakai,o:PakaiAi,permintaan:Parameters<PanggilAi>[0],olah:(teks:string)=>T|null):Promise<T> {
  const ai=o.ai??await pilihAi(db,p.lembagaId,o.kami,o.akses??{},p.now);
  if(!ai.panggil)throw new AppError(503,'AI_TIDAK_TERSEDIA');
  const r=await kredit.cadangkan(db,p,o.jenis,o.berbayar,ai.sumber==='sendiri');
  if(!r)throw new AppError(402,'KREDIT_HABIS',{biaya:kredit.BIAYA[o.jenis]});
  let hasil:T|null=null,galat:GalatKunci|null=null;
  try {const teks=await ai.panggil(permintaan);hasil=teks?olah(teks):null;}
  catch(e) {hasil=null;if(e instanceof PenyediaGagal)galat=e.kode;}
  await kredit.selesaikan(db,r,hasil!==null,p.now);
  if(ai.sumber==='sendiri')await ai.catat(galat,p.now);
  if(galat)throw galatApp(galat);
  if(hasil===null)throw new AppError(502,'AI_GAGAL');
  return hasil;
}

/** For the screens where AI is used: the own key in use, without opening it. Null = our AI. */
export async function kunciDipakai(db:Queryable,lembagaId:string):Promise<{penyedia:string;galat:string|null;sifat:SifatGalat|null}|null> {
  const r=(await db.query<{pengaturan:Pengaturan;galat:string|null}>(`SELECT pengaturan,galat FROM rahasia_lembaga WHERE lembaga_id=$1 AND jenis='ai'`,[lembagaId])).rows[0];
  return r?{penyedia:PENYEDIA[r.pengaturan.penyedia]?.nama??'',galat:r.galat,sifat:sifat(r.galat)}:null;
}

/** GET /api/ai-status, for managers: who writes the report paragraphs, and what is wrong with the own key. */
export async function statusSumber(ctx:Ctx,kamiAda:boolean,berbayar:boolean) {
  wajibPengelola(ctx);
  const k=await kunciDipakai(ctx.db,ctx.lembagaId);
  return k?{sumber:'sendiri' as const,...k}:{sumber:kamiAda?berbayar&&!ctx.demo?'kredit' as const:'bimbeldesk' as const:null};
}

// ---------- Settings (owner only) ----------
const penyedia=z.enum(KODE_PENYEDIA),kunci=z.string().trim().regex(polaKunci),model=z.string().trim().regex(polaModel);
/** Without `kunci`, the stored key stays; only possible for the provider it belongs to. */
export const kunciAiInput=z.object({penyedia,model,kunci:kunci.optional()}).strict()
  // A key pasted into the model field would be stored, and shown, in clear.
  .refine(i=>!/^(sk-|AIza)/.test(i.model)&&!(i.kunci&&i.model.includes(i.kunci)),{message:'INPUT_TIDAK_VALID',path:['model']});
/** Empty = test the stored key. */
export const ujiAiInput=z.union([z.object({}).strict(),kunciAiInput]);
export const modelAiInput=z.object({penyedia,kunci:kunci.optional()}).strict();

function wajibBoleh(ctx:Ctx,akses:AksesKunci) {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'TIDAK_DI_DEMO');
  wajibBrankas(akses.brankas);
}

export async function infoKunciAi(ctx:Ctx,akses:AksesKunci) {
  wajibOwner(ctx);
  const [i,dipakai,bulanIni]=await Promise.all([infoRahasia<Pengaturan>(ctx.db,ctx.lembagaId,'ai'),kunciDipakai(ctx.db,ctx.lembagaId),
    kredit.sendiriBulanIni(ctx.db,ctx.lembagaId,ctx.zona,ctx.now())]);
  // Vault off: nothing can be added, but a key that is stored can still be removed.
  if(ctx.demo||!akses.brankas&&!i)return {aktif:false as const};
  return {aktif:true as const,bisaDipakai:!!akses.brankas,penyedia:KODE_PENYEDIA.map(kode=>({kode,nama:PENYEDIA[kode].nama,saran:PENYEDIA[kode].saran,halamanKunci:PENYEDIA[kode].halamanKunci})),
    tersimpan:i?{penyedia:i.pengaturan.penyedia,model:i.pengaturan.model,petunjuk:i.petunjuk,diubahPada:i.diubahPada,galat:dipakai?.galat??null}:null,bulanIni};
}

/** The key to use for this provider: the one just typed, else the stored one if it is that provider's. */
async function kunciUntuk(ctx:Ctx,akses:AksesKunci,kode:KodePenyedia,baru:string|undefined):Promise<string> {
  if(baru)return baru;
  const r=await bukaRahasia<string,Pengaturan>(ctx.db,akses.brankas,ctx.lembagaId,'ai');
  if(!r||r.pengaturan.penyedia!==kode)throw new AppError(400,'AI_KUNCI_WAJIB');
  return r.nilai;
}

export async function simpanKunciAi(ctx:Ctx,akses:AksesKunci,input:z.infer<typeof kunciAiInput>) {
  wajibBoleh(ctx,akses);
  const nilai=await kunciUntuk(ctx,akses,input.penyedia,input.kunci);
  await simpanRahasia(ctx,akses.brankas,'ai',{nilai,petunjuk:nilai,pengaturan:{penyedia:input.penyedia,model:input.model} satisfies Pengaturan});
  await catatGalat(ctx.db,ctx.lembagaId,null,ctx.now(),null);
  return infoKunciAi(ctx,akses);
}

export async function hapusKunciAi(ctx:Ctx) {
  await hapusRahasia(ctx,'ai');
  return {ok:true};
}

const aman=async<T>(f:()=>Promise<T>):Promise<T>=>{try {return await f();} catch(e){throw e instanceof PenyediaGagal?galatApp(e.kode):e;}};

/** One tiny request, no student data. Any answer counts: it proves the key, the balance and the model name. */
export async function ujiKunciAi(ctx:Ctx,akses:AksesKunci,input:z.infer<typeof ujiAiInput>) {
  wajibBoleh(ctx,akses);
  const uji=(panggil:PanggilAi)=>panggil({system:'Reply with the single word OK.',user:'Connection test.',maxTokens:50,json:false,batasMs:30_000});
  if('penyedia' in input){
    const k=await kunciUntuk(ctx,akses,input.penyedia,input.kunci);
    await aman(()=>uji(panggilPenyedia(input.penyedia,k,input.model,akses.transport)));
    return {ok:true};
  }
  const ai=await pilihAi(ctx.db,ctx.lembagaId,null,akses,ctx.now());
  if(ai.sumber!=='sendiri')throw new AppError(400,'AI_KUNCI_WAJIB');
  try {await uji(ai.panggil);await ai.catat(null,ctx.now());}
  catch(e) {if(e instanceof PenyediaGagal){await ai.catat(e.kode,ctx.now());throw galatApp(e.kode);}throw e;}
  return {ok:true};
}

export async function modelKunciAi(ctx:Ctx,akses:AksesKunci,input:z.infer<typeof modelAiInput>) {
  wajibBoleh(ctx,akses);
  const k=await kunciUntuk(ctx,akses,input.penyedia,input.kunci);
  return {model:await aman(()=>daftarModel(input.penyedia,k,akses.transport))};
}

import { z,ZodError,type ZodType } from 'zod';
import type { Ctx } from '../../../../packages/modules/src/context.js';
import { AppError } from '../../../../packages/modules/src/errors.js';
import type { Cakupan,KunciMasuk } from '../../../../packages/modules/src/kunci-api.js';

/*
 * The frame of the public API (decision 0008). Every route is one `rute({...})`: the same zod schemas check the
 * request, shape the response and become the OpenAPI document, so the three cannot drift apart.
 *
 * TO ADD A RESOURCE (nilai.ts, the grades, is an example):
 *   1. kunci-api.ts: add the area to AREA_API, e.g. `grades:['read','write']`. The scopes and the key form follow.
 *   2. A file here (nilai.ts) with its own response schema (`skema('Grade',{...})`), a mapping function that names
 *      each field one by one, and `export const ruteNilai=[rute({...}),...]` calling the existing module functions.
 *      Never spread a module's row into the answer: the mapping is what keeps new internal fields inside.
 *   3. Add the array to RUTE in index.ts, and codes a caller can act on to KODE in galat.ts.
 *   4. apps/web/src/i18n/{en,id}/api-publik.ts: the label of the new area.
 *   5. tests/api-publik.test.ts: an id and a valid body in CONTOH. The isolation, scope, plan, OpenAPI and
 *      response-schema tests walk over RUTE, so they cover the new routes by themselves and fail until this is done.
 * A write needs the read scope of its area as well, because it answers with the row (index.ts does this).
 * Rules: at most one id in the path and it is called {id}; every list goes through `daftar()` and is capped; ids in
 * bodies are checked against the institution by the module function; words, not internal codes (kosakata-api.ts).
 */
export interface Masukan<Q,B> { ctx:Ctx; id:string; query:Q; body:B; kunci:KunciMasuk; berbayar:boolean; }
export interface Rute {
  metode:'GET'|'POST'|'PATCH';
  /** Below /api/v1, in OpenAPI form: /students/{id}. */
  jalur:string;
  /** Null = any working key. */
  cakupan:Cakupan|null;
  /** operationId. */
  nama:string;
  kelompok:string;
  ringkas:string;
  keterangan?:string;
  query?:ZodType; body?:ZodType; respons:ZodType;
  status:200|201;
  /** The codes (galat.ts) a caller may meet here besides the general ones. */
  galat:string[];
  jalankan:(m:Masukan<any,any>)=>Promise<unknown>;
}
export function rute<R extends ZodType,Q extends ZodType=ZodType<Record<string,never>>,B extends ZodType=ZodType<undefined>>(
  r:Omit<Rute,'query'|'body'|'respons'|'jalankan'|'status'|'galat'>&{query?:Q;body?:B;respons:R;status?:200|201;galat?:string[];jalankan:(m:Masukan<z.output<Q>,z.output<B>>)=>Promise<z.input<R>>}):Rute {
  return {status:r.metode==='POST'?201:200,galat:[],...r} as Rute;
}

/** A named response object: a schema of its own in the OpenAPI document. */
export const skema=<S extends z.ZodRawShape>(id:string,bentuk:S,description?:string)=>z.object(bentuk).meta({id,...(description?{description}:{})});

// ---------- Words shared by all schemas ----------
export const Id=z.uuid();
export const Tanggal=z.iso.date();
export const Waktu=z.iso.datetime();
/** Whole rupiah. */
export const Rupiah=z.number().int();
export const Periode=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe('A month, YYYY-MM');
export const Orang=z.object({id:Id,name:z.string()});
export const Jam=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe('Local time in the institution\'s time zone, HH:MM');
export const iso=(d:Date|string)=>(d instanceof Date?d:new Date(d)).toISOString();
export const isoAtauNull=(d:Date|string|null|undefined)=>d?iso(d):null;

export const Benar=z.enum(['true','false']).transform(v=>v==='true');
export const Sejak=z.iso.datetime({offset:true}).transform(v=>new Date(v));
const Kursor=z.string().max(60).describe('next_cursor of the previous page');
/** The query of a list: its own filters plus limit and cursor. */
export const queryDaftar=<S extends z.ZodRawShape>(bentuk:S)=>z.object({...bentuk,limit:z.coerce.number().int().min(1).max(100).default(50).describe('Rows per page'),cursor:Kursor.optional()}).strict();
export const daftar=<R extends ZodType>(isi:R)=>z.object({data:z.array(isi),next_cursor:z.string().nullable().describe('Send as `cursor` for the next page; null on the last page')});

const keKursor=(id:string)=>Buffer.from(id).toString('base64url');
const kursorSalah=()=>new AppError(400,'KURSOR_TIDAK_VALID');
export function dariKursor(c:string|undefined):string|undefined {
  if(c===undefined)return undefined;
  const id=Buffer.from(c,'base64url').toString('utf8');
  if(!z.uuid().safeParse(id).success)throw kursorSalah();
  return id;
}
/** For the lists of daftar-api.ts, which page in the database. */
export const halamanKe=<T extends {id:string},R>(h:{baris:T[];lanjut:boolean},peta:(b:T)=>R)=>({data:h.baris.map(peta),next_cursor:h.lanjut?keKursor(h.baris.at(-1)!.id):null});
export const batasHalaman=(q:{limit:number;cursor?:string})=>({batas:q.limit,setelah:dariKursor(q.cursor)});
/**
 * For lists that are small by nature (programmes, classes, one month's reports): one page out of the whole.
 * Give it every row and the filter apart: the cursor is looked up among all rows, because the row it names may
 * have stopped matching since (a customer approves a page of drafts and asks for the next).
 */
export function potong<T,R>(baris:T[],q:{limit:number;cursor?:string},idDari:(b:T)=>string,peta:(b:T)=>R,cocok:(b:T)=>boolean=()=>true) {
  const setelah=dariKursor(q.cursor);
  const mulai=setelah===undefined?0:baris.findIndex(b=>idDari(b)===setelah)+1;
  if(setelah!==undefined&&mulai===0)throw kursorSalah();
  const sisa=baris.slice(mulai).filter(cocok),isi=sisa.slice(0,q.limit);
  return {data:isi.map(peta),next_cursor:sisa.length>q.limit?keKursor(idDari(isi.at(-1)!)):null};
}
/** An order no edit can change. For lists the app sorts by something the API can edit (active, name, weekday): a row that moved while a client pages would make it skip others. */
export const urutTetap=<T>(b:T[],idDari:(b:T)=>string=b=>(b as {id:string}).id)=>[...b].sort((x,y)=>idDari(x)<idDari(y)?-1:idDari(x)>idDari(y)?1:0);

/**
 * English body -> the module's own input, checked again by the module's schema (its limits are the real ones).
 * `peta` says which internal field each public field becomes; a problem is reported under the public name.
 */
export function keMasukan<S extends ZodType>(internal:S,body:Record<string,unknown>,peta:Record<string,string>,tetap:Record<string,unknown>={}):z.output<S> {
  const isi:Record<string,unknown>={...tetap};
  for(const [luar,dalam] of Object.entries(peta))if(body[luar]!==undefined)isi[dalam]=body[luar];
  const h=internal.safeParse(isi);
  if(h.success)return h.data;
  const balik=new Map(Object.entries(peta).map(([l,d])=>[d,l]));
  throw new ZodError(h.error.issues.map(i=>({...i,path:i.path.map((p,n)=>n===0?balik.get(String(p))??p:p)})));
}

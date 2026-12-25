import { z,type ZodType } from 'zod';
import { CAKUPAN } from '../../../../packages/modules/src/kunci-api.js';
import { Galat } from './galat.js';
import type { Rute } from './kerangka.js';

/** The OpenAPI 3.1 document, made from the schemas that check the requests and shape the answers. */
type J=Record<string,any>;

export function dokumenOpenApi(rute:Rute[],server:string):J {
  const schemas:J={};
  const keJson=(s:ZodType,io:'input'|'output'):J=>{
    const {$schema:_s,$defs,...isi}=z.toJSONSchema(s,{io,override:c=>{
      if(c.jsonSchema.format)delete c.jsonSchema.pattern;
      // Answers may gain fields (see info.description), so a generated client must not refuse one it does not know.
      if(io==='output'&&c.jsonSchema.additionalProperties===false)delete c.jsonSchema.additionalProperties;
    }}) as J;
    const acuan=(x:unknown):unknown=>Array.isArray(x)?x.map(acuan):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).filter(([k])=>k!=='id'||typeof (x as J).id!=='string')
      .map(([k,v])=>[k,k==='$ref'&&typeof v==='string'?v.replace('#/$defs/','#/components/schemas/'):acuan(v)])):x;
    for(const [n,d] of Object.entries($defs??{}))schemas[n]=acuan(d);
    return acuan(isi) as J;
  };
  const galat=keJson(z.object({e:Galat}),'output').properties.e as J;
  const jawabGalat=(description:string)=>({description,content:{'application/json':{schema:galat}}});
  const paths:J={};
  for(const r of rute){
    const q=r.query?keJson(r.query,'input'):null;
    const wajib=new Set<string>(q?.required??[]);
    const parameters:J[]=[
      ...(r.jalur.includes('{id}')?[{name:'id',in:'path',required:true,schema:{type:'string',format:'uuid'}}]:[]),
      ...Object.entries((q?.properties??{}) as J).map(([name,{description,...schema}])=>({name,in:'query',required:wajib.has(name),...(description?{description}:{}),schema})),
      ...(r.metode==='GET'?[]:[{name:'Idempotency-Key',in:'header',required:false,description:'Any unique text, a UUID for example. The same key with the same body gives the first answer again for 24 hours.',schema:{type:'string',maxLength:200}}]),
    ];
    const nyata=r.respons;
    (paths[r.jalur]??={})[r.metode.toLowerCase()]={
      operationId:r.nama,tags:[r.kelompok],summary:r.ringkas,...(r.keterangan?{description:r.keterangan}:{}),
      security:[{key:[]}],...(r.cakupan?{'x-scope':r.cakupan}:{}),
      ...(parameters.length?{parameters}:{}),
      ...(r.body?{requestBody:{required:true,content:{'application/json':{schema:keJson(r.body,'input')}}}}:{}),
      responses:{
        [r.status]:{description:'Done',content:{'application/json':{schema:keJson(z.object({x:nyata}),'output').properties.x}}},
        400:jawabGalat('The request is not valid'),401:jawabGalat('No key, or a key that does not work'),403:jawabGalat('Missing scope, no Pro plan, or a request from a browser'),
        ...(r.jalur.includes('{id}')||r.body?{404:jawabGalat('Nothing with this id in this institution')}:{}),
        ...(r.galat.length||r.metode!=='GET'?{409:jawabGalat('The current state of the data does not allow this')}:{}),
        ...(r.metode==='GET'?{}:{422:jawabGalat('The Idempotency-Key was used for another request')}),
        429:jawabGalat('Too many requests; wait Retry-After seconds'),
      },
      ...(r.galat.length?{'x-error-codes':r.galat}:{}),
    };
  }
  return {
    openapi:'3.1.0',
    info:{title:'BimbelDesk API',version:'1',description:'Your institution\'s data, for your own dashboard or front end. Keys belong on a server, never in a page or an app. New fields and new values of a status may be added at any time; existing ones do not change within v1.'},
    servers:[{url:server}],
    tags:[...new Set(rute.map(r=>r.kelompok))].map(name=>({name})),
    paths,
    components:{schemas:Object.fromEntries(Object.entries(schemas).sort(([a],[b])=>a.localeCompare(b))),securitySchemes:{key:{type:'http',scheme:'bearer',bearerFormat:'bd_live_...',description:`A change answers with the row it changed, so a :write scope only works together with the :read scope of the same area. Scopes: ${CAKUPAN.join(', ')}`}}},
  };
}

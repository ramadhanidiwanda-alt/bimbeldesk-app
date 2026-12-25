import { createHash,randomUUID } from 'node:crypto';
import type { FastifyReply,FastifyRequest } from 'fastify';
import { z,ZodError } from 'zod';
import { dalamSatuTransaksi } from '../../../../packages/database/src/satu-transaksi.js';
import type { Ctx } from '../../../../packages/modules/src/context.js';
import { AppError } from '../../../../packages/modules/src/errors.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import { bacaDari,bacaKunci,bolehApi,type KunciMasuk } from '../../../../packages/modules/src/kunci-api.js';
import type { Api } from '../server.js';
import { bacaGalat,GalatV1 } from './galat.js';
import type { Rute } from './kerangka.js';
import { ruteOrang } from './orang.js';
import { ruteProgram } from './program.js';
import { ruteKelas } from './kelas.js';
import { ruteUang } from './uang.js';
import { ruteLaporan } from './laporan.js';
import { ruteNilai } from './nilai.js';
import { dokumenOpenApi } from './openapi.js';

/** Every route of the public API. Nothing else answers under /api/v1 (see kerangka.ts for adding one). */
export const RUTE:Rute[]=[...ruteOrang,...ruteProgram,...ruteKelas,...ruteUang,...ruteLaporan,...ruteNilai];
export const DASAR_V1='/api/v1';
/** True when the route that will answer belongs to /api/v1. Decided on the matched route, not on the raw address. */
export const milikV1=(request:FastifyRequest)=>request.routeOptions.url?.startsWith(DASAR_V1)??request.url.startsWith(DASAR_V1);

/** Requests per key per minute. */
export const BATAS_PER_MENIT=120;
/** Refused keys per address per 15 minutes. */
export const BATAS_KUNCI_SALAH=30;

/** Fixed window of one minute per key, in memory: there is one API process. */
class Jendela {
  private readonly hitung=new Map<string,{mulai:number;n:number}>();
  constructor(private readonly batas:number) {}
  pakai(id:string,now:number) {
    let j=this.hitung.get(id);
    if(!j||now-j.mulai>=60_000||now<j.mulai){
      if(this.hitung.size>10_000)for(const [k,v] of this.hitung)if(now-v.mulai>=60_000)this.hitung.delete(k);
      j={mulai:now,n:0};this.hitung.set(id,j);
    }
    j.n++;
    return {boleh:j.n<=this.batas,batas:this.batas,sisa:Math.max(0,this.batas-j.n),detik:Math.max(1,Math.ceil((j.mulai+60_000-now)/1000))};
  }
}

const SEBAB:Record<string,[string,string]>={
  tidak_dikenal:['invalid_key','The key is not valid. Check that you copied all of it.'],dicabut:['key_revoked','This key was revoked. Make a new one in Settings.'],
  kedaluwarsa:['key_expired','This key has expired. Make a new one in Settings.'],pemilik_berganti:['key_owner_changed','The person who made this key no longer owns the institution. The owner must make a new one.'],
};
const polaUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sidik=(metode:string,jalur:string,body:unknown)=>createHash('sha256').update(JSON.stringify([metode,jalur,body??null])).digest('hex');

export function registerV1(api:Api,o:{batasPerMenit?:number}={}) {
  const {app,opts}=api;
  const berbayar=opts.berbayar===true;
  const jendela=new Jendela(o.batasPerMenit??BATAS_PER_MENIT),salah=new PembatasMasuk(BATAS_KUNCI_SALAH);
  const masuk=new WeakMap<FastifyRequest,KunciMasuk>(),nomor=new WeakMap<FastifyRequest,string>();
  const dokumen=JSON.stringify(dokumenOpenApi(RUTE,`${opts.publicAppUrl.replace(/\/$/,'')}${DASAR_V1}`));

  void app.register(async v1=>{
    const idPermintaan=(request:FastifyRequest,reply:FastifyReply)=>{
      let id=nomor.get(request);
      if(!id){id=randomUUID();nomor.set(request,id);reply.header('x-request-id',id);}
      return id;
    };
    const jawabGalat=(error:unknown,request:FastifyRequest,reply:FastifyReply)=>{
      const g=bacaGalat(error),request_id=idPermintaan(request,reply);
      // Route pattern, not the address: an address can hold a name being searched for. The key is never here.
      if(g.status>=500)console.error('api v1',request_id,request.method,request.routeOptions.url,error);
      if(g.status===401)reply.header('www-authenticate','Bearer');
      return reply.code(g.status).header('cache-control','no-store').send({error:{code:g.code,message:g.message,...(g.details?{details:g.details}:{}),request_id}});
    };
    v1.setErrorHandler(jawabGalat);
    // JSON only: no form or text body can reach a write.
    v1.removeContentTypeParser('text/plain');

    v1.get('/openapi.json',async(_request,reply)=>reply.header('content-type','application/json; charset=utf-8').header('cache-control','public, max-age=300').send(dokumen));

    await v1.register(async aman=>{
      aman.addHook('onRequest',async(request,reply)=>{
        idPermintaan(request,reply);
        reply.header('cache-control','no-store');
        // A browser cannot keep a key secret: anyone who opens the page can read it. Such requests are refused
        // even with a good key, so the mistake shows on the first try. There are no CORS headers either.
        if(request.headers.origin!==undefined||request.headers['sec-fetch-site']!==undefined)
          throw new GalatV1(403,'browser_not_allowed','This request comes from a browser. A key can do everything you allowed it to, and anyone who opens the page could copy it. Keep the key on your own server and let the page ask that server.');
        const now=api.now().getTime();
        const kepala=request.headers.authorization;
        if(!kepala)throw new GalatV1(401,'missing_key','Send the header Authorization: Bearer <key>.');
        const h=await bacaKunci(opts.db,/^Bearer +(\S+)$/i.exec(kepala)?.[1]??'',api.now);
        if(!h.ok){
          // Counted per address, and only bad keys: a good key from a shared address is never held up by it.
          try {salah.pakai(request.ip,now);} catch {reply.header('retry-after','900');throw new GalatV1(429,'too_many_bad_keys','Too many requests with a bad key from this address. Try again in 15 minutes.');}
          const [code,pesan]=SEBAB[h.sebab]!;
          throw new GalatV1(401,code,pesan);
        }
        const j=jendela.pakai(h.kunci.id,now);
        reply.header('ratelimit-limit',String(j.batas)).header('ratelimit-remaining',String(j.sisa)).header('ratelimit-reset',String(j.detik));
        if(!j.boleh){reply.header('retry-after',String(j.detik));throw new AppError(429,'BATAS_API');}
        if(!await bolehApi(h.kunci.ctx,{berbayar}))throw new GalatV1(403,'plan_required','The API is part of BimbelDesk Pro, and this institution has no active Pro plan. The key works again once it has.');
        masuk.set(request,h.kunci);
      });

      for(const r of RUTE)aman.route<{Params:{id?:string}}>({method:r.metode,url:r.jalur.replace('{id}',':id'),handler:async(request,reply)=>{
        const kunci=masuk.get(request)!;
        const kurang=r.cakupan&&[r.cakupan,bacaDari(r.cakupan)].find(c=>!kunci.cakupan.has(c));
        if(kurang)throw new GalatV1(403,'missing_scope',`This key may not do this: it needs the scope ${kurang}.`,{required:kurang});
        const id=request.params.id??'';
        if(r.jalur.includes('{id}')&&!polaUuid.test(id))throw new AppError(404,'TIDAK_DITEMUKAN');
        const query=(r.query??z.object({}).strict()).parse(request.query??{});
        const jalankan=async(ctx:Ctx)=>{
          const isi=await r.jalankan({ctx,id,query,body,kunci,berbayar});
          const h=r.respons.safeParse(isi);
          // Our mistake, not the caller's: say which fields, never their values.
          if(!h.success)throw new Error(`jawaban ${r.nama} tidak sesuai skema: ${h.error.issues.map(i=>`${i.path.join('.')} ${i.code}`).join(', ')}`);
          return JSON.stringify(h.data);
        };
        const kirim=(status:number,isi:string)=>reply.code(status).header('content-type','application/json; charset=utf-8').send(isi);
        // A route without a body accepts an empty one, or {}.
        const body=r.metode==='GET'?undefined:r.body?r.body.parse(request.body??{}):void z.object({}).strict().parse(request.body??{});
        if(r.metode==='GET')return kirim(r.status,await jalankan(kunci.ctx));

        const kunciUlang=request.headers['idempotency-key'];
        if(kunciUlang!==undefined&&(typeof kunciUlang!=='string'||!/^[\x21-\x7e]{1,200}$/.test(kunciUlang)))
          throw new GalatV1(400,'invalid_idempotency_key','Idempotency-Key must be 1 to 200 visible characters without spaces, a UUID for example.');
        const s=sidik(r.metode,request.url,request.body);
        // One transaction for the change, the trail and the saved answer: a crash leaves all of them or none.
        const h=await dalamSatuTransaksi(opts.db,async db=>{
          if(kunciUlang!==undefined){
            // Two at once: the second waits here and then finds the first one's answer.
            await db.query(`SELECT set_config('lock_timeout','5s',true)`);
            await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`idem:${kunci.id}:${kunciUlang}`]);
            await db.query(`SELECT set_config('lock_timeout','0',true)`);
            const ada=(await db.query<{sidik:string;status:number;isi:string}>('SELECT sidik,status,isi FROM idempotensi_api WHERE kunci_id=$1 AND kunci=$2',[kunci.id,kunciUlang])).rows[0];
            if(ada){
              if(ada.sidik!==s)throw new GalatV1(422,'idempotency_key_reused','This Idempotency-Key was already used for a different request.');
              return {...ada,ulang:true};
            }
          }
          const isi=await jalankan({...kunci.ctx,db});
          await db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'kunci_api.menulis',$3)`,
            [kunci.ctx.lembagaId,kunci.ctx.penggunaId,JSON.stringify({kunciId:kunci.id,rute:`${r.metode} ${r.jalur}`,...(id?{id}:{})})]);
          if(kunciUlang!==undefined)await db.query('INSERT INTO idempotensi_api(kunci_id,kunci,sidik,status,isi,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6)',[kunci.id,kunciUlang,s,r.status,isi,api.now()]);
          return {status:r.status,isi,ulang:false};
        });
        if(h.ulang)reply.header('idempotent-replayed','true');
        return kirim(h.status,h.isi);
      }});

      // Unknown addresses go through the same hook, so a browser or a missing key is explained there too.
      aman.all('/*',async()=>{throw new AppError(404,'TIDAK_DITEMUKAN');});
    });
  },{prefix:DASAR_V1});
}

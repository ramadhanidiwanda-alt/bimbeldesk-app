import type { FastifyReply,FastifyRequest } from 'fastify';
import * as papan from '../../../../packages/modules/src/papan.js';
import { PembatasMasuk } from '../../../../packages/modules/src/auth.js';
import type { Api } from '../server.js';
import { uuid,type IdParams } from './params.js';

const PING_MS=25_000;
const AWAL_MS=30_000;
/** EventSource always asks for text/event-stream; anything else gets the board once as JSON. */
const mintaAlir=(r:FastifyRequest)=>String(r.headers.accept??'').includes('text/event-stream');

/**
 * Opens a Server-Sent Events stream for one room. The reply is taken over from Fastify (hijack), so
 * the no-store and robots headers the public hooks add are set here by hand.
 */
function alirkan(pusat:papan.PusatPapan,ruang:papan.Ruang,murid:boolean,request:FastifyRequest,reply:FastifyReply) {
  if(pusat.penuh(ruang,request.ip))return reply.code(429).send({error:'PAPAN_PENUH'});
  reply.hijack();
  const res=reply.raw;
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','Connection':'keep-alive',
    // Proxies (nginx, Cloudflare) must pass every event on at once.
    'X-Accel-Buffering':'no','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  let hidup=true;
  let lepas=()=>{};
  const ping=setInterval(()=>{if(hidup)res.write(': ping\n\n');},PING_MS);
  ping.unref();
  const selesai=()=>{if(!hidup)return;hidup=false;clearInterval(ping);lepas();res.end();};
  lepas=pusat.dengarkan(ruang,{kirim:t=>{if(hidup)res.write(t);},antre:()=>res.writableLength,putus:selesai,murid,ip:request.ip});
  request.raw.on('close',selesai);
  res.on('error',selesai);
  // A client that never reads would keep the whole board queued in memory: it must have taken the
  // first message within the grace time, or it is dropped (a real browser reconnects on its own).
  const tenggang=setTimeout(()=>{if(res.writableLength>0)selesai();},AWAL_MS);
  tenggang.unref();
}

export function registerPapanRoutes(api:Api,pusat:papan.PusatPapan) {
  const {app,opts}=api;
  const ctx=(r:FastifyRequest)=>api.ctx(r);
  const url=opts.publicAppUrl;

  app.get('/api/papan',async r=>papan.daftarPapan(ctx(r)));
  app.post('/api/papan',async r=>papan.buatPapan(ctx(r),papan.buatPapanInput.parse(r.body)));
  app.get<IdParams>('/api/papan/:id',async r=>pusat.untukStaf(ctx(r),uuid(r.params.id),url));
  app.patch<IdParams>('/api/papan/:id',async r=>pusat.ubahJudul(ctx(r),uuid(r.params.id),papan.ubahPapanInput.parse(r.body).judul));
  app.delete<IdParams>('/api/papan/:id',async r=>pusat.hapus(ctx(r),uuid(r.params.id)));
  app.post<IdParams>('/api/papan/:id/aksi',async r=>{
    const c=ctx(r);
    const input=papan.aksiInput.parse(r.body);
    return pusat.terapkan(await pusat.ruangStaf(c,uuid(r.params.id)),input.klien,input.aksi);
  });
  // The tutor's other devices (a phone as a second screen) follow the same stream as students.
  app.get<IdParams>('/api/papan/:id/alir',async(r,reply)=>{
    const c=ctx(r);
    const id=uuid(r.params.id);
    if(!mintaAlir(r))return pusat.untukStaf(c,id,url);
    return alirkan(pusat,await pusat.ruangStaf(c,id),false,r,reply);
  });

  // ---------- Students: no session, opened with the board link ----------
  type TokenParams={Params:{token:string}};
  const pembatas=new PembatasMasuk(10_000);
  // A class shares one school IP: a loose per-IP limit, plus the strict one for unknown links (publik.ts counts 404s).
  const batas=(r:FastifyRequest)=>{pembatas.pakai(`papan:${r.ip}`);api.pembatasIp.cek(`token-salah:${r.ip}`);};
  const base='/api/publik/papan/:token';
  app.get<TokenParams>(base,async(r,reply)=>{
    batas(r);
    if(!mintaAlir(r))return pusat.untukMurid(r.params.token);
    return alirkan(pusat,await pusat.dariToken(r.params.token),true,r,reply);
  });
  app.get<TokenParams&{Querystring:{id?:string}}>(`${base}/gambar`,async(r,reply)=>{
    batas(r);
    const g=await papan.gambarPapan(opts.db,pusat,r.params.token,uuid(String(r.query.id??'')));
    reply.header('Content-Type',g.mime).header('Cache-Control','private, max-age=3600').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(g.isi);
  });
}

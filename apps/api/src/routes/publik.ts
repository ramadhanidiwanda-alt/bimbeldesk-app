import { raporPortal } from '../../../../packages/modules/src/rapor.js';
import * as portal from '../../../../packages/modules/src/portal.js';
import { TOKEN_SALAH } from '../../../../packages/modules/src/tryout.js';
import type { Api } from '../server.js';
import { uuid } from './params.js';
import { opsiGateway } from './gateway-lembaga.js';

type TokenParams={Params:{token:string}};
type TokenIdParams={Params:{token:string;id:string}};

/** Parent portal routes: no session, opened with a token. Rate-limited per IP. */
export function registerPublikRoutes(api:Api) {
  const {app,opts}=api;
  // Two limits per IP: a loose one for all requests (parents reopen the page
  // repeatedly; behind a proxy make sure TRUST_PROXY_HOPS is correct), a strict one for
  // unknown tokens (token guessing).
  const batas=(ip:string)=>{api.pembatasPublik.pakai(`publik:${ip}`);api.pembatasIp.cek(`token-salah:${ip}`);};
  // Tryout links answer 404 for stale ids on a valid link too (a whole class behind one school IP):
  // there only an unknown token, flagged by the module, counts as token guessing.
  const tokenSalah=new WeakSet<object>();
  app.addHook('onError',async(request,_reply,error)=>{if((error as {[TOKEN_SALAH]?:boolean})[TOKEN_SALAH])tokenSalah.add(request);});
  app.addHook('onResponse',async(request,reply)=>{
    if(!request.url.startsWith('/api/publik/')||reply.statusCode!==404)return;
    if(request.url.startsWith('/api/publik/tryout/')&&!tokenSalah.has(request))return;
    api.pembatasIp.catat(`token-salah:${request.ip}`);
  });
  app.addHook('onSend',async(request,reply,payload)=>{
    if(request.url.startsWith('/api/publik/')){reply.header('X-Robots-Tag','noindex, nofollow');// A route may set its own caching (tryout question images); everything else is no-store.
      if(!reply.hasHeader('Cache-Control'))reply.header('Cache-Control','no-store');reply.header('Referrer-Policy','no-referrer');}
    return payload;
  });
  // Billing decides whether the institution's own logo is shown (logo.ts).
  const logo={berbayar:opts.berbayar===true};
  app.get<TokenParams>('/api/publik/wali/:token',async request=>{batas(request.ip);return portal.portal(opts.db,request.params.token,api.now(),{...logo,gateway:opsiGateway(opts)});});
  app.get<TokenIdParams>('/api/publik/wali/:token/laporan/:id',async request=>{batas(request.ip);return portal.laporanPortal(opts.db,request.params.token,uuid(request.params.id),api.now(),logo);});
  app.get<TokenIdParams>('/api/publik/wali/:token/rapor/:id',async request=>{batas(request.ip);return raporPortal(opts.db,request.params.token,uuid(request.params.id),api.now(),logo);});
  app.get<TokenIdParams>('/api/publik/wali/:token/kuitansi/:id',async request=>{batas(request.ip);return portal.kuitansiPortal(opts.db,request.params.token,uuid(request.params.id),api.now(),logo);});
  app.get<TokenParams>('/api/publik/wali/:token/logo',async(request,reply)=>{
    batas(request.ip);
    const g=await portal.logoPortal(opts.db,request.params.token,api.now(),logo);
    // The page asks for ?v=<version>; a new logo has a new version, so this URL never changes content.
    reply.header('Content-Type',g.mime).header('Cache-Control','private, max-age=31536000, immutable').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','inline').header('Content-Security-Policy',"default-src 'none'; img-src 'self' data:; sandbox");
    return reply.send(g.isi);
  });
  app.post<TokenParams>('/api/publik/wali/:token/izin',async request=>{batas(request.ip);return portal.kirimIzin(opts.db,request.params.token,portal.izinInput.parse(request.body),api.now());});
  app.post<TokenParams>('/api/publik/wali/:token/perpanjang',async request=>{batas(request.ip);return portal.mintaPerpanjang(opts.db,request.params.token,portal.perpanjangInput.parse(request.body));});
}

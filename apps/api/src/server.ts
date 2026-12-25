import Fastify,{ type FastifyInstance,type FastifyReply,type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { ZodError } from 'zod';
import type { Db } from '../../../packages/database/src/client.js';
import { AppError } from '../../../packages/modules/src/errors.js';
import { bacaSesiMasuk,ctxAnggota,lengkapiSesi,PembatasMasuk,type SesiMasuk } from '../../../packages/modules/src/auth.js';
import { buatBetterAuth,JALUR_BETTER_AUTH,JALUR_GOOGLE,tandaiToken,tokenDariCookie,type BetterAuth } from './better-auth.js';
import type { Ctx } from '../../../packages/modules/src/context.js';
import type { WhatsappGateway } from '../../../packages/whatsapp/src/gowa.js';
import { FakeWhatsapp } from '../../../packages/whatsapp/src/fake.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerLembagaRoutes } from './routes/lembaga.js';
import { registerProfilLembagaRoutes } from './routes/profil-lembaga.js';
import { registerIntiRoutes } from './routes/inti.js';
import { registerTagihanRoutes } from './routes/tagihan.js';
import { registerWhatsappRoutes } from './routes/whatsapp.js';
import { registerLaporanRoutes } from './routes/laporan.js';
import { registerRingkasanRoutes } from './routes/ringkasan.js';
import { registerPublikRoutes } from './routes/publik.js';
import { registerTryoutPublikRoutes,registerTryoutRoutes } from './routes/tryout.js';
import { registerGambarSoalRoutes } from './routes/gambar-soal.js';
import { registerAiSoalRoutes } from './routes/ai-soal.js';
import { registerAiKunciRoutes } from './routes/ai-kunci.js';
import { registerLanggananRoutes } from './routes/langganan.js';
import { registerKendaliRoutes } from './routes/kendali.js';
import { registerPapanRoutes } from './routes/papan.js';
import { registerAbsenQrRoutes } from './routes/absen-qr.js';
import { registerNilaiRoutes } from './routes/nilai.js';
import { registerBankSiapRoutes } from './routes/bank-siap.js';
import { registerKegiatanRoutes } from './routes/kegiatan.js';
import { registerCalonMuridPublikRoutes,registerCalonMuridRoutes } from './routes/calon-murid.js';
import { registerLogoRoutes } from './routes/logo.js';
import { registerGatewayLembagaRoutes } from './routes/gateway-lembaga.js';
import { registerIzinWaliRoutes } from './routes/izin-wali.js';
import { registerApiPublikRoutes } from './routes/api-publik.js';
import { milikV1,registerV1 } from './v1/index.js';
import type { Pengirim } from '../../../packages/modules/src/https-aman.js';
import { PusatPapan } from '../../../packages/modules/src/papan.js';
import type { MidtransConfig,MidtransGateway } from '../../../packages/midtrans/src/client.js';
import type { Brankas } from '../../../packages/modules/src/rahasia.js';
import type { Transport } from '../../../packages/ai/src/penyedia.js';
import type { PenyimpananObjek } from '../../../packages/storage/src/r2.js';
import type { KontakPenjualan } from '../../../packages/modules/src/langganan.js';
import type { PenulisSoal } from '../../../packages/modules/src/tryout-ai.js';
import { naratorTemplat,type Narator } from '../../../packages/modules/src/laporan.js';
import { TURNSTILE_HEADER,type VerifikasiTurnstile } from './turnstile.js';

/** Better Auth's session cookie (cookiePrefix 'bimbeldesk'); browsers only accept the __Secure- form over HTTPS. */
/** The address inside a Better Auth verification token (a JWT); Better Auth itself checks the signature. */
export function emailDariTokenVerifikasi(token:string|null):string|null {
  try {
    const muatan=JSON.parse(Buffer.from((token??'').split('.')[1]??'','base64url').toString('utf8')) as {email?:unknown};
    return typeof muatan.email==='string'?muatan.email.toLowerCase():null;
  } catch {return null;}
}
export const namaCookieSesi=(secure:boolean)=>`${secure?'__Secure-':''}bimbeldesk.session_token`;
/** Development-only secret; production must set BETTER_AUTH_SECRET (main.ts refuses to start without it). */
export const SECRET_PENGEMBANGAN='bimbeldesk-dev-secret-do-not-use-in-production';

export interface ApiOptions {
  db:Db;
  /** Gateway for real institutions; null when WhatsApp is off. The demo always uses the fake. */
  whatsapp:WhatsappGateway|null;
  demoWhatsapp?:WhatsappGateway;
  /**
   * Email through Mailketing; null or absent when it is off. The API only queues mail
   * (the worker sends it), so it needs just the support address that replies go to.
   */
  email?:{alamatBalas:string}|null;
  /** Writer of the report evaluation paragraph; defaults to the template without AI. */
  narator?:Narator;
  /** Tryout question writer (AI); null or absent = AI not available. */
  penulisSoal?:PenulisSoal|null;
  /** Origins allowed to send changes. Empty = only the publicAppUrl origin. */
  appOrigins:string[];
  /** Number of trusted proxy hops in front of the API (X-Forwarded-For). 0 = direct. */
  trustProxyHops?:number;
  publicAppUrl:string;
  cookieSecure:boolean;
  now?:()=>Date;
  onRoute?:(route:{method:string|string[];url:string})=>void;
  /** Limit for sign-up/demo/wrong tokens per IP per 15 minutes (default 50). Raised only for the e2e test server. */
  batasPerIp?:number;
  /**
   * Sign-up gate. undefined: open (development, tests). '': closed (only the demo is public).
   * Any other value: sign-up requires this invite code.
   */
  kodeUndangan?:string;
  /** Minimum response time of POST /api/auth/lupa-sandi (ms, default 300), so timing doesn't leak whether an account exists. Tests use 0. */
  jedaLupaSandiMs?:number;
  /** Signs session cookies (BETTER_AUTH_SECRET). Defaults to a development value. */
  authSecret?:string;
  /** Google sign-in; absent = the button is hidden and the routes refuse. */
  google?:{clientId:string;clientSecret:string};
  /**
   * Cloudflare Turnstile (see turnstile.ts); absent = off. The site key is public and reaches the
   * web app through GET /api/auth/pendaftaran; `verifikasi` holds the secret (tests pass a fake).
   */
  turnstile?:{siteKey:string;verifikasi:VerifikasiTurnstile};
  /**
   * BILLING_ENABLED: everything paid (decision 0006). Off (the default): the plan and checkout routes
   * answer 404, the web hides them, AI is not metered with credit, and no limit that Pro lifts is enforced.
   */
  berbayar?:boolean;
  /** Midtrans Snap; null or absent = orders are manual (WhatsApp or email, then the operator confirms). */
  midtrans?:MidtransGateway|null;
  /**
   * Where manual buyers write: SALES_WHATSAPP and the support email. Absent = no WhatsApp, and the
   * Mailketing support address (or EMAIL_PENJUALAN_BAWAAN).
   */
  penjualan?:KontakPenjualan;
  /** SUPPORT_WHATSAPP (digits, 62...): help links in the app open a chat with it; absent = no help links. */
  bantuanWa?:string|null;
  /** Object storage for activity photos (Cloudflare R2, migration 0030); null or absent = photos stay in the database. */
  media?:PenyimpananObjek|null;
  /** The vault for institutions' own secrets (SECRETS_KEY, rahasia.ts); null or absent = features that store secrets are off. */
  brankas?:Brankas|null;
  /** Client for an institution's own Midtrans account (gateway-lembaga.ts); absent = the real one. Tests return a fake. */
  gatewayLembaga?:(config:MidtransConfig)=>MidtransGateway;
  /** HTTP for calls on institutions' own AI keys; tests pass a fake. Default: fetch. */
  aiTransport?:Transport;
  /** Sends the webhook test and resend; absent = the real, SSRF-safe sender (https-aman.ts). Tests pass a fake. */
  kirimWebhook?:Pengirim;
  /** Requests per API key per minute (default 120). */
  batasApiPerMenit?:number;
}

export interface Api {
  app:FastifyInstance;
  opts:Required<Pick<ApiOptions,'publicAppUrl'>>&ApiOptions;
  now:()=>Date;
  /** Ctx for a request with a session; throws 401 if there is none. */
  ctx(request:FastifyRequest):Ctx;
  /** Per key (email, action): 10 per 15 minutes. */
  pembatas:PembatasMasuk;
  /** Per IP: looser, because a school/internet cafe shares one IP. */
  pembatasIp:PembatasMasuk;
  /** Public parent portal: loose (pages are opened repeatedly), but still with a per-IP ceiling. */
  pembatasPublik:PembatasMasuk;
  gateway(ctx:Ctx):WhatsappGateway|null;
  auth:BetterAuth;
  /** The request's session, also when it has no institution yet (an unfinished Google sign-up). */
  sesi(request:FastifyRequest):SesiMasuk|null;
  /** Open a Better Auth session for this person in this institution and set its cookie. */
  bukaSesi(request:FastifyRequest,reply:FastifyReply,penggunaId:string,lembagaId:string):Promise<void>;
  /** Delete the request's session row and clear its cookie. */
  tutupSesi(request:FastifyRequest,reply:FastifyReply):Promise<void>;
  /** The secret Better Auth signs with: verification tokens are made with it too. */
  rahasiaAuth:string;
  /** 'terbuka' | 'undangan' | 'tutup', from ApiOptions.kodeUndangan. */
  statusDaftar():'terbuka'|'undangan'|'tutup';
  /** Throws 400 TURNSTILE_GAGAL or 503 TURNSTILE_TIDAK_TERSEDIA unless the request carries a valid token. No-op when Turnstile is off. */
  cekTurnstile(request:FastifyRequest):Promise<void>;
}

export function createApi(options:ApiOptions):FastifyInstance {
  const app=Fastify({logger:false,bodyLimit:1_048_576,// Fastify accepts a number (hop count) even though its type doesn't mention it yet.
    trustProxy:(options.trustProxyHops||false) as boolean});
  const origins=new Set([...options.appOrigins,new URL(options.publicAppUrl).origin]);
  if(options.onRoute)app.addHook('onRoute',options.onRoute);
  void app.register(cookie);
  const now=options.now??(()=>new Date());
  const ctxs=new WeakMap<FastifyRequest,Ctx>();
  const demoWa=options.demoWhatsapp??new FakeWhatsapp({selaluMasuk:true});
  const secret=options.authSecret??SECRET_PENGEMBANGAN;
  const cookieSesi=namaCookieSesi(options.cookieSecure);
  const kodeBenar=options.kodeUndangan?.trim();
  const statusDaftar=()=>kodeBenar===undefined?'terbuka' as const:kodeBenar===''?'tutup' as const:'undangan' as const;
  const auth=buatBetterAuth({db:options.db,publicAppUrl:options.publicAppUrl,origins:[...origins],secret,cookieSecure:options.cookieSecure,
    google:options.google,pendaftaranTutup:()=>statusDaftar()==='tutup'});
  const sesis=new WeakMap<FastifyRequest,SesiMasuk>();
  // Google round trips per IP per 15 minutes (start and callback both count). Looser than sign-up:
  // a school or internet cafe shares one address.
  const pembatasGoogle=new PembatasMasuk(200);
  const cekTurnstile=async(request:FastifyRequest)=>{
    if(!options.turnstile)return;
    const token=request.headers[TURNSTILE_HEADER];
    if(typeof token!=='string'||!token)throw new AppError(400,'TURNSTILE_GAGAL');
    const hasil=await options.turnstile.verifikasi(token,request.ip||null);
    if(hasil==='tidak_tersedia')throw new AppError(503,'TURNSTILE_TIDAK_TERSEDIA');
    if(hasil!=='lolos')throw new AppError(400,'TURNSTILE_GAGAL');
  };

  app.setErrorHandler((error,_request,reply)=>{
    if(error instanceof AppError)return reply.code(error.status).send({error:error.code,...error.detail?{detail:error.detail}:{}});
    if(error instanceof ZodError)return reply.code(400).send({error:'INPUT_TIDAK_VALID',detail:{fields:error.issues.map(i=>({path:i.path.join('.'),message:i.message}))}});
    // A database constraint that slipped past app validation: answer 4xx, not 500.
    const pg=(error as {code?:string}).code;
    if(pg==='23505')return reply.code(409).send({error:'SUDAH_ADA'});
    if(pg==='23514'||pg==='22007'||pg==='22008'||pg==='22P02')return reply.code(400).send({error:'INPUT_TIDAK_VALID'});
    if(pg==='23503')return reply.code(400).send({error:'DATA_TIDAK_KONSISTEN'});
    const status=typeof error==='object'&&error&&'statusCode' in error&&typeof error.statusCode==='number'?error.statusCode:500;
    if(status>=500)console.error(error);
    return reply.code(status).send({error:status>=500?'GAGAL_DIPROSES':'PERMINTAAN_DITOLAK'});
  });

  // The SameSite=Lax session cookie isn't sent on cross-site POSTs, but the Origin
  // is still checked for every change: one more layer against CSRF.
  app.addHook('onRequest',async(request,reply)=>{
    if(request.method==='GET'||request.method==='HEAD'||request.method==='OPTIONS')return;
    // /api/v1 has no cookie to protect and refuses every browser itself (v1/index.ts).
    if(!request.url.startsWith('/api/')||milikV1(request))return;
    const origin=request.headers.origin;
    if(origin&&!origins.has(origin))return reply.code(403).send({error:'ORIGIN_DITOLAK'});
    // Modern browsers always send Sec-Fetch-Site; cross-site means CSRF.
    if(!origin&&request.headers['sec-fetch-site']==='cross-site')return reply.code(403).send({error:'ORIGIN_DITOLAK'});
  });

  // The session is read once per request for all /api routes except public ones and /api/v1, where a
  // session cookie must mean nothing (and a key means nothing here: only the cookie is read).
  app.addHook('preHandler',async request=>{
    if(!request.url.startsWith('/api/')||request.url.startsWith('/api/publik/')||milikV1(request))return;
    const token=tokenDariCookie(request.cookies[cookieSesi],secret);
    if(!token)return;
    let sesi=await bacaSesiMasuk(options.db,token);
    if(!sesi)return;
    if(!sesi.lembagaId){const lembagaId=await lengkapiSesi(options.db,sesi);if(lembagaId)sesi={...sesi,lembagaId};}
    sesis.set(request,sesi);
    const ctx=sesi.lembagaId?await ctxAnggota(options.db,sesi.penggunaId,sesi.lembagaId,now,sesi.id):null;
    if(ctx)ctxs.set(request,ctx);
  });

  // The few Better Auth endpoints the browser uses (Google sign-in and linking); the rest stay closed.
  app.route({method:['GET','POST'],url:'/api/auth/*',handler:async(request,reply)=>{
    const url=new URL(request.url,options.publicAppUrl);
    if(!JALUR_BETTER_AUTH.has(url.pathname))return reply.code(404).send({error:'TIDAK_DITEMUKAN'});
    if(JALUR_GOOGLE.has(url.pathname)&&!options.google)return reply.code(404).send({error:'GOOGLE_TIDAK_AKTIF'});
    // Each Google start writes an OAuth state row, and each verification check signs a JWT: one per-IP
    // ceiling, on top of Better Auth's own limiter.
    if(url.pathname!=='/api/auth/error')pembatasGoogle.pakai(request.ip);
    // A verification link counts only when opened by the account it belongs to, signed in. Otherwise
    // someone could sign up with another person's address, and that person's click on the mail
    // ("confirm your email") would verify the stranger's account, which Google would then sign in to.
    if(url.pathname==='/api/auth/verify-email'){
      const sesi=sesis.get(request);
      if(!sesi)return reply.redirect(`/masuk?kembali=${encodeURIComponent(url.pathname+url.search)}`);
      const pemilik=(await options.db.query<{email:string}>('SELECT email FROM pengguna WHERE id=$1',[sesi.penggunaId])).rows[0]?.email;
      if(!pemilik||pemilik!==emailDariTokenVerifikasi(url.searchParams.get('token')))return reply.redirect('/tugas?email=terverifikasi&error=AKUN_LAIN');
    }
    // Starting a Google sign-up makes an account at the callback: it needs a Turnstile token like the
    // password form. Signing in (no requestSignUp) never makes one, so it stays unchallenged.
    if(request.method==='POST'&&url.pathname==='/api/auth/sign-in/social'&&(request.body as {requestSignUp?:unknown}|null)?.requestSignUp)await cekTurnstile(request);
    const headers=new Headers();
    for(const [k,v] of Object.entries(request.headers)){if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):String(v));}
    const res=await auth.handler(new Request(url,{method:request.method,headers,
      ...(request.method==='POST'?{body:JSON.stringify(request.body??{})}:{})}));
    reply.code(res.status);
    res.headers.forEach((v,k)=>{if(k!=='set-cookie'&&k!=='content-length')reply.header(k,v);});
    const cookies=res.headers.getSetCookie();
    if(cookies.length)reply.header('set-cookie',cookies);
    return reply.send(Buffer.from(await res.arrayBuffer()));
  }});

  const api:Api={
    app,opts:options,now,pembatas:new PembatasMasuk(),pembatasIp:new PembatasMasuk(options.batasPerIp??50),pembatasPublik:new PembatasMasuk(1500),
    ctx(request){
      const c=ctxs.get(request);
      if(c)return c;
      // Signed in with Google but the institution is not made yet: the web app sends them to finish sign-up.
      if(sesis.get(request)?.lembagaId===null)throw new AppError(409,'PERLU_LEMBAGA');
      throw new AppError(401,'PERLU_MASUK');
    },
    gateway(ctx){return ctx.demo?demoWa:options.whatsapp;},
    auth,statusDaftar,rahasiaAuth:secret,cekTurnstile,
    sesi(request){return sesis.get(request)??null;},
    async bukaSesi(request,reply,penggunaId,lembagaId){
      const c=await auth.$context;
      const agen=request.headers['user-agent'];
      const s=await c.internalAdapter.createSession(penggunaId,false,{lembagaId,ipAddress:request.ip,userAgent:typeof agen==='string'?agen.slice(0,500):''});
      if(!s)throw new AppError(401,'PERLU_MASUK');
      reply.setCookie(cookieSesi,`${s.token}.${tandaiToken(s.token,secret)}`,{path:'/',httpOnly:true,sameSite:'lax',secure:options.cookieSecure,
        maxAge:c.sessionConfig.expiresIn});
    },
    async tutupSesi(request,reply){
      const s=sesis.get(request);
      if(s)await options.db.query('DELETE FROM sesi_login WHERE id=$1',[s.id]);
      reply.clearCookie(cookieSesi,{path:'/',httpOnly:true,sameSite:'lax',secure:options.cookieSecure});
    },
  };

  const aksesAi={brankas:options.brankas,transport:options.aiTransport};
  app.get('/healthz',async()=>({ok:true}));
  registerAuthRoutes(api);
  registerLembagaRoutes(api);
  registerProfilLembagaRoutes(api);
  registerIntiRoutes(api);
  registerTagihanRoutes(api);
  registerWhatsappRoutes(api);
  registerLaporanRoutes(api,options.narator??naratorTemplat,options.berbayar===true,aksesAi);
  registerRingkasanRoutes(api);
  registerPublikRoutes(api);
  registerTryoutRoutes(api);
  registerBankSiapRoutes(api);
  registerGambarSoalRoutes(api);
  registerTryoutPublikRoutes(api);
  registerAiSoalRoutes(api,options.penulisSoal??null,options.berbayar===true,aksesAi);
  registerAiKunciRoutes(api,aksesAi,(options.narator??naratorTemplat)!==naratorTemplat);
  registerLanggananRoutes(api);
  registerKegiatanRoutes(api);
  registerCalonMuridRoutes(api);
  registerCalonMuridPublikRoutes(api);
  registerLogoRoutes(api);
  registerIzinWaliRoutes(api);
  registerGatewayLembagaRoutes(api);
  registerKendaliRoutes(api);
  // Live whiteboards: rooms in memory, written to the database shortly after each change and on shutdown.
  const pusatPapan=new PusatPapan(options.db,now);
  registerPapanRoutes(api,pusatPapan);
  registerAbsenQrRoutes(api);
  registerApiPublikRoutes(api);
  registerV1(api,{batasPerMenit:options.batasApiPerMenit});
  registerNilaiRoutes(api,aksesAi);
  app.addHook('preClose',async()=>pusatPapan.tutup());
  return app;
}

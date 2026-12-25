import { timingSafeEqual } from 'node:crypto';
import { infoLogo } from '../../../../packages/modules/src/logo.js';
import { z } from 'zod';
import { daftar,daftarSchema,emailSchema,lembagaBaruSchema,lengkapiPendaftaran,masuk,PembatasMasuk,pindahLembaga } from '../../../../packages/modules/src/auth.js';
import { profil } from '../../../../packages/modules/src/lembaga.js';
import { paketEfektifLembaga,pemakaianBatas } from '../../../../packages/modules/src/hak.js';
import { caraMasuk,gantiSandi,gantiSandiSchema,lihatTautan,lupaSandi,pakaiTautan,tautanSchema } from '../../../../packages/modules/src/tautan-masuk.js';
import { AppError } from '../../../../packages/modules/src/errors.js';
import { bahasaSchema,ubahSaya,ubahSayaSchema } from '../../../../packages/modules/src/bahasa.js';
import { buatDemo } from '../../../../packages/modules/src/demo.js';
import type { Api } from '../server.js';
import { antreEmailVerifikasi } from '../../../../packages/modules/src/verifikasi-email.js';

const masukSchema=z.object({email:emailSchema,sandi:z.string().min(1).max(200)}).strict();

const lupaSchema=z.object({email:emailSchema}).strict();
const demoSchema=z.object({bahasa:bahasaSchema.optional()}).strict();
const pindahSchema=z.object({lembagaId:z.uuid()}).strict();
const lengkapiSchema=lembagaBaruSchema.extend({bahasa:bahasaSchema.optional()}).strict();
type TokenParams={Params:{token:string}};

export function registerAuthRoutes(api:Api) {
  const {app,opts}=api;
  // Forgot password: 3 requests per email per hour; per IP it uses pembatasIp.
  const pembatasLupa=new PembatasMasuk(3,60*60_000);
  const jedaLupaMs=opts.jedaLupaSandiMs??300;
  const tidur=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
  // The link page carries the token in the URL: don't cache it and don't leak it through the Referer.
  app.addHook('onSend',async(request,reply,payload)=>{
    if(request.url.startsWith('/api/auth/tautan/')){reply.header('Cache-Control','no-store');reply.header('Referrer-Policy','no-referrer');reply.header('X-Robots-Tag','noindex, nofollow');}
    return payload;
  });
  // Guessing tokens: per IP, only failed guesses are counted.
  const kunciTebak=(ip:string)=>`tautan-salah:${ip}`;
  const jagaToken=async<T>(ip:string,kerja:()=>Promise<T>):Promise<T>=>{
    api.pembatasIp.cek(kunciTebak(ip));
    try {return await kerja();}
    catch(error){if(error instanceof AppError&&error.code==='TAUTAN_TIDAK_BERLAKU')api.pembatasIp.catat(kunciTebak(ip));throw error;}
  };
  app.get<TokenParams>('/api/auth/tautan/:token',async request=>jagaToken(request.ip,()=>lihatTautan(opts.db,request.params.token,api.now())));
  app.post<TokenParams>('/api/auth/tautan/:token',async(request,reply)=>{
    const input=tautanSchema.parse(request.body);
    const {penggunaId,lembagaId}=await jagaToken(request.ip,()=>pakaiTautan(opts.db,request.params.token,input.sandi,api.now()));
    await api.bukaSesi(request,reply,penggunaId,lembagaId);
    return {ok:true};
  });
  // Which channel the forgot-password page should describe. Instance-wide, so it says nothing about any account.
  app.get('/api/auth/lupa-sandi',async()=>({email:!!opts.email}));
  // Always 200 { ok: true } for a well-formed email, whether or not it exists. The work is
  // awaited for at least `jedaLupaMs` so the response time doesn't tell the two cases apart.
  app.post('/api/auth/lupa-sandi',async request=>{
    const input=lupaSchema.parse(request.body);
    api.pembatasIp.pakai(`lupa:${request.ip}`);
    await api.cekTurnstile(request);
    pembatasLupa.pakai(input.email);
    const mulai=Date.now();
    try {await lupaSandi(opts.db,input.email,{now:api.now(),publicAppUrl:opts.publicAppUrl,gatewayTersedia:opts.whatsapp!==null,email:opts.email??null});}
    catch(error){console.error('lupa-sandi',error);}
    const sisa=jedaLupaMs-(Date.now()-mulai);
    if(sisa>0)await tidur(sisa);
    return {ok:true};
  });
  app.post('/api/auth/ganti-sandi',async request=>{
    const ctx=api.ctx(request);
    const input=gantiSandiSchema.parse(request.body);
    const kunci=`ganti-sandi:${ctx.penggunaId}`,ip=`ganti-sandi:${request.ip}`;
    api.pembatas.cek(kunci);api.pembatasIp.cek(ip);
    try {return await gantiSandi(ctx,input);}
    catch(error){if(error instanceof AppError&&error.code==='SANDI_LAMA_SALAH'){api.pembatas.catat(kunci);api.pembatasIp.catat(ip);}throw error;}
  });
  // Sign-up gate for the pilot: open, invite code, or closed (see ApiOptions.kodeUndangan).
  // It guards both ways of signing up: the password form, and finishing a Google sign-up.
  const kodeBenar=opts.kodeUndangan?.trim();
  const cekGerbang=(kodeUndangan:unknown)=>{
    const status=api.statusDaftar();
    if(status==='tutup')throw new AppError(403,'PENDAFTARAN_DITUTUP');
    if(status==='undangan'){
      const diberi=Buffer.from(typeof kodeUndangan==='string'?kodeUndangan.trim():'');
      const benar=Buffer.from(kodeBenar!);
      if(diberi.length!==benar.length||!timingSafeEqual(diberi,benar))throw new AppError(400,'KODE_UNDANGAN_SALAH');
    }
  };
  const kirimVerifikasi=(penggunaId:string)=>antreEmailVerifikasi(opts.db,{penggunaId,publicAppUrl:opts.publicAppUrl,secret:api.rahasiaAuth,
    now:api.now(),alamatBalas:opts.email!.alamatBalas});
  // Ask for (another) verification mail. 404 while email is off; per account and per IP limits on top
  // of the per-address limit in the module.
  app.post('/api/saya/verifikasi-email',async request=>{
    const ctx=api.ctx(request);
    if(!opts.email)throw new AppError(404,'EMAIL_TIDAK_AKTIF');
    if(ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_VERIFIKASI');
    api.pembatas.pakai(`verifikasi:${ctx.penggunaId}`);
    api.pembatasIp.pakai(`verifikasi:${request.ip}`);
    return {status:await kirimVerifikasi(ctx.penggunaId)};
  });
  // Public sign-up settings for the web app, including the Turnstile site key (public by design; null = off).
  app.get('/api/auth/pendaftaran',async()=>({status:api.statusDaftar(),google:opts.google!==undefined,turnstile:opts.turnstile?.siteKey??null}));
  app.post('/api/auth/daftar',async(request,reply)=>{
    api.pembatasIp.pakai(`daftar:${request.ip}`);
    // Before the invite code, so the code cannot be guessed by a script either.
    await api.cekTurnstile(request);
    const {kodeUndangan,...isi}=(request.body??{}) as Record<string,unknown>;
    cekGerbang(kodeUndangan);
    const input=daftarSchema.parse(isi);
    const {penggunaId,lembagaId}=await daftar(opts.db,input);
    await api.bukaSesi(request,reply,penggunaId,lembagaId);
    // The account exists either way: a mail that cannot be queued is asked for again from the account menu.
    if(opts.email)await kirimVerifikasi(penggunaId).catch(error=>console.error('verifikasi-email',error));
    return {ok:true};
  });
  // Finishing a Google sign-up: Better Auth made the account and a session without an institution.
  app.get('/api/auth/lengkapi',async request=>{
    const sesi=api.sesi(request);
    if(!sesi)throw new AppError(401,'PERLU_MASUK');
    if(sesi.lembagaId)throw new AppError(409,'SUDAH_PUNYA_LEMBAGA');
    const r=await opts.db.query<{nama:string;email:string}>('SELECT nama,email FROM pengguna WHERE id=$1',[sesi.penggunaId]);
    return {nama:r.rows[0]?.nama??'',email:r.rows[0]?.email??'',status:api.statusDaftar()};
  });
  app.post('/api/auth/lengkapi',async request=>{
    const sesi=api.sesi(request);
    if(!sesi)throw new AppError(401,'PERLU_MASUK');
    if(sesi.lembagaId)throw new AppError(409,'SUDAH_PUNYA_LEMBAGA');
    api.pembatasIp.pakai(`daftar:${request.ip}`);
    const {kodeUndangan,...isi}=(request.body??{}) as Record<string,unknown>;
    cekGerbang(kodeUndangan);
    const input=lengkapiSchema.parse(isi);
    await lengkapiPendaftaran(opts.db,sesi.penggunaId,input);
    return {ok:true};
  });
  app.post('/api/auth/masuk',async(request,reply)=>{
    const input=masukSchema.parse(request.body);
    const ip=`masuk:${request.ip}`,email=`masuk:${input.email}`;
    api.pembatasIp.cek(ip);api.pembatas.cek(email);
    let hasil:{penggunaId:string;lembagaId:string};
    try {hasil=await masuk(opts.db,input.email,input.sandi);}
    catch(error){api.pembatasIp.catat(ip);api.pembatas.catat(email);throw error;}
    await api.bukaSesi(request,reply,hasil.penggunaId,hasil.lembagaId);
    return {ok:true};
  });
  app.post('/api/auth/keluar',async(request,reply)=>{
    await api.tutupSesi(request,reply);
    return {ok:true};
  });
  // Public demo: a new institution with sample data and a fake WhatsApp, deleted after 24 hours.
  app.post('/api/auth/demo',async(request,reply)=>{
    api.pembatasIp.pakai(`demo:${request.ip}`);
    await api.cekTurnstile(request);
    const {bahasa}=demoSchema.parse(request.body??{});
    const {penggunaId,lembagaId}=await buatDemo(opts.db,api.now(),bahasa);
    await api.bukaSesi(request,reply,penggunaId,lembagaId);
    return {ok:true};
  });
  // berbayar: whether the web shows plans, checkout, credits and upgrade links (BILLING_ENABLED).
  // With it on, also the institution's plan (its owner's, hak.ts) and what counts against its caps; null when off.
  app.get('/api/saya',async request=>{
    const ctx=api.ctx(request);
    const berbayar=opts.berbayar===true;
    const [p,paket,pemakaian,logo]=await Promise.all([profil(ctx),berbayar?paketEfektifLembaga(ctx.db,ctx.lembagaId,ctx.now()):null,
      berbayar?pemakaianBatas(ctx.db,ctx.lembagaId):null,infoLogo(ctx,{berbayar})]);
    // bayarOnline: Settings shows the payment gateway section (the vault is on, or this is a demo).
    return {...p,berbayar,paket,pemakaian,logo,bantuanWa:opts.bantuanWa??null,bayarOnline:!!opts.brankas||ctx.demo};
  });
  app.patch('/api/saya',async request=>ubahSaya(api.ctx(request),ubahSayaSchema.parse(request.body)));
  // Switch branch: the session moves to another institution the user is an active member of.
  app.post('/api/saya/lembaga',async request=>{
    const ctx=api.ctx(request);
    const {lembagaId}=pindahSchema.parse(request.body);
    return pindahLembaga(ctx,lembagaId);
  });
  // How this account can sign in: with a password, with Google, or both (Settings shows the Google link button).
  app.get('/api/saya/cara-masuk',async request=>({...await caraMasuk(api.ctx(request)),googleAktif:opts.google!==undefined,emailAktif:!!opts.email}));
}

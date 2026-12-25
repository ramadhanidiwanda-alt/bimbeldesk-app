import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import { createDb } from '../../../packages/database/src/client.js';
import { migrate } from '../../../packages/database/src/migrate.js';
import { GowaClient,readGowaConfig } from '../../../packages/whatsapp/src/gowa.js';
import { readMailketingConfig } from '../../../packages/email/src/mailketing.js';
import { createApi } from './server.js';
import { opsiStatis } from './statis.js';
import { buatVerifikasiTurnstile } from './turnstile.js';
import { naratorDariEnv } from '../../../packages/modules/src/laporan-ai.js';
import { penulisDariEnv } from '../../../packages/modules/src/tryout-ai.js';
import { MidtransClient } from '../../../packages/midtrans/src/client.js';
import { bacaKonfigurasiBilling } from './konfigurasi-billing.js';
import { msisdnPattern } from '../../../packages/shared/src/msisdn.js';
import { brankasDariEnv } from '../../../packages/modules/src/rahasia.js';
import { R2Client,bacaKonfigurasiR2 } from '../../../packages/storage/src/r2.js';

const env=process.env;
if(!env.DATABASE_URL)throw new Error('DATABASE_URL wajib');
// Payments to BimbelDesk (decision 0006). Off unless BILLING_ENABLED=true; then Midtrans Snap when its
// keys are set, otherwise orders by WhatsApp (SALES_WHATSAPP) or email that the operator confirms.
const {berbayar,midtrans,penjualan}=bacaKonfigurasiBilling(env);
const bantuanWa=env.SUPPORT_WHATSAPP?.trim()||null;
if(bantuanWa&&!msisdnPattern.test(bantuanWa))throw new Error('SUPPORT_WHATSAPP harus angka berawalan 628');
const db=createDb(env.DATABASE_URL);
await migrate(db);
const gowa=readGowaConfig(env);
// Activity photos in Cloudflare R2 when R2_* is set; otherwise they stay in the database.
const r2Media=bacaKonfigurasiR2(env,'R2_BUCKET_MEDIA');
const mailketing=readMailketingConfig(env);
const authSecret=env.BETTER_AUTH_SECRET?.trim()||undefined;
if(env.NODE_ENV==='production'&&(!authSecret||authSecret.length<32))throw new Error('BETTER_AUTH_SECRET wajib (min. 32 karakter)');
// Google only when both halves are set: one half alone would show a button that cannot work.
const googleId=env.GOOGLE_CLIENT_ID?.trim(),googleSecret=env.GOOGLE_CLIENT_SECRET?.trim();
if(Boolean(googleId)!==Boolean(googleSecret))throw new Error('GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET harus diisi berdua');
// Turnstile likewise: a site key without its secret would show a widget whose tokens nobody checks.
const turnstileSite=env.TURNSTILE_SITE_KEY?.trim(),turnstileSecret=env.TURNSTILE_SECRET_KEY?.trim();
if(Boolean(turnstileSite)!==Boolean(turnstileSecret))throw new Error('TURNSTILE_SITE_KEY dan TURNSTILE_SECRET_KEY harus diisi berdua');
// Open sign-up (decision 0006): only with the protections that make it safe. Email verification needs
// Mailketing, bot protection needs Turnstile; without both the api refuses to start rather than open quietly.
const daftarTerbuka=env.SIGNUP_OPEN==='true';
if(daftarTerbuka&&env.NODE_ENV==='production'&&(!mailketing||!turnstileSite))throw new Error('SIGNUP_OPEN=true butuh Mailketing (verifikasi email) dan Turnstile');
const app=createApi({
  db,
  whatsapp:gowa?new GowaClient(gowa):null,
  email:mailketing?{alamatBalas:mailketing.alamat.support}:null,
  narator:naratorDariEnv(env),
  penulisSoal:penulisDariEnv(env),
  appOrigins:(env.APP_ORIGINS??'').split(',').map(s=>s.trim()).filter(Boolean),
  publicAppUrl:env.PUBLIC_APP_URL??'http://localhost:5173',
  cookieSecure:env.COOKIE_SECURE!=='false',
  trustProxyHops:Number(env.TRUST_PROXY_HOPS??0),
  // In production an unset code means closed, never open.
  // Open: no gate at all. Otherwise an invite code, or closed; in production an unset code means closed, never open.
  kodeUndangan:daftarTerbuka?undefined:env.SIGNUP_INVITE_CODE?.trim()??(env.NODE_ENV==='production'?'':undefined),
  ...(authSecret?{authSecret}:{}),
  ...(googleId&&googleSecret?{google:{clientId:googleId,clientSecret:googleSecret}}:{}),
  ...(turnstileSite&&turnstileSecret?{turnstile:{siteKey:turnstileSite,verifikasi:buatVerifikasiTurnstile(turnstileSecret)}}:{}),
  berbayar,
  midtrans:midtrans?new MidtransClient(midtrans):null,
  penjualan,
  media:r2Media?new R2Client(r2Media):null,
  brankas:brankasDariEnv(env),
  bantuanWa,
});

// Production: the API also serves the web build, with an SPA fallback.
const webDist=fileURLToPath(new URL('../../web/dist/',import.meta.url));
if(existsSync(webDist)){
  await app.register(fastifyStatic,opsiStatis(webDist));
  // A missing asset gets a 404 (not index.html), so the browser knows the module failed to load and can reload.
  app.setNotFoundHandler((request,reply)=>request.url.startsWith('/api/')||request.url.startsWith('/assets/')?reply.code(404).send({error:'TIDAK_DITEMUKAN'}):reply.sendFile('index.html'));
}

const port=Number(env.API_PORT??3200);
await app.listen({port,host:env.API_HOST??'127.0.0.1'});
console.log(`API di http://127.0.0.1:${port}. Foto kegiatan di ${r2Media?`R2 (${r2Media.bucket})`:'database'}.`);

// docker stop sends SIGTERM: close cleanly so live whiteboards are written to the database first.
let berhenti=false;
for(const sinyal of ['SIGTERM','SIGINT'] as const)process.on(sinyal,()=>{
  if(berhenti)return;
  berhenti=true;
  const paksa=setTimeout(()=>process.exit(1),8000);
  paksa.unref();
  app.close().then(()=>db.end()).then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
});

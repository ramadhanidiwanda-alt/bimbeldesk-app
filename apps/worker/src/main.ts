import { createDb } from '../../../packages/database/src/client.js';
import { migrate } from '../../../packages/database/src/migrate.js';
import { GowaClient,readGowaConfig } from '../../../packages/whatsapp/src/gowa.js';
import { FakeWhatsapp } from '../../../packages/whatsapp/src/fake.js';
import { MailketingClient,readMailketingConfig } from '../../../packages/email/src/mailketing.js';
import { jalankanPutaran,jalankanPutaranBayarOnline,jalankanPutaranPesanan,jalankanPutaranLaporan,jalankanPutaranWebhook,type WorkerDeps } from './putaran.js';
import { naratorDariEnv } from '../../../packages/modules/src/laporan-ai.js';
import { MidtransClient,readMidtransConfig } from '../../../packages/midtrans/src/client.js';
import { brankasDariEnv } from '../../../packages/modules/src/rahasia.js';
import { R2Client,bacaKonfigurasiR2 } from '../../../packages/storage/src/r2.js';

/*
 * Worker: one process, four loops. Each round (30 seconds) of the first runs the message
 * scheduler, the sender, the device check, and the periodic jobs. The second writes the monthly
 * reports, apart, because it waits for AI models. The third delivers webhooks, apart, because it waits
 * for customers' servers. The fourth checks parents' online payments, apart, because it waits for Midtrans.
 * Every step is idempotent, so the worker can stop and restart at any time.
 */
const env=process.env;
if(!env.DATABASE_URL)throw new Error('DATABASE_URL wajib');
const db=createDb(env.DATABASE_URL);
await migrate(db);
const gowaConfig=readGowaConfig(env);
const nyata=gowaConfig?new GowaClient(gowaConfig):null;
const demo=new FakeWhatsapp({selaluMasuk:true});
const mailketing=readMailketingConfig(env);
const r2Media=bacaKonfigurasiR2(env,'R2_BUCKET_MEDIA');
const brankas=brankasDariEnv(env);
const deps:WorkerDeps={db,publicAppUrl:env.PUBLIC_APP_URL??'http://localhost:5173',
  gatewayUntuk:l=>l.demo?demo:nyata,now:()=>new Date(),narator:naratorDariEnv(env),berbayar:env.BILLING_ENABLED==='true',
  email:mailketing?new MailketingClient(mailketing):null,alamatBalas:mailketing?.alamat.support,
  midtrans:((c)=>c?new MidtransClient(c):null)(readMidtransConfig(env)),
  gatewayLembaga:{brankas,gateway:c=>new MidtransClient(c)},
  media:r2Media?new R2Client(r2Media):null,brankas,
  aksesAi:{brankas}};

let berhenti=false;
process.on('SIGTERM',()=>{berhenti=true;});process.on('SIGINT',()=>{berhenti=true;});
console.log(`Worker berjalan. WhatsApp ${nyata?'menyala':'mati (hanya demo)'}. Email ${mailketing?'menyala':'mati'}. Foto ${r2Media?'di R2':'di database'}.`);
async function ulangi(nama:string,putaran:()=>Promise<unknown>) {
  while(!berhenti){
    try {await putaran();}
    catch(error){console.error(`${nama} gagal`,error);}
    for(let i=0;i<30&&!berhenti;i++)await new Promise(r=>setTimeout(r,1000));
  }
}
await Promise.all([ulangi('putaran',()=>jalankanPutaran(deps)),ulangi('putaran laporan',()=>jalankanPutaranLaporan(deps,{berhenti:()=>berhenti})),
  ulangi('putaran pesanan',()=>jalankanPutaranPesanan(deps)),
  ulangi('putaran bayar online',()=>jalankanPutaranBayarOnline(deps,{berhenti:()=>berhenti})),
  ulangi('putaran webhook',()=>jalankanPutaranWebhook(deps,{berhenti:()=>berhenti}))]);
await db.end();

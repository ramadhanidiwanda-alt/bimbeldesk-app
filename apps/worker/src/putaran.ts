import type { Db } from '../../../packages/database/src/client.js';
import { jadwalkanSemua,kirimAntrean,periksaPerangkat,type GatewayUntuk } from '../../../packages/modules/src/whatsapp.js';
import { jalankanLaporan,naratorTemplat,type Narator } from '../../../packages/modules/src/laporan.js';
import { bersihkanDemo } from '../../../packages/modules/src/demo.js';
import { hapusEmailLama,kirimAntreanEmail,rapikanAntreanEmail } from '../../../packages/modules/src/email.js';
import type { EmailTransport } from '../../../packages/email/src/mailketing.js';
import type { MidtransGateway } from '../../../packages/midtrans/src/client.js';
import { ingatkanAkhirPro,sapuPesanan } from '../../../packages/modules/src/langganan.js';
import { sapuBayarOnline,type OpsiGateway } from '../../../packages/modules/src/gateway-lembaga.js';
import { kembalikanMenggantung } from '../../../packages/modules/src/kredit.js';
import { jalankanHapusR2,pindahkanFotoKeR2 } from '../../../packages/modules/src/kegiatan.js';
import type { AksesKunci } from '../../../packages/modules/src/ai.js';
import { hapusPeristiwaLama,kirimSemuaWebhook } from '../../../packages/modules/src/webhook.js';
import { hapusIdempotensiLama } from '../../../packages/modules/src/kunci-api.js';
import { pengirimHttps,type Pengirim } from '../../../packages/modules/src/https-aman.js';
import type { Brankas } from '../../../packages/modules/src/rahasia.js';
import type { PenyimpananObjek } from '../../../packages/storage/src/r2.js';

export interface WorkerDeps { db:Db; publicAppUrl:string; gatewayUntuk:GatewayUntuk; now:()=>Date; narator?:Narator;
  /** Billing (BILLING_ENABLED): the AI report paragraph is written only when the institution can pay for it. Default off. */
  berbayar?:boolean;
  /** Midtrans; null or absent = no payments to reconcile. */
  midtrans?:MidtransGateway|null;
  /** Institutions' own gateways (gateway-lembaga.ts). `brankas` null = their keys cannot be opened; demo payments still work. */
  gatewayLembaga?:Pick<OpsiGateway,'brankas'|'gateway'>;
  /** Mailketing; null or absent = email off: queued mail is not sent and is cancelled at its deadline. */
  email?:EmailTransport|null;
  /** Reply address shown in mail the worker writes (the support@ sender). Needed for Pro renewal reminders. */
  alamatBalas?:string;
  /** Object storage (R2); with it the worker moves old photos out of the database and deletes objects of removed photos. */
  media?:PenyimpananObjek|null;
  /** Time per institution for report writing in one round (tests). */
  anggaranLaporanMs?:number;
  /** Institutions' own AI keys (SECRETS_KEY): their report paragraphs are written on their own key. */
  aksesAi?:AksesKunci;
  /** The vault (SECRETS_KEY); null or absent = webhooks are not delivered. */
  brankas?:Brankas|null;
  /** Default: the SSRF-safe sender. */
  kirimWebhook?:Pengirim; }

const pengirimBawaan=pengirimHttps();
const terakhir=new Map<string,number>();
function tiap(nama:string,ms:number,now:Date):boolean {
  const t=terakhir.get(nama)??0;
  if(now.getTime()-t<ms)return false;
  terakhir.set(nama,now.getTime());return true;
}

/**
 * One round of the monthly reports. A loop of its own (main.ts): an AI paragraph can take most of a minute,
 * and messages, email and payments of other institutions must never wait for it.
 */
export async function jalankanPutaranLaporan(deps:WorkerDeps,opsi:{paksa?:boolean;berhenti?:()=>boolean}={}) {
  const now=deps.now();
  if(!opsi.paksa&&!tiap('laporan',30*60_000,now))return null;
  const h=await jalankanLaporan(deps.db,deps.now,deps.narator??naratorTemplat,deps.berbayar===true,deps.aksesAi,{anggaranMs:deps.anggaranLaporanMs,berhenti:opsi.berhenti});
  // Students are still waiting: go on in the next round, not in half an hour.
  if(h.lanjut)terakhir.delete('laporan');
  return h;
}

/** One round of webhook deliveries. A loop of its own (main.ts): customers' slow endpoints must never hold up WhatsApp or email. */
export async function jalankanPutaranWebhook(deps:WorkerDeps,opsi:{berhenti?:()=>boolean}={}) {
  if(!deps.brankas)return null;
  return kirimSemuaWebhook({db:deps.db,now:deps.now,brankas:deps.brankas,berbayar:deps.berbayar===true,kirim:deps.kirimWebhook??pengirimBawaan},opsi.berhenti);
}

/**
 * One round of parents' online payments: lost notifications, money that went back, expiry, old keys. Runs whatever
 * the plan or switch says. A loop of its own (main.ts): when Midtrans hangs, one round takes over a minute.
 */
export async function jalankanPutaranBayarOnline(deps:WorkerDeps,opsi:{paksa?:boolean;berhenti?:()=>boolean}={}) {
  const now=deps.now();
  if(!deps.gatewayLembaga||(!opsi.paksa&&!tiap('bayarOnline',60_000,now)))return null;
  return sapuBayarOnline(deps.db,{...deps.gatewayLembaga,publicAppUrl:deps.publicAppUrl},now,undefined,opsi.berhenti);
}

/**
 * Payments to us whose notification never arrived (whenever Midtrans is configured, billing on or off).
 * A loop of its own (main.ts): up to 20 orders are asked about one by one, and Midtrans may hang.
 */
export async function jalankanPutaranPesanan(deps:WorkerDeps,opsi:{paksa?:boolean}={}) {
  const now=deps.now();
  if(!deps.midtrans||(!opsi.paksa&&!tiap('pesanan',60_000,now)))return null;
  return sapuPesanan(deps.db,deps.midtrans,now);
}

/** One worker round, without the reports, the webhooks and everything that asks Midtrans. Exported so tests can run it with a fake clock. */
export async function jalankanPutaran(deps:WorkerDeps,opsi:{paksa?:boolean}={}) {
  const now=deps.now();
  const hasil:Record<string,unknown>={};
  if(opsi.paksa||tiap('perangkat',5*60_000,now)){
    const p=await deps.db.query<{lembaga_id:string;device_id:string;demo:boolean}>(
      `SELECT p.lembaga_id,p.device_id,l.demo FROM perangkat_wa p JOIN lembaga l ON l.id=p.lembaga_id WHERE p.status IN ('terhubung','terputus')`);
    for(const d of p.rows){const g=deps.gatewayUntuk({id:d.lembaga_id,demo:d.demo});if(g)await periksaPerangkat(deps.db,g,d.lembaga_id,d.device_id,now);}
  }
  hasil.dijadwalkan=await jadwalkanSemua(deps.db,now,deps.publicAppUrl,{berbayar:deps.berbayar===true});
  hasil.kirim=await kirimAntrean(deps.db,deps.gatewayUntuk,now,Math.random,deps.publicAppUrl);
  // Billing on and email configured: Pro renewal reminders to owners (once per stage per Pro period).
  if(deps.berbayar&&deps.email&&deps.alamatBalas&&(opsi.paksa||tiap('pengingatPro',10*60_000,now)))
    hasil.pengingatPro=await ingatkanAkhirPro(deps.db,now,{publicAppUrl:deps.publicAppUrl,alamatBalas:deps.alamatBalas});
  // R2 trouble must not hold up email and the hourly clean-up below.
  if(deps.media){
    try {
      hasil.fotoKeR2=await pindahkanFotoKeR2(deps.db,deps.media);
      hasil.hapusR2=await jalankanHapusR2(deps.db,deps.media);
    } catch(e){console.error('R2 gagal',(e as Error).message);}
  }
  if(deps.email)hasil.email=await kirimAntreanEmail(deps.db,deps.email,now);
  else await rapikanAntreanEmail(deps.db,now);
  if(opsi.paksa||tiap('bersih',60*60_000,now)){
    // AI uses whose process died mid-call: failed, credit refunded.
    hasil.aiMenggantung=await kembalikanMenggantung(deps.db,now);
    await deps.db.query('DELETE FROM sesi_login WHERE kedaluwarsa_pada<now()');
    await deps.db.query('DELETE FROM verifikasi_masuk WHERE kedaluwarsa_pada<now()');
    // Google sign-ups never finished (no institution, no password) after 7 days: nothing can reach them.
    await deps.db.query(`DELETE FROM pengguna p WHERE p.dibuat_pada<now()-interval '7 days'
      AND NOT EXISTS (SELECT 1 FROM keanggotaan k WHERE k.pengguna_id=p.id)
      AND NOT EXISTS (SELECT 1 FROM akun_masuk a WHERE a.pengguna_id=p.id AND a.penyedia<>'google')
      AND NOT EXISTS (SELECT 1 FROM pesanan o WHERE o.pengguna_id=p.id) AND NOT EXISTS (SELECT 1 FROM hak_paket h WHERE h.pengguna_id=p.id)`);
    hasil.demoDihapus=await bersihkanDemo(deps.db,now);
    hasil.emailDihapus=await hapusEmailLama(deps.db,now);
    hasil.webhookDihapus=await hapusPeristiwaLama(deps.db,now);
    hasil.idempotensiDihapus=await hapusIdempotensiLama(deps.db,now);
  }
  return hasil;
}

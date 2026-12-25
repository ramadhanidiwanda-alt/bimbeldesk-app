/*
 * GoWA spike (Phase 0). Run by the owner against a TEST GoWA instance — not
 * an instance carrying the Cuan Management number or a personal number.
 *
 *   GOWA_BASE_URL=... GOWA_USERNAME=... GOWA_PASSWORD=... \
 *   npm run spike:gowa -- status spike-1
 *   npm run spike:gowa -- login  spike-1      # print the QR link, scan it from a test phone
 *   npm run spike:gowa -- kirim  spike-1 0812xxxx "tes"
 *   npm run spike:gowa -- kirim  spike-1 0800000000 "nomor palsu"   # note the response
 *   npm run spike:gowa -- logout spike-1
 *
 * To record in docs/decisions/0002 (section "Harus diverifikasi"):
 *   1. the actual shape of the status/login/send responses (the script prints them raw),
 *   2. the response for an unregistered number and for a session that has logged out,
 *   3. RAM/CPU of the container with 1, 3, and 10 devices signed in (`docker stats`).
 */
import { GowaClient,GowaError,gowaConfigSchema } from '../packages/whatsapp/src/gowa.js';
import { normalizeMsisdn } from '../packages/shared/src/msisdn.js';

const [perintah,deviceId,nomor,...teks]=process.argv.slice(2);
const config=gowaConfigSchema.parse({baseUrl:process.env.GOWA_BASE_URL,username:process.env.GOWA_USERNAME,password:process.env.GOWA_PASSWORD,timeoutMs:process.env.GOWA_TIMEOUT_MS});
const mentah:typeof fetch=async(input,init)=>{
  const res=await fetch(input,init);
  const salinan=res.clone();
  console.log(`[mentah] ${init?.method??'GET'} ${String(input)} -> ${res.status}`,await salinan.text().catch(()=>''));
  return res;
};
const client=new GowaClient(config,{fetch:mentah});
try {
  if(!deviceId)throw new Error('deviceId wajib');
  if(perintah==='status')console.log(await client.status(deviceId));
  else if(perintah==='login')console.log(await client.loginQr(deviceId));
  else if(perintah==='logout')await client.logout(deviceId);
  else if(perintah==='kirim'){
    const msisdn=normalizeMsisdn(nomor??'');
    if(!msisdn)throw new Error('nomor tidak valid');
    console.log(await client.kirim(deviceId,msisdn,teks.join(' ')||'Tes spike les-admin'));
  } else throw new Error('perintah: status|login|kirim|logout');
} catch(error) {
  if(error instanceof GowaError)console.log('GowaError',error.code,error.outcome);
  else {console.error(error);process.exitCode=1;}
}

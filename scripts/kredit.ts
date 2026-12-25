/*
 * AI credit for the platform operator (decision 0006 §6: payments are manual transfers the
 * owner confirms). There is no admin UI; run this against the production database:
 *
 *   npx tsx scripts/kredit.ts cari <owner-email>
 *   npx tsx scripts/kredit.ts saldo <lembaga-id>
 *   npx tsx scripts/kredit.ts riwayat <lembaga-id> [--batas 50]
 *   npx tsx scripts/kredit.ts tambah <lembaga-id> <jumlah> --catatan "BCA transfer 10 Dec" [--referensi TRX123] [--oleh Name]
 *   npx tsx scripts/kredit.ts koreksi <lembaga-id> <-jumlah|jumlah> --catatan "why" [--oleh Name]
 *
 * DATABASE_URL comes from the environment. `--oleh` defaults to $USER. A `--referensi` is
 * recorded at most once, so running the same top-up twice with it adds credit only once.
 */
import { createDb } from '../packages/database/src/client.js';
import { AppError } from '../packages/modules/src/errors.js';
import * as kredit from '../packages/modules/src/kredit.js';

const PENGGUNAAN=`Usage:
  kredit.ts cari <owner-email>
  kredit.ts saldo <lembaga-id>
  kredit.ts riwayat <lembaga-id> [--batas 50]
  kredit.ts tambah <lembaga-id> <amount> --catatan "transfer note" [--referensi REF] [--oleh NAME]
  kredit.ts koreksi <lembaga-id> <signed amount> --catatan "reason" [--oleh NAME]`;

/** Splits argv into positional arguments and --flag values. */
function urai(argv:string[]):{posisi:string[];flag:Record<string,string>} {
  const posisi:string[]=[],flag:Record<string,string>={};
  for(let i=0;i<argv.length;i++){
    const a=argv[i]!;
    if(a.startsWith('--')){
      const v=argv[i+1];
      if(v===undefined||v.startsWith('--'))throw new Error(`${a} needs a value`);
      flag[a.slice(2)]=v;i++;
    } else posisi.push(a);
  }
  return {posisi,flag};
}

const angka=(s:string|undefined)=>{
  if(!s||!/^-?\d+$/.test(s))throw new Error(`amount must be a whole number of credits, got "${s??''}"`);
  return Number(s);
};
const tgl=(v:string|Date)=>new Date(v).toISOString().replace('T',' ').slice(0,16)+' UTC';

async function main() {
  const {posisi:[perintah,...arg],flag}=urai(process.argv.slice(2));
  if(!perintah||perintah==='help'||perintah==='--help'){console.log(PENGGUNAAN);return 0;}
  const url=process.env.DATABASE_URL;
  if(!url){console.error('DATABASE_URL is required');return 1;}
  const db=createDb(url);
  const now=new Date();
  try {
    switch(perintah){
      case 'cari': {
        if(!arg[0])throw new Error('email is required');
        const r=await kredit.cariLembagaDariEmail(db,arg[0]);
        if(!r.length){console.log('No account with that email.');return 1;}
        for(const x of r)console.log(`${x.lembagaId}  ${x.nama}  (${x.peran}${x.demo?', demo':''}${x.aktif?'':', inactive'})  user: ${x.pengguna}`);
        return 0;
      }
      case 'saldo': {
        const r=await kredit.saldoUntukOperator(db,arg[0]??'',now);
        console.log(`${r.lembaga.nama}${r.lembaga.demo?' (demo)':''}\n  balance: ${r.saldo} credits\n  free AI uses this month: ${r.gratis.sisa} of ${r.gratis.batas} left`);
        return 0;
      }
      case 'riwayat': {
        const r=await kredit.riwayatUntukOperator(db,arg[0]??'',flag.batas?angka(flag.batas):50);
        console.log(`${r.lembaga.nama}: last ${r.riwayat.length} entries`);
        for(const b of r.riwayat)console.log(`  ${tgl(b.pada)}  ${String(b.jumlah>0?`+${b.jumlah}`:b.jumlah).padStart(7)}  ${b.jenis}${b.jenisAi?`:${b.jenisAi}`:''}${b.referensi?`  ref ${b.referensi}`:''}${b.catatan?`  "${b.catatan}"`:''}${b.dicatatOleh?`  by ${b.dicatatOleh}`:''}`);
        return 0;
      }
      case 'tambah': case 'koreksi': {
        if(!flag.catatan)throw new Error('--catatan is required (transfer note or reason)');
        const r=await kredit.catatOperator(db,perintah==='tambah'?'tambah_manual':'koreksi',{lembagaId:arg[0]??'',jumlah:angka(arg[1]),catatan:flag.catatan,
          ...(flag.referensi?{referensi:flag.referensi}:{}),oleh:flag.oleh??process.env.USER??'operator'},now);
        console.log(r.dicatat?`Recorded for ${r.lembaga}. New balance: ${r.saldo} credits.`:`Reference already recorded; nothing added. Balance: ${r.saldo} credits.`);
        return 0;
      }
      default:
        console.error(`Unknown command "${perintah}".\n${PENGGUNAAN}`);return 1;
    }
  } catch(e) {
    if(e instanceof AppError){
      const pesan:Record<string,string>={TIDAK_DITEMUKAN:'No institution with that id.',DEMO_TANPA_KREDIT:'Demo institutions cannot receive credit.',
        SALDO_KURANG:`The correction would take the balance below zero (balance ${String(e.detail?.saldo??'?')}).`,INPUT_TIDAK_VALID:'Invalid input.'};
      console.error(pesan[e.code]??e.code);
    } else if(e&&typeof e==='object'&&'issues' in e) console.error(`Invalid input: ${(e as {issues:{path:unknown[];message:string}[]}).issues.map(i=>`${i.path.join('.')||'value'} ${i.message}`).join('; ')}`);
    else console.error(e instanceof Error?e.message:String(e));
    return 1;
  } finally {await db.end();}
}

process.exitCode=await main();

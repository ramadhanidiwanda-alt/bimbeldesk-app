/*
 * Plans for the platform operator, while payments go through WhatsApp and a bank transfer instead of
 * Midtrans (owner, 10 December 2026). There is no admin UI; run this against the production database:
 *
 *   npx tsx scripts/paket.ts cari <email>
 *   npx tsx scripts/paket.ts pesanan [--status menunggu] [--batas 50]
 *   npx tsx scripts/paket.ts tandai-dibayar <BD-XXXXXX> --catatan "BCA transfer 10 Dec" [--oleh Name]
 *   npx tsx scripts/paket.ts batalkan <BD-XXXXXX> --catatan "why" [--oleh Name]
 *   npx tsx scripts/paket.ts beri-pro <email> <months> --catatan "why" [--referensi REF] [--oleh Name]
 *   npx tsx scripts/paket.ts beri-seumur-hidup <email> --catatan "why" [--referensi REF] [--lembaga <id>] [--oleh Name]
 *
 * `tandai-dibayar` delivers exactly what the buyer's order was for (Pro months, the lifetime seat and
 * its bonus credit, or a credit pack), through the same fulfilment as a Midtrans payment, and is safe to
 * run twice. `beri-*` grants without an order (a gift, a deal made by phone); with `--referensi` running
 * it twice grants once. DATABASE_URL comes from the environment; `--oleh` defaults to $USER. Ad-hoc
 * credit (no order) stays in scripts/kredit.ts.
 */
import { createDb } from '../packages/database/src/client.js';
import { AppError } from '../packages/modules/src/errors.js';
import { batalkanPesananManual,tandaiDibayar,type StatusPesanan } from '../packages/modules/src/langganan.js';
import { beriPro,beriSeumurHidup,cariAkun,daftarPesananManual } from '../packages/modules/src/operator-paket.js';

const PENGGUNAAN=`Usage:
  paket.ts cari <email>
  paket.ts pesanan [--status menunggu|dibayar|dibatalkan|perlu_tinjau] [--batas 50]
  paket.ts tandai-dibayar <reference> --catatan "transfer note" [--oleh NAME]
  paket.ts batalkan <reference> --catatan "reason" [--oleh NAME]
  paket.ts beri-pro <email> <months> --catatan "reason" [--referensi REF] [--oleh NAME]
  paket.ts beri-seumur-hidup <email> --catatan "reason" [--referensi REF] [--lembaga ID] [--oleh NAME]`;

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

const tgl=(v:string|Date|null)=>v?new Date(v).toISOString().replace('T',' ').slice(0,16)+' UTC':'-';
const rp=(n:number)=>`Rp${n.toLocaleString('id-ID')}`;
const STATUS=['menunggu','dibayar','kedaluwarsa','dibatalkan','gagal','perlu_tinjau'];

async function main() {
  const {posisi:[perintah,...arg],flag}=urai(process.argv.slice(2));
  if(!perintah||perintah==='help'||perintah==='--help'){console.log(PENGGUNAAN);return 0;}
  const url=process.env.DATABASE_URL;
  if(!url){console.error('DATABASE_URL is required');return 1;}
  const db=createDb(url);
  const now=new Date();
  const oleh=flag.oleh??process.env.USER??'operator';
  const wajibCatatan=()=>{if(!flag.catatan)throw new Error('--catatan is required (transfer note or reason)');return flag.catatan;};
  try {
    switch(perintah){
      case 'cari': {
        if(!arg[0])throw new Error('email is required');
        const r=await cariAkun(db,arg[0],now);
        const p=r.paket;
        console.log(`${r.akun.nama} <${r.akun.email}>  user ${r.akun.id}`);
        console.log(`  plan: ${p.jenis==='pro'?`Pro until ${tgl(p.sampai)}${p.dalamTenggang?` (ended; grace until ${tgl(p.tenggangSampai)})`:''}`:p.jenis==='seumur_hidup'?"founders' lifetime":'free'}`
          +`  (branches ${p.batas.lembaga}, students ${p.batas.muridAktif??'unlimited'}, team ${p.batas.tim??'unlimited'}, automatic WhatsApp ${p.batas.waOtomatis?'yes':'no'})`);
        if(r.hak.some(h=>h.jenis==='seumur_hidup')&&p.jenis!=='seumur_hidup')console.log("  also holds the founders' lifetime seat");
        console.log(`  lifetime seats: ${r.kursi.terjual} of ${r.kursi.total} taken`);
        console.log('  institutions:');
        for(const l of r.lembaga)console.log(`    ${l.id}  ${l.nama}  (${l.peran}${l.demo?', demo':''}${l.aktif?'':', inactive'})  credit ${l.saldoKredit}`);
        if(r.hak.length){console.log('  grants:');for(const h of r.hak)console.log(`    ${tgl(h.pada)}  ${h.jenis}  ${tgl(h.mulai)} -> ${tgl(h.sampai)}${h.pesanan?`  order ${h.pesanan}`:''}${h.referensi?`  ref ${h.referensi}`:''}${h.catatan?`  "${h.catatan}"`:''}${h.oleh?`  by ${h.oleh}`:''}`);}
        if(r.pesanan.length){console.log('  manual orders:');for(const o of r.pesanan)console.log(`    ${o.referensi}  ${o.status.padEnd(12)}  ${o.produk.padEnd(13)}  ${rp(Number(o.jumlah))}  ${tgl(o.dibuat_pada)}`);}
        return 0;
      }
      case 'pesanan': {
        if(flag.status&&!STATUS.includes(flag.status))throw new Error(`--status must be one of ${STATUS.join(', ')}`);
        const batas=flag.batas?Number(flag.batas):50;
        if(!Number.isInteger(batas)||batas<1||batas>500)throw new Error('--batas must be 1 to 500');
        const r=await daftarPesananManual(db,{...flag.status?{status:flag.status as StatusPesanan}:{},batas});
        if(!r.length){console.log('No manual orders.');return 0;}
        for(const o of r)console.log(`${o.referensi}  ${o.status.padEnd(12)}  ${o.produk.padEnd(13)}  ${rp(o.jumlah).padStart(11)}  ${tgl(o.dibuatPada)}  ${o.email}  ${o.lembaga??'-'}`
          +`${o.alasanTinjau?`  review: ${o.alasanTinjau}`:''}${o.dikonfirmasiOleh?`  by ${o.dikonfirmasiOleh}: "${o.catatanKonfirmasi}"`:''}`);
        return 0;
      }
      case 'tandai-dibayar': {
        if(!arg[0])throw new Error('reference is required');
        const r=await tandaiDibayar(db,arg[0],{catatan:wajibCatatan(),oleh},now);
        const o=r.pesanan;
        if(r.sudah)console.log(`${o.referensi} was already paid; nothing granted again.`);
        else if(o.status==='dibayar')console.log(`${o.referensi} paid: ${o.produk} (${rp(o.jumlah)}) delivered.`);
        else {console.log(`${o.referensi} recorded as paid but NOT delivered: ${o.alasanTinjau}. Refund the buyer or settle it by hand.`);return 2;}
        return 0;
      }
      case 'batalkan': {
        if(!arg[0])throw new Error('reference is required');
        const r=await batalkanPesananManual(db,arg[0],{catatan:wajibCatatan(),oleh},now);
        console.log(r.sudah?`${r.pesanan.referensi} was already cancelled.`:`${r.pesanan.referensi} cancelled.`);
        return 0;
      }
      case 'beri-pro': {
        if(!arg[0])throw new Error('email is required');
        if(!arg[1]||!/^\d+$/.test(arg[1]))throw new Error('months must be a whole number (1 to 36)');
        const r=await beriPro(db,arg[0],Number(arg[1]),{catatan:wajibCatatan(),oleh,...flag.referensi?{referensi:flag.referensi}:{}},now);
        console.log(r.sudah?`Reference already recorded; nothing granted. That grant runs ${tgl(r.mulai)} -> ${tgl(r.sampai)}.`
          :`Pro granted to ${r.akun.email}: ${tgl(r.mulai)} -> ${tgl(r.sampai)}.`);
        return 0;
      }
      case 'beri-seumur-hidup': {
        if(!arg[0])throw new Error('email is required');
        const r=await beriSeumurHidup(db,arg[0],{catatan:wajibCatatan(),oleh,...flag.referensi?{referensi:flag.referensi}:{},...flag.lembaga?{lembagaId:flag.lembaga}:{}},now);
        console.log(r.sudah?'Reference already recorded; nothing granted.'
          :`Lifetime seat granted to ${r.akun.email}.${r.lembaga?` ${r.bonus} bonus credits added to ${r.lembaga.nama}.`:' No institution to credit the bonus to.'}`);
        return 0;
      }
      default:
        console.error(`Unknown command "${perintah}".\n${PENGGUNAAN}`);return 1;
    }
  } catch(e) {
    if(e instanceof AppError){
      const pesan:Record<string,string>={TIDAK_DITEMUKAN:'Not found (no such account, or no manual order with that reference).',
        REFERENSI_TIDAK_VALID:'A reference looks like BD-7K3QX9.',
        PESANAN_TIDAK_MENUNGGU:`That order is not waiting (status ${String(e.detail?.status??'?')}).`,
        SUDAH_SEUMUR_HIDUP:"That account already holds the founders' lifetime seat.",
        KURSI_HABIS:"The founders' lifetime seats are all taken.",
        REFERENSI_SUDAH_DIPAKAI:'That reference was already used for a different grant.',
        LEMBAGA_BUKAN_MILIK:'That institution is not owned by this account (or is a demo).',
        INPUT_TIDAK_VALID:'Invalid input.'};
      console.error(pesan[e.code]??e.code);
    } else if(e&&typeof e==='object'&&'issues' in e) console.error(`Invalid input: ${(e as {issues:{path:unknown[];message:string}[]}).issues.map(i=>`${i.path.join('.')||'value'} ${i.message}`).join('; ')}`);
    else console.error(e instanceof Error?e.message:String(e));
    return 1;
  } finally {await db.end();}
}

process.exitCode=await main();

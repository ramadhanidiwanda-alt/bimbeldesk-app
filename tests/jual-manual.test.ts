import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { FakeMidtrans } from '../packages/midtrans/src/fake.js';
import { KATALOG,KURSI_SEUMUR_HIDUP } from '../packages/modules/src/katalog.js';
import { batalkanPesananManual,bacaKontakPenjualan,buatReferensi,EMAIL_PENJUALAN_BAWAAN,kodeMidtrans,POLA_REFERENSI,rapikanReferensi,sapuPesanan,tandaiDibayar } from '../packages/modules/src/langganan.js';
import { beriPro,beriSeumurHidup,cariAkun,daftarPesananManual } from '../packages/modules/src/operator-paket.js';
import { saldoKredit } from '../packages/modules/src/kredit.js';
import { bacaKonfigurasiBilling } from '../apps/api/src/konfigurasi-billing.js';

/*
 * Selling without Midtrans (owner, 10 December 2026): billing on with no Midtrans keys, manual orders
 * with a reference code, the operator confirming them (tandai-dibayar) or granting plans directly,
 * and the Midtrans paths leaving manual orders alone.
 */
const db=await freshDb();
after(()=>db.end());

const WA='6281234567890';
const wa=testApi(db,{berbayar:true,midtrans:null,penjualan:{whatsapp:WA,email:'jual@contoh.id'}});
const surel=testApi(db,{berbayar:true});
const mt=new FakeMidtrans();
const denganMidtrans=testApi(db,{berbayar:true,midtrans:mt});
const OLEH='tester';

const penggunaId=async(c:Client)=>(await db.query<{pengguna_id:string}>(`SELECT pengguna_id FROM sesi_login WHERE token=$1`,[c.token()])).rows[0]!.pengguna_id;
const emailDari=async(c:Client)=>(await c.ok('GET','/api/saya')).email as string;
const hak=async(id:string)=>(await db.query<{jenis:string;mulai:Date;sampai:Date|null;catatan:string|null;dicatat_oleh:string|null;pesanan_id:string|null}>(
  'SELECT jenis,mulai,sampai,catatan,dicatat_oleh,pesanan_id FROM hak_paket WHERE pengguna_id=$1 ORDER BY id',[id])).rows;
const status=async(id:string)=>(await db.query<{status:string;alasan_tinjau:string|null}>('SELECT status,alasan_tinjau FROM pesanan WHERE id=$1',[id])).rows[0]!;
const iso=(d:Date|null|undefined)=>d?.toISOString();

test('billing on without Midtrans serves the catalogue in WhatsApp mode', async()=>{
  const c=await daftarLembaga(wa.app);
  assert.equal((await c.ok('GET','/api/saya')).berbayar,true);
  const info=await c.ok('GET','/api/langganan');
  assert.deepEqual(info.pembayaran,{mode:'whatsapp',whatsapp:WA,email:'jual@contoh.id'});
  assert.equal(info.midtrans,null);
  assert.equal(info.bisaBeli,true);
  assert.deepEqual(info.menunggu,[]);
  assert.equal(info.katalog.find((p:{id:string})=>p.id==='seumur_hidup').harga,499_000);
  assert.equal(info.katalog.find((p:{id:string})=>p.id==='seumur_hidup').kredit,100);
});

test('without SALES_WHATSAPP the contact is the support email', async()=>{
  const c=await daftarLembaga(surel.app);
  assert.deepEqual((await c.ok('GET','/api/langganan')).pembayaran,{mode:'email',whatsapp:null,email:EMAIL_PENJUALAN_BAWAAN});
  const mk=testApi(db,{berbayar:true,email:{alamatBalas:'bantuan@contoh.id'}});
  const d=await daftarLembaga(mk.app);
  assert.equal((await d.ok('GET','/api/langganan')).pembayaran.email,'bantuan@contoh.id');
  // Midtrans configured: Midtrans mode, whatever the contact.
  const e=await daftarLembaga(denganMidtrans.app);
  assert.equal((await e.ok('GET','/api/langganan')).pembayaran.mode,'midtrans');
});

test('a manual order gets a reference code, is reused, and waits', async()=>{
  const c=await daftarLembaga(wa.app);
  const o=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
  assert.equal(o.metode,'manual');
  assert.match(o.referensi,POLA_REFERENSI);
  assert.equal(o.token,null);
  assert.equal(o.status,'menunggu');
  assert.equal(o.jumlah,KATALOG.pro_bulanan.harga);
  const lagi=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
  assert.equal(lagi.id,o.id,'a second tap hands back the same order');
  const lain=await c.ok('POST','/api/langganan/pesanan',{produk:'kredit_kecil'});
  assert.notEqual(lain.referensi,o.referensi);
  const info=await c.ok('GET','/api/langganan');
  assert.deepEqual(info.menunggu.map((p:{referensi:string})=>p.referensi).sort(),[o.referensi,lain.referensi].sort());
  const dibaca=await c.ok('GET',`/api/langganan/pesanan/${o.id}`);
  assert.equal(dibaca.status,'menunggu');
  assert.equal(dibaca.referensi,o.referensi);
  // A week later a new tap makes a new order; the old one still waits for the operator.
  wa.clock.set('2026-12-17T03:00:00Z');
  try{
    const baru=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
    assert.notEqual(baru.id,o.id);
    assert.equal((await status(o.id)).status,'menunggu');
  }finally{wa.clock.set('2026-12-09T03:00:00Z');}
  // Demo institutions cannot buy, by message either.
  const demo=new Client(wa.app);
  await demo.ok('POST','/api/auth/demo',{});
  assert.equal((await demo.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'})).body.error,'DEMO_TIDAK_BISA_BELI');
});

test('reference codes: format, unambiguous letters, tidy input', ()=>{
  for(let i=0;i<200;i++){const r=buatReferensi();assert.match(r,POLA_REFERENSI);assert.doesNotMatch(r.slice(3),/[01IOLSZBUV258]/);}
  assert.equal(rapikanReferensi(' bd-7k3qx9 '),'BD-7K3QX9');
  assert.equal(rapikanReferensi('BD 7K3QX9'),'BD-7K3QX9');
  assert.equal(rapikanReferensi('7K3QX9'),null);
  assert.equal(rapikanReferensi('BD-7K3'),null);
});

test('the Midtrans webhook, return page and sweep never touch manual orders', async()=>{
  const c=await daftarLembaga(wa.app);
  const o=await c.ok('POST','/api/langganan/pesanan',{produk:'kredit_kecil'});
  const sebelum=mt.panggilanStatus;
  // Even if Midtrans says it is settled, a notification naming it is not ours to act on.
  mt.atur(kodeMidtrans(o.id),'settlement',o.jumlah);
  const r=await denganMidtrans.app.inject({method:'POST',url:'/api/publik/midtrans/notifikasi',headers:{'content-type':'application/json'},
    payload:JSON.stringify(mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah))});
  assert.equal(r.statusCode,200);
  assert.equal(r.json().pesanan,null);
  // The sweep, long after: nothing asked, nothing expired.
  assert.equal(await sapuPesanan(db,mt,new Date('2027-02-01T00:00:00Z')),0);
  // The return page on an API that has Midtrans.
  const sesi=new Client(denganMidtrans.app);sesi.cookie=c.cookie;
  assert.equal((await sesi.ok('GET',`/api/langganan/pesanan/${o.id}`)).status,'menunggu');
  assert.equal(mt.panggilanStatus,sebelum);
  assert.equal((await status(o.id)).status,'menunggu');
  assert.equal(await saldoKredit(db,(await c.ok('GET','/api/saya')).id),0);
});

test('tandai-dibayar grants exactly the order, once', async()=>{
  const c=await daftarLembaga(wa.app);
  const id=await penggunaId(c);
  const lembagaId=(await c.ok('GET','/api/saya')).id as string;
  const pro=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_tahunan'});
  const now=new Date('2026-12-10T05:00:00Z');
  const r=await tandaiDibayar(db,pro.referensi.toLowerCase(),{catatan:'BCA transfer 10 Dec',oleh:OLEH},now);
  assert.equal(r.sudah,false);
  assert.equal(r.pesanan.status,'dibayar');
  let h=await hak(id);
  assert.equal(h.length,1);
  assert.equal(iso(h[0]!.mulai),now.toISOString());
  assert.equal(iso(h[0]!.sampai),'2027-12-10T05:00:00.000Z');
  assert.equal(h[0]!.pesanan_id,pro.id);
  assert.equal(h[0]!.dicatat_oleh,OLEH);
  assert.match(h[0]!.catatan!,new RegExp(`BCA transfer 10 Dec \\(${pro.referensi}\\)`));
  const lagi=await tandaiDibayar(db,pro.referensi,{catatan:'again',oleh:OLEH},now);
  assert.equal(lagi.sudah,true);
  assert.equal((await hak(id)).length,1,'idempotent');
  const o=(await db.query<{dikonfirmasi_oleh:string;catatan_konfirmasi:string}>('SELECT dikonfirmasi_oleh,catatan_konfirmasi FROM pesanan WHERE id=$1',[pro.id])).rows[0]!;
  assert.deepEqual(o,{dikonfirmasi_oleh:OLEH,catatan_konfirmasi:'BCA transfer 10 Dec'});
  // Credit packs go the same way: credited to the institution the order came from, once.
  const k=await c.ok('POST','/api/langganan/pesanan',{produk:'kredit_sedang'});
  await tandaiDibayar(db,k.referensi,{catatan:'BRI transfer',oleh:OLEH},now);
  await tandaiDibayar(db,k.referensi,{catatan:'BRI transfer',oleh:OLEH},now);
  assert.equal(await saldoKredit(db,lembagaId),KATALOG.kredit_sedang.kredit);
  // The lifetime seat: granted with its bonus credit; Pro already held does not matter.
  const s=await c.ok('POST','/api/langganan/pesanan',{produk:'seumur_hidup'});
  await tandaiDibayar(db,s.referensi,{catatan:'Mandiri transfer',oleh:OLEH},now);
  h=await hak(id);
  assert.equal(h.at(-1)!.jenis,'seumur_hidup');
  assert.equal(await saldoKredit(db,lembagaId),KATALOG.kredit_sedang.kredit!+KATALOG.seumur_hidup.kredit!);
  assert.equal((await c.ok('GET','/api/langganan')).paket.jenis,'seumur_hidup');
  // Unknown and malformed references.
  await assert.rejects(tandaiDibayar(db,'BD-AAAAAA',{catatan:'x x x',oleh:OLEH},now),{code:'TIDAK_DITEMUKAN'});
  await assert.rejects(tandaiDibayar(db,'nonsense',{catatan:'x x x',oleh:OLEH},now),{code:'REFERENSI_TIDAK_VALID'});
  await assert.rejects(tandaiDibayar(db,s.referensi,{catatan:'',oleh:OLEH},now));
});

test('a cancelled manual order cannot be confirmed; a paid one cannot be cancelled', async()=>{
  const c=await daftarLembaga(wa.app);
  const o=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
  const now=new Date('2026-12-10T05:00:00Z');
  assert.equal((await batalkanPesananManual(db,o.referensi,{catatan:'changed their mind',oleh:OLEH},now)).pesanan.status,'dibatalkan');
  assert.equal((await batalkanPesananManual(db,o.referensi,{catatan:'changed their mind',oleh:OLEH},now)).sudah,true);
  await assert.rejects(tandaiDibayar(db,o.referensi,{catatan:'late transfer',oleh:OLEH},now),{code:'PESANAN_TIDAK_MENUNGGU'});
  const p=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
  await tandaiDibayar(db,p.referensi,{catatan:'paid',oleh:OLEH},now);
  await assert.rejects(batalkanPesananManual(db,p.referensi,{catatan:'oops',oleh:OLEH},now),{code:'PESANAN_TIDAK_MENUNGGU'});
  const daftar=await daftarPesananManual(db,{status:'dibatalkan'});
  assert.ok(daftar.some(x=>x.referensi===o.referensi&&x.email.endsWith('@contoh.id')));
  assert.ok(daftar.every(x=>x.status==='dibatalkan'&&x.metode==='manual'));
});

test('beri-pro: extends the current Pro, continues through the grace period, starts anew after it', async()=>{
  const c=await daftarLembaga(wa.app);
  const email=await emailDari(c);
  const id=await penggunaId(c);
  const t0=new Date('2026-12-10T00:00:00Z');
  const a=await beriPro(db,email,1,{catatan:'launch gift',oleh:OLEH},t0);
  assert.equal(iso(a.mulai),'2026-12-10T00:00:00.000Z');
  assert.equal(iso(a.sampai),'2027-01-10T00:00:00.000Z');
  // While Pro runs: from its end.
  const b=await beriPro(db,email,2,{catatan:'paid by phone',oleh:OLEH,referensi:'TRX-1'},new Date('2026-12-20T00:00:00Z'));
  assert.equal(iso(b.mulai),'2027-01-10T00:00:00.000Z');
  assert.equal(iso(b.sampai),'2027-03-10T00:00:00.000Z');
  // The same reference again grants nothing.
  const ulang=await beriPro(db,email,2,{catatan:'paid by phone',oleh:OLEH,referensi:'TRX-1'},new Date('2026-12-21T00:00:00Z'));
  assert.equal(ulang.sudah,true);
  assert.equal((await hak(id)).length,2);
  // Two days after the end (inside the 3-day grace): continues from the old end.
  const c2=await beriPro(db,email,1,{catatan:'renewed late',oleh:OLEH},new Date('2027-03-12T00:00:00Z'));
  assert.equal(iso(c2.mulai),'2027-03-10T00:00:00.000Z');
  assert.equal(iso(c2.sampai),'2027-04-10T00:00:00.000Z');
  // After the grace: from now.
  const d=await beriPro(db,email,1,{catatan:'came back',oleh:OLEH},new Date('2027-04-14T00:00:00Z'));
  assert.equal(iso(d.mulai),'2027-04-14T00:00:00.000Z');
  const h=await hak(id);
  assert.ok(h.every(x=>x.dicatat_oleh===OLEH&&x.catatan&&x.pesanan_id===null));
  // Who, why, and the plan seen through the app.
  const akun=await cariAkun(db,email.toUpperCase(),new Date('2027-05-15T00:00:00Z'));
  assert.equal(akun.paket.jenis,'pro');
  assert.equal(akun.paket.dalamTenggang,true,'ended 14 May, grace until 17 May');
  assert.equal((await cariAkun(db,email,new Date('2027-05-18T00:00:00Z'))).paket.jenis,'gratis');
  assert.equal(akun.hak.length,4);
  assert.equal(akun.lembaga[0]!.peran,'owner');
  await assert.rejects(beriPro(db,email,0,{catatan:'zero',oleh:OLEH},t0),{code:'INPUT_TIDAK_VALID'});
  await assert.rejects(beriPro(db,'nobody@contoh.id',1,{catatan:'who',oleh:OLEH},t0),{code:'TIDAK_DITEMUKAN'});
  await assert.rejects(beriPro(db,email,1,{catatan:'',oleh:OLEH},t0));
});

test('a Midtrans Pro payment follows the same grace rule', async()=>{
  const c=await daftarLembaga(denganMidtrans.app);
  const email=await emailDari(c);
  await beriPro(db,email,1,{catatan:'start',oleh:OLEH},new Date('2026-11-07T03:00:00Z'));
  // Pro ended 7 Dec 03:00; the clock reads 9 Dec 03:00, inside the grace.
  const o=await c.ok('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
  mt.atur(kodeMidtrans(o.id),'settlement',o.jumlah);
  await denganMidtrans.app.inject({method:'POST',url:'/api/publik/midtrans/notifikasi',headers:{'content-type':'application/json'},
    payload:JSON.stringify(mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah))});
  const h=await hak(await penggunaId(c));
  assert.equal(iso(h[1]!.mulai),'2026-12-07T03:00:00.000Z');
  assert.equal(iso(h[1]!.sampai),'2027-01-07T03:00:00.000Z');
});

test('beri-seumur-hidup: bonus once to the chosen or first institution, no Pro after it', async()=>{
  const c=await daftarLembaga(wa.app);
  const email=await emailDari(c);
  const pertama=(await c.ok('GET','/api/saya')).id as string;
  const cabang=await c.ok('POST','/api/cabang',{nama:'Cabang Dua'}).catch(()=>null);
  const now=new Date('2026-12-10T00:00:00Z');
  await assert.rejects(beriSeumurHidup(db,email,{catatan:'deal',oleh:OLEH,lembagaId:'00000000-0000-4000-8000-000000000000'},now),{code:'LEMBAGA_BUKAN_MILIK'});
  const r=await beriSeumurHidup(db,email,{catatan:'founder deal',oleh:OLEH,referensi:'TRX-LIFE-1'},now);
  assert.equal(r.lembaga?.id,pertama);
  assert.equal(r.bonus,KATALOG.seumur_hidup.kredit);
  assert.equal(await saldoKredit(db,pertama),KATALOG.seumur_hidup.kredit);
  assert.equal((await beriSeumurHidup(db,email,{catatan:'founder deal',oleh:OLEH,referensi:'TRX-LIFE-1'},now)).sudah,true);
  await assert.rejects(beriSeumurHidup(db,email,{catatan:'again',oleh:OLEH},now),{code:'SUDAH_SEUMUR_HIDUP'});
  assert.equal(await saldoKredit(db,pertama),KATALOG.seumur_hidup.kredit,'bonus once');
  // Lifetime is the paid basics; Pro adds the premium services, so a lifetime holder can still get Pro.
  const pro=await beriPro(db,email,1,{catatan:'pro on top',oleh:OLEH},now);
  assert.equal(pro.sudah,false);
  if(cabang?.id)assert.equal(await saldoKredit(db,cabang.id),0);
  // A Pro owner with a branch picks the branch for the bonus.
  const p=await daftarLembaga(wa.app);
  const pEmail=await emailDari(p);
  await beriPro(db,pEmail,1,{catatan:'pro first',oleh:OLEH},new Date('2026-12-09T00:00:00Z'));
  const dua=await p.ok('POST','/api/cabang',{nama:'Cabang Dua'});
  const pilih=await beriSeumurHidup(db,pEmail,{catatan:'upgrade',oleh:OLEH,lembagaId:dua.id},now);
  assert.equal(pilih.lembaga?.id,dua.id);
  assert.equal(await saldoKredit(db,dua.id),KATALOG.seumur_hidup.kredit);
  // A reference used for another account is refused rather than read as "already done".
  const lain=await daftarLembaga(wa.app);
  await assert.rejects(beriSeumurHidup(db,await emailDari(lain),{catatan:'deal',oleh:OLEH,referensi:'TRX-LIFE-1'},now),{code:'REFERENSI_SUDAH_DIPAKAI'});
});

test('the seat cap holds for direct grants and for confirmed manual orders', async()=>{
  const a=await daftarLembaga(wa.app);
  const b=await daftarLembaga(wa.app);
  const ob=await b.ok('POST','/api/langganan/pesanan',{produk:'seumur_hidup'});
  const terjual=(await db.query<{n:number}>(`SELECT count(*)::int AS n FROM hak_paket WHERE jenis='seumur_hidup'`)).rows[0]!.n;
  await db.query(`WITH p AS (INSERT INTO pengguna(email,nama) SELECT 'kursi'||g||'@contoh.id','Kursi '||g FROM generate_series(1,$1) g RETURNING id)
    INSERT INTO hak_paket(pengguna_id,jenis,mulai,catatan) SELECT id,'seumur_hidup',now(),'test seat' FROM p`,[KURSI_SEUMUR_HIDUP-terjual]);
  const now=new Date('2026-12-10T00:00:00Z');
  await assert.rejects(beriSeumurHidup(db,await emailDari(a),{catatan:'too late',oleh:OLEH},now),{code:'KURSI_HABIS'});
  const r=await tandaiDibayar(db,ob.referensi,{catatan:'paid after sell-out',oleh:OLEH},now);
  assert.equal(r.pesanan.status,'perlu_tinjau');
  assert.deepEqual(await status(ob.id),{status:'perlu_tinjau',alasan_tinjau:'KURSI_HABIS'});
  assert.deepEqual(await hak(await penggunaId(b)),[]);
  assert.equal((await b.req('POST','/api/langganan/pesanan',{produk:'seumur_hidup'})).body.error,'KURSI_HABIS');
});

test('startup: SALES_WHATSAPP is validated; billing starts without Midtrans; Midtrans must be whole', ()=>{
  assert.deepEqual(bacaKontakPenjualan({SALES_WHATSAPP:' 6281234567890 '}),{whatsapp:'6281234567890',email:EMAIL_PENJUALAN_BAWAAN});
  assert.deepEqual(bacaKontakPenjualan({MAILKETING_SUPPORT_EMAIL:'cs@contoh.id'}),{whatsapp:null,email:'cs@contoh.id'});
  for(const salah of ['+6281234567890','081234567890','62 812 3456 7890','62812','6281234567890123'])
    assert.throws(()=>bacaKontakPenjualan({SALES_WHATSAPP:salah}),/SALES_WHATSAPP/,salah);
  assert.throws(()=>bacaKontakPenjualan({MAILKETING_SUPPORT_EMAIL:'bukan-email'}),/MAILKETING_SUPPORT_EMAIL/);
  const k=bacaKonfigurasiBilling({BILLING_ENABLED:'true',NODE_ENV:'production',SALES_WHATSAPP:WA});
  assert.equal(k.berbayar,true);
  assert.equal(k.midtrans,null);
  assert.equal(k.penjualan.whatsapp,WA);
  assert.throws(()=>bacaKonfigurasiBilling({BILLING_ENABLED:'true',MIDTRANS_SERVER_KEY:'Mid-server-abcdefghij'}),/MIDTRANS_KEYS_INCOMPLETE/);
  assert.throws(()=>bacaKonfigurasiBilling({BILLING_ENABLED:'true',MIDTRANS_SERVER_KEY:'SB-Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'SB-Mid-client-abcdefghij',MIDTRANS_PRODUCTION:'true'}),/MIDTRANS_KEY_MODE_MISMATCH/);
  // Billing in production with sandbox keys would take no real money.
  assert.throws(()=>bacaKonfigurasiBilling({BILLING_ENABLED:'true',NODE_ENV:'production',MIDTRANS_SERVER_KEY:'SB-Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'SB-Mid-client-abcdefghij'}),/production Midtrans keys/);
  // Development keeps the sandbox.
  assert.equal(bacaKonfigurasiBilling({BILLING_ENABLED:'true',MIDTRANS_SERVER_KEY:'SB-Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'SB-Mid-client-abcdefghij'}).midtrans?.produksi,false);
});

test('the API process refuses a malformed SALES_WHATSAPP and gets past billing without Midtrans', ()=>{
  const jalan=(extra:Record<string,string>)=>spawnSync(process.execPath,['--import','tsx','apps/api/src/main.ts'],{encoding:'utf8',timeout:30_000,
    env:{PATH:process.env.PATH,DATABASE_URL:'postgres://tidak-dipakai@127.0.0.1:1/x',BILLING_ENABLED:'true',...extra}});
  const salah=jalan({SALES_WHATSAPP:'0812-345'});
  assert.notEqual(salah.status,0);
  assert.match(salah.stderr,/SALES_WHATSAPP must be digits/);
  // With a valid number and no Midtrans keys the configuration passes; it then fails only on the database.
  const baik=jalan({SALES_WHATSAPP:WA});
  assert.notEqual(baik.status,0);
  assert.doesNotMatch(baik.stderr,/SALES_WHATSAPP|MIDTRANS|BILLING_ENABLED/);
  assert.match(baik.stderr,/ECONNREFUSED|connect/);
});

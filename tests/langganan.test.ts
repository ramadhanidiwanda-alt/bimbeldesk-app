import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { FakeMidtrans } from '../packages/midtrans/src/fake.js';
import { MidtransClient,MidtransError,readMidtransConfig,tandaTangan } from '../packages/midtrans/src/client.js';
import { KATALOG,KURSI_SEUMUR_HIDUP } from '../packages/modules/src/katalog.js';
import { kodeMidtrans,paketPengguna,sapuPesanan } from '../packages/modules/src/langganan.js';
import { saldoKredit } from '../packages/modules/src/kredit.js';

/*
 * Paying BimbelDesk (decision 0006): the catalogue behind BILLING_ENABLED, orders through a fake
 * Midtrans (no network), the webhook, fulfilment of each product and the branch gate.
 */
const db=await freshDb();
after(()=>db.end());

const mt=new FakeMidtrans();
const on=testApi(db,{berbayar:true,midtrans:mt});
const off=testApi(db,{midtrans:mt});

const kirimNotifikasi=(app:typeof on.app,body:unknown)=>app.inject({method:'POST',url:'/api/publik/midtrans/notifikasi',
  headers:{'content-type':'application/json'},payload:JSON.stringify(body)});
const penggunaId=async(c:Client)=>(await db.query<{pengguna_id:string}>(`SELECT pengguna_id FROM sesi_login WHERE token=$1`,[c.token()])).rows[0]!.pengguna_id;
const hak=async(c:Client)=>(await db.query<{jenis:string;mulai:Date;sampai:Date|null}>('SELECT jenis,mulai,sampai FROM hak_paket WHERE pengguna_id=$1 ORDER BY id',[await penggunaId(c)])).rows;

/** Pays an order the way Midtrans would: the status API says settled, then the signed notification arrives. */
async function bayar(id:string,jumlah:number,status='settlement') {
  mt.atur(kodeMidtrans(id),status,jumlah);
  const r=await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(id),status,jumlah));
  assert.equal(r.statusCode,200,r.body);
  return r.json();
}
async function pesan(c:Client,produk:string) { return c.ok('POST','/api/langganan/pesanan',{produk}); }

test('flag off: plan and checkout routes answer 404 and the web is told to hide them', async()=>{
  const c=await daftarLembaga(off.app);
  assert.equal((await c.ok('GET','/api/saya')).berbayar,false);
  assert.equal((await c.req('GET','/api/langganan')).status,404);
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'})).status,404);
  assert.equal((await c.req('GET','/api/langganan/pesanan/00000000-0000-4000-8000-000000000000')).status,404);
  assert.equal(mt.dibuat.length,0);
});

test('flag off: the webhook still verifies and records notifications', async()=>{
  const sebelum=(await db.query<{n:number}>('SELECT count(*)::int AS n FROM notifikasi_midtrans')).rows[0]!.n;
  const r=await kirimNotifikasi(off.app,mt.notifikasi('bd-bukan-pesanan','settlement',1000));
  assert.equal(r.statusCode,200);
  assert.deepEqual(r.json(),{diterima:true,pesanan:null});
  const salah=await kirimNotifikasi(off.app,mt.notifikasi('bd-bukan-pesanan','settlement',1000,'kunci-lain-kunci-lain'));
  assert.equal(salah.statusCode,401);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM notifikasi_midtrans')).rows[0]!.n,sebelum+1);
  // Without Midtrans configured there is nothing to verify with.
  const tanpa=testApi(db,{});
  assert.equal((await kirimNotifikasi(tanpa.app,mt.notifikasi('x','settlement',1))).statusCode,503);
});

test('catalogue: plan, products, seats left and Snap settings; owner only', async()=>{
  const c=await daftarLembaga(on.app);
  assert.equal((await c.ok('GET','/api/saya')).berbayar,true);
  const info=await c.ok('GET','/api/langganan');
  assert.deepEqual(info.paket,{jenis:'gratis'});
  assert.deepEqual(info.katalog.map((p:{id:string})=>p.id),['pro_bulanan','pro_tahunan','seumur_hidup','kredit_kecil','kredit_sedang','kredit_besar']);
  assert.equal(info.kursi.total,KURSI_SEUMUR_HIDUP);
  assert.equal(info.kursi.sisa,KURSI_SEUMUR_HIDUP);
  assert.deepEqual(info.lembaga,{dimiliki:1,gratis:1});
  assert.equal(info.midtrans.clientKey,mt.clientKey);
  assert.equal(info.midtrans.snapJs,'https://app.sandbox.midtrans.com/snap/snap.js');
  // The own logo is built now (logo.ts): it is a plan row, no longer "coming soon".
  assert.ok(!info.fiturSegera.includes('logo'));
  // Export is built too (ekspor.ts): gated as a Pro feature, no longer "coming soon".
  assert.ok(!info.fiturSegera.includes('ekspor'));
  const email=`adm-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Admin',email,sandi:'rahasia-123',peran:'admin'});
  const admin=new Client(on.app);
  await admin.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await admin.req('GET','/api/langganan')).status,403);
  assert.equal((await admin.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'})).status,403);
});

test('create order: Snap request, reuse of an open order, validation, demo refused', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  assert.equal(o.status,'menunggu');
  assert.equal(o.jumlah,KATALOG.pro_bulanan.harga);
  assert.match(o.redirectUrl,/^https:\/\/app\.sandbox\.midtrans\.com\/snap\/v4\/redirection\//);
  const snap=mt.dibuat.at(-1)!;
  const td=snap.permintaan.transaction_details as {order_id:string;gross_amount:number};
  assert.equal(td.order_id,`bd-${o.id}`);
  assert.equal(td.gross_amount,KATALOG.pro_bulanan.harga);
  assert.equal((snap.permintaan.callbacks as {finish:string}).finish,`https://les.test/checkout/selesai?pesanan=${o.id}`);
  assert.equal(snap.urlNotifikasi,'https://les.test/api/publik/midtrans/notifikasi');
  // A double tap hands back the same order.
  const lagi=await pesan(c,'pro_bulanan');
  assert.equal(lagi.id,o.id);assert.equal(lagi.token,o.token);
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'emas'})).status,400);
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan',jumlah:1})).status,400);
  const demo=new Client(on.app);
  await demo.ok('POST','/api/auth/demo');
  assert.equal((await demo.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'})).body.error,'DEMO_TIDAK_BISA_BELI');
});

test('orders are isolated per account and institution', async()=>{
  const a=await daftarLembaga(on.app);
  const b=await daftarLembaga(on.app);
  const o=await pesan(a,'kredit_kecil');
  assert.equal((await b.req('GET',`/api/langganan/pesanan/${o.id}`)).status,404);
  assert.equal((await a.req('GET',`/api/langganan/pesanan/${o.id}`)).status,200);
  assert.equal((await new Client(on.app).req('GET',`/api/langganan/pesanan/${o.id}`)).status,401);
  assert.equal((await a.req('GET','/api/langganan/pesanan/bukan-uuid')).status,404);
});

test('Snap failing to start marks the order failed and says so', async()=>{
  const c=await daftarLembaga(on.app);
  mt.gagalBuat=true;
  try{
    const r=await c.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'});
    assert.equal(r.status,503);assert.equal(r.body.error,'PEMBAYARAN_GAGAL_DIMULAI');
  }finally{mt.gagalBuat=false;}
  const p=(await db.query<{status:string}>(`SELECT status FROM pesanan WHERE pengguna_id=$1`,[await penggunaId(c)])).rows;
  assert.deepEqual(p.map(x=>x.status),['gagal']);
});

test('webhook: malformed bodies and wrong signatures are refused and not logged', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  const sebelum=(await db.query<{n:number}>('SELECT count(*)::int AS n FROM notifikasi_midtrans')).rows[0]!.n;
  mt.atur(kodeMidtrans(o.id),'settlement',o.jumlah);
  const palsu=mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah,'bukan-server-key-kita');
  assert.equal((await kirimNotifikasi(on.app,palsu)).statusCode,401);
  // A valid signature over a different amount does not cover the tampered amount.
  const ubah={...mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah),gross_amount:'1.00'};
  assert.equal((await kirimNotifikasi(on.app,ubah)).statusCode,401);
  assert.equal((await kirimNotifikasi(on.app,{order_id:'x'})).statusCode,400);
  assert.equal((await on.app.inject({method:'POST',url:'/api/publik/midtrans/notifikasi',headers:{'content-type':'application/json'},payload:'{bukan json'})).statusCode,400);
  assert.equal((await db.query<{n:number}>('SELECT count(*)::int AS n FROM notifikasi_midtrans')).rows[0]!.n,sebelum);
  assert.deepEqual(await hak(c),[]);
  assert.equal((await c.ok('GET',`/api/langganan/pesanan/${o.id}`)).status,'dibayar','the return page still settles it through the status API');
});

test('a notification is only a nudge: the status API decides', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  // Signed "settlement", but Midtrans' status API still says pending.
  mt.atur(kodeMidtrans(o.id),'pending',o.jumlah);
  const r=await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah));
  assert.equal(r.statusCode,200);
  assert.equal(r.json().status,'menunggu');
  assert.deepEqual(await hak(c),[]);
  const log=(await db.query<{status_dilaporkan:string;pesanan_id:string}>('SELECT status_dilaporkan,pesanan_id FROM notifikasi_midtrans WHERE order_id=$1',[kodeMidtrans(o.id)])).rows;
  assert.deepEqual(log,[{status_dilaporkan:'settlement',pesanan_id:o.id}]);
  // Midtrans has no record of it at all: nothing changes either.
  mt.statusPesanan.delete(kodeMidtrans(o.id));
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah))).json().status,'menunggu');
  assert.equal((await bayar(o.id,o.jumlah)).status,'dibayar');
  assert.equal((await hak(c)).length,1);
});

test('Pro: repeated notifications fulfil once; purchases extend from the later of now and the current end', async()=>{
  const c=await daftarLembaga(on.app);
  const t0=on.clock.now();
  const o1=await pesan(c,'pro_bulanan');
  for(let i=0;i<3;i++)await bayar(o1.id,o1.jumlah);
  let h=await hak(c);
  assert.equal(h.length,1,'three notifications, one grant');
  assert.equal(h[0]!.mulai.toISOString(),t0.toISOString());
  assert.equal(h[0]!.sampai!.toISOString(),'2027-01-09T03:00:00.000Z');
  assert.equal((await c.ok('GET','/api/langganan')).paket.sampai,'2027-01-09T03:00:00.000Z');
  // Bought again while Pro runs: the new month starts where the current one ends.
  const o2=await pesan(c,'pro_bulanan');
  await bayar(o2.id,o2.jumlah);
  h=await hak(c);
  assert.equal(h[1]!.mulai.toISOString(),'2027-01-09T03:00:00.000Z');
  assert.equal(h[1]!.sampai!.toISOString(),'2027-02-09T03:00:00.000Z');
  // Twelve months on top of that.
  const o3=await pesan(c,'pro_tahunan');
  await bayar(o3.id,o3.jumlah);
  assert.equal((await hak(c))[2]!.sampai!.toISOString(),'2028-02-09T03:00:00.000Z');
  // After it has run out, a new purchase starts from the payment time.
  on.clock.set('2028-03-01T00:00:00Z');
  try{
    assert.deepEqual(await paketPengguna(db,await penggunaId(c),on.clock.now()),{jenis:'gratis'});
    const o4=await pesan(c,'pro_bulanan');
    await bayar(o4.id,o4.jumlah);
    const h4=(await hak(c))[3]!;
    assert.equal(h4.mulai.toISOString(),'2028-03-01T00:00:00.000Z');
    assert.equal(h4.sampai!.toISOString(),'2028-04-01T00:00:00.000Z');
  }finally{on.clock.set('2026-12-09T03:00:00Z');}
  assert.equal((await db.query<{n:number}>(`SELECT count(*)::int AS n FROM pesanan WHERE pengguna_id=$1 AND status='dibayar' AND dibayar_pada IS NOT NULL`,[await penggunaId(c)])).rows[0]!.n,4);
});

test('expire, cancel and deny move the order; a later settlement is still fulfilled', async()=>{
  const c=await daftarLembaga(on.app);
  const a=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(a.id),'expire',a.jumlah);
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(a.id),'expire',a.jumlah))).json().status,'kedaluwarsa');
  const b=await pesan(c,'pro_tahunan');
  mt.atur(kodeMidtrans(b.id),'cancel',b.jumlah);
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(b.id),'cancel',b.jumlah))).json().status,'dibatalkan');
  const d=await pesan(c,'kredit_kecil');
  mt.atur(kodeMidtrans(d.id),'deny',d.jumlah);
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(d.id),'deny',d.jumlah))).json().status,'gagal');
  assert.deepEqual(await hak(c),[]);
  // Snap lets the buyer retry on the same order: a settlement after a denial is honoured.
  assert.equal((await bayar(a.id,a.jumlah)).status,'dibayar');
  assert.equal((await hak(c)).length,1);
  // Money that goes back after payment needs a person; the grant stays (append-only).
  mt.atur(kodeMidtrans(a.id),'refund',a.jumlah);
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(a.id),'refund',a.jumlah))).json().status,'perlu_tinjau');
  const r=(await db.query<{status:string;alasan_tinjau:string}>('SELECT status,alasan_tinjau FROM pesanan WHERE id=$1',[a.id])).rows[0]!;
  assert.deepEqual(r,{status:'perlu_tinjau',alasan_tinjau:'MIDTRANS_DANA_KEMBALI'});
  // An unpaid order Midtrans never heard of expires on its own once its page has closed.
  const e=await pesan(c,'pro_bulanan');
  on.clock.set('2026-12-10T05:00:00Z');
  try{assert.equal((await c.ok('GET',`/api/langganan/pesanan/${e.id}`)).status,'kedaluwarsa');}
  finally{on.clock.set('2026-12-09T03:00:00Z');}
});

test('a paid order that cannot be delivered waits for a person instead of failing forever', async()=>{
  const c=await daftarLembaga(on.app);
  const lembagaId=(await c.ok('GET','/api/saya')).id;
  const o=await pesan(c,'kredit_kecil');
  // The institution can no longer receive credit (tambahKredit refuses demo institutions).
  await db.query('UPDATE lembaga SET demo=true WHERE id=$1',[lembagaId]);
  try{
    assert.equal((await bayar(o.id,o.jumlah)).status,'perlu_tinjau');
    const r=(await db.query<{alasan_tinjau:string;dibayar:boolean}>('SELECT alasan_tinjau,dibayar_pada IS NOT NULL AS dibayar FROM pesanan WHERE id=$1',[o.id])).rows[0]!;
    assert.deepEqual(r,{alasan_tinjau:'PEMENUHAN_GAGAL',dibayar:true});
    assert.equal(await saldoKredit(db,lembagaId),0);
  }finally{await db.query('UPDATE lembaga SET demo=false WHERE id=$1',[lembagaId]);}
});

test('money returned before we fulfilled goes to a person, and a later settlement does not grant', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(o.id),'refund',o.jumlah);
  assert.equal((await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(o.id),'refund',o.jumlah))).json().status,'perlu_tinjau');
  assert.equal((await bayar(o.id,o.jumlah)).status,'perlu_tinjau');
  assert.deepEqual(await hak(c),[]);
});

test('a denied order paid later is found by the return page and by the worker sweep', async()=>{
  const c=await daftarLembaga(on.app);
  const a=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(a.id),'deny',a.jumlah);
  await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(a.id),'deny',a.jumlah));
  mt.atur(kodeMidtrans(a.id),'settlement',a.jumlah);
  on.clock.set('2026-12-09T03:00:20Z');
  try{assert.equal((await c.ok('GET',`/api/langganan/pesanan/${a.id}`)).status,'dibayar');}
  finally{on.clock.set('2026-12-09T03:00:00Z');}
  // No notification and nobody on the return page: the worker sweep settles it.
  const b=await pesan(c,'kredit_besar');
  mt.atur(kodeMidtrans(b.id),'settlement',b.jumlah);
  assert.equal(await sapuPesanan(db,mt,new Date('2026-12-09T03:02:00Z')),0,'too fresh to sweep');
  assert.ok(await sapuPesanan(db,mt,new Date('2026-12-09T03:10:00Z'))>=1);
  assert.equal((await db.query<{status:string}>('SELECT status FROM pesanan WHERE id=$1',[b.id])).rows[0]!.status,'dibayar');
});

test('the owner reads an order from another of their branches; two taps make one order', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_tahunan');
  await bayar(o.id,o.jumlah);
  const pertama=(await c.ok('GET','/api/saya')).id;
  const {id:cabang}=await c.ok('POST','/api/cabang',{nama:'Cabang Baca'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:cabang});
  assert.equal((await c.ok('GET',`/api/langganan/pesanan/${o.id}`)).status,'dibayar');
  const [x,y]=await Promise.all([c.req('POST','/api/langganan/pesanan',{produk:'kredit_kecil'}),c.req('POST','/api/langganan/pesanan',{produk:'kredit_kecil'})]);
  const ok=[x,y].filter(r=>r.status===200);
  assert.ok(ok.length>=1);
  if(ok.length===2)assert.equal(ok[0]!.body.id,ok[1]!.body.id);
  else assert.equal([x,y].find(r=>r.status!==200)!.body.error,'PESANAN_SEDANG_DIBUAT');
  assert.equal((await db.query<{n:number}>(`SELECT count(*)::int AS n FROM pesanan WHERE lembaga_id=$1 AND produk='kredit_kecil'`,[cabang])).rows[0]!.n,1);
  assert.notEqual(pertama,cabang);
});

test('amounts that disagree with the order are not fulfilled', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(o.id),'settlement',1000);
  const r=await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(o.id),'settlement',1000));
  assert.equal(r.json().status,'perlu_tinjau');
  assert.deepEqual(await hak(c),[]);
});

test('a payment in another currency is not fulfilled', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(o.id),'settlement',o.jumlah,{currency:'USD'});
  const r=await kirimNotifikasi(on.app,mt.notifikasi(kodeMidtrans(o.id),'settlement',o.jumlah));
  assert.equal(r.json().status,'perlu_tinjau');
  assert.deepEqual(await hak(c),[]);
});

test('a lifetime holder can still buy Pro, which adds the premium plan on top', async()=>{
  const c=await daftarLembaga(on.app);
  const pro=await pesan(c,'pro_bulanan');
  const seumur=await pesan(c,'seumur_hidup');
  await bayar(seumur.id,seumur.jumlah);
  const r=await bayar(pro.id,pro.jumlah);
  assert.equal(r.status,'dibayar');
  assert.deepEqual((await hak(c)).map(h=>h.jenis).sort(),['pro','seumur_hidup']);
  assert.equal((await c.ok('GET','/api/saya')).paket.jenis,'pro','Pro outranks lifetime while it runs');
});

test('the return page polls the status API, at most every 10 seconds', async()=>{
  const c=await daftarLembaga(on.app);
  const o=await pesan(c,'pro_bulanan');
  mt.atur(kodeMidtrans(o.id),'pending',o.jumlah);
  const awal=mt.panggilanStatus;
  assert.equal((await c.ok('GET',`/api/langganan/pesanan/${o.id}`)).status,'menunggu');
  assert.equal((await c.ok('GET',`/api/langganan/pesanan/${o.id}`)).status,'menunggu');
  assert.equal(mt.panggilanStatus,awal+1);
  mt.atur(kodeMidtrans(o.id),'settlement',o.jumlah);
  on.clock.set('2026-12-09T03:00:11Z');
  try{
    const r=await c.ok('GET',`/api/langganan/pesanan/${o.id}`);
    assert.equal(r.status,'dibayar');assert.equal(r.paket.jenis,'pro');assert.equal(r.metodeBayar,'qris');
  }finally{on.clock.set('2026-12-09T03:00:00Z');}
});

test('branch gate: free owners keep one institution with billing on; Pro or lifetime adds more', async()=>{
  const bebas=await daftarLembaga(off.app);
  await bebas.ok('POST','/api/cabang',{nama:'Cabang tanpa tagihan'});
  const c=await daftarLembaga(on.app);
  const r=await c.req('POST','/api/cabang',{nama:'Cabang Dua'});
  assert.equal(r.status,403);assert.equal(r.body.error,'PERLU_PRO');
  const o=await pesan(c,'pro_bulanan');
  await bayar(o.id,o.jumlah);
  await c.ok('POST','/api/cabang',{nama:'Cabang Dua'});
  await c.ok('POST','/api/cabang',{nama:'Cabang Tiga'});
  // Pro ran out: the branches stay, a new one is refused.
  on.clock.set('2027-02-01T00:00:00Z');
  try{
    assert.equal((await c.req('POST','/api/cabang',{nama:'Cabang Empat'})).body.error,'PERLU_PRO');
    assert.equal((await c.ok('GET','/api/saya')).lembagaSaya.length,3);
  }finally{on.clock.set('2026-12-09T03:00:00Z');}
});

test('credit packs add credit to the institution the owner bought from, once', async()=>{
  const c=await daftarLembaga(on.app);
  const lembagaId=(await c.ok('GET','/api/saya')).id;
  const o=await pesan(c,'kredit_sedang');
  for(let i=0;i<2;i++)await bayar(o.id,o.jumlah);
  assert.equal(await saldoKredit(db,lembagaId),KATALOG.kredit_sedang.kredit);
  const m=(await db.query<{jenis:string;referensi:string}>('SELECT jenis,referensi FROM mutasi_kredit WHERE lembaga_id=$1',[lembagaId])).rows;
  assert.deepEqual(m,[{jenis:'beli',referensi:kodeMidtrans(o.id)}]);
  assert.deepEqual(await hak(c),[],'credit buys no plan');
  // Credit packs are sold to Pro and lifetime holders too.
  const k=await pesan(c,'kredit_kecil');
  await bayar(k.id,k.jumlah);
  assert.equal(await saldoKredit(db,lembagaId),KATALOG.kredit_sedang.kredit!+KATALOG.kredit_kecil.kredit!);
});

test('lifetime seat: granted once, Pro no longer sold, branches allowed', async()=>{
  const c=await daftarLembaga(on.app);
  const sisaAwal=(await c.ok('GET','/api/langganan')).kursi.sisa;
  const o=await pesan(c,'seumur_hidup');
  assert.equal(o.jumlah,KATALOG.seumur_hidup.harga);
  await bayar(o.id,o.jumlah);
  assert.deepEqual((await hak(c)).map(h=>[h.jenis,h.sampai]),[['seumur_hidup',null]]);
  assert.equal(await saldoKredit(db,(await c.ok('GET','/api/saya')).id),KATALOG.seumur_hidup.kredit,'the one-off bonus credit');
  await bayar(o.id,o.jumlah);
  assert.equal(await saldoKredit(db,(await c.ok('GET','/api/saya')).id),KATALOG.seumur_hidup.kredit,'bonus credited once');
  const info=await c.ok('GET','/api/langganan');
  assert.deepEqual(info.paket,{jenis:'seumur_hidup'});
  assert.equal(info.kursi.sisa,sisaAwal-1);
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'seumur_hidup'})).body.error,'SUDAH_SEUMUR_HIDUP');
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'pro_bulanan'})).status,200,'Pro can still be bought on top');
  await c.ok('POST','/api/cabang',{nama:'Cabang Seumur Hidup'});
});

test('lifetime seat cap is checked at payment time: a payment past it waits for a person', async()=>{
  const a=await daftarLembaga(on.app);
  const b=await daftarLembaga(on.app);
  const oa=await pesan(a,'seumur_hidup');
  const ob=await pesan(b,'seumur_hidup');
  // Fill the seats up to one left, with accounts made for the purpose.
  const terjual=(await db.query<{n:number}>(`SELECT count(*)::int AS n FROM hak_paket WHERE jenis='seumur_hidup'`)).rows[0]!.n;
  const isi=KURSI_SEUMUR_HIDUP-1-terjual;
  await db.query(`WITH p AS (INSERT INTO pengguna(email,nama) SELECT 'kursi'||g||'@contoh.id','Kursi '||g FROM generate_series(1,$1) g RETURNING id)
    INSERT INTO hak_paket(pengguna_id,jenis,mulai,catatan) SELECT id,'seumur_hidup',now(),'test seat' FROM p`,[isi]);
  assert.equal((await bayar(oa.id,oa.jumlah)).status,'dibayar');
  assert.equal((await bayar(ob.id,ob.jumlah)).status,'perlu_tinjau');
  const r=(await db.query<{status:string;alasan_tinjau:string;dibayar:boolean}>('SELECT status,alasan_tinjau,dibayar_pada IS NOT NULL AS dibayar FROM pesanan WHERE id=$1',[ob.id])).rows[0]!;
  assert.deepEqual(r,{status:'perlu_tinjau',alasan_tinjau:'KURSI_HABIS',dibayar:true});
  assert.deepEqual(await hak(b),[]);
  assert.equal((await db.query<{n:number}>(`SELECT count(*)::int AS n FROM hak_paket WHERE jenis='seumur_hidup'`)).rows[0]!.n,KURSI_SEUMUR_HIDUP);
  // Sold out: no new lifetime orders, and the page shows none left.
  const c=await daftarLembaga(on.app);
  assert.equal((await c.req('POST','/api/langganan/pesanan',{produk:'seumur_hidup'})).body.error,'KURSI_HABIS');
  assert.equal((await c.ok('GET','/api/langganan')).kursi.sisa,0);
});

test('Midtrans configuration: optional, both keys, no sandbox key in production', ()=>{
  assert.equal(readMidtransConfig({}),null);
  assert.throws(()=>readMidtransConfig({MIDTRANS_SERVER_KEY:'Mid-server-abcdefghij'}),(e:unknown)=>e instanceof MidtransError&&e.code==='MIDTRANS_KEYS_INCOMPLETE');
  assert.throws(()=>readMidtransConfig({MIDTRANS_SERVER_KEY:'SB-Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'SB-Mid-client-abcdefghij',MIDTRANS_PRODUCTION:'true'}),
    (e:unknown)=>e instanceof MidtransError&&e.code==='MIDTRANS_KEY_MODE_MISMATCH');
  const c=readMidtransConfig({MIDTRANS_SERVER_KEY:'SB-Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'SB-Mid-client-abcdefghij'});
  assert.equal(c?.produksi,false);
  // Midtrans' documented example: sha512(order_id+status_code+gross_amount+server_key) in hex.
  assert.match(tandaTangan('bd-1','200','1000.00','k'),/^[0-9a-f]{128}$/);
});

test('a separate Signature Secret Key is optional; when set, only it verifies notifications', ()=>{
  const dasar={MIDTRANS_SERVER_KEY:'Mid-server-abcdefghij',MIDTRANS_CLIENT_KEY:'Mid-client-abcdefghij',MIDTRANS_PRODUCTION:'true'};
  const isi=(kunci:string)=>({order_id:'bd-1',status_code:'200',gross_amount:'1000.00',transaction_status:'settlement',signature_key:tandaTangan('bd-1','200','1000.00',kunci)});
  // compose.yaml passes an empty string when it is not set.
  const lama=new MidtransClient(readMidtransConfig({...dasar,MIDTRANS_SIGNATURE_KEY:''})!);
  assert.equal(lama.verifikasi(isi(dasar.MIDTRANS_SERVER_KEY)).orderId,'bd-1');
  const baru=new MidtransClient(readMidtransConfig({...dasar,MIDTRANS_SIGNATURE_KEY:' tanda-tangan-terpisah '})!);
  assert.equal(baru.verifikasi(isi('tanda-tangan-terpisah')).orderId,'bd-1');
  assert.throws(()=>baru.verifikasi(isi(dasar.MIDTRANS_SERVER_KEY)),(e:unknown)=>e instanceof MidtransError&&e.status===401);
  assert.throws(()=>readMidtransConfig({...dasar,MIDTRANS_SIGNATURE_KEY:'pendek'}),(e:unknown)=>e instanceof MidtransError&&e.code==='MIDTRANS_CONFIGURATION_INVALID');
  assert.throws(()=>readMidtransConfig({...dasar,MIDTRANS_SIGNATURE_KEY:'SB-Mid-server-abcdefghij'}),(e:unknown)=>e instanceof MidtransError&&e.code==='MIDTRANS_KEY_MODE_MISMATCH');
  assert.equal(readMidtransConfig({MIDTRANS_SIGNATURE_KEY:'tanda-tangan-terpisah'}),null,'on its own it switches nothing on');
});

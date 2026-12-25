import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client,freshDb,testApi,daftarLembaga,ctxOf } from './helpers.js';
import { FakeMidtrans } from '../packages/midtrans/src/fake.js';
import { MidtransClient,MidtransError } from '../packages/midtrans/src/client.js';
import { Brankas } from '../packages/modules/src/rahasia.js';
import { sapuBayarOnline,type OpsiGateway } from '../packages/modules/src/gateway-lembaga.js';
import { jadwalkanSemua } from '../packages/modules/src/whatsapp.js';
import { hapusLembaga } from '../packages/modules/src/demo.js';
import * as putaran from '../apps/worker/src/putaran.js';

/* Parents pay through the institution's own Midtrans account (decision 0009). Only the fake; nothing here reaches Midtrans. */
const db=await freshDb();
const brankas=new Brankas(randomBytes(32));
/** Fake Midtrans accounts by server key. Like the real thing, an account refuses revoked keys and keys used in the other mode. */
const akun=new Map<string,FakeMidtrans>();
const gateway:OpsiGateway['gateway']=c=>{const f=akun.get(c.serverKey);if(!f)throw new Error('unknown account in test');return f.untuk(c);};
const {app,clock}=testApi(db,{berbayar:true,brankas,gatewayLembaga:gateway,batasPerIp:100_000});
await app.ready();
after(()=>db.end());
const opsi:OpsiGateway={brankas,berbayar:true,publicAppUrl:'https://les.test',gateway};
const MULAI='2026-12-09T03:00:00Z';
const maju=(menit:number)=>{clock.current=new Date(clock.current.getTime()+menit*60_000);return clock.now();};
const publik=new Client(app);

let seq=0;
function akunBaru(produksi=true) {
  const n=String(++seq).padStart(6,'0');
  const f=new FakeMidtrans(`${produksi?'':'SB-'}Mid-server-RAHASIA${n}`,`${produksi?'':'SB-'}Mid-client-publik${n}`,produksi);
  akun.set(f.serverKey,f);
  return f;
}
async function beriPro(c:Client,sampai='2027-12-09T00:00:00Z') {
  const ctx=await ctxOf(db,c,clock.now);
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan) VALUES ($1,'pro','2026-12-01',$2,'test grant')`,[ctx.penggunaId,sampai]);
}
async function siapkan(jumlah=300_000,o:{pro?:string}={}) {
  clock.set(MULAI);
  const c=await daftarLembaga(app);
  await beriPro(c,o.pro);
  const mt=akunBaru();
  await c.ok('PUT','/api/gateway',{serverKey:mt.serverKey,clientKey:mt.clientKey,produksi:true});
  const m=await c.ok('POST','/api/murid',{nama:'Rafi Pradana',wali:{nama:'Bu Sulastri',msisdn:`0815${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Les Rafi Pradana',jumlah,jatuhTempo:'2026-12-20'});
  const token=String((await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal).split('/w/')[1]!;
  const ctx=await ctxOf(db,c,clock.now);
  const mulai=(pilihan='sisa')=>publik.req('POST',`/api/publik/wali/${token}/tagihan/${t.id}/bayar`,{pilihan});
  const bayar=async(pilihan='sisa')=>{
    const r=await mulai(pilihan);
    assert.equal(r.status,200,JSON.stringify(r.body));
    const d=mt.dibuat.at(-1)!;
    return {id:r.body.id as string,url:r.body.url as string,kode:(d.permintaan.transaction_details as any).order_id as string,
      gross:(d.permintaan.transaction_details as any).gross_amount as number,notif:new URL(d.urlNotifikasi!).pathname};
  };
  return {c,ctx,mt,m,t,token,mulai,bayar,
    tagihan:()=>c.ok('GET',`/api/tagihan/${t.id}`),tinjau:()=>c.ok('GET','/api/pembayaran-tinjau') as Promise<any[]>,
    lunas:async(p:{kode:string;gross:number;notif:string},status='settlement')=>{mt.atur(p.kode,status,p.gross);return publik.req('POST',p.notif,mt.notifikasi(p.kode,status,p.gross));}};
}
type Siap=Awaited<ReturnType<typeof siapkan>>;
const terbuka=async(s:Siap)=>(await s.tinjau()).filter(x=>!x.ditanganiPada);

test('happy path: parent pays, one payment with a receipt, visible everywhere as online', async()=>{
  const s=await siapkan();
  const portal=await publik.ok('GET',`/api/publik/wali/${s.token}`);
  assert.deepEqual(portal.tagihan[0].bayarOnline,{sisa:300_000,cicilan:null});
  const p=await s.bayar();
  assert.equal(p.gross,300_000);
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'menunggu','not claimed as paid before Midtrans says so');
  assert.equal((await s.lunas(p)).status,200);
  const t=await s.tagihan();
  assert.equal(t.status,'lunas');assert.equal(t.pembayaran.length,1);
  assert.equal(t.pembayaran[0].metode,'online');assert.equal(t.pembayaran[0].kanal,'qris');
  assert.match(t.pembayaran[0].nomor,/^KW-202612-\d{4}$/);
  const lihat=await publik.ok('GET',`/api/publik/bayar/${p.id}`);
  assert.equal(lihat.status,'dikonfirmasi');assert.equal(lihat.url,null);
  const daftar=await s.c.ok('GET','/api/pembayaran');
  assert.equal(daftar[0].metode,'online');assert.equal(daftar[0].kanal,'qris');
  const k=await s.c.ok('GET','/api/keuangan?periode=2026-12');
  assert.equal(k.uangMasuk.total,300_000);assert.equal(k.uangMasuk.perMetode.online,300_000);
  assert.equal((await publik.ok('GET',`/api/publik/wali/${s.token}/kuitansi/${t.pembayaran[0].id}`)).kanal,'qris');
  assert.deepEqual(await s.tinjau(),[]);
});

test('Midtrans gets no personal data, and neither the guardian token nor the institution id', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const kirim=JSON.stringify(s.mt.dibuat.at(-1));
  for(const rahasia of ['Rafi','Sulastri','0815','62815',s.token,s.ctx.lembagaId,s.t.id])assert.ok(!kirim.includes(rahasia),`sent ${rahasia}`);
  assert.ok(!('customer_details' in s.mt.dibuat.at(-1)!.permintaan));
  assert.match(kirim,/INV-202612-\d{4}/);
  const halaman=JSON.stringify(await publik.ok('GET',`/api/publik/bayar/${p.id}`));
  assert.ok(!/Rafi|Sulastri/.test(halaman));
});

test('double, concurrent and out-of-order notifications record one payment', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'settlement',p.gross);
  const n=s.mt.notifikasi(p.kode,'settlement',p.gross),pending=s.mt.notifikasi(p.kode,'pending',p.gross);
  const r=await Promise.all([n,pending,n,n,pending,n,n,n].map(b=>publik.req('POST',p.notif,b)));
  assert.ok(r.every(x=>x.status===200||x.status===503),JSON.stringify(r.map(x=>x.status)));
  assert.ok(r.some(x=>x.status===200));
  assert.equal((await publik.req('POST',p.notif,pending)).status,200);
  const t=await s.tagihan();
  assert.equal(t.pembayaran.length,1);assert.equal(t.dibayar,300_000);
  assert.deepEqual(await s.tinjau(),[]);
});

test('an online payment sends payment.recorded once, like one typed in by hand', async()=>{
  const s=await siapkan();
  await s.c.ok('POST','/api/webhook',{url:'https://hooks.bimbel-contoh.com/terima',peristiwa:['payment.recorded']});
  const p=await s.bayar();
  const n=await s.lunas(p);assert.equal(n.status,200);
  await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'settlement',p.gross));
  const bayar=(await s.tagihan()).pembayaran[0];
  const e=(await db.query<{data:unknown}>(`SELECT data FROM peristiwa_webhook WHERE lembaga_id=$1 AND jenis='payment.recorded'`,[s.ctx.lembagaId])).rows;
  assert.deepEqual(e.map(x=>x.data),[{payment_id:bayar.id,number:bayar.nomor,invoice_id:s.t.id,student_id:s.m.id,amount:300_000,method:'online',paid_on:'2026-12-09',invoice_balance:0}]);
});

test('an older answer arriving after a newer one is not applied', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  // The first question is answered "pending", but only after a second question was answered "settlement".
  const asli=s.mt.status.bind(s.mt);let ke=0,lepas!:()=>void;const tahan=new Promise<void>(r=>{lepas=r;});
  s.mt.atur(p.kode,'pending',p.gross);
  s.mt.status=async id=>{const jawab=await asli(id);if(++ke===1)await tahan;return jawab;};
  const pertama=publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'pending',p.gross));
  while(ke<1)await new Promise(r=>setTimeout(r,5));
  assert.equal((await s.lunas(p)).status,200);
  lepas();
  assert.equal((await pertama).status,200);
  assert.equal((await s.tagihan()).status,'lunas');
  assert.equal((await db.query('SELECT status_midtrans AS s FROM pembayaran_online WHERE id=$1',[p.id])).rows[0].s,'settlement');
});

test('a forged signature or a body that lies about the status changes nothing', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  // An order we know, a signature that does not match: the body is ignored and Midtrans is asked, not too often.
  const palsu=s.mt.notifikasi(p.kode,'settlement',p.gross,'Mid-server-SALAH');
  assert.equal((await publik.req('POST',p.notif,palsu)).status,200);
  assert.equal(s.mt.panggilanStatus,1);
  assert.equal((await publik.req('POST',p.notif,palsu)).status,503);
  assert.equal(s.mt.panggilanStatus,1,'at most once every ten seconds');
  assert.equal((await s.tagihan()).dibayar,0);
  assert.equal((await publik.req('POST',p.notif,s.mt.notifikasi(`inv-${'0'.repeat(32)}`,'settlement',p.gross,'Mid-server-SALAH'))).status,401,'an order we do not know');
  assert.equal((await publik.req('POST',p.notif,{order_id:p.kode})).status,400);
  assert.equal((await publik.req('POST',p.notif,{})).status,400);
  assert.equal((await publik.req('POST',`/api/publik/bayar-notifikasi/${'x'.repeat(32)}`,s.mt.notifikasi(p.kode,'settlement',p.gross))).status,404);
  assert.equal((await db.query('SELECT 1 FROM catatan_gateway WHERE pembayaran_online_id=$1',[p.id])).rowCount,0,'unverified bodies are not kept');
  // Correctly signed, but the status API says pending: a notification is only a hint.
  s.mt.atur(p.kode,'pending',p.gross);
  assert.equal((await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'settlement',p.gross))).status,200);
  assert.equal((await s.tagihan()).dibayar,0);
});

test('another institution\'s key, order or invoice does not work', async()=>{
  const a=await siapkan(),b=await siapkan();
  const pa=await a.bayar(),pb=await b.bayar();
  b.mt.atur(pa.kode,'settlement',pa.gross);
  // B signs A's order with B's key: on A's address only A's account is asked, on B's the order is unknown.
  assert.equal((await publik.req('POST',pa.notif,b.mt.notifikasi(pa.kode,'settlement',pa.gross))).status,200);
  assert.equal((await publik.req('POST',pb.notif,b.mt.notifikasi(pa.kode,'settlement',pa.gross))).status,200);
  assert.equal((await a.tagihan()).dibayar,0);assert.equal((await b.tagihan()).dibayar,0);
  assert.equal((await publik.req('POST',`/api/publik/wali/${a.token}/tagihan/${b.t.id}/bayar`,{pilihan:'sisa'})).status,404);
});

test('our failure answers 503 so Midtrans sends it again', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.gagalStatus=true;
  assert.equal((await s.lunas(p)).status,503);
  s.mt.gagalStatus=false;
  assert.equal((await s.lunas(p)).status,200);
  assert.equal((await s.tagihan()).status,'lunas');
});

test('two taps at once make one attempt; the same amount is reused, a changed amount is not', async()=>{
  const s=await siapkan();
  const r=await Promise.all([s.mulai(),s.mulai(),s.mulai()]);
  assert.ok(r.every(x=>x.status===200),JSON.stringify(r));
  assert.equal(new Set(r.map(x=>x.body.url)).size,1);
  assert.equal(s.mt.dibuat.length,1);
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:100_000,metode:'tunai'});
  assert.equal((await s.bayar()).gross,200_000);
  assert.equal(s.mt.dibuat.length,2);
  s.mt.gagalBuat=true;
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:50_000,metode:'tunai'});
  assert.equal((await s.mulai()).body.error,'PEMBAYARAN_GAGAL_DIMULAI');
  s.mt.gagalBuat=false;
  assert.equal((await s.bayar()).gross,150_000,'a failed start does not block the next one');
});

test('the WhatsApp receipt goes out as for a payment typed in by hand', async()=>{
  const s=await siapkan();
  await s.c.ok('POST','/api/wa-sambung');await s.c.ok('GET','/api/wa');
  maju(5);
  const p=await s.bayar();await s.lunas(p);
  await jadwalkanSemua(db,maju(1),'https://les.test',{berbayar:true});
  const k=(await s.c.ok('GET','/api/wa-kiriman')).filter((x:any)=>x.pemicu==='pembayaran');
  assert.equal(k.length,1);
});

test('a paid but unnoticed attempt is found when the parent taps again', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'settlement',p.gross);maju(3);
  assert.equal((await s.mulai()).body.error,'TAGIHAN_SUDAH_LUNAS');
  assert.equal((await s.tagihan()).pembayaran.length,1);
});

test('amount or currency differs: needs review, nothing recorded', async()=>{
  for(const [gross,lain] of [[299_000,{}],[300_000,{currency:'USD'}]] as const){
    const s=await siapkan();
    const p=await s.bayar();
    s.mt.atur(p.kode,'settlement',gross,lain);
    assert.equal((await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'settlement',gross))).status,200);
    assert.equal((await s.tagihan()).dibayar,0);
    const [x]=await terbuka(s);
    assert.equal(x.alasan,'JUMLAH_BEDA');assert.equal(x.jumlah,gross);assert.equal(x.bisaDicatat,false);
    assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'ditinjau');
    assert.equal((await s.mulai()).body.error,'PEMBAYARAN_ONLINE_DIPERIKSA','the parent is not asked to pay twice');
  }
});

test('already paid by hand: review, notification, and "record it" once there is room', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const tunai=await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:300_000,metode:'tunai'});
  await s.lunas(p);await s.lunas(p);
  const [x,...lain]=await terbuka(s);
  assert.equal(lain.length,0,'one item however often Midtrans repeats itself');
  assert.equal(x.alasan,'TAGIHAN_LUNAS');assert.equal(x.bisaDicatat,true);
  assert.ok(x.riwayat.some((r:any)=>r.status==='settlement'));
  assert.equal((await s.tagihan()).dibayar,300_000);
  assert.ok((await s.c.ok('GET','/api/notifikasi')).some((n:any)=>n.jenis==='bayar_online_tinjau'));
  assert.equal((await s.c.req('POST',`/api/pembayaran-tinjau/${x.id}/catat`)).body.error,'TINJAU_MASIH_TIDAK_MUAT');
  await s.c.ok('POST',`/api/pembayaran/${tunai.id}/batal`,{alasan:'salah catat'});
  await s.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/catat`);
  const t=await s.tagihan();
  assert.equal(t.dibayar,300_000);assert.equal(t.pembayaran.at(-1).metode,'online');
  assert.deepEqual(await terbuka(s),[]);
  assert.equal((await s.c.req('POST',`/api/pembayaran-tinjau/${x.id}/catat`)).status,409);
});

test('partly paid by hand meanwhile, or the invoice cancelled: review, marked handled with a note', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:100_000,metode:'tunai'});
  await s.lunas(p);
  assert.equal((await terbuka(s))[0].alasan,'MELEBIHI_SISA');
  const b=await siapkan();
  const q=await b.bayar();
  await b.c.ok('POST',`/api/tagihan/${b.t.id}/batal`);
  await b.lunas(q);
  const [x]=await terbuka(b);
  assert.equal(x.alasan,'TAGIHAN_BATAL');
  await b.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/selesai`,{catatan:'sudah dikembalikan'});
  await b.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/selesai`,{});
  const [y]=await b.tinjau();
  assert.ok(y.ditanganiPada);assert.equal(y.catatan,'sudah dikembalikan');
  await b.lunas(q);
  assert.deepEqual(await terbuka(b),[],'a repeat does not reopen it');
});

test('instalments: the next one, or the whole remainder', async()=>{
  const s=await siapkan(300_000);
  await s.c.ok('PUT',`/api/tagihan/${s.t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-15',jumlah:100_000},{jatuhTempo:'2027-01-15',jumlah:200_000}]});
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:30_000,metode:'tunai'});
  assert.deepEqual((await publik.ok('GET',`/api/publik/wali/${s.token}`)).tagihan[0].bayarOnline,{sisa:270_000,cicilan:{ke:1,jumlah:70_000}});
  const p=await s.bayar('cicilan');
  assert.equal(p.gross,70_000);
  await s.lunas(p);
  assert.equal((await s.tagihan()).cicilanBerikut.ke,2);
  assert.equal((await s.bayar('sisa')).gross,200_000);
  assert.equal((await publik.req('POST',`/api/publik/wali/${s.token}/tagihan/${s.t.id}/bayar`,{pilihan:'sisa',jumlah:1})).status,400,'the browser cannot name an amount');
});

test('expiry, a denied card, and money that still arrives afterwards', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p,'deny');
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'gagal');
  assert.equal((await s.bayar()).id,p.id,'the page is still open: same attempt');
  await sapuBayarOnline(db,opsi,maju(25*60));
  s.mt.statusPesanan.clear();
  const q=await s.bayar();
  assert.notEqual(q.id,p.id);
  await sapuBayarOnline(db,opsi,maju(26*60));
  assert.equal((await db.query('SELECT status FROM pembayaran_online WHERE id=$1',[q.id])).rows[0].status,'kedaluwarsa','never used');
  await s.lunas(q);
  assert.equal((await s.tagihan()).status,'lunas','paid is paid, also after expiry');
});

test('a lost notification is found by the worker, dated when the parent paid', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'settlement',p.gross,{settlement_time:'2026-12-09 23:50:00'});
  await sapuBayarOnline(db,opsi,maju(24*60));
  const t=await s.tagihan();
  assert.equal(t.pembayaran.length,1);assert.equal(t.pembayaran[0].dibayarPada,'2026-12-09');
});

test('keys replaced or removed, gateway off, plan ended: pending money is still recorded', async()=>{
  const ganti=await siapkan();
  const p1=await ganti.bayar();
  const baru=akunBaru();
  await ganti.c.ok('PUT','/api/gateway',{serverKey:baru.serverKey,clientKey:baru.clientKey,produksi:true});
  baru.atur(p1.kode,'settlement',p1.gross);
  assert.equal((await publik.req('POST',p1.notif,baru.notifikasi(p1.kode,'settlement',p1.gross))).status,200);
  assert.equal((await ganti.tagihan()).dibayar,0,'the new account does not speak for the old one while the old key still works');
  assert.equal((await ganti.lunas(p1)).status,200);
  assert.equal((await ganti.tagihan()).status,'lunas');

  const buang=await siapkan();
  const p2=await buang.bayar();
  const info=await buang.c.ok('DELETE','/api/gateway');
  assert.equal(info.kunci,null);assert.equal(info.menunggu,1);
  assert.equal((await buang.mulai()).body.error,'BAYAR_ONLINE_TIDAK_AKTIF');
  buang.mt.atur(p2.kode,'settlement',p2.gross);
  await sapuBayarOnline(db,opsi,maju(5));
  assert.equal((await buang.tagihan()).status,'lunas','found by the worker with the kept copy');
  await sapuBayarOnline(db,opsi,maju(32*24*60));
  assert.equal((await db.query('SELECT 1 FROM gateway_kunci_lama WHERE lembaga_id=$1',[buang.ctx.lembagaId])).rowCount,0,'then the kept copy is wiped');

  const habis=await siapkan(300_000,{pro:'2026-12-10T00:00:00Z'});
  const p3=await habis.bayar();
  await habis.c.ok('PATCH','/api/gateway',{aktif:false});
  clock.set('2026-12-14T00:00:00Z');
  assert.equal((await habis.c.req('PATCH','/api/gateway',{aktif:true})).body.error,'FITUR_PRO');
  assert.equal((await habis.mulai()).body.error,'BAYAR_ONLINE_TIDAK_AKTIF');
  assert.equal((await publik.ok('GET',`/api/publik/wali/${habis.token}`)).tagihan[0].bayarOnline,null);
  await habis.lunas(p3);
  assert.equal((await habis.tagihan()).status,'lunas');
});

test('a plan that ended stops new payments even with the switch still on', async()=>{
  const s=await siapkan(300_000,{pro:'2026-12-10T00:00:00Z'});
  clock.set('2026-12-14T00:00:00Z');
  assert.equal((await s.mulai()).body.error,'BAYAR_ONLINE_TIDAK_AKTIF');
});

test('keys that stopped working: after a day the attempt is shown to a person, and still recorded later', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p,'pending');
  s.mt.kunciDitolak=true;
  await sapuBayarOnline(db,opsi,maju(10));
  assert.deepEqual(await terbuka(s),[]);
  await sapuBayarOnline(db,opsi,maju(49*60));
  assert.equal((await terbuka(s))[0].alasan,'TIDAK_TERPERIKSA');
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'diperiksa');
  s.mt.kunciDitolak=false;s.mt.atur(p.kode,'settlement',p.gross);
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.equal((await s.tagihan()).status,'lunas');
  assert.deepEqual(await terbuka(s),[],'the item closed itself');
});

test('typed in by hand while Midtrans could not be asked: a late settlement asks instead of recording twice', async()=>{
  // An instalment, so the invoice has room for the same money twice.
  const sampaiTanya=async(manual:boolean,tandai=true)=>{
    const s=await siapkan();
    await s.c.ok('PUT',`/api/tagihan/${s.t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-15',jumlah:100_000},{jatuhTempo:'2027-01-15',jumlah:200_000}]});
    const p=await s.bayar('cicilan');
    assert.equal(p.gross,100_000);
    await s.lunas(p,'pending');
    s.mt.kunciDitolak=true;
    await sapuBayarOnline(db,opsi,maju(49*60));
    const x=(await terbuka(s))[0];
    assert.equal(x.alasan,'TIDAK_TERPERIKSA');
    if(manual)await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:100_000,metode:'tunai'});
    if(tandai)await s.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/selesai`,{});
    s.mt.kunciDitolak=false;s.mt.atur(p.kode,'settlement',p.gross);
    await sapuBayarOnline(db,opsi,maju(25*60));
    return {s,p};
  };
  const {s,p}=await sampaiTanya(true);
  assert.equal((await s.tagihan()).dibayar,100_000,'not recorded a second time');
  const [y]=await terbuka(s);
  assert.equal(y.alasan,'MUNGKIN_SUDAH_DICATAT');assert.equal(y.bisaDicatat,true);
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.equal((await s.tagihan()).dibayar,100_000);
  // The cash was something else after all: the person records it, once.
  await s.c.ok('POST',`/api/pembayaran-tinjau/${y.id}/catat`);
  assert.equal((await s.tagihan()).dibayar,200_000);
  assert.equal((await barisOnline(p.id)).status,'dibayar');
  assert.deepEqual(await terbuka(s),[]);

  // Forgot to mark the item as handled: the same question.
  const lupa=await sampaiTanya(true,false);
  assert.equal((await lupa.s.tagihan()).dibayar,100_000);
  assert.deepEqual((await terbuka(lupa.s)).map(i=>i.alasan),['MUNGKIN_SUDAH_DICATAT']);
  // "It is already there", and then the money goes back: the hand-typed payment is still on the invoice, so say so, once.
  await lupa.s.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(lupa.s))[0].id}/selesai`,{});
  lupa.s.mt.atur(lupa.p.kode,'refund',lupa.p.gross);
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.deepEqual((await terbuka(lupa.s)).map(i=>i.alasan),['DANA_KEMBALI']);
  await lupa.s.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(lupa.s))[0].id}/selesai`,{});
  await publik.req('POST',lupa.p.notif,lupa.s.mt.notifikasi(lupa.p.kode,'refund',lupa.p.gross));
  assert.deepEqual(await terbuka(lupa.s),[]);

  const tanpa=await sampaiTanya(false);
  assert.equal((await tanpa.s.tagihan()).dibayar,100_000,'nothing typed in: recorded as usual');
  assert.deepEqual(await terbuka(tanpa.s),[]);
});

test('fraud challenge: held, not paid; approved later it is recorded', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'capture',p.gross,{fraud_status:'challenge',status_code:'201',payment_type:'credit_card'});
  await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'pending',p.gross));
  assert.equal((await s.tagihan()).dibayar,0);
  assert.equal((await terbuka(s))[0].alasan,'DITAHAN');
  assert.equal((await s.mulai()).body.error,'PEMBAYARAN_ONLINE_DIPERIKSA');
  s.mt.atur(p.kode,'capture',p.gross,{fraud_status:'accept',payment_type:'credit_card'});
  await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'capture',p.gross));
  assert.equal((await s.tagihan()).status,'lunas');
  assert.deepEqual(await terbuka(s),[]);
});

test('an online payment cannot be cancelled like a typing mistake, until Midtrans says the money went back', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p);
  const b=(await s.tagihan()).pembayaran[0];
  assert.equal((await s.c.req('POST',`/api/pembayaran/${b.id}/batal`,{alasan:'coba batal'})).body.error,'PEMBAYARAN_ONLINE_TIDAK_BISA_BATAL');
  s.mt.atur(p.kode,'partial_refund',p.gross,{refund_amount:'50000.00',status_code:'200'});
  await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'partial_refund',p.gross));
  let [x]=await terbuka(s);
  assert.equal(x.alasan,'DANA_KEMBALI_SEBAGIAN');assert.equal(x.jumlah,50_000);
  // The full refund is noticed by the worker without any notification.
  s.mt.atur(p.kode,'refund',p.gross,{refund_amount:'300000.00',status_code:'200'});
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.deepEqual((await terbuka(s)).map(i=>i.alasan).sort(),['DANA_KEMBALI','DANA_KEMBALI_SEBAGIAN']);
  assert.equal((await s.tagihan()).dibayar,300_000,'nothing is undone behind the owner\'s back');
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'dikembalikan');
  await s.c.ok('POST',`/api/pembayaran/${b.id}/batal`,{alasan:'dana dikembalikan'});
  assert.equal((await s.tagihan()).status,'belum_bayar');
});

test('deny right after settlement, and a refund of money that never fitted', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p);await s.lunas(p,'deny');
  assert.equal((await terbuka(s))[0].alasan,'BERBALIK');
  const b=await siapkan();
  const q=await b.bayar();
  await b.c.ok('POST',`/api/tagihan/${b.t.id}/batal`);
  await b.lunas(q);
  b.mt.atur(q.kode,'refund',q.gross);
  await publik.req('POST',q.notif,b.mt.notifikasi(q.kode,'refund',q.gross));
  assert.deepEqual(await terbuka(b),[],'refunded in the dashboard: solved');
});

test('settings: owner only, tested before saving, wrong keys refused, four characters shown', async()=>{
  clock.set(MULAI);
  const c=await daftarLembaga(app);
  const mt=akunBaru(),uji=akunBaru(false);
  const isi={serverKey:mt.serverKey,clientKey:mt.clientKey,produksi:true};
  assert.equal((await c.req('PUT','/api/gateway',isi)).body.error,'FITUR_PRO');
  await beriPro(c);
  assert.equal((await c.req('PUT','/api/gateway',{serverKey:uji.serverKey,clientKey:uji.clientKey,produksi:true})).body.error,'GATEWAY_KUNCI_SANDBOX');
  assert.equal((await c.req('PUT','/api/gateway',{...isi,serverKey:mt.clientKey,clientKey:mt.serverKey})).body.error,'GATEWAY_KUNCI_TERTUKAR');
  mt.kunciDitolak=true;
  assert.equal((await c.req('PUT','/api/gateway',isi)).body.error,'GATEWAY_KUNCI_DITOLAK');
  mt.kunciDitolak=false;mt.gagalStatus=true;
  assert.equal((await c.req('PUT','/api/gateway',isi)).body.error,'GATEWAY_TIDAK_TERHUBUNG');
  mt.gagalStatus=false;
  assert.equal((await c.ok('GET','/api/gateway')).kunci,null);
  assert.equal((await c.req('POST','/api/gateway/uji')).body.error,'GATEWAY_BELUM_ADA_KUNCI');
  const info=await c.ok('PUT','/api/gateway',isi);
  assert.equal(info.aktif,true);assert.equal(info.kunci.server,mt.serverKey.slice(-4));assert.equal(info.kunci.client,mt.clientKey.slice(-4));
  assert.deepEqual(await c.ok('POST','/api/gateway/uji'),{ok:true});
  await c.ok('POST','/api/tim',{nama:'Admin',email:`admin-gw-${seq}@contoh.id`,sandi:'rahasia-123',peran:'admin'});
  const admin=new Client(app);await admin.ok('POST','/api/auth/masuk',{email:`admin-gw-${seq}@contoh.id`,sandi:'rahasia-123'});
  assert.deepEqual(await admin.ok('GET','/api/gateway'),{tersedia:false});
  for(const [m,u,b] of [['PUT','/api/gateway',isi],['PATCH','/api/gateway',{aktif:false}],['DELETE','/api/gateway',undefined],['POST','/api/gateway/uji',undefined],['POST','/api/gateway/uji-bayar',undefined],['GET','/api/gateway/uji-bayar',undefined]] as const)
    assert.equal((await admin.req(m,u,b)).status,403,`${m} ${u}`);
});

test('without a vault the feature is off and says so', async()=>{
  const {app:mati}=testApi(db);
  await mati.ready();
  const c=await daftarLembaga(mati);
  assert.equal((await c.ok('GET','/api/gateway')).tersedia,false);
  assert.equal((await c.ok('GET','/api/saya')).bayarOnline,false);
  assert.equal((await c.req('PUT','/api/gateway',{serverKey:'SB-Mid-server-1234567',clientKey:'SB-Mid-client-1234567',produksi:false})).body.error,'BRANKAS_MATI');
});

test('demo: simulated page, no account, no keys; the simulation is closed to real institutions', async()=>{
  clock.set(MULAI);
  const c=new Client(app);
  await c.ok('POST','/api/auth/demo');
  assert.equal((await c.req('PUT','/api/gateway',{serverKey:'SB-Mid-server-1234567',clientKey:'SB-Mid-client-1234567',produksi:false})).body.error,'TIDAK_DI_DEMO');
  assert.equal((await c.ok('GET','/api/gateway')).aktif,true);
  const t=(await c.ok('GET','/api/tagihan?status=terbuka'))[0];
  const token=String((await c.ok('GET',`/api/wali/${t.waliId}`)).tautanPortal).split('/w/')[1]!;
  const mulai=()=>publik.ok('POST',`/api/publik/wali/${token}/tagihan/${t.id}/bayar`,{pilihan:'sisa'});
  const p=await mulai();
  assert.equal(p.url,`https://les.test/bayar/${p.id}/simulasi`);
  assert.equal((await publik.ok('POST',`/api/publik/bayar/${p.id}/simulasi`,{hasil:'gagal'})).status,'gagal');
  assert.equal((await mulai()).id,p.id);
  assert.equal((await publik.ok('POST',`/api/publik/bayar/${p.id}/simulasi`,{hasil:'berhasil'})).status,'dikonfirmasi');
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).status,'lunas');
  const s=await siapkan();
  const nyata=await s.bayar();
  assert.equal((await publik.req('POST',`/api/publik/bayar/${nyata.id}/simulasi`,{hasil:'berhasil'})).status,404);
  assert.equal((await s.tagihan()).dibayar,0);
  await hapusLembaga(db,(await ctxOf(db,c,clock.now)).lembagaId);
});

test('secrets never appear in responses, logs, audit rows or tables', async()=>{
  const log:string[]=[];const asli={error:console.error,log:console.log};
  console.error=console.log=(...a:unknown[])=>{log.push(a.map(x=>x instanceof Error?`${x.stack} ${JSON.stringify(x)}`:JSON.stringify(x)).join(' '));};
  const jawaban:string[]=[];
  let s:Siap;
  try{
    s=await siapkan();
    s.mt.signatureKey='tanda-tangan-RAHASIA-0001';
    jawaban.push(JSON.stringify(await s.c.ok('PUT','/api/gateway',{serverKey:s.mt.serverKey,clientKey:s.mt.clientKey,signatureKey:s.mt.signatureKey,produksi:true})));
    const p=await s.bayar();
    jawaban.push(JSON.stringify(await s.c.ok('GET','/api/gateway')),JSON.stringify(await s.c.ok('PATCH','/api/gateway',{aktif:true})));
    s.mt.gagalStatus=true;jawaban.push(JSON.stringify(await s.lunas(p)));s.mt.gagalStatus=false;
    jawaban.push(JSON.stringify(await s.lunas(p)),JSON.stringify(await publik.ok('GET',`/api/publik/bayar/${p.id}`)),JSON.stringify(await publik.ok('GET',`/api/publik/wali/${s.token}`)));
    s.mt.gagalBuat=true;
    const t2=await s.c.ok('POST','/api/tagihan',{muridId:s.m.id,jenis:'lain',deskripsi:'Buku',jumlah:10_000});
    jawaban.push(JSON.stringify(await publik.req('POST',`/api/publik/wali/${s.token}/tagihan/${t2.id}/bayar`,{pilihan:'sisa'})));
    await s.c.ok('DELETE','/api/gateway');
  }finally{Object.assign(console,asli);}
  const isi:string[]=[];
  for(const t of ['audit_log','rahasia_lembaga','gateway_lembaga','gateway_kunci_lama','pembayaran_online','catatan_gateway','tinjau_online'])
    isi.push((await db.query(`SELECT COALESCE(string_agg(x::text,' '),'') AS s FROM ${t} x`)).rows[0].s);
  for(const [nama,teks] of [['responses',jawaban.join()],['logs',log.join()],['tables',isi.join()]] as const)
    for(const f of akun.values())for(const k of [f.serverKey,f.clientKey,f.signatureKey]){
      assert.ok(!teks.includes(k),`${nama}: ${k.slice(0,13)}`);
      assert.ok(!teks.includes(Buffer.from(k).toString('hex')),`${nama} (hex)`);
    }
});

test('what Midtrans said is append-only and holds no payer details', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'settlement',p.gross,{va_numbers:[{bank:'bca',va_number:'99887766554'}],payment_type:'bank_transfer',customer_details:{first_name:'Orang'}} as never);
  await publik.req('POST',p.notif,{...s.mt.notifikasi(p.kode,'settlement',p.gross),masked_card:'481111-1114'});
  const r=await db.query('SELECT id,isi::text AS isi FROM catatan_gateway WHERE pembayaran_online_id=$1',[p.id]);
  assert.equal(r.rowCount,2);
  assert.ok(!/99887766554|481111|Orang|signature/.test(JSON.stringify(r.rows)));
  assert.equal((await s.tagihan()).pembayaran[0].kanal,'va_bca');
  await assert.rejects(db.query('DELETE FROM catatan_gateway WHERE id=$1',[r.rows[0].id]),/FAKTA_APPEND_ONLY/);
  await assert.rejects(db.query(`UPDATE catatan_gateway SET isi='{}' WHERE id=$1`,[r.rows[0].id]),/FAKTA_APPEND_ONLY/);
});

test('the client tells a refused key from an unreachable gateway', async()=>{
  const asli=globalThis.fetch;
  const c=new MidtransClient({serverKey:'SB-Mid-server-x',clientKey:'SB-Mid-client-x',produksi:false,timeoutMs:1000});
  const jawab=(status:number,body:unknown)=>{globalThis.fetch=(async()=>new Response(JSON.stringify(body),{status})) as typeof fetch;};
  try{
    jawab(404,{status_code:'404'});assert.equal(await c.cekKunci(),true);
    jawab(200,{status_code:'404'});assert.equal(await c.cekKunci(),true);
    jawab(401,{status_code:'401'});assert.equal(await c.cekKunci(),false);
    jawab(200,{status_code:'401'});assert.equal(await c.cekKunci(),false);
    jawab(500,{});await assert.rejects(c.cekKunci(),MidtransError);
  }finally{globalThis.fetch=asli;}
});

/** Replaces the institution's keys, by default with a new server key of the same Midtrans account. */
async function gantiKunci(s:Siap,o:{serverKey?:string;signatureKey?:string}={}) {
  const serverKey=o.serverKey??`${s.mt.serverKey}-BARU${++seq}`;
  akun.set(serverKey,akun.get(serverKey)??s.mt);
  await s.c.ok('PUT','/api/gateway',{serverKey,clientKey:s.mt.clientKey,produksi:true,...(o.signatureKey?{signatureKey:o.signatureKey}:{})});
}
const barisOnline=async(id:string)=>(await db.query('SELECT * FROM pembayaran_online WHERE id=$1',[id])).rows[0];

test('sandbox keys: parents see no button, a test payment runs the whole way and touches nothing', async()=>{
  const s=await siapkan();
  const uji=akunBaru(false);
  assert.equal((await s.c.req('POST','/api/gateway/uji-bayar')).body.error,'GATEWAY_BUKAN_MODE_UJI');
  const info=await s.c.ok('PUT','/api/gateway',{serverKey:uji.serverKey,clientKey:uji.clientKey,produksi:false});
  assert.equal(info.aktif,false);assert.equal(info.kunci.produksi,false);
  assert.equal((await s.c.req('PATCH','/api/gateway',{aktif:true})).body.error,'GATEWAY_MODE_UJI');
  assert.equal((await publik.ok('GET',`/api/publik/wali/${s.token}`)).tagihan[0].bayarOnline,null);
  assert.equal((await s.mulai()).body.error,'BAYAR_ONLINE_TIDAK_AKTIF');
  await s.c.ok('POST','/api/wa-sambung');await s.c.ok('GET','/api/wa');maju(1);
  assert.deepEqual(await s.c.ok('GET','/api/gateway/uji-bayar'),{uji:null});

  const [a,b]=await Promise.all([s.c.ok('POST','/api/gateway/uji-bayar'),s.c.ok('POST','/api/gateway/uji-bayar')]);
  assert.equal(a.id,b.id,'two taps make one');
  assert.match(a.url,/^https:\/\/app\.sandbox\.midtrans\.com\//);
  const d=uji.dibuat.at(-1)!,rinci=d.permintaan.transaction_details as {order_id:string;gross_amount:number};
  assert.equal((await s.c.ok('GET','/api/gateway/uji-bayar')).uji.status,'menunggu');
  assert.equal((await s.c.ok('GET','/api/gateway')).menunggu,0);
  assert.equal((await publik.req('GET',`/api/publik/bayar/${a.id}`)).status,404,'no public page');
  // The owner moves on to production; the test page that is still open stays a test.
  await s.c.ok('PUT','/api/gateway',{serverKey:s.mt.serverKey,clientKey:s.mt.clientKey,produksi:true});
  uji.atur(rinci.order_id,'settlement',rinci.gross_amount);
  assert.equal((await publik.req('POST',new URL(d.urlNotifikasi!).pathname,uji.notifikasi(rinci.order_id,'settlement',rinci.gross_amount))).status,200);
  const h=(await s.c.ok('GET','/api/gateway/uji-bayar')).uji;
  assert.equal(h.status,'berhasil');assert.equal(h.notifikasi,'sah');assert.equal(h.metode,'qris');
  await sapuBayarOnline(db,opsi,maju(25*60));
  await jadwalkanSemua(db,clock.now(),'https://les.test',{berbayar:true});
  assert.equal((await db.query('SELECT 1 FROM pembayaran WHERE lembaga_id=$1',[s.ctx.lembagaId])).rowCount,0);
  assert.equal((await db.query('SELECT 1 FROM tinjau_online WHERE lembaga_id=$1',[s.ctx.lembagaId])).rowCount,0);
  assert.equal((await s.c.ok('GET','/api/wa-kiriman')).filter((x:any)=>x.pemicu==='pembayaran').length,0);
  assert.equal((await s.c.ok('GET','/api/keuangan?periode=2026-12')).uangMasuk.total,0);
  // The table itself refuses a sandbox attempt on an invoice, or an invoice-less one that claims to be real.
  const isi=`INSERT INTO pembayaran_online(lembaga_id,tagihan_id,kode,kunci_versi,produksi,jumlah,dibuat_pada,kedaluwarsa_pada) VALUES ($1,$2::uuid,'inv-'||md5(random()::text),gen_random_uuid(),$3::boolean,1,now(),now())`;
  await assert.rejects(db.query(isi,[s.ctx.lembagaId,s.t.id,'false']),/check constraint/);
  await assert.rejects(db.query(isi,[s.ctx.lembagaId,null,'true']),/check constraint|null value/);
});

test('a test payment reports a different amount and a signature that does not match', async()=>{
  const s=await siapkan();
  const uji=akunBaru(false);
  await s.c.ok('PUT','/api/gateway',{serverKey:uji.serverKey,clientKey:uji.clientKey,produksi:false});
  uji.signatureKey='kunci-tanda-tangan-lain';
  await s.c.ok('POST','/api/gateway/uji-bayar');
  const d=uji.dibuat.at(-1)!,kode=(d.permintaan.transaction_details as any).order_id;
  uji.atur(kode,'settlement',14_000);
  assert.equal((await publik.req('POST',new URL(d.urlNotifikasi!).pathname,uji.notifikasi(kode,'settlement',14_000))).status,200);
  const h=(await s.c.ok('GET','/api/gateway/uji-bayar')).uji;
  assert.equal(h.status,'jumlah_beda');assert.equal(h.notifikasi,'salah');
  assert.equal((await s.c.ok('GET','/api/gateway')).kunci.tandaTanganSalah,true);
  assert.deepEqual(await s.tinjau(),[]);
});

test('the fake honours the production flag: a key only works in its own mode', async()=>{
  const nyata=akunBaru(true),uji=akunBaru(false);
  const c=(f:FakeMidtrans,produksi:boolean)=>f.untuk({serverKey:f.serverKey,clientKey:f.clientKey,produksi,timeoutMs:1000});
  assert.equal(await c(nyata,true).cekKunci(),true);assert.equal(await c(nyata,false).cekKunci(),false);
  assert.equal(await c(uji,false).cekKunci(),true);assert.equal(await c(uji,true).cekKunci(),false);
  const s=await siapkan(),isi={serverKey:s.mt.serverKey,clientKey:s.mt.clientKey};
  assert.equal((await s.c.req('PUT','/api/gateway',{...isi,produksi:false})).body.error,'GATEWAY_KUNCI_DITOLAK','production keys do not work in sandbox mode');
  assert.equal((await s.c.req('PUT','/api/gateway',{...isi,signatureKey:s.mt.clientKey,produksi:true})).body.error,'GATEWAY_KUNCI_TERTUKAR');
  await assert.rejects(c(uji,true).status('x'),/MIDTRANS_KUNCI_DITOLAK/);
  assert.match((await c(nyata,true).buatTransaksi({})).redirectUrl,/^https:\/\/app\.midtrans\.com\//);
});

test('server key rotated and the old one revoked: the new key finds the payment, by worker and by notification', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await gantiKunci(s);
  s.mt.dicabut.add(s.mt.serverKey);
  s.mt.atur(p.kode,'settlement',p.gross);
  await sapuBayarOnline(db,opsi,maju(5));
  assert.equal((await s.tagihan()).status,'lunas');

  const b=await siapkan();
  const q=await b.bayar();
  // Renewed at Midtrans, both the server key and the signature key.
  b.mt.signatureKey='tanda-tangan-yang-baru';
  await gantiKunci(b,{signatureKey:b.mt.signatureKey});
  b.mt.dicabut.add(b.mt.serverKey);
  assert.equal((await b.lunas(q)).status,200);
  assert.equal((await b.tagihan()).status,'lunas');
  assert.equal((await barisOnline(q.id)).notif_sah,true);
});

test('old key revoked and the new one from another account: "no such order" there means unknown, not expired', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p,'pending');
  const lain=akunBaru();
  await gantiKunci(s,{serverKey:lain.serverKey});
  s.mt.dicabut.add(s.mt.serverKey);
  await sapuBayarOnline(db,opsi,maju(49*60));
  assert.equal((await barisOnline(p.id)).status,'tak_terperiksa');
  assert.equal((await terbuka(s))[0].alasan,'TIDAK_TERPERIKSA');
});

test('a separate Signature Secret Key verifies; without it a known order is still found by asking', async()=>{
  const s=await siapkan();
  s.mt.signatureKey='tanda-tangan-terpisah-7788'; // gitleaks:allow (invented, for the fake Midtrans)
  const info=await s.c.ok('PUT','/api/gateway',{serverKey:s.mt.serverKey,clientKey:s.mt.clientKey,signatureKey:s.mt.signatureKey,produksi:true});
  assert.equal(info.kunci.tandaTangan,'7788');
  const p=await s.bayar();
  assert.equal((await s.lunas(p)).status,200);
  assert.equal((await barisOnline(p.id)).notif_sah,true);
  assert.equal((await s.c.ok('GET','/api/gateway')).kunci.tandaTanganSalah,false);

  const b=await siapkan();
  b.mt.signatureKey='tidak-pernah-diisi-di-sini';
  const q=await b.bayar();
  assert.equal((await b.lunas(q)).status,200);
  assert.equal((await b.tagihan()).status,'lunas');
  assert.equal((await b.c.ok('GET','/api/gateway')).kunci.tandaTanganSalah,true,'the owner is told');
});

test('an unanswerable attempt blocks the invoice only while its item is open, and comes back when there is news', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p,'pending');
  s.mt.kunciDitolak=true;
  await sapuBayarOnline(db,opsi,maju(49*60));
  const [x]=await terbuka(s);
  assert.equal(x.alasan,'TIDAK_TERPERIKSA');
  assert.equal((await s.mulai()).body.error,'PEMBAYARAN_ONLINE_DIPERIKSA');
  await s.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/selesai`,{});
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.deepEqual(await terbuka(s),[],'the daily retry is not news');
  s.mt.kunciDitolak=false;
  assert.equal((await s.mulai()).status,200,'payable again');
  // Midtrans answers "pending" again, then goes silent again: that is news, so the same item opens again.
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.equal((await barisOnline(p.id)).status,'menunggu');
  s.mt.kunciDitolak=true;
  await sapuBayarOnline(db,opsi,maju(2*60));
  assert.ok((await terbuka(s)).some(i=>i.id===x.id));
  assert.equal((await s.mulai()).body.error,'PEMBAYARAN_ONLINE_DIPERIKSA');
});

test('a page nobody used ends quietly when the keys stop working, unless a notification came', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.kunciDitolak=true;
  await sapuBayarOnline(db,opsi,maju(49*60));
  assert.deepEqual(await s.tinjau(),[]);
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'kedaluwarsa');
  s.mt.kunciDitolak=false;
  assert.equal((await s.mulai()).status,200,'the invoice stays payable');
  s.mt.kunciDitolak=true;
  assert.equal((await s.lunas(p)).status,503);
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.equal((await terbuka(s))[0].alasan,'TIDAK_TERPERIKSA');
});

test('handled held or refunded items do not come back because Midtrans repeats itself', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'capture',p.gross,{fraud_status:'challenge',status_code:'201'});
  await publik.req('POST',p.notif,s.mt.notifikasi(p.kode,'pending',p.gross));
  await s.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(s))[0].id}/selesai`,{});
  await sapuBayarOnline(db,opsi,maju(61));
  assert.deepEqual(await terbuka(s),[]);
  await s.lunas(p);await s.lunas(p,'refund');
  await s.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(s))[0].id}/selesai`,{});
  await sapuBayarOnline(db,opsi,maju(25*60));
  assert.deepEqual(await terbuka(s),[]);
});

test('two attempts on one invoice settling at the same time are both recorded', async()=>{
  const s=await siapkan(300_000);
  await s.c.ok('PUT',`/api/tagihan/${s.t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-15',jumlah:100_000},{jatuhTempo:'2027-01-15',jumlah:150_000},{jatuhTempo:'2027-02-15',jumlah:50_000}]});
  const a=await s.bayar('cicilan');
  const tunai=await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:100_000,metode:'tunai'});
  const b=await s.bayar('cicilan');
  await s.c.ok('POST',`/api/pembayaran/${tunai.id}/batal`,{alasan:'salah catat'});
  assert.deepEqual([a.gross,b.gross],[100_000,150_000]);
  // Somebody else holds a share lock on the invoice, so both get as far as they can before either finishes.
  const lain=await db.connect();
  let r;
  try{
    await lain.query('BEGIN');await lain.query('SELECT 1 FROM tagihan WHERE id=$1 FOR KEY SHARE',[s.t.id]);
    const kerja=Promise.all([s.lunas(a),s.lunas(b)]);
    for(let i=0;i<200;i++){
      if((await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'`)).rows[0].n>=2)break;
      await new Promise(x=>setTimeout(x,10));
    }
    await lain.query('COMMIT');
    r=await kerja;
  }finally{lain.release();}
  assert.deepEqual(r.map(x=>x.status),[200,200]);
  assert.deepEqual(await s.tinjau(),[]);
  assert.equal((await s.tagihan()).dibayar,250_000);
  // Without the invoice locked first this ended in a deadlock; retried or not, it must not happen at all.
  assert.deepEqual([(await barisOnline(a.id)).cek_ke,(await barisOnline(b.id)).cek_ke],[1,1]);
});

test('a passing database error is retried, never turned into a review item', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const pasang=async(kali:number)=>{
    await db.query('DROP SEQUENCE IF EXISTS uji_macet_n CASCADE');await db.query('CREATE SEQUENCE uji_macet_n');
    await db.query(`CREATE OR REPLACE FUNCTION uji_macet() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
      IF NEW.lembaga_id='${s.ctx.lembagaId}' AND nextval('uji_macet_n')<=${kali} THEN RAISE EXCEPTION 'deadlock detected' USING ERRCODE='40P01'; END IF; RETURN NEW; END $f$`);
    await db.query('CREATE OR REPLACE TRIGGER uji_macet BEFORE INSERT ON pembayaran FOR EACH ROW EXECUTE FUNCTION uji_macet()');
  };
  const diam=console.error;console.error=()=>{};
  try{
    await pasang(1000);
    assert.equal((await s.lunas(p)).status,503,'Midtrans sends it again');
    assert.equal(await sapuBayarOnline(db,opsi,maju(6)),0);
    assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'menunggu');
    assert.deepEqual(await s.tinjau(),[]);
    await pasang(1);
    assert.equal((await s.lunas(p)).status,200,'once is absorbed at once');
  }finally{console.error=diam;await db.query('DROP TRIGGER IF EXISTS uji_macet ON pembayaran');}
  assert.equal((await s.tagihan()).status,'lunas');
  assert.deepEqual(await s.tinjau(),[]);
});

test('"record it" needs an open item', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const tunai=await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:300_000,metode:'tunai'});
  await s.lunas(p);
  const [x]=await terbuka(s);
  await s.c.ok('POST',`/api/pembayaran-tinjau/${x.id}/selesai`,{catatan:'sudah dikembalikan'});
  await s.c.ok('POST',`/api/pembayaran/${tunai.id}/batal`,{alasan:'salah catat'});
  assert.equal((await s.c.req('POST',`/api/pembayaran-tinjau/${x.id}/catat`)).body.error,'TINJAU_SUDAH_DITANGANI');
  assert.equal((await s.tagihan()).dibayar,0);
});

test('many looks at the status page ask Midtrans once', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const r=await Promise.all(Array.from({length:8},()=>publik.req('GET',`/api/publik/bayar/${p.id}`)));
  assert.ok(r.every(x=>x.status===200));
  assert.equal(s.mt.panggilanStatus,1);
});

const isiKunci=(s:Siap)=>({serverKey:s.mt.serverKey,clientKey:s.mt.clientKey,produksi:true});
const halamanDitolak=async(s:Siap)=>(await s.c.ok('GET','/api/gateway')).kunci.halamanDitolak;

test('a key that may not open payment pages: the owner sees it in Settings until a page opens again', async()=>{
  const s=await siapkan();
  s.mt.tanpaSnap.add(s.mt.serverKey);
  await s.c.ok('PUT','/api/gateway',isiKunci(s));
  assert.equal(await halamanDitolak(s),null,'nothing is known yet: saving only reads a status');
  assert.equal((await s.mulai()).body.error,'PEMBAYARAN_GAGAL_DIMULAI');
  assert.deepEqual(await halamanDitolak(s),{alasan:'kunci',pada:clock.now().toISOString()});
  await s.c.ok('PUT','/api/gateway',isiKunci(s));
  assert.equal((await halamanDitolak(s)).alasan,'kunci','saving the same key again proves nothing');
  s.mt.tanpaSnap.clear();
  await s.bayar();
  assert.equal(await halamanDitolak(s),null,'cleared by the next success');

  // Midtrans answers, but refuses for another reason (e.g. no payment method is active yet).
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:50_000,metode:'tunai'});
  s.mt.gagalBuat=true;
  await s.mulai();
  assert.equal((await halamanDitolak(s)).alasan,'lain');
  await gantiKunci(s);
  assert.equal(await halamanDitolak(s),null,'other keys start clean');

  const b=await siapkan(),uji=akunBaru(false);
  await b.c.ok('PUT','/api/gateway',{serverKey:uji.serverKey,clientKey:uji.clientKey,produksi:false});
  uji.tanpaSnap.add(uji.serverKey);
  assert.equal((await b.c.req('POST','/api/gateway/uji-bayar')).status,503);
  assert.equal((await halamanDitolak(b)).alasan,'kunci','a test payment finds it before any parent does');
});

test('while money is being checked the parent page offers no pay button; handled, it does, with neutral text', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:100_000,metode:'tunai'});
  await s.lunas(p);
  const portal=async()=>(await publik.ok('GET',`/api/publik/wali/${s.token}`)).tagihan[0];
  assert.equal((await portal()).onlineBerjalan.diperiksa,true);
  assert.equal((await portal()).bayarOnline,null);
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'ditinjau');
  await s.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(s))[0].id}/selesai`,{catatan:'sudah dikembalikan'});
  assert.deepEqual((await portal()).bayarOnline,{sisa:200_000,cicilan:null});
  assert.equal((await portal()).onlineBerjalan,null);
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${p.id}`)).status,'ditangani');

  const b=await siapkan();
  const q=await b.bayar();
  await b.lunas(q,'pending');
  b.mt.kunciDitolak=true;
  await sapuBayarOnline(db,opsi,maju(49*60),1000);
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${q.id}`)).status,'diperiksa');
  await b.c.ok('POST',`/api/pembayaran-tinjau/${(await terbuka(b))[0].id}/selesai`,{});
  assert.equal((await publik.ok('GET',`/api/publik/bayar/${q.id}`)).status,'ditangani');
});

/** Paid online after the invoice was settled in cash; the cash payment then turned out to be a mistake, so there is room. */
async function siapDicatat() {
  const s=await siapkan();
  const p=await s.bayar();
  const tunai=await s.c.ok('POST',`/api/tagihan/${s.t.id}/bayar`,{jumlah:300_000,metode:'tunai'});
  await s.lunas(p);
  const [x]=await terbuka(s);
  await s.c.ok('POST',`/api/pembayaran/${tunai.id}/batal`,{alasan:'salah catat'});
  return {s,p,x,catat:()=>s.c.req('POST',`/api/pembayaran-tinjau/${x.id}/catat`)};
}

test('"record it" needs Midtrans to confirm the money now, and says so when no key works', async()=>{
  const {s,p,catat}=await siapDicatat();
  s.mt.gagalStatus=true;
  assert.equal((await catat()).body.error,'GATEWAY_TIDAK_TERHUBUNG');
  s.mt.gagalStatus=false;s.mt.kunciDitolak=true;
  assert.equal((await catat()).body.error,'TINJAU_TANPA_KUNCI');
  s.mt.kunciDitolak=false;s.mt.statusPesanan.clear();
  assert.equal((await catat()).body.error,'TINJAU_TIDAK_DIKONFIRMASI','no such order');
  s.mt.atur(p.kode,'pending',p.gross);
  assert.equal((await catat()).body.error,'TINJAU_TIDAK_DIKONFIRMASI','not paid');
  s.mt.atur(p.kode,'settlement',p.gross-1000);
  assert.equal((await catat()).body.error,'TINJAU_TIDAK_DIKONFIRMASI','another amount');
  assert.equal((await s.tagihan()).dibayar,0);
  s.mt.atur(p.kode,'settlement',p.gross);
  assert.equal((await catat()).status,200);
  assert.equal((await s.tagihan()).dibayar,300_000);
});

test('"record it" is refused once part of the money went back', async()=>{
  const {s,p,catat}=await siapDicatat();
  s.mt.atur(p.kode,'partial_refund',p.gross,{refund_amount:'100000.00'});
  assert.equal((await catat()).body.error,'TINJAU_TIDAK_BISA_DICATAT');
  s.mt.atur(p.kode,'settlement',p.gross);
  assert.equal((await catat()).body.error,'TINJAU_TIDAK_BISA_DICATAT','also when a later answer no longer mentions it');
  assert.equal((await s.tagihan()).dibayar,0);
});

test('money under review that goes back is noticed within a day; a handled item is left alone', async()=>{
  const {s,p}=await siapDicatat();
  s.mt.atur(p.kode,'refund',p.gross);
  await sapuBayarOnline(db,opsi,maju(25*60),1000);
  assert.deepEqual(await terbuka(s),[]);
  assert.equal((await barisOnline(p.id)).status,'dikembalikan');

  const b=await siapDicatat();
  await b.s.c.ok('POST',`/api/pembayaran-tinjau/${b.x.id}/selesai`,{});
  const n=b.s.mt.panggilanStatus;
  await sapuBayarOnline(db,opsi,maju(25*60),1000);
  assert.equal(b.s.mt.panggilanStatus,n);
});

test('a full queue of open payments does not keep refunds of paid ones from being noticed', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.lunas(p);await s.lunas(p,'refund');s.mt.atur(p.kode,'refund',p.gross);
  await db.query(`UPDATE pembayaran_online SET dicek_pada='2026-12-01' WHERE id=$1`,[p.id]);
  await db.query(`INSERT INTO pembayaran_online(lembaga_id,tagihan_id,kode,kunci_versi,produksi,jumlah,snap_token,dibuat_pada,kedaluwarsa_pada)
    SELECT lembaga_id,tagihan_id,'inv-'||md5(random()::text),kunci_versi,true,1000,'x',dibuat_pada,kedaluwarsa_pada FROM pembayaran_online,generate_series(1,60) WHERE id=$1`,[p.id]);
  const now=maju(10);
  await sapuBayarOnline(db,opsi,now);
  assert.equal((await barisOnline(p.id)).dicek_pada.getTime(),now.getTime());
  assert.ok((await db.query('SELECT 1 FROM pembayaran_online WHERE lembaga_id=$1 AND dicek_pada=$2',[s.ctx.lembagaId,now])).rowCount!>20,'most of the round is still for open ones');
  await db.query(`DELETE FROM pembayaran_online WHERE lembaga_id=$1 AND snap_token='x'`,[s.ctx.lembagaId]);
});

test('a replayed notification adds no row and asks nothing, unless we failed the first time', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  const catatan=async()=>(await db.query(`SELECT 1 FROM catatan_gateway WHERE pembayaran_online_id=$1 AND sumber='notifikasi'`,[p.id])).rowCount;
  assert.equal((await s.lunas(p,'pending')).status,200);
  assert.equal(await catatan(),1);
  s.mt.gagalStatus=true;maju(1);
  assert.equal((await s.lunas(p)).status,503);
  maju(1);
  assert.equal((await s.lunas(p)).status,503,'still failing: not taken for done');
  s.mt.gagalStatus=false;maju(1);
  assert.equal((await s.lunas(p)).status,200);
  assert.equal((await s.tagihan()).status,'lunas','the retry after our own failure counts');
  assert.equal(await catatan(),2);
  const n=s.mt.panggilanStatus;maju(1);
  for(let i=0;i<5;i++)assert.equal((await s.lunas(p)).status,200);
  assert.equal(s.mt.panggilanStatus,n);
  assert.equal(await catatan(),2);

  // The status API was behind the notification: the same body again is asked about again, and still stored once.
  const b=await siapkan();
  const q=await b.bayar();
  const lunas=b.mt.notifikasi(q.kode,'settlement',q.gross);
  assert.equal((await publik.req('POST',q.notif,lunas)).status,200);maju(1);
  assert.equal((await b.lunas(q)).status,200);
  assert.equal((await b.tagihan()).status,'lunas');
});

test('saving the same keys again keeps their version, so an open page is reused', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  await s.c.ok('PUT','/api/gateway',isiKunci(s));
  assert.equal((await s.bayar()).id,p.id);
  assert.equal(s.mt.dibuat.length,1);
  assert.equal((await db.query('SELECT 1 FROM gateway_kunci_lama WHERE lembaga_id=$1',[s.ctx.lembagaId])).rowCount,0);
  await s.c.ok('PUT','/api/gateway',{...isiKunci(s),signatureKey:'tanda-tangan-lain-1'});
  assert.notEqual((await s.bayar()).id,p.id,'one key differs: a new version');
});

test('the worker checks online payments in a loop of its own', async()=>{
  const s=await siapkan();
  const p=await s.bayar();
  s.mt.atur(p.kode,'settlement',p.gross);maju(5);
  const deps:putaran.WorkerDeps={db,publicAppUrl:'https://les.test',gatewayUntuk:()=>null,now:clock.now,gatewayLembaga:{brankas,gateway}};
  const n=s.mt.panggilanStatus;
  await putaran.jalankanPutaran(deps,{paksa:true});
  assert.equal(s.mt.panggilanStatus,n,'a gateway that hangs cannot hold up messages and email');
  await db.query('UPDATE pembayaran_online SET dicek_pada=NULL WHERE id=$1',[p.id]);
  for(let i=0;i<10&&(await s.tagihan()).status!=='lunas';i++)await putaran.jalankanPutaranBayarOnline(deps,{paksa:true});
  assert.equal((await s.tagihan()).status,'lunas');
});

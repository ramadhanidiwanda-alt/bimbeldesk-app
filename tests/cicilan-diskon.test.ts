import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,type Client } from './helpers.js';
import { jadwalkanSemua,kirimAntrean,TEMPLAT_BAWAAN } from '../packages/modules/src/whatsapp.js';
import { bagiCicilan } from '../packages/modules/src/tagihan.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db);
after(()=>db.end());

const URL_PUBLIK='https://les.test';
async function jadwalkan(){return jadwalkanSemua(db,clock.now(),URL_PUBLIK);}
async function kiriman(c:Client,status?:string){return c.ok('GET',`/api/wa-kiriman${status?`?status=${status}`:''}`);}
async function sambung(c:Client){await c.ok('POST','/api/wa-sambung');assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');}

async function siapkan() {
  clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB
  const c=await daftarLembaga(app,'privat');
  const nomor=`0816${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
  const m=await c.ok('POST','/api/murid',{nama:'Sari',wali:{nama:'Bu Sari',msisdn:nomor}});
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'Mat 4x',jumlahPertemuan:4,masaBerlakuHari:30,harga:400000});
  return {c,m,prog};
}

// ---------- Discounts ----------

test('a typed discount on a manual invoice: net amount, type and note on invoice, receipt and portal', async()=>{
  const {c,m}=await siapkan();
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'pendaftaran',deskripsi:'Pendaftaran',jumlah:200000,diskonPersen:10,jenisDiskon:'saudara',catatanDiskon:'Kakak juga les di sini'});
  let d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.diskon,20000);assert.equal(d.netto,180000);assert.equal(d.jenisDiskon,'saudara');assert.equal(d.catatanDiskon,'Kakak juga les di sini');
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:180000,metode:'tunai'});
  d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.status,'lunas');
  const k=await c.ok('GET',`/api/pembayaran/${b.id}`);
  assert.equal(k.jenisDiskon,'saudara');assert.equal(k.diskon,20000);assert.equal(k.sisaTagihan,0);
  const w=await c.ok('GET',`/api/wali/${m.waliId}`);
  const token=String(w.tautanPortal).split('/w/')[1];
  const p=(await c.req('GET',`/api/publik/wali/${token}`)).body;
  const pt=p.tagihan.find((x:any)=>x.id===t.id);
  assert.equal(pt.jenisDiskon,'saudara');assert.equal(pt.diskon,20000);assert.equal(pt.netto,180000);
  // No discount -> no type stored, so nothing says "scholarship" for Rp0.
  const nol=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Modul',jumlah:50000,jenisDiskon:'beasiswa'});
  assert.equal((await c.ok('GET',`/api/tagihan/${nol.id}`)).jenisDiskon,null);
  assert.equal((await c.req('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'x',jumlah:50000,jenisDiskon:'gratis',diskon:1000})).status,400);
});

test('a discount on a package bought or renewed; finance shows net amounts and discounts by type', async()=>{
  const {c,m,prog}=await siapkan();
  const beli=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,diskon:{diskon:50000,jenisDiskon:'promo',catatanDiskon:'Promo Desember'}});
  assert.ok(beli.tagihanId);
  const t=await c.ok('GET',`/api/tagihan/${beli.tagihanId}`);
  assert.equal(t.netto,350000);assert.equal(t.jenisDiskon,'promo');
  const r=await c.ok('POST',`/api/paket/${beli.id}/perpanjang`,{diskon:{diskonPersen:100,jenisDiskon:'beasiswa'}});
  const t2=await c.ok('GET',`/api/tagihan/${r.tagihanId}`);
  assert.equal(t2.netto,0);assert.equal(t2.status,'lunas','a full scholarship is paid by definition');
  assert.equal((await c.req('POST','/api/paket',{muridId:m.id,programId:prog.id,diskon:{diskon:400001}})).body.error,'DISKON_MELEBIHI_JUMLAH');
  const k=await c.ok('GET','/api/keuangan?periode=2026-12');
  assert.equal(k.tagihan.netto,350000);assert.equal(k.tagihan.diskon,450000);
  const by=(j:string)=>k.diskonPerJenis.find((x:any)=>x.jenis===j);
  assert.equal(by('promo').nilai,50000);assert.equal(by('beasiswa').nilai,400000);
});

test('a discount after the fact cancels and replaces an unpaid invoice; refused once something is paid', async()=>{
  const {c,m,prog}=await siapkan();
  const beli=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id});
  const baru=await c.ok('POST',`/api/tagihan/${beli.tagihanId}/diskon`,{diskon:40000,jenisDiskon:'saudara'});
  const lama=await c.ok('GET',`/api/tagihan/${beli.tagihanId}`);
  assert.equal(lama.status,'batal');
  const t=await c.ok('GET',`/api/tagihan/${baru.id}`);
  assert.equal(t.netto,360000);assert.equal(t.paketId,beli.id);assert.equal(t.penggantiDari,beli.tagihanId);assert.equal(t.jatuhTempo,lama.jatuhTempo);
  assert.equal((await c.req('POST',`/api/tagihan/${baru.id}/diskon`,{diskon:0})).body.error,'DISKON_KOSONG');
  await c.ok('POST',`/api/tagihan/${baru.id}/bayar`,{jumlah:1000,metode:'tunai'});
  assert.equal((await c.req('POST',`/api/tagihan/${baru.id}/diskon`,{diskon:1000})).body.error,'TAGIHAN_SUDAH_ADA_PEMBAYARAN');
  const k=await c.ok('GET','/api/keuangan?periode=2026-12');
  assert.equal(k.tagihan.netto,360000,'the cancelled invoice no longer counts');
});

// ---------- Instalments ----------

test('instalments are allocated in order and cancelling a payment moves the allocation back', ()=>{
  const r=[{ke:1,jatuhTempo:'2026-12-10',jumlah:100},{ke:2,jatuhTempo:'2027-01-10',jumlah:100},{ke:3,jatuhTempo:'2027-02-10',jumlah:50}];
  const a=bagiCicilan(r,150,'2026-12-20');
  assert.deepEqual(a.map(x=>[x.status,x.sisa,x.terlambatHari]),[['lunas',0,0],['sebagian',50,0],['belum_bayar',50,0]]);
  assert.deepEqual(bagiCicilan(r,0,'2026-12-20').map(x=>x.terlambatHari),[10,0,0]);
});

test('an instalment plan: amounts must add up, partial payments show as partly paid, overdue follows the next instalment', async()=>{
  const {c,m}=await siapkan();
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Paket semester',jumlah:900000,jatuhTempo:'2026-12-01'});
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).terlambatHari,8);
  assert.equal((await c.req('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-10',jumlah:300000},{jatuhTempo:'2027-01-10',jumlah:300000}]})).body.error,
    'CICILAN_TIDAK_SAMA_DENGAN_TAGIHAN');
  assert.equal((await c.req('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2027-01-10',jumlah:450000},{jatuhTempo:'2026-12-10',jumlah:450000}]})).body.error,
    'CICILAN_TANGGAL_TIDAK_URUT');
  assert.equal((await c.req('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-10',jumlah:900000}]})).status,400,'at least two');
  await c.ok('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-10',jumlah:300000},{jatuhTempo:'2027-01-10',jumlah:300000},{jatuhTempo:'2027-02-10',jumlah:300000}]});
  let d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.cicilan.length,3);assert.equal(d.terlambatHari,0,'the first instalment is due tomorrow');
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:300000,metode:'transfer'});
  d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.status,'sebagian');assert.deepEqual(d.cicilan.map((x:any)=>x.status),['lunas','belum_bayar','belum_bayar']);
  assert.equal(d.cicilanBerikut.ke,2);
  const k=await c.ok('GET',`/api/pembayaran/${b.id}`);
  assert.deepEqual(k.cicilan.map((x:any)=>x.status),['lunas','belum_bayar','belum_bayar'],'the receipt shows the plan as it stood');
  // Replacing the plan later does not change the old receipt.
  clock.set('2026-12-09T04:00:00Z');
  await c.ok('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-10',jumlah:300000},{jatuhTempo:'2027-03-10',jumlah:600000}]});
  assert.equal((await c.ok('GET',`/api/pembayaran/${b.id}`)).cicilan.length,3);
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).cicilan.length,2);
  await c.ok('POST',`/api/pembayaran/${b.id}/batal`,{alasan:'salah catat'});
  clock.set('2026-12-12T03:00:00Z');
  d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.cicilan[0].status,'belum_bayar');assert.equal(d.terlambatHari,2);
  await c.ok('DELETE',`/api/tagihan/${t.id}/cicilan`);
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).terlambatHari,11,'back to the invoice due date');
  assert.equal((await c.req('DELETE',`/api/tagihan/${t.id}/cicilan`)).status,404);
});

test('instalment reminders are off by default; an invoice with a plan never gets the whole-invoice reminder', async()=>{
  const {c,m}=await siapkan();
  clock.set('2026-12-05T03:00:00Z'); // issued days before, so the D-3 reminder is not held back as "just issued"
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Semester',jumlah:600000,jatuhTempo:'2026-12-12'});
  await sambung(c);
  await c.ok('PUT',`/api/tagihan/${t.id}/cicilan`,{angsuran:[{jatuhTempo:'2026-12-12',jumlah:300000},{jatuhTempo:'2027-01-12',jumlah:300000}]});
  const tpl=await c.ok('GET','/api/wa-templat');
  assert.equal(tpl.find((x:any)=>x.pemicu==='cicilan_jatuh_tempo').aktif,false);
  assert.equal(tpl.find((x:any)=>x.pemicu==='perpanjangan').aktif,false);
  clock.set('2026-12-09T05:00:00Z'); // 12:00 WIB, D-3 of the first instalment and of the invoice
  await jadwalkan();
  let semua=await kiriman(c);
  assert.ok(!semua.some((x:any)=>x.pemicu==='jatuh_tempo'),'a plan replaces the whole-invoice reminder even while its own template is off');
  assert.ok(!semua.some((x:any)=>x.pemicu==='cicilan_jatuh_tempo'));
  // Editing the text alone does not switch it on.
  await c.ok('PUT','/api/wa-templat',{pemicu:'cicilan_jatuh_tempo',teks:TEMPLAT_BAWAAN.id.cicilan_jatuh_tempo});
  assert.equal((await c.ok('GET','/api/wa-templat')).find((x:any)=>x.pemicu==='cicilan_jatuh_tempo').aktif,false);
  await c.ok('PUT','/api/wa-templat',{pemicu:'cicilan_jatuh_tempo',aktif:true});
  clock.set('2026-12-12T03:00:00Z'); // due day
  await jadwalkan();
  semua=await kiriman(c);
  const ci=semua.filter((x:any)=>x.pemicu==='cicilan_jatuh_tempo');
  assert.equal(ci.length,1);assert.match(ci[0].teks,/cicilan ke-1/);assert.match(ci[0].teks,/Rp300\.000/);
  assert.equal(semua.filter((x:any)=>x.pemicu==='jatuh_tempo').length,0,'no whole-invoice reminder on the due day');
});

// ---------- One-tap renewal ----------

test('one-tap renewal: invoice for the same package; wa.me text while the template is off, queued when on', async()=>{
  const {c,m,prog}=await siapkan();
  const beli=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id});
  const r=await c.ok('POST',`/api/paket/${beli.id}/perpanjang`,{kirimWa:true});
  assert.ok(r.tagihanId);
  assert.equal(r.wa.cara,'manual');assert.match(r.wa.teks,/Rp400\.000/);assert.match(r.wa.teks,/https:\/\/les\.test\/w\//);
  assert.match(r.wa.tujuan,/^628/);
  const t=await c.ok('GET',`/api/tagihan/${r.tagihanId}`);
  assert.equal(t.jenis,'paket');assert.equal(t.jumlah,400000);
  assert.equal((await c.req('POST',`/api/paket/${beli.id}/perpanjang`,{kirimWa:true})).status,409,'no second renewal');

  // Template on and number connected: queued once, and it replaces the generic "invoice issued" message.
  const x=await siapkan();
  await sambung(x.c);
  await x.c.ok('PUT','/api/wa-templat',{pemicu:'perpanjangan',aktif:true});
  clock.set('2026-12-09T04:00:00Z');
  const b2=await x.c.ok('POST','/api/paket',{muridId:x.m.id,programId:x.prog.id,buatTagihan:false});
  const r2=await x.c.ok('POST',`/api/paket/${b2.id}/perpanjang`,{kirimWa:true});
  assert.deepEqual(r2.wa,{cara:'antre'});
  await jadwalkan();await jadwalkan();
  const antre=await kiriman(x.c,'antre');
  assert.deepEqual(antre.map((k:any)=>k.pemicu),['perpanjangan']);
  for(let i=0;i<5;i++){await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);clock.set(new Date(clock.now().getTime()+21_000).toISOString());}
  const terkirim=await kiriman(x.c,'terkirim');
  assert.deepEqual(terkirim.map((k:any)=>k.pemicu),['perpanjangan']);
  assert.match(terkirim[0].teks,/diperpanjang/);
});

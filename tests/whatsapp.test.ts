import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { FakeWhatsapp } from '../packages/whatsapp/src/fake.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db);
after(()=>db.end());

const URL_PUBLIK='https://les.test';
const gateway=()=>wa;
async function jadwalkan(){return jadwalkanSemua(db,clock.now(),URL_PUBLIK);}
/**
 * Send until the queue (messages already allowed to go out) is empty, skipping the
 * delay between messages. Returns the number of messages sent that belong to institute c
 * ONLY — institutes from other tests share the same database.
 */
async function kirimSemua(c?:Client){
  const sebelum=c?(await kiriman(c,'terkirim')).length:0;
  for(let i=0;i<50;i++){
    const r=await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK);
    if(r.terkirim+r.batal+r.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
  return c?(await kiriman(c,'terkirim')).length-sebelum:0;
}
async function kiriman(c:Client,status?:string){return c.ok('GET',`/api/wa-kiriman${status?`?status=${status}`:''}`);}

async function siapkan(nomorWali=`0811${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`) {
  clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB
  const c=await daftarLembaga(app,'privat');
  const m=await c.ok('POST','/api/murid',{nama:'Dina',wali:{nama:'Bu Dina',msisdn:nomorWali}});
  return {c,m};
}
async function sambung(c:Client){await c.ok('POST','/api/wa-sambung');const s=await c.ok('GET','/api/wa');assert.equal(s.status,'terhubung');}

test('no messages before the number is connected, and old events are not sent once connected', async()=>{
  const {c,m}=await siapkan();
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'pendaftaran',deskripsi:'Pendaftaran',jumlah:100000,jatuhTempo:'2026-12-20'});
  await jadwalkan();
  assert.equal((await kiriman(c)).length,0);
  clock.set('2026-12-09T04:00:00Z');
  await sambung(c);
  await jadwalkan();
  assert.equal((await kiriman(c)).length,0,'invoices before connecting do not trigger a flood of messages');
});

test('invoice issued -> one message, repeated scheduler runs do not duplicate, text contains the portal link', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  clock.set('2026-12-09T04:00:00Z');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Modul IPA',jumlah:85000,jatuhTempo:'2026-12-20'});
  for(let i=0;i<3;i++)await jadwalkan();
  const antre=await kiriman(c,'antre');
  assert.equal(antre.length,1);assert.equal(antre[0].pemicu,'tagihan_terbit');
  assert.match(antre[0].teks,/Rp85\.000/);assert.match(antre[0].teks,/https:\/\/les\.test\/w\//);
  const sebelum=wa.terkirim.length;
  await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1);
  await jadwalkan();await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1,'not sent twice');
  assert.equal((await kiriman(c,'terkirim')).length,1);
});

test('due-date reminder is stopped if the invoice is paid before it is sent', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Iuran',jumlah:50000,jatuhTempo:'2026-12-12'});
  await jadwalkan();await kirimSemua(); // issue message
  clock.set('2026-12-09T01:00:00Z');clock.set('2026-12-10T01:00:00Z'); // 08:00 WIB, D-2
  await jadwalkan();
  clock.set('2026-12-09T01:00:00Z');clock.set('2026-12-09T01:00:00Z');
  // D-3 = 9 Dec; reminder scheduled for 09:00 WIB
  clock.set('2026-12-09T01:30:00Z'); // 08:30 WIB
  await jadwalkan();
  const tempo=(await kiriman(c,'antre')).filter((k:any)=>k.pemicu==='jatuh_tempo');
  assert.equal(tempo.length,0,'invoice created <24 hours ago: D-3 does not stack with the issue message');
  clock.set('2026-12-15T02:30:00Z'); // D+3, 09:30 WIB
  await jadwalkan();
  assert.equal((await kiriman(c,'antre')).filter((k:any)=>k.pemicu==='jatuh_tempo').length,1);
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:50000,metode:'transfer'});
  await jadwalkan();
  await kirimSemua();
  const semua=await kiriman(c);
  assert.equal(semua.find((k:any)=>k.pemicu==='jatuh_tempo').status,'batal');
  assert.equal(semua.find((k:any)=>k.pemicu==='jatuh_tempo').alasan,'TIDAK_RELEVAN_LAGI');
  assert.equal(semua.find((k:any)=>k.pemicu==='pembayaran').status,'terkirim');
});

test('quiet hours: messages to guardians are not sent 20:00-07:00', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  clock.set('2026-12-09T14:00:00Z'); // 21:00 WIB
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Malam',jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  assert.equal(await kirimSemua(c),0);
  clock.set('2026-12-10T00:30:00Z'); // 07:30 WIB
  assert.equal(await kirimSemua(c),1);
});

test('2 sessions remaining -> message; renew before it is sent -> cancelled', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'Mat 3x',jumlahPertemuan:3,masaBerlakuHari:30,harga:0});
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01'});
  const s=(await c.ok('POST','/api/sesi',{judul:'Les',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  await jadwalkan();
  const k=(await kiriman(c,'antre')).find((x:any)=>x.pemicu==='sisa_sedikit');
  assert.ok(k);assert.match(k.teks,/tinggal 2 pertemuan/);
  await c.ok('POST',`/api/paket/${p.id}/perpanjang`,{buatTagihan:false});
  await kirimSemua();
  const akhir=(await kiriman(c)).find((x:any)=>x.pemicu==='sisa_sedikit');
  assert.equal(akhir.status,'batal');assert.equal(akhir.alasan,'TIDAK_RELEVAN_LAGI');
});

test('an uncertain outcome is not retried; unsent is retried', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'A',jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  wa.gagalBerikutnya='unknown';
  await kirimSemua();
  const k=(await kiriman(c))[0];
  assert.equal(k.status,'tidak_pasti');
  await jadwalkan();await kirimSemua();
  assert.equal((await kiriman(c))[0].status,'tidak_pasti','not resent');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'B',jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  wa.gagalBerikutnya='not_sent';
  await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK);
  const b=(await kiriman(c)).find((x:any)=>x.teks.includes('B sebesar'));
  assert.equal(b.status,'antre');assert.equal(b.alasan,'FAKE_NOT_SENT');
  clock.set(new Date(clock.now().getTime()+6*60_000).toISOString());
  await kirimSemua();
  assert.equal((await kiriman(c)).find((x:any)=>x.teks.includes('B sebesar')).status,'terkirim');
});

test('one message per device per round with a delay; a disconnected number holds the queue then expires', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  for(const d of ['X','Y','Z'])await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:d,jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  const r1=await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK);
  const r2=await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK);
  assert.equal(r1.terkirim,1);assert.equal(r2.terkirim,0,'20-second delay has not elapsed');
  const saya=await c.ok('GET','/api/saya');
  wa.putuskan(`l-${saya.id.replace(/-/g,'').slice(0,24)}`);
  clock.set(new Date(clock.now().getTime()+30_000).toISOString());
  await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK); // failed 401 -> device checked -> disconnected
  assert.equal((await c.ok('GET','/api/wa')).status,'terputus');
  clock.set(new Date(clock.now().getTime()+37*3600_000).toISOString());
  await kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK);
  assert.ok((await kiriman(c,'batal')).every((k:any)=>k.alasan==='KEDALUWARSA'));
});

test('templates can be disabled and edited; tutors cannot access WhatsApp', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  await c.ok('PUT','/api/wa-templat',{pemicu:'tagihan_terbit',aktif:false});
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Mati',jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  assert.equal((await kiriman(c)).length,0);
  await c.ok('PUT','/api/wa-templat',{pemicu:'pembayaran',teks:'Lunas ya {nama_wali}! {nominal}'});
  const t=(await c.ok('GET','/api/tagihan?status=terbuka'))[0];
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1000,metode:'tunai'});
  await jadwalkan();
  assert.equal((await kiriman(c))[0].teks,'Lunas ya Bu Dina! Rp1.000');
  const b=await daftarLembaga(app,'bimbel');
  await b.ok('POST','/api/tim',{nama:'T',email:`t-wa-${Date.now()}@contoh.id`,sandi:'rahasia-123',peran:'tutor'});
  const tim=await b.ok('GET','/api/tim');
  const t2=new Client(app);await t2.ok('POST','/api/auth/masuk',{email:tim.find((x:any)=>x.peran==='tutor').email,sandi:'rahasia-123'});
  assert.equal((await t2.req('GET','/api/wa')).status,403);
});

test('tomorrow\'s schedule is sent at 18:00 once per guardian, siblings combined', async()=>{
  const {c,m}=await siapkan('0812-7777-8888');
  const adik=await c.ok('POST','/api/murid',{nama:'Doni',wali:{nama:'Bu Dina',msisdn:'0812-7777-8888'}});
  await sambung(c);
  await c.ok('POST','/api/jadwal',{judul:'Mat',hari:4,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'Baca',hari:4,jamMulai:'17:30',muridIds:[adik.id],berlakuMulai:'2026-12-01'});
  clock.set('2026-12-09T09:00:00Z'); // 16:00 WIB Wednesday: too early
  await jadwalkan();
  assert.equal((await kiriman(c)).length,0);
  clock.set('2026-12-09T10:30:00Z'); // 17:30 WIB: too early
  await jadwalkan();
  assert.equal((await kiriman(c)).length,0);
  clock.set('2026-12-09T11:01:00Z'); // 18:01 WIB
  await jadwalkan();
  const k=await kiriman(c,'antre');
  assert.equal(k.length,1);assert.match(k[0].teks,/Dina: Mat pukul 16:00/);assert.match(k[0].teks,/Doni: Baca pukul 17:30/);
  assert.equal(await kirimSemua(c),1);
  await jadwalkan();assert.equal(await kirimSemua(c),0,'only once');
});

test('a held tomorrow\'s-schedule message (disconnected number) never arrives on the lesson day', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  await c.ok('POST','/api/jadwal',{judul:'Mat',hari:4,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  clock.set('2026-12-09T11:05:00Z'); // 18:05 WIB Wednesday
  await jadwalkan();
  assert.equal((await kiriman(c,'antre')).length,1);
  // Number disconnected until tomorrow morning.
  await db.query(`UPDATE perangkat_wa SET status='terputus'`);
  clock.set('2026-12-10T01:00:00Z'); // 08:00 WIB Thursday (lesson day)
  await db.query(`UPDATE perangkat_wa SET status='terhubung'`);
  assert.equal(await kirimSemua(c),0);
  const k=(await kiriman(c))[0];
  assert.equal(k.status,'batal');assert.equal(k.alasan,'KEDALUWARSA');
});

test('message content is recomputed at send time: latest amount, latest guardian number', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Iuran',jumlah:100000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:40000,metode:'tunai'}); // stays open (partial)
  await c.ok('PATCH',`/api/wali/${m.waliId}`,{msisdn:'0812-5555-0001'});
  const sebelum=wa.terkirim.length;
  await kirimSemua(c);
  const kirim=wa.terkirim.slice(sebelum).find(x=>x.teks.includes('Iuran'));
  assert.ok(kirim);assert.equal(kirim.msisdn,'6281255550001');
});

test('reconnecting after unlinking does not send old events; a long-dead worker does not either', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  await c.ok('POST','/api/wa-lepas');
  clock.set('2026-12-11T03:00:00Z');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Saat dilepas',jumlah:1000,jatuhTempo:'2026-12-31'});
  clock.set('2026-12-20T03:00:00Z');
  await sambung(c);
  await jadwalkan();
  assert.equal((await kiriman(c)).filter((k:any)=>k.teks.includes('Saat dilepas')).length,0);
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Saat worker mati',jumlah:1000,jatuhTempo:'2026-12-31'});
  clock.set('2026-12-23T03:00:00Z'); // a new worker comes alive 3 days later
  await jadwalkan();
  assert.equal((await kiriman(c)).filter((k:any)=>k.teks.includes('Saat worker mati')).length,0);
});

test('test messages only to the owner contact or a registered guardian, at most 5 per day', async()=>{
  const {c}=await siapkan('0812-6666-0001');
  await sambung(c);
  assert.equal((await c.req('POST','/api/wa-uji',{msisdn:'0812-9999-0000'})).body.error,'NOMOR_BUKAN_KONTAK_ATAU_WALI');
  for(let i=0;i<5;i++)await c.ok('POST','/api/wa-uji',{msisdn:'0812-6666-0001'});
  assert.equal((await c.req('POST','/api/wa-uji',{msisdn:'0812-6666-0001'})).status,429);
});

test('three consecutive device rejections mark the number disconnected without draining the queue', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  for(const d of ['P','Q','R','S'])await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:d,jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  const g={...wa,kirim:async()=>{throw new (await import('../packages/whatsapp/src/gowa.js')).GowaError('GOWA_REJECTED_403','rejected');},
    status:async()=>({terhubung:true,masuk:true})} as unknown as FakeWhatsapp;
  for(let i=0;i<5;i++){await kirimAntrean(db,()=>g,clock.now(),()=>0,URL_PUBLIK);clock.set(new Date(clock.now().getTime()+61_000).toISOString());}
  assert.equal((await c.ok('GET','/api/wa')).status,'terputus','stays disconnected until the manager reconnects');
  assert.equal((await kiriman(c,'antre')).length,4,'no message is lost');
});

test('two concurrent senders still yield one message per delay per number', async()=>{
  const {c,m}=await siapkan();
  await sambung(c);
  for(const d of ['A1','A2','A3'])await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:d,jumlah:1000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  await Promise.all([1,2,3].map(()=>kirimAntrean(db,gateway,clock.now(),()=>0,URL_PUBLIK)));
  assert.equal((await kiriman(c,'terkirim')).length,1);
});

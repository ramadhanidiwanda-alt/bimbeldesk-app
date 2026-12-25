import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db);
after(()=>db.end());

test('WhatsApp number at sign-up becomes the institute contact; invalid number is rejected', async()=>{
  const c=new Client(app);
  const r=await c.req('POST','/api/auth/daftar',{nama:'A',email:'wa-salah@contoh.id',sandi:'rahasia-123',namaLembaga:'Les A',mode:'privat',nomorWa:'021-555'});
  assert.equal(r.status,400);
  await c.ok('POST','/api/auth/daftar',{nama:'A',email:'wa-ok@contoh.id',sandi:'rahasia-123',namaLembaga:'Les A',mode:'privat',nomorWa:'0812-4444-5555'});
  assert.equal((await c.ok('GET','/api/saya')).kontakMsisdn,'6281244445555');
});

test('percentage discount is rounded and recorded; cannot be combined with a fixed discount', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'privat');
  const m=await c.ok('POST','/api/murid',{nama:'Rina',wali:{nama:'Ibu',msisdn:'0812-4000-0001'}});
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'pendaftaran',deskripsi:'Daftar',jumlah:150000,diskonPersen:15});
  const d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.diskon,22500);assert.equal(d.netto,127500);assert.equal(d.catatanDiskon,'diskon 15%');
  assert.equal((await c.req('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'x',jumlah:1000,diskon:100,diskonPersen:10})).status,400);
});

test('proof photo: real images only, at most one, readable only by its owner', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'privat');
  const m=await c.ok('POST','/api/murid',{nama:'Rio',wali:{nama:'Ibu',msisdn:'0812-4000-0002'}});
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Buku',jumlah:50000});
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:50000,metode:'transfer'});
  const palsu='data:image/png;base64,'+Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.equal((await c.req('POST',`/api/pembayaran/${b.id}/bukti`,{dataUrl:palsu})).body.error,'BUKTI_BUKAN_GAMBAR');
  await c.ok('POST',`/api/pembayaran/${b.id}/bukti`,{dataUrl:PNG_KECIL});
  assert.equal((await c.ok('POST',`/api/pembayaran/${b.id}/bukti`,{dataUrl:PNG_KECIL})).versi,2,'replacing the photo = new version');
  const res=await app.inject({method:'GET',url:`/api/pembayaran/${b.id}/bukti`,headers:{cookie:c.cookie}});
  assert.equal(res.statusCode,200);assert.equal(res.headers['content-type'],'image/png');assert.equal(res.headers['x-content-type-options'],'nosniff');
  assert.equal((await c.ok('GET',`/api/pembayaran/${b.id}`)).adaBukti,true);
  const besar='data:image/jpeg;base64,'+Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(2.1*1024*1024)]).toString('base64');
  const t2=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'L',jumlah:1000});
  const b2=await c.ok('POST',`/api/tagihan/${t2.id}/bayar`,{jumlah:1000,metode:'transfer'});
  const r=await c.req('POST',`/api/pembayaran/${b2.id}/bukti`,{dataUrl:besar});
  assert.equal(r.status,400);assert.equal(r.body.error,'BUKTI_TERLALU_BESAR');
  // A cancelled payment does not accept proof; a tutor cannot upload or view.
  await c.ok('POST',`/api/pembayaran/${b2.id}/batal`,{alasan:'salah catat'});
  assert.equal((await c.req('POST',`/api/pembayaran/${b2.id}/bukti`,{dataUrl:PNG_KECIL})).body.error,'PEMBAYARAN_DIBATALKAN');
  assert.match(String(res.headers['content-security-policy']),/sandbox/);
});

test('a sudden excuse deducts quota (default like absent), a normal excuse does not; the report counts it as excused', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'privat');
  const m=await c.ok('POST','/api/murid',{nama:'Sari',wali:{nama:'Ibu',msisdn:'0812-4000-0003'}});
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'P4',jumlahPertemuan:4,masaBerlakuHari:30,harga:0});
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01'});
  const s1=(await c.ok('POST','/api/sesi',{judul:'L',tanggal:'2026-12-02',jamMulai:'10:00',muridIds:[m.id]})).id;
  const s2=(await c.ok('POST','/api/sesi',{judul:'L',tanggal:'2026-12-03',jamMulai:'10:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s1}/kehadiran`,{muridId:m.id,status:'izin'});
  await c.ok('POST',`/api/sesi/${s2}/kehadiran`,{muridId:m.id,status:'izin_mendadak'});
  assert.equal((await c.ok('GET',`/api/paket/${p.id}`)).sisa,3);
  await c.ok('PATCH','/api/lembaga',{aturanKuota:{hadir:1,alpa:1,izin:0,izin_mendadak:0,sakit:0}});
  const s3=(await c.ok('POST','/api/sesi',{judul:'L',tanggal:'2026-12-04',jamMulai:'10:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s3}/kehadiran`,{muridId:m.id,status:'izin_mendadak'});
  assert.equal((await c.ok('GET',`/api/paket/${p.id}`)).sisa,3,'the new rule applies going forward, s2 is not rewritten');
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const [l]=await c.ok('GET','/api/laporan?periode=2026-12');
  assert.equal(l.kehadiran.izin,3);
});

test('proof photo is not accessible to tutors', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const stamp=Date.now();
  await c.ok('POST','/api/tim',{nama:'T',email:`t-bukti-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'tutor'});
  const m=await c.ok('POST','/api/murid',{nama:'Q',wali:{nama:'W',msisdn:'0812-4000-0010'}});
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'x',jumlah:1000});
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1000,metode:'transfer'});
  await c.ok('POST',`/api/pembayaran/${b.id}/bukti`,{dataUrl:PNG_KECIL});
  const tutor=new Client(app);await tutor.ok('POST','/api/auth/masuk',{email:`t-bukti-${stamp}@contoh.id`,sandi:'rahasia-123'});
  assert.equal((await tutor.req('GET',`/api/pembayaran/${b.id}/bukti`)).status,403);
  assert.equal((await tutor.req('POST',`/api/pembayaran/${b.id}/bukti`,{dataUrl:PNG_KECIL})).status,403);
});

test('quota rules are merged: sending some keys does not remove the others', async()=>{
  const c=await daftarLembaga(app,'privat');
  await c.ok('PATCH','/api/lembaga',{aturanKuota:{izin_mendadak:0}});
  assert.deepEqual((await c.ok('GET','/api/saya')).aturanKuota,{hadir:1,alpa:1,izin:0,izin_mendadak:0,sakit:0});
});

test('WhatsApp reminder to tutors who have not logged attendance, 19:00-21:00, once per day', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  await c.ok('POST','/api/tim',{nama:'Kak Nia',email:`nia-${Date.now()}@contoh.id`,sandi:'rahasia-123',peran:'tutor',nomorWa:'0812-4000-0099',bahasa:'id'});
  const tutor=(await c.ok('GET','/api/tim')).find((x:any)=>x.nama==='Kak Nia');
  assert.equal(tutor.msisdn,'6281240000099');
  const m=await c.ok('POST','/api/murid',{nama:'Tono',wali:{nama:'Ibu',msisdn:'0812-4000-0004'}});
  await c.ok('POST','/api/jadwal',{judul:'IPA',hari:3,jamMulai:'15:00',muridIds:[m.id],tutorId:tutor.id,berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'Malam',hari:3,jamMulai:'19:30',muridIds:[m.id],tutorId:tutor.id,berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/wa-sambung');await c.ok('GET','/api/wa');
  clock.set('2026-12-09T11:00:00Z'); // 18:00 WIB
  await jadwalkanSemua(db,clock.now(),'https://les.test');
  assert.equal((await c.ok('GET','/api/wa-kiriman')).filter((k:any)=>k.pemicu==='tutor_belum_catat').length,0);
  clock.set('2026-12-09T12:05:00Z'); // 19:05 WIB
  await jadwalkanSemua(db,clock.now(),'https://les.test');await jadwalkanSemua(db,clock.now(),'https://les.test');
  const k=(await c.ok('GET','/api/wa-kiriman')).filter((k:any)=>k.pemicu==='tutor_belum_catat');
  assert.equal(k.length,1);assert.equal(k[0].tujuan,'6281240000099');assert.match(k[0].teks,/IPA pukul 15:00/);
  assert.doesNotMatch(k[0].teks,/Malam/,'the 19:30 session is not finished at 19:05');
  // Tutor logs before the message is sent -> cancelled.
  const sesi=(await c.ok('GET','/api/hari-ini?tanggal=2026-12-09'))[0];
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');
  const akhir=(await c.ok('GET','/api/wa-kiriman')).find((k:any)=>k.pemicu==='tutor_belum_catat');
  assert.equal(akhir.status,'batal');
});

test('tutor reminder is sent at 20:30 (not quiet hours for tutors); deactivated tutors are not reminded', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const stamp=Date.now();
  await c.ok('POST','/api/tim',{nama:'Kak Aktif',email:`aktif-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'tutor',nomorWa:'0812-4000-0101',bahasa:'id'});
  await c.ok('POST','/api/tim',{nama:'Kak Cuti',email:`cuti-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'tutor',nomorWa:'0812-4000-0102',bahasa:'id'});
  const tim=await c.ok('GET','/api/tim');
  const aktif=tim.find((x:any)=>x.nama==='Kak Aktif'),cuti=tim.find((x:any)=>x.nama==='Kak Cuti');
  const m=await c.ok('POST','/api/murid',{nama:'U',wali:{nama:'W',msisdn:'0812-4000-0103'}});
  await c.ok('POST','/api/jadwal',{judul:'A',hari:3,jamMulai:'14:00',muridIds:[m.id],tutorId:aktif.id,berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'B',hari:3,jamMulai:'16:00',muridIds:[m.id],tutorId:cuti.id,berlakuMulai:'2026-12-01'});
  await c.ok('GET','/api/hari-ini?tanggal=2026-12-09');
  await c.ok('PATCH',`/api/tim/${cuti.id}`,{aktif:false});
  await c.ok('POST','/api/wa-sambung');await c.ok('GET','/api/wa');
  clock.set('2026-12-09T13:30:00Z'); // 20:30 WIB
  await jadwalkanSemua(db,clock.now(),'https://les.test');
  const sebelum=wa.terkirim.length;
  for(let i=0;i<5;i++){await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');clock.set(new Date(clock.now().getTime()+61_000).toISOString());}
  const baru=wa.terkirim.slice(sebelum).filter(x=>x.teks.includes('absen sesi hari ini'));
  assert.deepEqual(baru.map(x=>x.msisdn),['6281240000101']);
});

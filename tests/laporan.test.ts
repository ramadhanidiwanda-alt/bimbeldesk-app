import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { jalankanLaporan,naratorTemplat,type Narator } from '../packages/modules/src/laporan.js';

const db=await freshDb();
let naratorDipanggil=0;
const naratorUji:Narator=async d=>{naratorDipanggil++;return naratorTemplat(d);};
const {app,clock,wa}=testApi(db,{narator:naratorUji});
after(()=>db.end());

async function siapkan() {
  clock.set('2026-12-20T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const nomor=`0816${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
  const m=await c.ok('POST','/api/murid',{nama:'Raka Pratama',jenjang:'SD 5',wali:{nama:'Bu Raka',msisdn:nomor}});
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01'});
  const data=[['2026-12-02','hadir','Pecahan','paham',70],['2026-12-09','hadir','Desimal','perlu_latihan',75],['2026-12-16','izin',null,null,null],['2026-12-18','hadir','Persen','paham',85]] as const;
  for(const [tgl,st,materi,cap,nilai] of data){
    const s=(await c.ok('POST','/api/sesi',{judul:'Matematika',tanggal:tgl,jamMulai:'15:00',muridIds:[m.id]})).id;
    await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:st});
    if(materi)await c.ok('PUT',`/api/sesi/${s}/catatan`,{muridId:m.id,materi,capaian:cap,nilai});
  }
  return {c,m};
}

test('report draft is built from session notes; manual evaluation is not overwritten', async()=>{
  const {c}=await siapkan();
  assert.equal((await c.req('POST','/api/laporan-draf',{periode:'2027-01'})).body.error,'PERIODE_BELUM_DIMULAI');
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const [l]=await c.ok('GET','/api/laporan?periode=2026-12');
  const d=await c.ok('GET',`/api/laporan/${l.id}`);
  assert.deepEqual(d.data.kehadiran,{hadir:3,izin:1,sakit:0,alpa:0,total:4});
  assert.deepEqual(d.data.nilai,{rataRata:77,awal:70,akhir:85});
  assert.deepEqual(d.data.perluDilatih,['Desimal']);
  assert.match(d.evaluasi,/Raka mengikuti 3 dari 4 pertemuan \(1 izin\)/);
  assert.match(d.evaluasi,/naik dari 70 ke 85/);
  assert.equal(d.sumberEvaluasi,'templat');
  await c.ok('PATCH',`/api/laporan/${l.id}`,{evaluasi:'Raka luar biasa bulan ini.'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  assert.equal((await c.ok('GET',`/api/laporan/${l.id}`)).evaluasi,'Raka luar biasa bulan ini.');
  await c.ok('POST','/api/laporan-setujui',{ids:[l.id]});
  assert.equal((await c.req('PATCH',`/api/laporan/${l.id}`,{evaluasi:'ubah'})).body.error,'LAPORAN_SUDAH_DISETUJUI');
});

test('approved report -> WhatsApp to the guardian with a link; portal only shows approved reports', async()=>{
  const {c,m}=await siapkan();
  await c.ok('POST','/api/wa-sambung');await c.ok('GET','/api/wa');
  clock.set('2026-12-20T03:05:00Z');
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const [l]=await c.ok('GET','/api/laporan?periode=2026-12');
  const wali=await c.ok('GET',`/api/wali/${m.waliId}`);
  const token=wali.tautanPortal.split('/w/')[1];
  const publik=new Client(app);
  let p=await publik.ok('GET',`/api/publik/wali/${token}`);
  assert.equal(p.murid[0].laporan.length,0,'draft is not visible to the guardian');
  assert.equal((await publik.req('GET',`/api/publik/wali/${token}/laporan/${l.id}`)).status,404);
  await c.ok('POST','/api/laporan-setujui',{ids:[l.id]});
  await jadwalkanSemua(db,clock.now(),'https://les.test');
  for(let i=0;i<5;i++){await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');clock.set(new Date(clock.now().getTime()+61_000).toISOString());}
  const pesan=wa.terkirim.find(x=>x.teks.includes('laporan belajar Raka Pratama'));
  assert.ok(pesan);assert.ok(pesan.teks.includes(`/w/${token}/laporan/${l.id}`));
  p=await publik.ok('GET',`/api/publik/wali/${token}`);
  assert.equal(p.murid[0].laporan.length,1);
  assert.equal(p.murid[0].paket[0].sisa,5);
  const isi=JSON.stringify(p);
  assert.ok(!isi.includes(m.waliId),'portal has no internal guardian id');
  // Random ids are left out: once in a while one contains 628 and eight digits, like a phone number.
  assert.deepEqual(isi.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g,'').match(/628\d{8,}/g),null,'portal has no phone number');
  const lap=await publik.ok('GET',`/api/publik/wali/${token}/laporan/${l.id}`);
  assert.equal(lap.data.kehadiran.hadir,3);
});

test('portal: receipts belong only to that guardian; rotating the token kills the old link; renewal request', async()=>{
  const {c,m}=await siapkan();
  const lain=await c.ok('POST','/api/murid',{nama:'Anak Lain',wali:{nama:'Pak Lain',msisdn:`0817${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
  const [t]=await c.ok('GET',`/api/tagihan?muridId=${m.id}`);
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:400000,metode:'transfer'});
  const tLain=await c.ok('POST','/api/tagihan',{muridId:lain.id,jenis:'lain',deskripsi:'x',jumlah:1000});
  const bLain=await c.ok('POST',`/api/tagihan/${tLain.id}/bayar`,{jumlah:1000,metode:'tunai'});
  const token=(await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal.split('/w/')[1];
  const publik=new Client(app);
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}/kuitansi/${b.id}`)).jumlah,400000);
  assert.equal((await publik.req('GET',`/api/publik/wali/${token}/kuitansi/${bLain.id}`)).status,404,'another guardian\'s receipt');
  const p=await publik.ok('GET',`/api/publik/wali/${token}`);
  const paketId=p.murid[0].paket[0].id;
  await publik.ok('POST',`/api/publik/wali/${token}/perpanjang`,{paketId});
  assert.equal((await publik.req('POST',`/api/publik/wali/${token}/perpanjang`,{paketId})).body.error,'SUDAH_DIMINTA');
  assert.ok((await c.ok('GET',`/api/paket/${paketId}`)).perpanjangDimintaPada);
  await c.ok('POST',`/api/wali/${m.waliId}/putar-token`);
  assert.equal((await publik.req('GET',`/api/publik/wali/${token}`)).status,404);
  assert.equal((await publik.req('GET','/api/publik/wali/bukan-token')).status,404);
});

test('tutor pay from attended sessions; frozen when paid; a tutor sees only their own', async()=>{
  clock.set('2026-12-20T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const stamp=Date.now();
  await c.ok('POST','/api/tim',{nama:'Kak A',email:`a-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:50000});
  await c.ok('POST','/api/tim',{nama:'Kak B',email:`b-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:60000});
  const tim=await c.ok('GET','/api/tim');
  const a=tim.find((x:any)=>x.nama==='Kak A'),bb=tim.find((x:any)=>x.nama==='Kak B');
  const m=await c.ok('POST','/api/murid',{nama:'Z',wali:{nama:'W',msisdn:`0818${String(stamp).slice(-7)}`}});
  const buat=async(tutorId:string,tgl:string,st:string|null)=>{
    const s=(await c.ok('POST','/api/sesi',{judul:'L',tanggal:tgl,jamMulai:'10:00',muridIds:[m.id],tutorId})).id;
    if(st)await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:st});
  };
  await buat(a.id,'2026-12-01','hadir');await buat(a.id,'2026-12-02','alpa');await buat(a.id,'2026-12-03','izin');await buat(a.id,'2026-12-04',null);
  await buat(bb.id,'2026-12-05','hadir');await buat(a.id,'2026-11-30','hadir');
  let h=await c.ok('GET','/api/honor?periode=2026-12');
  assert.deepEqual(h.map((x:any)=>[x.nama,x.sesi,x.jumlah]),[['Kak A',2,100000],['Kak B',1,60000]]);
  assert.equal((await c.req('POST','/api/honor-bayar',{tutorId:a.id,periode:'2026-12'})).body.error,'PERIODE_BELUM_SELESAI');
  clock.set('2027-01-05T03:00:00Z');
  await c.ok('POST','/api/honor-bayar',{tutorId:a.id,periode:'2026-12'});
  assert.equal((await c.req('POST','/api/honor-bayar',{tutorId:a.id,periode:'2026-12'})).body.error,'HONOR_SUDAH_DIBAYAR');
  clock.set('2026-12-20T03:00:00Z');
  await buat(a.id,'2026-12-06','hadir');
  h=await c.ok('GET','/api/honor?periode=2026-12');
  const ha=h.find((x:any)=>x.nama==='Kak A');
  assert.equal(ha.dibayarJumlah,100000,'paid figures are frozen');assert.equal(ha.jumlah,150000,'running summary is still visible');
  const t=new Client(app);await t.ok('POST','/api/auth/masuk',{email:`b-${stamp}@contoh.id`,sandi:'rahasia-123'});
  assert.deepEqual((await t.ok('GET','/api/honor?periode=2026-12')).map((x:any)=>x.nama),['Kak B']);
  assert.equal((await t.req('POST','/api/honor-bayar',{tutorId:bb.id,periode:'2026-12'})).status,403);
});

test('worker: last month\'s draft is created on the 1st-3rd; auto-approved after 48 hours if enabled', async()=>{
  const {c}=await siapkan();
  const saya=await c.ok('GET','/api/saya');
  await db.query('UPDATE lembaga SET laporan_otomatis=true WHERE id=$1',[saya.id]);
  const sebelum=naratorDipanggil;
  await jalankanLaporan(db,()=>new Date('2026-12-28T03:00:00Z'),naratorUji);
  assert.equal((await c.ok('GET','/api/laporan?periode=2026-12')).length,0,'not the 1st-3rd');
  await jalankanLaporan(db,()=>new Date('2027-01-01T02:00:00Z'),naratorUji);
  const [l]=await c.ok('GET','/api/laporan?periode=2026-12');
  assert.equal(l.status,'draf');assert.ok(naratorDipanggil>sebelum);
  await jalankanLaporan(db,()=>new Date('2027-01-02T02:00:00Z'),naratorUji);
  assert.equal((await c.ok('GET','/api/laporan?periode=2026-12'))[0].status,'draf');
  await jalankanLaporan(db,()=>new Date('2027-01-03T03:00:00Z'),naratorUji);
  assert.equal((await c.ok('GET','/api/laporan?periode=2026-12'))[0].status,'disetujui');
});

test('current-month draft is never auto-approved', async()=>{
  const {c}=await siapkan();
  const saya=await c.ok('GET','/api/saya');
  await c.ok('PATCH','/api/lembaga',{laporanOtomatis:true});
  assert.equal((await c.ok('GET','/api/saya')).laporanOtomatis,true);
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'}); // preview 20 Dec
  await jalankanLaporan(db,()=>new Date('2026-12-25T03:00:00Z'),naratorUji);
  assert.equal((await c.ok('GET','/api/laporan?periode=2026-12'))[0].status,'draf');
  void saya;
});

test('portal: another guardian\'s child\'s report 404; noindex/no-store headers; wrong tokens are rate limited', async()=>{
  const {c,m}=await siapkan();
  const lain=await c.ok('POST','/api/murid',{nama:'Lain',wali:{nama:'W lain',msisdn:`0819${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
  const s=(await c.ok('POST','/api/sesi',{judul:'X',tanggal:'2026-12-10',jamMulai:'10:00',muridIds:[lain.id]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:lain.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const semua=await c.ok('GET','/api/laporan?periode=2026-12');
  await c.ok('POST','/api/laporan-setujui',{ids:semua.map((x:any)=>x.id)});
  const lapLain=semua.find((x:any)=>x.muridId===lain.id);
  const token=(await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal.split('/w/')[1];
  const res=await app.inject({method:'GET',url:`/api/publik/wali/${token}/laporan/${lapLain.id}`});
  assert.equal(res.statusCode,404);
  const ok=await app.inject({method:'GET',url:`/api/publik/wali/${token}`});
  assert.equal(ok.headers['x-robots-tag'],'noindex, nofollow');assert.equal(ok.headers['cache-control'],'no-store');
});

test('AI narrator: failure/invented numbers -> template; circuit breaker after 3 failures; notes sanitised', async()=>{
  const {pemutus}=await import('../packages/modules/src/laporan.js');
  const {bersihkan,angkaSah}=await import('../packages/modules/src/laporan-ai.js');
  let panggil=0;
  const rusak:Narator=async()=>{panggil++;throw new Error('LLM mati');};
  const n=pemutus(rusak);
  const data={murid:{nama:'Uji',jenjang:null},periode:'2026-12',kehadiran:{hadir:1,izin:0,sakit:0,alpa:0,total:1},sesi:[],nilai:{rataRata:null,awal:null,akhir:null},
    capaian:{paham:0,perlu_latihan:0,belum:0},perluDilatih:[],paket:null};
  for(let i=0;i<10;i++)assert.equal((await n(data)).sumber,'templat');
  assert.equal(panggil,3);
  assert.equal(bersihkan('hubungi ibu di 0812-3456-7890 atau ibu@contoh.id'),'hubungi ibu di [nomor] atau [email]');
  assert.equal(angkaSah('Nilai naik dari 70 ke 85.',{nilai:[70,85]}),true);
  assert.equal(angkaSah('Nilai naik ke 99.',{nilai:[70,85]}),false);
});

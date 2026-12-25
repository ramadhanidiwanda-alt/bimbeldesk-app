import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client,ORIGIN } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { bacaTanggalLahir,umurPada } from '../packages/modules/src/ulang-tahun.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db);
after(()=>db.end());
const URL_PUBLIK='https://les.test';

let seq=0;
const nomor=()=>`0815${String(++seq).padStart(3,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;
const kiriman=async(c:Client,status?:string)=>c.ok('GET',`/api/wa-kiriman${status?`?status=${status}`:''}`);
const tokenWali=async(c:Client,waliId:string)=>(await c.ok('GET',`/api/wali/${waliId}`)).tautanPortal.split('/w/')[1] as string;
async function sambung(c:Client){await c.ok('POST','/api/wa-sambung');assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');}
async function kirimSemua(){
  for(let i=0;i<30;i++){
    const r=await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
    if(r.terkirim+r.batal+r.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
}
const ambil=(url:string,cookie?:string)=>app.inject({method:'GET',url,headers:{origin:ORIGIN,...(cookie?{cookie}:{})}});

/** Institution with two students (different guardians) in one session today at 10:00 WIB. */
async function siapkan() {
  clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB
  const c=await daftarLembaga(app,'bimbel');
  const ani=await c.ok('POST','/api/murid',{nama:'Ani',wali:{nama:'Wali Ani',msisdn:nomor()}});
  const budi=await c.ok('POST','/api/murid',{nama:'Budi',wali:{nama:'Wali Budi',msisdn:nomor()}});
  const sesi=await c.ok('POST','/api/sesi',{judul:'Kelas Pecahan',tanggal:'2026-12-09',jamMulai:'09:00',muridIds:[ani.id,budi.id]});
  return {c,ani,budi,sesi};
}

test('note and up to three photos per session; photos are private to the institution', async()=>{
  const {c,sesi}=await siapkan();
  assert.deepEqual((await c.ok('GET',`/api/sesi/${sesi.id}/kegiatan`)).foto,[]);
  const k=await c.ok('PUT',`/api/sesi/${sesi.id}/kegiatan`,{catatan:'  Belajar pecahan dengan potongan kue.  '});
  assert.equal(k.catatan,'Belajar pecahan dengan potongan kue.');
  const ids:string[]=[];
  for(let i=0;i<3;i++)ids.push((await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL})).id);
  const penuh=await c.req('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  assert.equal(penuh.status,409);assert.equal(penuh.body.error,'FOTO_PENUH');
  assert.equal((await c.req('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:'data:image/png;base64,'+Buffer.from('<svg/>').toString('base64')})).body.error,'GAMBAR_TIDAK_SAH');
  assert.deepEqual((await c.ok('GET',`/api/sesi/${sesi.id}/kegiatan`)).foto.map((f:{id:string})=>f.id).sort(),[...ids].sort());
  // Staff read with their session; no session or another institution: no.
  const r=await ambil(`/api/foto-kegiatan/${ids[0]}`,c.cookie);
  assert.equal(r.statusCode,200);assert.equal(r.headers['content-type'],'image/png');assert.match(String(r.headers['cache-control']),/private/);
  assert.equal((await ambil(`/api/foto-kegiatan/${ids[0]}`)).statusCode,401);
  const lain=await daftarLembaga(app,'bimbel');
  assert.equal((await lain.req('GET',`/api/foto-kegiatan/${ids[0]}`)).status,404);
  assert.equal((await lain.req('DELETE',`/api/foto-kegiatan/${ids[0]}`)).status,404);
  // Deleting one frees a slot.
  await c.ok('DELETE',`/api/foto-kegiatan/${ids[0]}`);
  await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  // A session in the future or a cancelled one can't get notes.
  const besok=await c.ok('POST','/api/sesi',{judul:'Besok',tanggal:'2026-12-10',jamMulai:'09:00',muridIds:[(await c.ok('GET','/api/murid'))[0].id]});
  assert.equal((await c.req('PUT',`/api/sesi/${besok.id}/kegiatan`,{catatan:'x'})).body.error,'SESI_BELUM_TERJADI');
});

test('a tutor writes only for their own sessions', async()=>{
  const {c,ani}=await siapkan();
  const email=`tutor-${Date.now()}-${seq}@contoh.id`;
  const tutor=await c.ok('POST','/api/tim',{nama:'Tutor',email,sandi:'rahasia-123',peran:'tutor',tarifSesi:1});
  const milikTutor=await c.ok('POST','/api/sesi',{judul:'Kelas Tutor',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[ani.id],tutorId:tutor.id});
  const bukan=await c.ok('POST','/api/sesi',{judul:'Kelas Owner',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[ani.id]});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  await t.ok('PUT',`/api/sesi/${milikTutor.id}/kegiatan`,{catatan:'Catatan tutor'});
  const f=await t.ok('POST',`/api/sesi/${milikTutor.id}/foto`,{dataUrl:PNG_KECIL});
  assert.equal((await t.req('PUT',`/api/sesi/${bukan.id}/kegiatan`,{catatan:'x'})).status,404);
  assert.equal((await t.req('GET',`/api/sesi/${bukan.id}/kegiatan`)).status,404);
  const fotoOwner=await c.ok('POST',`/api/sesi/${bukan.id}/foto`,{dataUrl:PNG_KECIL});
  assert.equal((await t.req('GET',`/api/foto-kegiatan/${fotoOwner.id}`)).status,404);
  assert.equal((await ambil(`/api/foto-kegiatan/${f.id}`,t.cookie)).statusCode,200);
});

test('parent portal: activity feed and photos only for sessions their child attended', async()=>{
  const {c,ani,budi,sesi}=await siapkan();
  await c.ok('PUT',`/api/sesi/${sesi.id}/kegiatan`,{catatan:'Belajar pecahan.'});
  const foto=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:ani.id,status:'hadir'});
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:budi.id,status:'sakit'});
  const tAni=await tokenWali(c,ani.waliId),tBudi=await tokenWali(c,budi.waliId);
  const pAni=await c.ok('GET',`/api/publik/wali/${tAni}`);
  assert.equal(pAni.murid[0].kegiatan.length,1);
  assert.equal(pAni.murid[0].kegiatan[0].catatan,'Belajar pecahan.');
  assert.deepEqual(pAni.murid[0].kegiatan[0].foto,[foto.id]);
  const pBudi=await c.ok('GET',`/api/publik/wali/${tBudi}`);
  assert.equal(pBudi.murid[0].kegiatan.length,0,'absent child: no activity');
  const r=await ambil(`/api/publik/wali/${tAni}/foto/${foto.id}`);
  assert.equal(r.statusCode,200);assert.equal(r.headers['content-type'],'image/png');
  assert.equal((await ambil(`/api/publik/wali/${tBudi}/foto/${foto.id}`)).statusCode,404);
  assert.equal((await ambil(`/api/publik/wali/AAAAAAAAAAAAAAAAAAAAAAAA/foto/${foto.id}`)).statusCode,404);
  // A rotated token stops working at once.
  await c.ok('POST',`/api/wali/${ani.waliId}/putar-token`);
  assert.equal((await ambil(`/api/publik/wali/${tAni}/foto/${foto.id}`)).statusCode,404);
});

test('activity WhatsApp: off by default; when on, one notice per guardian per session, 15 minutes after the note', async()=>{
  const {c,ani,sesi}=await siapkan();
  await sambung(c);
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:ani.id,status:'hadir'});
  clock.set('2026-12-09T03:05:00Z');
  await c.ok('PUT',`/api/sesi/${sesi.id}/kegiatan`,{catatan:'Belajar pecahan.'});
  const tpl=(await c.ok('GET','/api/wa-templat')).find((x:{pemicu:string})=>x.pemicu==='kegiatan');
  assert.equal(tpl.aktif,false,'off by default');
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.equal((await kiriman(c)).length,0);
  // Editing the text alone does not switch it on.
  await c.ok('PUT','/api/wa-templat',{pemicu:'kegiatan',teks:'Halo {nama_wali}, kegiatan {nama_murid}: {link}'});
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.equal((await kiriman(c)).length,0);
  await c.ok('PUT','/api/wa-templat',{pemicu:'kegiatan',aktif:true,teks:null});
  for(let i=0;i<3;i++)await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  const antre=await kiriman(c,'antre');
  assert.equal(antre.length,1);
  assert.equal(antre[0].pemicu,'kegiatan');
  assert.match(antre[0].teks,/Ani/);assert.match(antre[0].teks,/https:\/\/les\.test\/w\//);
  assert.equal(new Date(antre[0].kirimSetelah).toISOString(),'2026-12-09T03:20:00.000Z');
  const sebelum=wa.terkirim.length;
  await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum,'not before 15 minutes');
  clock.set('2026-12-09T03:21:00Z');
  await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1);
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1,'not twice');
});

test('activity WhatsApp is gated by plan like other automatic messages', async()=>{
  const on=testApi(db,{berbayar:true});
  on.clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(on.app,'bimbel');
  const m=await c.ok('POST','/api/murid',{nama:'Citra',wali:{nama:'Wali Citra',msisdn:nomor()}});
  const s=await c.ok('POST','/api/sesi',{judul:'Kelas',tanggal:'2026-12-09',jamMulai:'09:00',muridIds:[m.id]});
  await c.ok('POST','/api/wa-sambung');
  assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');
  await c.ok('PUT','/api/wa-templat',{pemicu:'kegiatan',aktif:true});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('PUT',`/api/sesi/${s.id}/kegiatan`,{catatan:'x'});
  await jadwalkanSemua(db,on.clock.now(),URL_PUBLIK,{berbayar:true});
  assert.equal((await c.ok('GET','/api/wa-kiriman')).length,0,'free plan: no automatic messages');
  // A lifetime seat (automatic WhatsApp) from now on: activity written after it is announced.
  on.clock.set('2026-12-09T03:05:00Z');
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,catatan) SELECT k.pengguna_id,'seumur_hidup',$2,'test seat' FROM keanggotaan k
    JOIN murid m ON m.lembaga_id=k.lembaga_id WHERE m.id=$1 AND k.peran='owner'`,[m.id,on.clock.now()]);
  on.clock.set('2026-12-09T03:10:00Z');
  const s2=await c.ok('POST','/api/sesi',{judul:'Kelas 2',tanggal:'2026-12-09',jamMulai:'10:00',muridIds:[m.id]});
  await c.ok('POST',`/api/sesi/${s2.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('PUT',`/api/sesi/${s2.id}/kegiatan`,{catatan:'y'});
  await jadwalkanSemua(db,on.clock.now(),URL_PUBLIK,{berbayar:true});
  const k=await c.ok('GET','/api/wa-kiriman');
  assert.equal(k.length,1,'only the activity written after the plan started');
  assert.equal(k[0].pemicu,'kegiatan');
});

test('birth date: add, edit, clear, import; invalid dates refused', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const m=await c.ok('POST','/api/murid',{nama:'Dewi',tanggalLahir:'2014-03-15',wali:{nama:'Wali Dewi',msisdn:nomor()}});
  assert.equal((await c.ok('GET',`/api/murid/${m.id}`)).tanggalLahir,'2014-03-15');
  assert.equal((await c.req('POST','/api/murid',{nama:'X',tanggalLahir:'2014-02-30',wali:{nama:'W',msisdn:nomor()}})).status,400);
  await c.ok('PATCH',`/api/murid/${m.id}`,{tanggalLahir:'2014-03-16'});
  assert.equal((await c.ok('GET',`/api/murid/${m.id}`)).tanggalLahir,'2014-03-16');
  await c.ok('PATCH',`/api/murid/${m.id}`,{nama:'Dewi A'});
  assert.equal((await c.ok('GET',`/api/murid/${m.id}`)).tanggalLahir,'2014-03-16','untouched when absent');
  await c.ok('PATCH',`/api/murid/${m.id}`,{tanggalLahir:null});
  assert.equal((await c.ok('GET',`/api/murid/${m.id}`)).tanggalLahir,null);
  const baris=[{nama:'Eka',namaWali:'Wali Eka',nomorWali:nomor(),tanggalLahir:'05/07/2015'},{nama:'Fajar',namaWali:'Wali Fajar',nomorWali:nomor(),tanggalLahir:'31/02/2015'},
    {nama:'Gita',namaWali:'Wali Gita',nomorWali:nomor()}];
  const cek=await c.ok('POST','/api/impor-murid',{baris,simpan:false});
  assert.equal(cek.valid,false);
  assert.deepEqual(cek.baris[1].salah,['TANGGAL_LAHIR_TIDAK_VALID']);
  assert.equal(cek.baris[0].tanggalLahir,'2015-07-05');
  baris[1]!.tanggalLahir='2015-02-28';
  assert.equal((await c.ok('POST','/api/impor-murid',{baris,simpan:true})).disimpan,3);
  const r=await db.query<{nama:string;tanggal_lahir:string|null}>(`SELECT m.nama,m.tanggal_lahir FROM murid m JOIN keanggotaan k ON k.lembaga_id=m.lembaga_id
    WHERE k.pengguna_id=(SELECT pengguna_id FROM keanggotaan WHERE lembaga_id=(SELECT lembaga_id FROM murid WHERE id=$1)) AND m.nama IN ('Eka','Fajar','Gita') ORDER BY m.nama`,[m.id]);
  assert.deepEqual(r.rows.map(x=>x.tanggal_lahir),['2015-07-05','2015-02-28',null]);
});

test('birth date helpers: day-first import formats, age, 29 February', ()=>{
  assert.equal(bacaTanggalLahir('2014-3-5'),'2014-03-05');
  assert.equal(bacaTanggalLahir('5.3.2014'),'2014-03-05');
  assert.equal(bacaTanggalLahir('15-03-2014'),'2014-03-15');
  assert.equal(bacaTanggalLahir('03/15/2014'),null);
  assert.equal(bacaTanggalLahir('kemarin'),null);
  assert.equal(umurPada('2014-12-09','2026-12-09'),12);
  assert.equal(umurPada('2014-12-10','2026-12-09'),11);
  assert.equal(umurPada('2016-02-29','2027-02-28'),11);
});

test('birthday: home list today, greeting off by default, once per year at 08:00, 29 Feb on 28 Feb', async()=>{
  clock.set('2026-12-09T00:30:00Z'); // 07:30 WIB
  const c=await daftarLembaga(app,'privat');
  const hari=await c.ok('POST','/api/murid',{nama:'Hana',tanggalLahir:'2015-12-09',wali:{nama:'Wali Hana',msisdn:nomor()}});
  await c.ok('POST','/api/murid',{nama:'Indra',tanggalLahir:'2015-12-10',wali:{nama:'Wali Indra',msisdn:nomor()}});
  const ut=await c.ok('GET','/api/ulang-tahun-hari-ini');
  assert.deepEqual(ut,[{id:hari.id,nama:'Hana',umur:11}]);
  await sambung(c);
  clock.set('2026-12-09T02:00:00Z'); // 09:00 WIB
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.equal((await kiriman(c)).length,0,'off by default');
  await c.ok('PUT','/api/wa-templat',{pemicu:'ulang_tahun',aktif:true});
  clock.set('2026-12-09T00:30:00Z'); // 07:30 WIB: too early
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.equal((await kiriman(c)).length,0);
  clock.set('2026-12-09T02:00:00Z');
  for(let i=0;i<3;i++)await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  const antre=await kiriman(c,'antre');
  assert.equal(antre.length,1);
  assert.equal(antre[0].pemicu,'ulang_tahun');
  assert.match(antre[0].teks,/Hana/);
  const sebelum=wa.terkirim.length;
  await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1);
  clock.set('2026-12-09T09:00:00Z'); // 16:00 WIB, same day
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  assert.equal(wa.terkirim.length,sebelum+1,'once per year');
  // 29 February in a year without one: greeted on 28 February.
  const kabisat=await c.ok('POST','/api/murid',{nama:'Joko',tanggalLahir:'2016-02-29',wali:{nama:'Wali Joko',msisdn:nomor()}});
  clock.set('2027-02-28T03:00:00Z');
  assert.deepEqual((await c.ok('GET','/api/ulang-tahun-hari-ini')).map((x:{id:string})=>x.id),[kabisat.id]);
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.ok((await kiriman(c,'antre')).some((k:{pemicu:string;teks:string})=>k.pemicu==='ulang_tahun'&&/Joko/.test(k.teks)));
});

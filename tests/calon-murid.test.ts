import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client,ORIGIN } from './helpers.js';
import type { VerifikasiTurnstile } from '../apps/api/src/turnstile.js';

/*
 * Getting new students: the public page and its form, public tryouts, prospects, and testimonials.
 * All names and numbers below are fictional (0812-0000-xxxx block).
 */
const db=await freshDb();
const {app}=testApi(db);
after(()=>db.end());

let seq=0;
const nomor=()=>`081200${String(++seq).padStart(2,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;

async function publik(method:string,url:string,body?:unknown,headers:Record<string,string>={},a=app) {
  const res=await a.inject({method:method as 'GET',url,headers:{origin:ORIGIN,...headers,...(body!==undefined?{'content-type':'application/json'}:{})},
    ...(body!==undefined?{payload:JSON.stringify(body)}:{}),remoteAddress:`10.1.${seq%250}.${Math.floor(Math.random()*250)}`});
  let json:any=null;try{json=res.json();}catch{}
  return {status:res.statusCode,body:json};
}

async function lembagaDenganHalaman(slug:string) {
  const c=await daftarLembaga(app,'bimbel');
  const program=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  await c.ok('PUT','/api/halaman-publik',{aktif:true,slug,deskripsi:'Les kecil, guru sabar.',wa:'0812-0000-0099',tampilHarga:false,tampilJadwal:false});
  return {c,program};
}

test('public page: off by default, settings, visitor view without private data', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const awal=await c.ok('GET','/api/halaman-publik');
  assert.equal(awal.aktif,false);assert.equal(awal.slug,null);
  // Switching on needs a slug; a bad slug is refused.
  assert.equal((await c.req('PUT','/api/halaman-publik',{aktif:true,slug:null,tampilHarga:false,tampilJadwal:false})).status,400);
  assert.equal((await c.req('PUT','/api/halaman-publik',{aktif:true,slug:'A b',tampilHarga:false,tampilJadwal:false})).status,400);
  // Saved but switched off: the public page is not there.
  await c.ok('PUT','/api/halaman-publik',{aktif:false,slug:'bimbel-mawar',tampilHarga:false,tampilJadwal:false});
  assert.equal((await publik('GET','/api/publik/lembaga/bimbel-mawar')).status,404);

  const program=await c.ok('POST','/api/program',{tipe:'paket',nama:'IPA 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:350000});
  const r=await c.ok('PUT','/api/halaman-publik',{aktif:true,slug:'Bimbel-Mawar',deskripsi:'Belajar tenang.',wa:'081200000098',tampilHarga:false,tampilJadwal:false});
  assert.equal(r.slug,'bimbel-mawar','slug is stored in lower case');
  assert.equal(r.tautan,'https://les.test/b/bimbel-mawar');
  const p=await publik('GET','/api/publik/lembaga/bimbel-mawar');
  assert.equal(p.status,200);
  assert.equal(p.body.bahasa,'id','parent-facing default language');
  assert.equal(p.body.wa,'6281200000098');
  assert.deepEqual(p.body.program.map((x:any)=>[x.id,x.harga]),[[program.id,null]],'prices hidden unless switched on');
  assert.equal(p.body.turnstile,null);
  assert.equal(p.body.jadwal.length,0);

  // Another institution cannot take the same slug.
  const lain=await daftarLembaga(app,'bimbel');
  assert.equal((await lain.req('PUT','/api/halaman-publik',{aktif:true,slug:'bimbel-mawar',tampilHarga:false,tampilJadwal:false})).body.error,'SLUG_SUDAH_DIPAKAI');

  // Prices and schedule when switched on; schedule has no tutor or student names.
  const m=await c.ok('POST','/api/murid',{nama:'Rahasia Anak',wali:{nama:'Rahasia Wali',msisdn:nomor()}});
  await c.ok('POST','/api/jadwal',{judul:'IPA Kelas 7',hari:2,jamMulai:'15:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  await c.ok('PUT','/api/halaman-publik',{aktif:true,slug:'bimbel-mawar',tampilHarga:true,tampilJadwal:true});
  const q=await publik('GET','/api/publik/lembaga/bimbel-mawar');
  assert.equal(q.body.program[0].harga,350000);
  assert.equal(q.body.jadwal[0].judul,'IPA Kelas 7');
  assert.ok(!JSON.stringify(q.body).includes('Rahasia'),'no student or guardian data on the public page');
});

test('a tutor cannot see prospects or change the page; admin sees, only the owner publishes', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const tag=Math.random().toString(36).slice(2,8);
  await c.ok('POST','/api/tim',{nama:'Tutor',email:`tutor-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:1});
  await c.ok('POST','/api/tim',{nama:'Admin',email:`admin-${tag}@contoh.id`,sandi:'rahasia-123',peran:'admin',tarifSesi:0});
  const tutor=new Client(app);await tutor.ok('POST','/api/auth/masuk',{email:`tutor-${tag}@contoh.id`,sandi:'rahasia-123'});
  const admin=new Client(app);await admin.ok('POST','/api/auth/masuk',{email:`admin-${tag}@contoh.id`,sandi:'rahasia-123'});
  assert.equal((await tutor.req('GET','/api/calon-murid')).status,403);
  assert.equal((await tutor.req('POST','/api/calon-murid',{namaAnak:'X'})).status,403,'403 before input validation');
  assert.equal((await tutor.req('GET','/api/testimoni')).status,403);
  assert.equal((await admin.req('GET','/api/calon-murid')).status,200);
  assert.equal((await admin.req('PUT','/api/halaman-publik',{aktif:false,slug:null,tampilHarga:false,tampilJadwal:false})).status,403);
});

test('registration form: becomes a prospect, repeats are merged, private fields stay private', async()=>{
  const {c,program}=await lembagaDenganHalaman('bimbel-melati');
  const wa=nomor();
  const isi={namaAnak:'Nadia Putri',jenjang:'SD 5',namaWali:'Ibu Nadia',msisdn:wa,programId:program.id,catatan:'Bisa sore hari'};
  const r=await publik('POST','/api/publik/lembaga/bimbel-melati/daftar',isi);
  assert.equal(r.status,200);assert.deepEqual(r.body,{ok:true});
  // Sent twice: still one prospect.
  assert.equal((await publik('POST','/api/publik/lembaga/bimbel-melati/daftar',{...isi,namaAnak:'nadia putri',catatan:null})).status,200);
  const daftar=await c.ok('GET','/api/calon-murid');
  assert.equal(daftar.length,1);
  assert.equal(daftar[0].sumber,'halaman');assert.equal(daftar[0].status,'baru');
  assert.equal(daftar[0].msisdn,`62${wa.slice(1)}`);assert.equal(daftar[0].programNama,'Matematika 8x');
  assert.equal(daftar[0].catatan,'Bisa sore hari','a repeat without a note keeps the first note');
  // Invalid number and unknown programme are refused.
  assert.equal((await publik('POST','/api/publik/lembaga/bimbel-melati/daftar',{...isi,msisdn:'12345'})).status,400);
  const lain=await daftarLembaga(app,'bimbel');
  const progLain=await lain.ok('POST','/api/program',{tipe:'spp',nama:'Lain',harga:1});
  assert.equal((await publik('POST','/api/publik/lembaga/bimbel-melati/daftar',{...isi,programId:progLain.id})).status,404);
  // Unknown slug.
  assert.equal((await publik('POST','/api/publik/lembaga/tidak-ada/daftar',isi)).status,404);
  // The public page never lists prospects.
  assert.ok(!JSON.stringify((await publik('GET','/api/publik/lembaga/bimbel-melati')).body).includes('Nadia'));
});

test('registration form needs a Turnstile token when Turnstile is on', async()=>{
  const verifikasi:VerifikasiTurnstile=async t=>t==='token-baik'?'lolos':'ditolak';
  const lain=testApi(db,{turnstile:{siteKey:'situs-uji',verifikasi}});
  await lain.app.ready();
  // Signing up is behind Turnstile too: the institution is made through the app without it (same database).
  const c=await daftarLembaga(app,'bimbel');
  await c.ok('PUT','/api/halaman-publik',{aktif:true,slug:'bimbel-anggrek',tampilHarga:false,tampilJadwal:false});
  assert.equal((await publik('GET','/api/publik/lembaga/bimbel-anggrek',undefined,{},lain.app)).body.turnstile,'situs-uji');
  const isi={namaAnak:'Raka',namaWali:'Pak Raka',msisdn:nomor()};
  assert.equal((await publik('POST','/api/publik/lembaga/bimbel-anggrek/daftar',isi,{},lain.app)).body.error,'TURNSTILE_GAGAL');
  assert.equal((await publik('POST','/api/publik/lembaga/bimbel-anggrek/daftar',isi,{'x-turnstile-token':'token-baik'},lain.app)).status,200);
  await lain.app.close();
});

test('prospects: manual add, status, WhatsApp-only contact, make student, delete', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const wa=nomor();
  const {id}=await c.ok('POST','/api/calon-murid',{namaAnak:'Bayu Pratama',jenjang:'SMP 1',namaWali:'Ibu Bayu',msisdn:wa});
  let x=(await c.ok('GET','/api/calon-murid'))[0];
  assert.equal(x.sumber,'manual');
  await c.ok('PATCH',`/api/calon-murid/${id}`,{status:'dihubungi'});
  await c.ok('PATCH',`/api/calon-murid/${id}`,{status:'uji_coba',catatan:'Coba kelas Kamis'});
  assert.equal((await c.req('PATCH',`/api/calon-murid/${id}`,{status:'bergabung'})).body.error,'BELUM_JADI_MURID');
  const r=await c.ok('POST',`/api/calon-murid/${id}/jadikan-murid`,{nama:'Bayu Pratama',jenjang:'SMP 1',namaWali:'Ibu Bayu',msisdn:wa});
  const murid=await c.ok('GET',`/api/murid/${r.muridId}`);
  assert.equal(murid.nama,'Bayu Pratama');assert.equal(murid.wali.msisdn,`62${wa.slice(1)}`);
  x=(await c.ok('GET','/api/calon-murid'))[0];
  assert.equal(x.status,'bergabung');assert.equal(x.muridId,r.muridId);
  assert.equal((await c.req('POST',`/api/calon-murid/${id}/jadikan-murid`,{nama:'Bayu',namaWali:'Ibu',msisdn:wa})).body.error,'SUDAH_JADI_MURID');
  await c.ok('DELETE',`/api/calon-murid/${id}`);
  assert.equal((await c.ok('GET','/api/calon-murid')).length,0);
  assert.equal((await c.req('DELETE',`/api/calon-murid/${id}`)).status,404);
});

test('public tryout: register with name and WhatsApp, take it, become a prospect, then a student', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const {id}=await c.ok('POST','/api/tryout',{judul:'Tryout Gratis SD',acakSoal:false,tampilHasil:'langsung'});
  const d0=await c.ok('GET',`/api/tryout/${id}`);
  await c.ok('POST',`/api/tryout/${id}/soal`,{bagianId:d0.bagian[0].id,soal:[{teks:'1+1?',opsi:['1','2'],kunci:1},{teks:'2+2?',opsi:['4','5'],kunci:0}]});
  // Without participants a normal tryout cannot open; a public one can.
  assert.equal((await c.req('POST',`/api/tryout/${id}/buka`)).body.error,'TANPA_PESERTA');
  await c.ok('PATCH',`/api/tryout/${id}`,{terbukaUmum:true});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const token=(await c.ok('GET',`/api/tryout/${id}`)).tautan.split('/t/')[1];
  const base=`/api/publik/tryout/${token}`;
  const info=await publik('GET',base);
  assert.equal(info.body.terbukaUmum,true);assert.deepEqual(info.body.peserta,[],'nobody is listed on a public tryout');
  const wa=nomor();
  assert.equal((await publik('POST',`${base}/daftar`,{nama:'Sinta',jenjang:'SD 6',msisdn:'abc'})).status,400);
  const {body:{kunci}}=await publik('POST',`${base}/daftar`,{nama:'Sinta Dewi',jenjang:'SD 6',msisdn:wa});
  const h={'x-kunci-peserta':kunci};
  assert.equal((await publik('GET',base,undefined,h)).body.saya.nama,'Sinta Dewi');
  // Same device again: same key.
  assert.equal((await publik('POST',`${base}/daftar`,{nama:'Sinta Dewi',jenjang:'SD 6',msisdn:wa},h)).body.kunci,kunci);
  await publik('POST',`${base}/mulai`,{},h);
  const soal=(await publik('GET',`${base}/soal`,undefined,h)).body.soal;
  for(const s of soal)await publik('PUT',`${base}/jawaban`,{soalId:s.id,pilihan:s.nomor===1?1:0},h);
  assert.equal((await publik('POST',`${base}/lanjut`,{ke:0},h)).body.selesai,true);
  // Another device with the same name and number, after starting: refused.
  assert.equal((await publik('POST',`${base}/daftar`,{nama:'Sinta Dewi',jenjang:'SD 6',msisdn:wa})).body.error,'NAMA_SUDAH_DIPAKAI');

  const calon=(await c.ok('GET','/api/calon-murid'))[0];
  assert.equal(calon.sumber,'tryout');assert.equal(calon.tryoutJudul,'Tryout Gratis SD');assert.equal(calon.namaAnak,'Sinta Dewi');
  const hasil=await c.ok('GET',`/api/tryout/${id}/hasil`);
  assert.equal(hasil.peringkat[0].nama,'Sinta Dewi');assert.equal(hasil.peringkat[0].muridId,null);assert.equal(hasil.peringkat[0].nilai,100);
  const det=await c.ok('GET',`/api/tryout/${id}`);
  assert.equal(det.peserta[0].calonMuridId,calon.id);
  // Saving the class list does not drop the public takers.
  await c.ok('PATCH',`/api/tryout/${id}`,{muridIds:[]});
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).peserta.length,1);

  // The public page lists the open public tryout.
  await c.ok('PUT','/api/halaman-publik',{aktif:true,slug:`to-${seq}-x`,tampilHarga:false,tampilJadwal:false});
  assert.equal((await publik('GET',`/api/publik/lembaga/to-${seq}-x`)).body.tryout[0].tautan,`https://les.test/t/${token}`);

  // Made a student: the attempt moves to the student.
  const r=await c.ok('POST',`/api/calon-murid/${calon.id}/jadikan-murid`,{nama:'Sinta Dewi',jenjang:'SD 6',namaWali:'Ibu Sinta',msisdn:wa});
  assert.equal((await c.ok('GET',`/api/tryout/${id}/hasil`)).peringkat[0].muridId,r.muridId);

  // A closed public tryout refuses new registrations; a normal tryout refuses them always.
  await c.ok('POST',`/api/tryout/${id}/tutup`);
  assert.equal((await publik('POST',`${base}/daftar`,{nama:'Baru',jenjang:'SD',msisdn:nomor()})).body.error,'TRYOUT_SUDAH_DITUTUP');
  await c.ok('PATCH',`/api/tryout/${id}`,{terbukaUmum:false});
  assert.equal((await publik('POST',`${base}/daftar`,{nama:'Baru',jenjang:'SD',msisdn:nomor()})).body.error,'TRYOUT_BUKAN_UMUM');
});

test('deleting a prospect deletes their public tryout attempt', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const {id}=await c.ok('POST','/api/tryout',{judul:'TO Umum'});
  const d0=await c.ok('GET',`/api/tryout/${id}`);
  await c.ok('POST',`/api/tryout/${id}/soal`,{bagianId:d0.bagian[0].id,soal:[{teks:'1+1?',opsi:['1','2'],kunci:1}]});
  await c.ok('PATCH',`/api/tryout/${id}`,{terbukaUmum:true});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const token=(await c.ok('GET',`/api/tryout/${id}`)).tautan.split('/t/')[1];
  await publik('POST',`/api/publik/tryout/${token}/daftar`,{nama:'Hapus Saya',jenjang:'SMP',msisdn:nomor()});
  const calon=(await c.ok('GET','/api/calon-murid'))[0];
  await c.ok('DELETE',`/api/calon-murid/${calon.id}`);
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).peserta.length,0);
});

test('testimonials: written in the portal, hidden until approved, edit sends back for approval', async()=>{
  const {c}=await lembagaDenganHalaman(`testi-${seq}-a`);
  const slug=`testi-${seq}-a`;
  const m=await c.ok('POST','/api/murid',{nama:'Dimas',wali:{nama:'Ibu Dimas',msisdn:nomor()}});
  const token=String((await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal).split('/w/')[1];
  assert.equal((await publik('GET',`/api/publik/wali/${token}`)).body.testimoni,null);
  assert.equal((await publik('POST',`/api/publik/wali/${token}/testimoni`,{nama:'Ibu D.',isi:'pendek'})).status,400);
  const r=await publik('POST',`/api/publik/wali/${token}/testimoni`,{nama:'Ibu D.',isi:'Gurunya sabar dan anak saya jadi rajin.'});
  assert.equal(r.body.testimoni.status,'menunggu');
  assert.equal((await publik('GET',`/api/publik/lembaga/${slug}`)).body.testimoni.length,0,'not shown before approval');
  const t=(await c.ok('GET','/api/testimoni'))[0];
  assert.equal(t.waliNama,'Ibu Dimas');
  await c.ok('PATCH',`/api/testimoni/${t.id}`,{status:'tampil'});
  assert.deepEqual((await publik('GET',`/api/publik/lembaga/${slug}`)).body.testimoni,[{nama:'Ibu D.',isi:'Gurunya sabar dan anak saya jadi rajin.'}]);
  // Same text again keeps it shown; a changed text waits for approval again.
  await publik('POST',`/api/publik/wali/${token}/testimoni`,{nama:'Ibu D.',isi:'Gurunya sabar dan anak saya jadi rajin.'});
  assert.equal((await publik('GET',`/api/publik/lembaga/${slug}`)).body.testimoni.length,1);
  await publik('POST',`/api/publik/wali/${token}/testimoni`,{nama:'Ibu D.',isi:'Diubah: gurunya sabar sekali.'});
  assert.equal((await publik('GET',`/api/publik/lembaga/${slug}`)).body.testimoni.length,0);
  assert.equal((await publik('GET',`/api/publik/wali/${token}`)).body.testimoni.status,'menunggu');
  await c.ok('DELETE',`/api/testimoni/${t.id}`);
  assert.equal((await c.ok('GET','/api/testimoni')).length,0);
  // A family with no active student cannot write one.
  await c.ok('PATCH',`/api/murid/${m.id}`,{aktif:false});
  assert.equal((await publik('POST',`/api/publik/wali/${token}/testimoni`,{nama:'Ibu D.',isi:'Gurunya sabar sekali.'})).body.error,'TIDAK_ADA_MURID_AKTIF');
});

test('demo: the page can be previewed but not published', async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/demo',{});
  const h=await c.ok('GET','/api/halaman-publik');
  assert.equal(h.demo,true);
  assert.equal((await c.req('PUT','/api/halaman-publik',{aktif:true,slug:`demo-x-${seq}`,tampilHarga:true,tampilJadwal:true})).body.error,'DEMO_TIDAK_BISA_TERBIT');
  const p=await c.ok('GET','/api/halaman-publik/pratinjau');
  assert.equal(p.pratinjau,true);assert.ok(p.program.length>0);
});

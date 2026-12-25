// Onboarding profile: profiling answers plus a separate marketing consent, per institution.
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';

const db=await freshDb();
after(()=>db.end());
const {app}=testApi(db);

const jawaban=(extra:Record<string,unknown>={})=>({jenjang:['sd','smp'],jumlahMurid:'10-30',alatSekarang:['buku','grup_wa'],kebutuhan:['tagihan','absen'],
  sumber:'instagram',izinMarketing:false,...extra});

test('a new owner needs the profile; saving it round-trips the fields', async()=>{
  const c=await daftarLembaga(app);
  const awal=await c.ok('GET','/api/profil-lembaga');
  assert.deepEqual(awal,{perlu:true,profil:null});
  const r=await c.ok('PUT','/api/profil-lembaga',jawaban());
  assert.equal(r.perlu,false);
  assert.deepEqual(r.profil.jenjang,['sd','smp']);
  assert.equal(r.profil.jumlahMurid,'10-30');
  assert.deepEqual(r.profil.alatSekarang,['buku','grup_wa']);
  assert.deepEqual(r.profil.kebutuhan,['tagihan','absen']);
  assert.equal(r.profil.sumber,'instagram');
  assert.equal(r.profil.sumberLain,null);
  assert.equal(r.profil.izinMarketing,false);
  assert.equal(r.profil.izinMarketingPada,null);
  assert.ok(r.profil.selesaiPada);assert.equal(r.profil.dilewatiPada,null);
  assert.deepEqual(await c.ok('GET','/api/profil-lembaga'),r);
});

test('sumberLain is kept only for "lainnya"; empty answers are allowed for tools and needs', async()=>{
  const c=await daftarLembaga(app);
  let r=await c.ok('PUT','/api/profil-lembaga',jawaban({sumber:'instagram',sumberLain:'abaikan'}));
  assert.equal(r.profil.sumberLain,null);
  r=await c.ok('PUT','/api/profil-lembaga',jawaban({sumber:'lainnya',sumberLain:'  Spanduk  ',alatSekarang:[],kebutuhan:[]}));
  assert.equal(r.profil.sumberLain,'Spanduk');
  assert.deepEqual(r.profil.alatSekarang,[]);
  // Step 2 is optional: tools, needs and source may all be left out.
  r=await c.ok('PUT','/api/profil-lembaga',{jenjang:['sma'],jumlahMurid:'lt10',izinMarketing:false});
  assert.equal(r.profil.sumber,null);assert.deepEqual(r.profil.kebutuhan,[]);assert.equal(r.perlu,false);
});

test('city and WhatsApp number update the institution', async()=>{
  const c=await daftarLembaga(app);
  await c.ok('PUT','/api/profil-lembaga',jawaban({kota:' Bandung ',nomorWa:'0812-0000-0001'}));
  const saya=await c.ok('GET','/api/saya');
  assert.equal(saya.kota,'Bandung');
  assert.equal(saya.kontakMsisdn,'6281200000001');
  const log=await db.query(`SELECT data FROM audit_log WHERE aksi='profil_lembaga.disimpan' ORDER BY id DESC LIMIT 1`);
  assert.ok(!JSON.stringify(log.rows[0].data).includes('81200000001'));
  // An existing city or number is never replaced by the wizard.
  await c.ok('PUT','/api/profil-lembaga',jawaban({kota:'Medan',nomorWa:'0812-0000-0002'}));
  const lagi=await c.ok('GET','/api/saya');
  assert.equal(lagi.kota,'Bandung');assert.equal(lagi.kontakMsisdn,'6281200000001');
});

test('invalid input is rejected', async()=>{
  const c=await daftarLembaga(app);
  for(const salah of [jawaban({jenjang:['smk']}),jawaban({jenjang:[]}),jawaban({jenjang:['sd','sd']}),jawaban({jumlahMurid:'banyak'}),jawaban({sumber:'radio'}),jawaban({tambahan:1})]){
    assert.equal((await c.req('PUT','/api/profil-lembaga',salah)).status,400);
  }
  const nomor=await c.req('PUT','/api/profil-lembaga',jawaban({nomorWa:'abc'}));
  assert.equal(nomor.status,400);assert.equal(nomor.body.error,'NOMOR_TIDAK_VALID');
  assert.equal((await c.ok('GET','/api/profil-lembaga')).perlu,true);
});

test('skipping stops the prompt, and saving afterwards still works', async()=>{
  const c=await daftarLembaga(app);
  const lewat=await c.ok('POST','/api/profil-lembaga/lewati');
  assert.equal(lewat.perlu,false);
  assert.ok(lewat.profil.dilewatiPada);assert.equal(lewat.profil.selesaiPada,null);
  const lagi=await c.ok('POST','/api/profil-lembaga/lewati');
  assert.equal(lagi.profil.dilewatiPada,lewat.profil.dilewatiPada);
  const r=await c.ok('PUT','/api/profil-lembaga',jawaban());
  assert.ok(r.profil.selesaiPada);assert.equal(r.perlu,false);
});

test('the consent timestamp is set when given and changes only when the value changes', async()=>{
  const c=await daftarLembaga(app);
  let r=await c.ok('PUT','/api/profil-lembaga',jawaban({izinMarketing:true}));
  const pertama=r.profil.izinMarketingPada;
  assert.equal(r.profil.izinMarketing,true);assert.ok(pertama);
  await new Promise(s=>setTimeout(s,15));
  r=await c.ok('PUT','/api/profil-lembaga',jawaban({izinMarketing:true,sumber:'tiktok'}));
  assert.equal(r.profil.izinMarketingPada,pertama);
  await new Promise(s=>setTimeout(s,15));
  r=await c.ok('PUT','/api/profil-lembaga',jawaban({izinMarketing:false}));
  assert.equal(r.profil.izinMarketing,false);
  assert.ok(r.profil.izinMarketingPada);assert.notEqual(r.profil.izinMarketingPada,pertama);
});

test('consent can be given or withdrawn from settings without touching the answers', async()=>{
  const c=await daftarLembaga(app);
  await c.ok('PUT','/api/profil-lembaga',jawaban({izinMarketing:true}));
  let r=await c.ok('PATCH','/api/profil-lembaga/izin',{izinMarketing:false});
  assert.equal(r.profil.izinMarketing,false);assert.deepEqual(r.profil.jenjang,['sd','smp']);assert.ok(r.profil.selesaiPada);
  const dicabut=r.profil.izinMarketingPada;
  await new Promise(s=>setTimeout(s,15));
  r=await c.ok('PATCH','/api/profil-lembaga/izin',{izinMarketing:false});
  assert.equal(r.profil.izinMarketingPada,dicabut);
  assert.equal((await c.req('PATCH','/api/profil-lembaga/izin',{izinMarketing:'ya'})).status,400);
  // Without any profile yet, consent is recorded but the wizard is still due.
  const baru=await daftarLembaga(app);
  r=await baru.ok('PATCH','/api/profil-lembaga/izin',{izinMarketing:true});
  assert.equal(r.perlu,true);assert.equal(r.profil.izinMarketing,true);assert.ok(r.profil.izinMarketingPada);
  r=await baru.ok('POST','/api/profil-lembaga/lewati');
  assert.equal(r.perlu,false);assert.ok(r.profil.dilewatiPada);assert.equal(r.profil.izinMarketing,true);
  // Turning consent off when it was never given records no withdrawal.
  const lain=await daftarLembaga(app);
  r=await lain.ok('PATCH','/api/profil-lembaga/izin',{izinMarketing:false});
  assert.equal(r.profil.izinMarketingPada,null);assert.equal(r.perlu,true);
});

test('admins and tutors never need the profile and cannot write it', async()=>{
  const owner=await daftarLembaga(app);
  for(const peran of ['admin','tutor'] as const){
    const email=`${peran}-profil-${Date.now()}@contoh.id`;
    await owner.ok('POST','/api/tim',{nama:'Anggota',email,sandi:'rahasia-123',peran});
    const c=new Client(app);
    await c.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
    assert.deepEqual(await c.ok('GET','/api/profil-lembaga'),{perlu:false,profil:null});
    assert.equal((await c.req('PUT','/api/profil-lembaga',jawaban())).status,403);
    assert.equal((await c.req('POST','/api/profil-lembaga/lewati')).status,403);
    assert.equal((await c.req('PATCH','/api/profil-lembaga/izin',{izinMarketing:true})).status,403);
  }
  assert.equal((await owner.ok('GET','/api/profil-lembaga')).perlu,true);
});

test('the demo institution never needs the profile', async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/demo',{});
  assert.deepEqual(await c.ok('GET','/api/profil-lembaga'),{perlu:false,profil:null});
  // Sample data must not reach marketing segments.
  for(const [m,u,b] of [['PUT','/api/profil-lembaga',jawaban()],['POST','/api/profil-lembaga/lewati',undefined],['PATCH','/api/profil-lembaga/izin',{izinMarketing:true}]] as const){
    const r=await c.req(m,u,b);
    assert.equal(r.status,403);assert.equal(r.body.error,'DEMO_TIDAK_BISA_MENGISI_PROFIL');
  }
});

test('an unauthenticated request is refused', async()=>{
  assert.equal((await new Client(app).req('GET','/api/profil-lembaga')).status,401);
});

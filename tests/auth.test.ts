import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga,ORIGIN } from './helpers.js';
import { normalizeMsisdn } from '../packages/shared/src/msisdn.js';

const db=await freshDb();
const {app}=testApi(db);
after(()=>db.end());

test('sign up, sign in, sign out', async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/daftar',{nama:'Bu Rina',email:'Rina@Contoh.id',sandi:'rahasia-123',namaLembaga:'Les Rina',mode:'privat'});
  const saya=await c.ok('GET','/api/saya');
  assert.equal(saya.email,'rina@contoh.id');
  assert.equal(saya.peran,'owner');
  assert.equal(saya.mode,'privat');
  await c.ok('POST','/api/auth/keluar');
  assert.equal((await c.req('GET','/api/saya')).status,401);
  const salah=await c.req('POST','/api/auth/masuk',{email:'rina@contoh.id',sandi:'salah-sandi'});
  assert.equal(salah.status,401);assert.equal(salah.body.error,'EMAIL_ATAU_SANDI_SALAH');
  await c.ok('POST','/api/auth/masuk',{email:'RINA@contoh.id',sandi:'rahasia-123'});
  assert.equal((await c.ok('GET','/api/saya')).nama,'Les Rina');
});

test('duplicate email is rejected', async()=>{
  const c=new Client(app);
  const body={nama:'X',email:'ganda@contoh.id',sandi:'rahasia-123',namaLembaga:'Les X',mode:'privat'};
  await c.ok('POST','/api/auth/daftar',body);
  const r=await new Client(app).req('POST','/api/auth/daftar',body);
  assert.equal(r.status,409);assert.equal(r.body.error,'EMAIL_SUDAH_TERDAFTAR');
});

test('foreign origin is rejected for mutations', async()=>{
  const r=await app.inject({method:'POST',url:'/api/auth/masuk',headers:{origin:'https://jahat.example','content-type':'application/json'},payload:'{}'});
  assert.equal(r.statusCode,403);
  const ok=await app.inject({method:'POST',url:'/api/auth/keluar',headers:{origin:ORIGIN}});
  assert.equal(ok.statusCode,200,'app origin accepted');
  const csrf=await app.inject({method:'POST',url:'/api/auth/keluar',headers:{'sec-fetch-site':'cross-site'}});
  assert.equal(csrf.statusCode,403,'no Origin but cross-site is rejected');
});

test('tutor/admin cannot change the team; owner cannot be deactivated or demoted', async()=>{
  const owner=await daftarLembaga(app,'bimbel');
  const stamp=Date.now();
  await owner.ok('POST','/api/tim',{nama:'Admin',email:`adm-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'admin'});
  const admin=new Client(app);
  await admin.ok('POST','/api/auth/masuk',{email:`adm-${stamp}@contoh.id`,sandi:'rahasia-123'});
  const saya=await owner.ok('GET','/api/saya');
  const tim=await admin.ok('GET','/api/tim');
  const ownerRow=tim.find((t:any)=>t.peran==='owner');
  assert.equal((await admin.req('PATCH',`/api/tim/${ownerRow.id}`,{aktif:false})).status,403);
  assert.equal((await admin.req('POST','/api/tim',{nama:'X',email:`x-${stamp}@contoh.id`,sandi:'rahasia-123',peran:'admin'})).status,403);
  assert.equal((await owner.req('PATCH',`/api/tim/${ownerRow.id}`,{aktif:false})).status,404,'owner cannot deactivate themselves');
  await owner.ok('PATCH',`/api/tim/${ownerRow.id}`,{peran:'tutor'});
  assert.equal((await owner.ok('GET','/api/saya')).peran,'owner','owner role unchanged');
  assert.equal(saya.peran,'owner');
});

test('login is rate limited after 10 failures; successful logins do not count', async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/daftar',{nama:'B',email:'batas@contoh.id',sandi:'rahasia-123',namaLembaga:'Les B',mode:'privat'});
  for(let i=0;i<12;i++)await c.ok('POST','/api/auth/masuk',{email:'batas@contoh.id',sandi:'rahasia-123'});
  for(let i=0;i<10;i++)assert.equal((await c.req('POST','/api/auth/masuk',{email:'batas@contoh.id',sandi:'salah-salah'})).status,401);
  assert.equal((await c.req('POST','/api/auth/masuk',{email:'batas@contoh.id',sandi:'rahasia-123'})).status,429);
});

test('tutor created by the tutoring owner, cannot modify the institute', async()=>{
  const owner=await daftarLembaga(app,'bimbel');
  await owner.ok('POST','/api/tim',{nama:'Kak Dika',email:'dika@contoh.id',sandi:'tutor-1234',peran:'tutor',tarifSesi:50000});
  const tutor=new Client(app);
  await tutor.ok('POST','/api/auth/masuk',{email:'dika@contoh.id',sandi:'tutor-1234'});
  assert.equal((await tutor.ok('GET','/api/saya')).peran,'tutor');
  assert.equal((await tutor.req('PATCH','/api/lembaga',{nama:'Diambil alih'})).status,403);
  assert.equal((await tutor.req('GET','/api/tim')).status,403);
  const tim=await owner.ok('GET','/api/tim');
  const dika=tim.find((t:any)=>t.email==='dika@contoh.id');
  await owner.ok('PATCH',`/api/tim/${dika.id}`,{aktif:false});
  assert.equal((await tutor.req('GET','/api/saya')).status,401,'deactivated tutor\'s session is revoked');
});

test('private mode cannot add tutors', async()=>{
  const owner=await daftarLembaga(app,'privat');
  const r=await owner.req('POST','/api/tim',{nama:'A',email:'a-privat@contoh.id',sandi:'rahasia-123',peran:'tutor'});
  assert.equal(r.body.error,'MODE_PRIVAT_SATU_PENGAJAR');
});

test('phone number normalisation', ()=>{
  assert.equal(normalizeMsisdn('0812-3456-7890'),'6281234567890');
  assert.equal(normalizeMsisdn('+62 812 3456 7890'),'6281234567890');
  assert.equal(normalizeMsisdn('81234567890'),'6281234567890');
  assert.equal(normalizeMsisdn('021-555-1234'),null);
  assert.equal(normalizeMsisdn('0812'),null);
});

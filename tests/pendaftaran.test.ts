// Sign-up gate for the pilot: open (no option), invite code, or closed (empty code).
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client } from './helpers.js';

const db=await freshDb();
after(()=>db.end());
let n=0;
const akun=()=>({nama:'Pemilik',email:`gerbang-${++n}@contoh.id`,sandi:'rahasia-123',namaLembaga:`Bimbel ${n}`,mode:'bimbel'});

test('without an invite code configured, sign-up is open', async()=>{
  const {app}=testApi(db);
  const c=new Client(app);
  assert.deepEqual((await c.ok('GET','/api/auth/pendaftaran')),{status:'terbuka',google:false,turnstile:null});
  await c.ok('POST','/api/auth/daftar',{...akun(),kodeUndangan:'diabaikan'});
});

test('with an invite code, sign-up needs the exact code', async()=>{
  const {app}=testApi(db,{kodeUndangan:'PILOT-2026'});
  const c=new Client(app);
  assert.deepEqual((await c.ok('GET','/api/auth/pendaftaran')),{status:'undangan',google:false,turnstile:null});
  const tanpa=await c.req('POST','/api/auth/daftar',akun());
  assert.equal(tanpa.status,400);assert.equal(tanpa.body.error,'KODE_UNDANGAN_SALAH');
  const salah=await c.req('POST','/api/auth/daftar',{...akun(),kodeUndangan:'PILOT-2025'});
  assert.equal(salah.status,400);assert.equal(salah.body.error,'KODE_UNDANGAN_SALAH');
  await c.ok('POST','/api/auth/daftar',{...akun(),kodeUndangan:' PILOT-2026 '});
  assert.equal((await c.ok('GET','/api/saya')).peran,'owner');
});

test('with an empty invite code, sign-up is closed but the demo stays open', async()=>{
  const {app}=testApi(db,{kodeUndangan:''});
  const c=new Client(app);
  assert.deepEqual((await c.ok('GET','/api/auth/pendaftaran')),{status:'tutup',google:false,turnstile:null});
  const r=await c.req('POST','/api/auth/daftar',{...akun(),kodeUndangan:''});
  assert.equal(r.status,403);assert.equal(r.body.error,'PENDAFTARAN_DITUTUP');
  await c.ok('POST','/api/auth/demo',{});
  assert.equal((await c.ok('GET','/api/saya')).demo,true);
});

// Cloudflare Turnstile in front of sign-up, the demo, forgot password and the start of a Google sign-up.
import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { freshDb,testApi,Client,ORIGIN } from './helpers.js';
import { buatVerifikasiTurnstile,type HasilTurnstile } from '../apps/api/src/turnstile.js';

const db=await freshDb();
after(()=>db.end());

const SITE_KEY='0x4AAAAAAA-situs-uji';
const google={clientId:'test-client.apps.googleusercontent.com',clientSecret:'test-secret'};
/** Fake verifier: 'baik' passes, 'mati' plays an unreachable Cloudflare, anything else is rejected. */
function palsu() {
  const panggilan:Array<{token:string;ip:string|null}>=[];
  const verifikasi=async(token:string,ip:string|null):Promise<HasilTurnstile>=>{
    panggilan.push({token,ip});
    return token==='baik'?'lolos':token==='mati'?'tidak_tersedia':'ditolak';
  };
  return {panggilan,turnstile:{siteKey:SITE_KEY,verifikasi}};
}

let n=0;
const akun=()=>({nama:'Pemilik',email:`turnstile-${++n}@contoh.id`,sandi:'rahasia-123',namaLembaga:`Bimbel ${n}`,mode:'bimbel'});
const mulaiGoogle=(daftar:boolean)=>({provider:'google',callbackURL:'/tugas',errorCallbackURL:daftar?'/daftar':'/masuk',
  ...(daftar?{requestSignUp:true,newUserCallbackURL:'/daftar/lengkapi'}:{})});

async function kirim(app:FastifyInstance,url:string,body:unknown,opsi:{token?:string;ip?:string}={}) {
  const res=await app.inject({method:'POST',url,remoteAddress:opsi.ip??'127.0.0.1',
    headers:{origin:ORIGIN,'content-type':'application/json',...(opsi.token!==undefined?{'x-turnstile-token':opsi.token}:{})},payload:JSON.stringify(body)});
  let json:any=null;try{json=res.json();}catch{}
  return {status:res.statusCode,body:json};
}

const rute=[
  {nama:'sign-up',url:'/api/auth/daftar',body:akun},
  {nama:'demo',url:'/api/auth/demo',body:()=>({})},
  {nama:'forgot password',url:'/api/auth/lupa-sandi',body:()=>({email:`lupa-${++n}@contoh.id`})},
  {nama:'Google sign-up start',url:'/api/auth/sign-in/social',body:()=>mulaiGoogle(true)},
];

test('off by default: no site key and every route works without a token', async()=>{
  const {app}=testApi(db,{google,jedaLupaSandiMs:0});
  assert.equal((await new Client(app).ok('GET','/api/auth/pendaftaran')).turnstile,null);
  for(const r of rute){
    const res=await kirim(app,r.url,r.body());
    assert.equal(res.status,200,`${r.nama}: ${JSON.stringify(res.body)}`);
  }
});

test('on: /api/auth/pendaftaran gives the site key, never the secret', async()=>{
  const {app}=testApi(db,{...palsu(),google});
  assert.deepEqual(await new Client(app).ok('GET','/api/auth/pendaftaran'),{status:'terbuka',google:true,turnstile:SITE_KEY});
});

for(const r of rute){
  test(`on: ${r.nama} needs a valid token`, async()=>{
    const {panggilan,turnstile}=palsu();
    const {app}=testApi(db,{turnstile,google,jedaLupaSandiMs:0});
    const tanpa=await kirim(app,r.url,r.body());
    assert.equal(tanpa.status,400);assert.equal(tanpa.body.error,'TURNSTILE_GAGAL');
    assert.equal(panggilan.length,0,'a missing token never reaches Cloudflare');
    const kosong=await kirim(app,r.url,r.body(),{token:''});
    assert.equal(kosong.status,400);assert.equal(kosong.body.error,'TURNSTILE_GAGAL');
    const buruk=await kirim(app,r.url,r.body(),{token:'buruk'});
    assert.equal(buruk.status,400);assert.equal(buruk.body.error,'TURNSTILE_GAGAL');
    const mati=await kirim(app,r.url,r.body(),{token:'mati'});
    assert.equal(mati.status,503);assert.equal(mati.body.error,'TURNSTILE_TIDAK_TERSEDIA');
    const baik=await kirim(app,r.url,r.body(),{token:'baik',ip:'203.0.113.7'});
    assert.equal(baik.status,200,JSON.stringify(baik.body));
    assert.deepEqual(panggilan.at(-1),{token:'baik',ip:'203.0.113.7'},'the verifier receives the client IP');
  });
}

test('on: a rejected sign-up makes no account', async()=>{
  const {app}=testApi(db,palsu());
  const a=akun();
  assert.equal((await kirim(app,'/api/auth/daftar',a,{token:'buruk'})).status,400);
  const r=await db.query('SELECT 1 FROM pengguna WHERE email=$1',[a.email]);
  assert.equal(r.rowCount,0);
});

test('on: Google sign-in without requestSignUp is not challenged', async()=>{
  const {panggilan,turnstile}=palsu();
  const {app}=testApi(db,{turnstile,google});
  const res=await kirim(app,'/api/auth/sign-in/social',mulaiGoogle(false));
  assert.equal(res.status,200,JSON.stringify(res.body));
  assert.equal(new URL(res.body.url).origin,'https://accounts.google.com');
  assert.equal(panggilan.length,0);
});

test('on: sign-in with a password is not challenged', async()=>{
  const {app}=testApi(db,palsu());
  const a=akun();
  assert.equal((await kirim(app,'/api/auth/daftar',a,{token:'baik'})).status,200);
  const res=await kirim(app,'/api/auth/masuk',{email:a.email,sandi:a.sandi});
  assert.equal(res.status,200,JSON.stringify(res.body));
});

test('on: the Origin check still runs first', async()=>{
  const {panggilan,turnstile}=palsu();
  const {app}=testApi(db,{turnstile});
  const res=await app.inject({method:'POST',url:'/api/auth/demo',headers:{origin:'https://jahat.example','content-type':'application/json','x-turnstile-token':'baik'},payload:'{}'});
  assert.equal(res.statusCode,403);assert.equal(res.json().error,'ORIGIN_DITOLAK');
  assert.equal(panggilan.length,0);
});

test('on: the per-IP limiter still counts requests without a token', async()=>{
  const {app}=testApi(db,{...palsu(),batasPerIp:2});
  const ip='198.51.100.9';
  for(let i=0;i<2;i++)assert.equal((await kirim(app,'/api/auth/demo',{},{ip})).status,400);
  const res=await kirim(app,'/api/auth/demo',{},{ip,token:'baik'});
  assert.equal(res.status,429);assert.equal(res.body.error,'TERLALU_BANYAK_PERCOBAAN');
});

test('the siteverify client sends secret, token and IP, and fails closed', async()=>{
  const dikirim:URLSearchParams[]=[];
  const jawab=(r:Response|Error)=>(async(_url:string|URL|Request,init?:RequestInit)=>{
    dikirim.push(init!.body as URLSearchParams);
    if(r instanceof Error)throw r;
    return r;
  }) as typeof fetch;
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(Response.json({success:true})))('tok','203.0.113.7'),'lolos');
  assert.deepEqual(Object.fromEntries(dikirim[0]!),{secret:'rahasia',response:'tok',remoteip:'203.0.113.7'});
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(Response.json({success:false,'error-codes':['invalid-input-response']})))('tok',null),'ditolak');
  assert.equal(dikirim[1]!.has('remoteip'),false);
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(Response.json({success:false,'error-codes':['timeout-or-duplicate']})))('tok',null),'ditolak');
  // Our own secret refused, Cloudflare erroring or unreachable: not the visitor's fault, but still no entry.
  assert.equal(await buatVerifikasiTurnstile('salah',jawab(Response.json({success:false,'error-codes':['invalid-input-secret']})))('tok',null),'tidak_tersedia');
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(new Response('',{status:502})))('tok',null),'tidak_tersedia');
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(new Error('ECONNRESET')))('tok',null),'tidak_tersedia');
  const lambat=(async(_u:string|URL|Request,init?:RequestInit)=>new Promise<Response>((_r,tolak)=>init!.signal!.addEventListener('abort',()=>tolak(init!.signal!.reason)))) as typeof fetch;
  assert.equal(await buatVerifikasiTurnstile('rahasia',lambat,20)('tok',null),'tidak_tersedia');
  // Nothing to ask Cloudflare about.
  const sebelum=dikirim.length;
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(Response.json({success:true})))('',null),'ditolak');
  assert.equal(await buatVerifikasiTurnstile('rahasia',jawab(Response.json({success:true})))('x'.repeat(2049),null),'ditolak');
  assert.equal(dikirim.length,sebelum);
});

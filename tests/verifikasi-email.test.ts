import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga,ORIGIN } from './helpers.js';
import { BATAS_VERIFIKASI_PER_ALAMAT } from '../packages/modules/src/verifikasi-email.js';

const db=await freshDb();
const ALAMAT_BALAS='support@bimbeldesk.com';
const {app,clock}=testApi(db,{email:{alamatBalas:ALAMAT_BALAS}});
after(()=>db.end());

const surat=async(email:string)=>(await db.query<{html:string;status:string;id:string}>(
  `SELECT id,html,status FROM kiriman_email WHERE pemicu='verifikasi_email' AND tujuan=$1 ORDER BY dibuat_pada`,[email])).rows;
const tautanDari=(html:string)=>{
  const m=html.match(/href="([^"]*verify-email[^"]*)"/);
  assert.ok(m,'the mail carries a verification link');
  return new URL(m[1]!.replace(/&amp;/g,'&'));
};
const buka=(url:URL,cookie?:string)=>app.inject({method:'GET',url:url.pathname+url.search,headers:{origin:ORIGIN,...(cookie?{cookie}:{})}});
const terverifikasi=async(email:string)=>(await db.query<{v:boolean}>('SELECT email_terverifikasi AS v FROM pengguna WHERE email=$1',[email])).rows[0]!.v;

let n=0;
const alamat=()=>`guru${++n}-${Date.now()}@contoh.id`;

test('sign-up queues one verification mail; its link verifies the email and lands on the app', async()=>{
  const email=alamat();
  const c=await daftarLembaga(app,'privat',email);
  const [s]=await surat(email);
  assert.ok(s);assert.equal(s.status,'antre');
  const url=tautanDari(s.html);
  assert.equal(url.origin+url.pathname,'https://les.test/api/auth/verify-email');
  assert.equal(await terverifikasi(email),false);
  const r=await buka(url,c.cookie);
  assert.equal(r.statusCode,302);
  assert.equal(r.headers.location,'/tugas?email=terverifikasi');
  assert.equal(await terverifikasi(email),true);
  const cara=await c.ok('GET','/api/saya/cara-masuk');
  assert.equal(cara.emailTerverifikasi,true);assert.equal(cara.emailAktif,true);
  // Verified: asking again queues nothing.
  assert.equal((await c.ok('POST','/api/saya/verifikasi-email')).status,'sudah_terverifikasi');
  assert.equal((await surat(email)).length,1);
});

test('the link needs the account itself signed in; a forged or tampered token does nothing', async()=>{
  const email=alamat();
  const c=await daftarLembaga(app,'privat',email);
  const url=tautanDari((await surat(email))[0]!.html);
  // Not signed in: sent to sign in first, and back to the link afterwards.
  const r0=await buka(url);
  assert.equal(r0.statusCode,302);
  assert.equal(r0.headers.location,`/masuk?kembali=${encodeURIComponent(url.pathname+url.search)}`);
  assert.equal(await terverifikasi(email),false);
  const rusak=new URL(url);rusak.searchParams.set('token',url.searchParams.get('token')!.slice(0,-3)+'abc');
  const r1=await buka(rusak,c.cookie);
  assert.equal(r1.statusCode,302);
  assert.match(String(r1.headers.location),/^\/tugas\?email=terverifikasi&error=INVALID_TOKEN$/);
  assert.equal(await terverifikasi(email),false);
  assert.equal((await buka(url,c.cookie)).statusCode,302);
  assert.equal(await terverifikasi(email),true);
});

test('someone who signed up with another person\'s address cannot get it verified by that person\'s click', async()=>{
  // The stranger signs up with the victim's address; the victim opens the mail while signed in to
  // their own (different) account, or not signed in at all: nothing is verified either way.
  const korban=alamat(),asing=alamat();
  await daftarLembaga(app,'privat',korban.replace('@','+asing@'));
  const akunAsing=await daftarLembaga(app,'privat',asing);
  const akunKorban=await daftarLembaga(app,'privat',korban);
  const tautanAsing=tautanDari((await surat(asing))[0]!.html);
  const r=await buka(tautanAsing,akunKorban.cookie);
  assert.equal(r.statusCode,302);
  assert.equal(r.headers.location,'/tugas?email=terverifikasi&error=AKUN_LAIN');
  assert.equal(await terverifikasi(asing),false);
  assert.equal(await terverifikasi(korban),false);
  assert.equal((await buka(tautanAsing,akunAsing.cookie)).statusCode,302);
  assert.equal(await terverifikasi(asing),true,'its own account, signed in, can');
});

test('asking again: a burst reuses the queued mail; at most a few per address per day', async()=>{
  const email=alamat();
  const c=await daftarLembaga(app,'privat',email);
  assert.equal((await c.ok('POST','/api/saya/verifikasi-email')).status,'diantrekan');
  assert.equal((await surat(email)).length,1,'within two minutes the first mail stands');
  for(let i=1;i<BATAS_VERIFIKASI_PER_ALAMAT;i++){
    clock.set(new Date(clock.now().getTime()+3*60_000).toISOString());
    assert.equal((await c.ok('POST','/api/saya/verifikasi-email')).status,'diantrekan');
  }
  assert.equal((await surat(email)).length,BATAS_VERIFIKASI_PER_ALAMAT);
  clock.set(new Date(clock.now().getTime()+3*60_000).toISOString());
  assert.equal((await c.ok('POST','/api/saya/verifikasi-email')).status,'dibatasi');
  assert.equal((await surat(email)).length,BATAS_VERIFIKASI_PER_ALAMAT);
});

test('the token is masked once the mail leaves the queue', async()=>{
  const email=alamat();
  await daftarLembaga(app,'privat',email);
  const [s]=await surat(email);
  await db.query(`UPDATE kiriman_email SET status='terkirim' WHERE id=$1`,[s!.id]);
  const [lagi]=await surat(email);
  assert.doesNotMatch(lagi!.html,/verify-email\?token=[A-Za-z0-9_.-]{20,}/);
  assert.match(lagi!.html,/verify-email\?token=\(disembunyikan\)/);
});

test('email off: no mail at sign-up and the request answers 404; demo accounts cannot ask', async()=>{
  const tanpa=testApi(db).app;
  const email=alamat();
  const c=await daftarLembaga(tanpa,'privat',email);
  assert.equal((await surat(email)).length,0);
  assert.equal((await c.req('POST','/api/saya/verifikasi-email')).status,404);
  assert.equal((await c.ok('GET','/api/saya/cara-masuk')).emailAktif,false);
  const demo=new Client(app);
  await demo.ok('POST','/api/auth/demo',{});
  const r=await demo.req('POST','/api/saya/verifikasi-email');
  assert.equal(r.status,403);assert.equal(r.body.error,'DEMO_TIDAK_BISA_VERIFIKASI');
});

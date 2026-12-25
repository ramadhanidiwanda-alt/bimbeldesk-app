import { test,after,beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { exportJWK,generateKeyPair,SignJWT } from 'jose';
import type { FastifyInstance } from 'fastify';
import { freshDb,testApi,ORIGIN,SESSION_COOKIE,daftarLembaga } from './helpers.js';

/*
 * Google sign-in end to end, with Google itself replaced: the token endpoint and the key set are
 * answered by a stubbed fetch, and the id token is signed with a key made for the test.
 */

const db=await freshDb();
const CLIENT_ID='test-client.apps.googleusercontent.com';
const google={clientId:CLIENT_ID,clientSecret:'test-secret'};
const {app}=testApi(db,{google});
after(()=>db.end());

const {publicKey,privateKey}=await generateKeyPair('RS256');
const jwk={...await exportJWK(publicKey),kid:'uji',alg:'RS256',use:'sig'};
type Profil={sub:string;email:string;name:string;email_verified?:boolean};
let profil:Profil;
let nonce:string|undefined;

const fetchAsli=globalThis.fetch;
globalThis.fetch=(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
  if(url.startsWith('https://oauth2.googleapis.com/token')){
    const idToken=await new SignJWT({email:profil.email,email_verified:profil.email_verified??true,name:profil.name,picture:'https://lh3.googleusercontent.com/a/foto',...(nonce?{nonce}:{})})
      .setProtectedHeader({alg:'RS256',kid:'uji'}).setIssuer('https://accounts.google.com').setAudience(CLIENT_ID).setSubject(profil.sub)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return Response.json({access_token:'akses-rahasia',refresh_token:'segar-rahasia',id_token:idToken,expires_in:3600,token_type:'Bearer',scope:'openid email profile'});
  }
  if(url.startsWith('https://www.googleapis.com/oauth2/v3/certs'))return Response.json({keys:[jwk]});
  return fetchAsli(input,init);
}) as typeof fetch;
after(()=>{globalThis.fetch=fetchAsli;});

/** Browser stand-in that keeps every cookie, not just the session's. */
class Peramban {
  jar=new Map<string,string>();
  constructor(private readonly app:FastifyInstance) {}
  get cookie(){return [...this.jar].map(([k,v])=>`${k}=${v}`).join('; ');}
  async req(method:string,url:string,body?:unknown) {
    const res=await this.app.inject({method:method as 'GET',url,headers:{origin:ORIGIN,...(this.jar.size?{cookie:this.cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},
      ...(body!==undefined?{payload:JSON.stringify(body)}:{})});
    for(const c of res.cookies){if(c.value&&!(c.maxAge!==undefined&&c.maxAge<=0))this.jar.set(c.name,c.value);else this.jar.delete(c.name);}
    let json:any=null;try{json=res.json();}catch{}
    return {status:res.statusCode,body:json,location:res.headers.location as string|undefined};
  }
  /** The whole round trip: our button -> Google (skipped) -> callback. Returns where the browser lands. */
  async google(p:Profil,opsi:{daftar:boolean}) {
    profil=p;
    const r=await this.req('POST','/api/auth/sign-in/social',{provider:'google',callbackURL:'/',errorCallbackURL:opsi.daftar?'/daftar':'/masuk',
      ...(opsi.daftar?{requestSignUp:true,newUserCallbackURL:'/daftar/lengkapi'}:{})});
    assert.equal(r.status,200,JSON.stringify(r.body));
    const ke=new URL(r.body.url);
    assert.equal(ke.origin,'https://accounts.google.com');
    assert.equal(ke.searchParams.get('redirect_uri'),'https://les.test/api/auth/callback/google');
    nonce=ke.searchParams.get('nonce')??undefined;
    const cb=await this.req('GET',`/api/auth/callback/google?code=kode-uji&state=${encodeURIComponent(ke.searchParams.get('state')!)}`);
    assert.equal(cb.status,302,JSON.stringify(cb.body));
    return new URL(cb.location!,'https://les.test');
  }
  get masuk(){return this.jar.has(SESSION_COOKIE);}
}

let n=0;
beforeEach(()=>{n++;});
const orang=(nama='Bu Sari'):Profil=>({sub:`google-${n}-${Date.now()}`,email:`sari${n}@gmail.com`,name:nama});

test('sign up with Google, finish the institution, sign out and back in with Google', async()=>{
  const b=new Peramban(app);
  const p=orang();
  const tiba=await b.google(p,{daftar:true});
  assert.equal(tiba.pathname,'/daftar/lengkapi');
  assert.ok(b.masuk,'a session cookie is set');
  // The session has no institution yet: business routes ask to finish sign-up.
  const saya=await b.req('GET','/api/saya');
  assert.equal(saya.status,409);assert.equal(saya.body.error,'PERLU_LEMBAGA');
  const form=await b.req('GET','/api/auth/lengkapi');
  assert.deepEqual(form.body,{nama:'Bu Sari',email:p.email,status:'terbuka'});
  const salah=await b.req('POST','/api/auth/lengkapi',{namaLembaga:'X',mode:'galaksi'});
  assert.equal(salah.status,400);
  await b.req('POST','/api/auth/lengkapi',{namaLembaga:'Les Sari',mode:'privat',nomorWa:'0812 3456 7890',bahasa:'id'}).then(r=>assert.equal(r.status,200,JSON.stringify(r.body)));
  const s=await b.req('GET','/api/saya');
  assert.equal(s.status,200);assert.equal(s.body.peran,'owner');assert.equal(s.body.nama,'Les Sari');
  assert.equal((await b.req('POST','/api/auth/lengkapi',{namaLembaga:'Les Kedua',mode:'privat'})).status,409,'only once');
  assert.deepEqual((await b.req('GET','/api/saya/cara-masuk')).body,{sandi:false,google:true,emailTerverifikasi:true,email:p.email,googleAktif:true,emailAktif:false});

  // Google's tokens are not kept, the email counts as verified, the picture is kept.
  const a=await db.query(`SELECT a.token_akses,a.token_segar,a.token_id,p.email_terverifikasi,p.foto,p.bahasa FROM akun_masuk a JOIN pengguna p ON p.id=a.pengguna_id WHERE a.id_akun=$1`,[p.sub]);
  assert.deepEqual(a.rows[0],{token_akses:null,token_segar:null,token_id:null,email_terverifikasi:true,foto:'https://lh3.googleusercontent.com/a/foto',bahasa:'id'});

  await b.req('POST','/api/auth/keluar');
  assert.equal((await b.req('GET','/api/saya')).status,401);
  const lagi=await b.google(p,{daftar:false});
  assert.equal(lagi.pathname,'/');
  assert.equal((await b.req('GET','/api/saya')).body.nama,'Les Sari');

  // An account without a password sets its first one without an old password.
  await b.req('POST','/api/auth/ganti-sandi',{sandiBaru:'sandi-baru-123'}).then(r=>assert.equal(r.status,200,JSON.stringify(r.body)));
  const pw=await b.req('POST','/api/auth/masuk',{email:p.email,sandi:'sandi-baru-123'});
  assert.equal(pw.status,200);
  assert.equal((await b.req('POST','/api/auth/ganti-sandi',{sandiBaru:'sandi-lain-456'})).body.error,'SANDI_LAMA_SALAH','now the old one is required');
});

test('the sign-in page never creates an account', async()=>{
  const b=new Peramban(app);
  const p=orang();
  const tiba=await b.google(p,{daftar:false});
  assert.equal(tiba.pathname,'/masuk');
  assert.equal(tiba.searchParams.get('error'),'signup_disabled');
  assert.ok(!b.masuk);
  assert.equal((await db.query('SELECT 1 FROM pengguna WHERE email=$1',[p.email])).rowCount,0);
});

test('an email that signed up with a password is not taken over by Google; linking from Settings works', async()=>{
  const email=`pemilik${n}@gmail.com`;
  const c=await daftarLembaga(app,'bimbel',email);
  const b=new Peramban(app);
  const p={sub:`g-${n}`,email,name:'Penyusup'};
  const tiba=await b.google(p,{daftar:true});
  assert.equal(tiba.pathname,'/daftar');
  assert.equal(tiba.searchParams.get('error'),'account_not_linked');
  assert.ok(!b.masuk);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM akun_masuk a JOIN pengguna p ON p.id=a.pengguna_id WHERE p.email=$1`,[email])).rows[0].n,1,'still only the password');

  // Signed in with the password, the owner links the same Google identity.
  const pemilik=new Peramban(app);
  pemilik.jar.set(SESSION_COOKIE,c.cookie.slice(SESSION_COOKIE.length+1));
  profil=p;
  const r=await pemilik.req('POST','/api/auth/link-social',{provider:'google',callbackURL:'/lainnya'});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const ke=new URL(r.body.url);
  nonce=ke.searchParams.get('nonce')??undefined;
  const cb=await pemilik.req('GET',`/api/auth/callback/google?code=kode&state=${encodeURIComponent(ke.searchParams.get('state')!)}`);
  assert.equal(cb.status,302);
  assert.equal(new URL(cb.location!,'https://les.test').pathname,'/lainnya');
  assert.deepEqual((await pemilik.req('GET','/api/saya/cara-masuk')).body,{sandi:true,google:true,emailTerverifikasi:false,email,googleAktif:true,emailAktif:false});
  // From now on Google signs this person in.
  const lagi=new Peramban(app);
  assert.equal((await lagi.google(p,{daftar:false})).pathname,'/');
  assert.equal((await lagi.req('GET','/api/saya')).status,200);
});

test('an account switched off everywhere gets no session from Google', async()=>{
  const owner=await daftarLembaga(app,'bimbel');
  const email=`tutor${n}@gmail.com`;
  const t=await owner.ok('POST','/api/tim',{nama:'Kak Tutor',email,peran:'tutor',tarifSesi:50000,sandi:'rahasia-123'});
  // Linked while active, then deactivated.
  const b=new Peramban(app);
  const p={sub:`g-tutor-${n}`,email,name:'Kak Tutor'};
  await db.query('UPDATE pengguna SET email_terverifikasi=true WHERE email=$1',[email]);
  assert.equal((await b.google(p,{daftar:false})).pathname,'/');
  await owner.ok('PATCH',`/api/tim/${t.id}`,{aktif:false});
  assert.equal((await b.req('GET','/api/saya')).status,401,'the old session was removed');
  const c=new Peramban(app);
  const tiba=await c.google(p,{daftar:false});
  assert.equal(tiba.pathname,'/masuk');
  assert.equal(tiba.searchParams.get('error'),'unable_to_create_session');
  assert.ok(!c.masuk);
});

test('closed sign-up: Google makes no account; invite code guards finishing sign-up', async()=>{
  const tutup=testApi(db,{google,kodeUndangan:''}).app;
  const b=new Peramban(tutup);
  const p=orang();
  const tiba=await b.google(p,{daftar:true});
  assert.equal(tiba.pathname,'/daftar');
  assert.equal(tiba.searchParams.get('error'),'unable_to_create_user');
  assert.ok(!b.masuk);
  assert.equal((await db.query('SELECT 1 FROM pengguna WHERE email=$1',[p.email])).rowCount,0);

  const undangan=testApi(db,{google,kodeUndangan:'RAHASIA'}).app;
  const u=new Peramban(undangan);
  assert.equal((await u.google(orang(),{daftar:true})).pathname,'/daftar/lengkapi');
  assert.equal((await u.req('POST','/api/auth/lengkapi',{namaLembaga:'Les U',mode:'privat',kodeUndangan:'SALAH'})).body.error,'KODE_UNDANGAN_SALAH');
  assert.equal((await u.req('POST','/api/auth/lengkapi',{namaLembaga:'Les U',mode:'privat',kodeUndangan:'RAHASIA'})).status,200);
});

test('without Google configured the routes are closed and the page hides the button', async()=>{
  const tanpa=testApi(db).app;
  const b=new Peramban(tanpa);
  assert.equal((await b.req('POST','/api/auth/sign-in/social',{provider:'google',callbackURL:'/'})).status,404);
  assert.equal((await b.req('GET','/api/auth/pendaftaran')).body.google,false);
  // Better Auth's own email endpoints stay closed in every configuration.
  assert.equal((await new Peramban(app).req('POST','/api/auth/sign-up/email',{email:'x@y.id',password:'rahasia-123',name:'X'})).status,404);
  assert.equal((await new Peramban(app).req('GET','/api/auth/get-session')).status,404);
});

test('a forged or unsigned session cookie is ignored', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const token=c.token();
  const b=new Peramban(app);
  b.jar.set(SESSION_COOKIE,encodeURIComponent(`${token}.AAAA`));
  assert.equal((await b.req('GET','/api/saya')).status,401);
  b.jar.set(SESSION_COOKIE,token);
  assert.equal((await b.req('GET','/api/saya')).status,401);
});

test('a second tab still without an institution opens the one finished in the first', async()=>{
  const p=orang();
  const a=new Peramban(app),b=new Peramban(app);
  assert.equal((await a.google(p,{daftar:true})).pathname,'/daftar/lengkapi');
  // The account exists now; signing in from the second tab makes another session without an institution.
  await b.google(p,{daftar:false});
  assert.equal((await b.req('GET','/api/saya')).status,409);
  assert.equal((await a.req('POST','/api/auth/lengkapi',{namaLembaga:'Les Dua Tab',mode:'privat'})).status,200);
  const s=await b.req('GET','/api/saya');
  assert.equal(s.status,200);assert.equal(s.body.nama,'Les Dua Tab');
  assert.equal((await b.req('GET','/api/auth/lengkapi')).body.error,'SUDAH_PUNYA_LEMBAGA');
});

test('password sessions record the address and browser they came from', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const r=await db.query('SELECT alamat_ip,agen_pengguna FROM sesi_login WHERE token=$1',[c.token()]);
  assert.ok(r.rows[0].alamat_ip,'ip recorded');
  assert.equal(r.rows[0].agen_pengguna,'lightMyRequest');
});

test('once the email is verified, Google signs in to the password account by itself', async()=>{
  const email=`terverifikasi${n}@gmail.com`;
  await daftarLembaga(app,'bimbel',email);
  await db.query('UPDATE pengguna SET email_terverifikasi=true WHERE email=$1',[email]);
  const b=new Peramban(app);
  assert.equal((await b.google({sub:`g-v-${n}`,email,name:'Pemilik'},{daftar:false})).pathname,'/');
  assert.equal((await b.req('GET','/api/saya')).status,200);
  assert.deepEqual((await b.req('GET','/api/saya/cara-masuk')).body.google,true);
});

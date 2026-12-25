import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { hapusLembaga } from '../packages/modules/src/demo.js';
import { bersihkanNama,tautanDariServer } from '../packages/modules/src/tautan-masuk.js';

const db=await freshDb();
const {app,wa,clock}=testApi(db,{jedaLupaSandiMs:0});
after(()=>db.end());

const URL_PUBLIK='https://les.test';
let urut=0;
const unik=()=>`${Date.now()}-${++urut}`;
const nomor=()=>`0812${String(Math.floor(Math.random()*1e8)).padStart(8,'0')}`;
const tokenDari=(tautan:string)=>tautan.split('/atur-sandi/')[1]!;
const awal=()=>clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB

async function lembaga(opsi:{wa?:boolean}={}) {
  awal();
  const owner=await daftarLembaga(app,'bimbel');
  if(opsi.wa!==false){await owner.ok('POST','/api/wa-sambung');assert.equal((await owner.ok('GET','/api/wa')).status,'terhubung');}
  return owner;
}
async function masukSebagai(email:string,sandi:string){const c=new Client(app);await c.ok('POST','/api/auth/masuk',{email,sandi});return c;}
/** Member with a password set by the owner (has signed in before, so the link is a password reset). */
async function anggotaBersandi(owner:Client,peran:'tutor'|'admin'='tutor',nomorWa:string|null=nomor()) {
  const email=`a-${unik()}@contoh.id`;
  const r=await owner.ok('POST','/api/tim',{nama:'Kak Dika',email,sandi:'sandi-awal-1',peran,tarifSesi:50000,nomorWa:nomorWa??undefined});
  const c=await masukSebagai(email,'sandi-awal-1');
  return {id:r.id as string,email,c};
}
async function undang(owner:Client,nomorWa:string|null=nomor()) {
  const email=`u-${unik()}@contoh.id`;
  const r=await owner.ok('POST','/api/tim',{nama:'Kak Undangan',email,peran:'tutor',bahasa:'id',nomorWa:nomorWa??undefined});
  return {...r,email} as {id:string;tautan:string;berlakuSampai:string;wa:string;email:string};
}
/** The kiriman_wa row belonging to a link (the token is not stored in the text, so it is looked up by hash). */
const pesanDari=async(tautan:string)=>(await baris(`SELECT k.id,k.status,k.alasan,k.teks FROM kiriman_wa k JOIN tautan_masuk t ON t.id=k.objek_id WHERE k.pemicu='tautan_masuk'
  AND t.token_hash=encode(sha256(convert_to($1,'UTF8')),'hex')`,[tokenDari(tautan)]));
const baris=async(sql:string,p:unknown[]=[])=>(await db.query(sql,p)).rows;
const kirimSemua=async()=>{
  for(let i=0;i<20;i++){
    const r=await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
    if(r.terkirim+r.batal+r.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
};

test('only the owner may send a link; cross-institute, self and deactivated members 404', async()=>{
  const owner=await lembaga();
  const admin=await anggotaBersandi(owner,'admin');
  const tutor=await anggotaBersandi(owner,'tutor');
  assert.equal((await admin.c.req('POST',`/api/tim/${tutor.id}/tautan-masuk`)).status,403);
  assert.equal((await tutor.c.req('POST',`/api/tim/${admin.id}/tautan-masuk`)).status,403);
  const lain=await lembaga();
  assert.equal((await lain.req('POST',`/api/tim/${tutor.id}/tautan-masuk`)).status,404,'member of another institute');
  const ownerId=(await owner.ok('GET','/api/tim')).find((t:any)=>t.peran==='owner').id;
  assert.equal((await owner.req('POST',`/api/tim/${ownerId}/tautan-masuk`)).status,404,'the owner themselves');
  await owner.ok('PATCH',`/api/tim/${tutor.id}`,{aktif:false});
  assert.equal((await owner.req('POST',`/api/tim/${tutor.id}/tautan-masuk`)).status,404,'deactivated member');
  assert.equal((await new Client(app).req('POST',`/api/tim/${tutor.id}/tautan-masuk`)).status,401);
});

test('add a member without a password: 72-hour invitation, WhatsApp message queued, no other people\'s data', async()=>{
  const owner=await lembaga();
  const wali=await owner.ok('POST','/api/murid',{nama:'Murid Rahasia',wali:{nama:'Wali Rahasia',msisdn:'081355550000'}});
  assert.ok(wali.id);
  const hp=nomor();
  const u=await undang(owner,hp);
  assert.equal(u.wa,'diantrekan');
  assert.match(u.tautan,/^https:\/\/les\.test\/atur-sandi\/[A-Za-z0-9_-]{43}$/);
  assert.equal(new Date(u.berlakuSampai).getTime(),clock.now().getTime()+72*3600_000);
  const info=await new Client(app).ok('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`);
  assert.equal(info.tujuan,'undangan');assert.equal(info.nama,'Kak Undangan');assert.match(info.lembagaNama,/^Bimbel/);
  // The raw token is not stored.
  assert.equal((await baris('SELECT 1 FROM tautan_masuk WHERE token_hash=$1',[tokenDari(u.tautan)])).length,0);
  await kirimSemua();
  const terkirim=wa.terkirim.filter(t=>t.teks.includes(u.tautan));
  assert.equal(terkirim.length,1);
  assert.equal(terkirim[0]!.msisdn,'62'+hp.slice(1));
  assert.match(terkirim[0]!.teks,/^Halo Kak Undangan, Bimbel \d+ mengundang Anda memakai BimbelDesk\. Buat kata sandi lewat tautan ini \(berlaku 3 hari\): https:/);
  for(const rahasia of ['Murid Rahasia','Wali Rahasia','081355550000','6281355550000','@contoh.id'])assert.ok(!terkirim[0]!.teks.includes(rahasia),`text contains ${rahasia}`);
  // A member whose account was created without a password cannot sign in with any password yet.
  assert.equal((await new Client(app).req('POST','/api/auth/masuk',{email:u.email,sandi:'apa-saja-123'})).status,401);
});

test('wa status: tanpa_nomor, tidak_aktif; the owner may still set a password as before', async()=>{
  const owner=await lembaga();
  assert.equal((await undang(owner,null)).wa,'tanpa_nomor');
  const tanpaWa=await lembaga({wa:false});
  const u=await undang(tanpaWa);
  assert.equal(u.wa,'tidak_aktif');
  assert.ok(u.tautan.includes('/atur-sandi/'),'the link is still returned to be shared manually');
  assert.equal((await baris(`SELECT 1 FROM kiriman_wa WHERE pemicu='tautan_masuk' AND teks LIKE $1`,[`%${tokenDari(u.tautan)}%`])).length,0);
  const dgnSandi=await owner.ok('POST','/api/tim',{nama:'B',email:`b-${unik()}@contoh.id`,sandi:'sandi-1234',peran:'admin'});
  assert.deepEqual(Object.keys(dgnSandi),['id']);
});

test('POST link: set password, sign in (cookie), revoke old sessions, single use', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  const sesiLama=await masukSebagai(t.email,'sandi-awal-1');
  const k=await owner.ok('POST',`/api/tim/${t.id}/tautan-masuk`);
  assert.equal(k.tujuan,'atur_ulang');assert.equal(k.wa,'diantrekan');
  assert.equal(new Date(k.berlakuSampai).getTime(),clock.now().getTime()+60*60_000);
  const tamu=new Client(app);
  const token=tokenDari(k.tautan);
  assert.equal((await tamu.req('POST',`/api/auth/tautan/${token}`,{sandi:'pendek'})).status,400);
  assert.equal((await tamu.req('POST','/api/auth/tautan/bukan-token',{sandi:'sandi-baru-123'})).status,404);
  const res=await app.inject({method:'GET',url:`/api/auth/tautan/${token}`});
  assert.equal(res.headers['cache-control'],'no-store');assert.equal(res.headers['referrer-policy'],'no-referrer');
  assert.deepEqual(await tamu.ok('POST',`/api/auth/tautan/${token}`,{sandi:'sandi-baru-123'}),{ok:true});
  assert.equal((await tamu.ok('GET','/api/saya')).email,t.email,'session cookie is set');
  assert.equal((await sesiLama.req('GET','/api/saya')).status,401,'old session is revoked');
  assert.equal((await t.c.req('GET','/api/saya')).status,401);
  assert.equal((await new Client(app).req('POST','/api/auth/masuk',{email:t.email,sandi:'sandi-awal-1'})).status,401);
  await masukSebagai(t.email,'sandi-baru-123');
  const lagi=await new Client(app).req('POST',`/api/auth/tautan/${token}`,{sandi:'sandi-lain-1234'});
  assert.equal(lagi.status,404);assert.equal(lagi.body.error,'TAUTAN_TIDAK_BERLAKU');
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${token}`)).status,404);
  await masukSebagai(t.email,'sandi-baru-123');
});

test('two concurrent uses: only one wins', async()=>{
  const owner=await lembaga();
  const u=await undang(owner);
  const token=tokenDari(u.tautan);
  const hasil=await Promise.all([1,2,3].map(i=>new Client(app).req('POST',`/api/auth/tautan/${token}`,{sandi:`sandi-balapan-${i}`})));
  assert.equal(hasil.filter(h=>h.status===200).length,1);
  assert.equal(hasil.filter(h=>h.status===404).length,2);
});

test('expiry: reset 60 minutes, invitation 72 hours (injected clock)', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  const reset=(await owner.ok('POST',`/api/tim/${t.id}/tautan-masuk`)).tautan;
  const u=await undang(owner);
  clock.set('2026-12-09T03:59:00Z');
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(reset)}`)).status,200);
  clock.set('2026-12-09T04:01:00Z');
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(reset)}`)).status,404);
  assert.equal((await new Client(app).req('POST',`/api/auth/tautan/${tokenDari(reset)}`,{sandi:'sandi-baru-123'})).status,404);
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`)).status,200);
  clock.set('2026-12-12T02:59:00Z');
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`)).status,200);
  clock.set('2026-12-12T03:01:00Z');
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`)).status,404);
  awal();
});

test('a new link cancels the old one (and its still-queued message)', async()=>{
  const owner=await lembaga();
  const u=await undang(owner);
  const baru=(await owner.ok('POST',`/api/tim/${u.id}/tautan-masuk`)).tautan;
  assert.notEqual(baru,u.tautan);
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`)).status,404);
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(baru)}`)).status,200);
  assert.deepEqual((await pesanDari(u.tautan)).map(x=>[x.status,x.alasan]),[['batal','DIGANTI_TAUTAN_BARU']]);
  await kirimSemua();
  assert.equal(wa.terkirim.filter(x=>x.teks.includes(u.tautan)).length,0);
  assert.equal(wa.terkirim.filter(x=>x.teks.includes(baru)).length,1);
});

test('member deactivated: link is invalid and the message is not sent', async()=>{
  const owner=await lembaga();
  const u=await undang(owner);
  await owner.ok('PATCH',`/api/tim/${u.id}`,{aktif:false});
  assert.equal((await new Client(app).req('GET',`/api/auth/tautan/${tokenDari(u.tautan)}`)).status,404);
  assert.equal((await new Client(app).req('POST',`/api/auth/tautan/${tokenDari(u.tautan)}`,{sandi:'sandi-baru-123'})).status,404);
  await kirimSemua();
  assert.equal(wa.terkirim.filter(x=>x.teks.includes(u.tautan)).length,0);
  assert.equal((await pesanDari(u.tautan))[0]!.alasan,'TAUTAN_DIBATALKAN');
});

test('link message passes queue recomputation, is exempt from quiet hours, a used link is not sent, token is hidden from the outbox', async()=>{
  const owner=await lembaga();
  const admin=await anggotaBersandi(owner,'admin');
  const a=await undang(owner),b=await undang(owner),dipakai=await undang(owner);
  await new Client(app).ok('POST',`/api/auth/tautan/${tokenDari(dipakai.tautan)}`,{sandi:'sandi-baru-123'});
  clock.set('2026-12-09T14:30:00Z'); // 21:30 WIB: quiet hours for guardians
  await kirimSemua();
  for(const x of [a,b])assert.equal(wa.terkirim.filter(t=>t.teks.includes(x.tautan)).length,1,'both messages are sent despite quiet hours');
  assert.equal(wa.terkirim.filter(t=>t.teks.includes(dipakai.tautan)).length,0,'a link that was already used is not sent');
  const kotak=await admin.c.ok('GET','/api/wa-kiriman');
  const milikTautan=kotak.filter((k:any)=>k.pemicu==='tautan_masuk');
  assert.ok(milikTautan.length>=3);
  for(const k of milikTautan){
    assert.ok(!/[A-Za-z0-9_-]{43}/.test(k.teks),'token is not readable by the manager');
    assert.equal(k.tautanManual,null);
    assert.ok(!JSON.stringify(await admin.c.ok('GET',`/api/wa-kiriman/${k.id}`)).match(/[A-Za-z0-9_-]{43}/));
  }
  assert.equal((await baris(`SELECT count(*)::int AS n FROM kiriman_wa WHERE status='terkirim' AND pemicu='tautan_masuk' AND teks ~ '[A-Za-z0-9_-]{43}'`))[0]!.n,0,'token is also removed from the row after sending');
  awal();
});

test('forgot password: always 200, link only for active accounts, no demo, with a number, WhatsApp connected', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner,'tutor');
  const tanpaNomor=await anggotaBersandi(owner,'tutor',null);
  const nonaktif=await anggotaBersandi(owner,'tutor');
  await owner.ok('PATCH',`/api/tim/${nonaktif.id}`,{aktif:false});
  const tanpaWa=await lembaga({wa:false});
  const bukanWa=await anggotaBersandi(tanpaWa);
  const hitung=async()=>(await baris('SELECT count(*)::int AS n FROM tautan_masuk'))[0]!.n as number;
  const kirim=(email:string)=>new Client(app).req('POST','/api/auth/lupa-sandi',{email});
  let n=await hitung();
  const jawaban=[];
  for(const e of ['tidak-ada@contoh.id',tanpaNomor.email,nonaktif.email,bukanWa.email]){
    const r=await kirim(e);jawaban.push(r);
  }
  assert.equal(await hitung(),n,'no link for an unknown email, no number, deactivated, or WhatsApp not connected');
  const demo=await new Client(app).req('POST','/api/auth/demo');assert.equal(demo.status,200);
  const demoEmail=(await baris(`SELECT p.email FROM pengguna p JOIN keanggotaan k ON k.pengguna_id=p.id JOIN lembaga l ON l.id=k.lembaga_id WHERE l.demo AND p.email LIKE 'demo-%' AND k.peran='tutor' LIMIT 1`))[0]!.email;
  jawaban.push(await kirim(demoEmail));
  assert.equal(await hitung(),n,'a demo account is never sent one');
  const ada=await kirim(t.email);jawaban.push(ada);
  assert.equal(await hitung(),n+1);
  for(const r of jawaban)assert.deepEqual([r.status,r.body],[200,{ok:true}]);
  const tautan=(await baris(`SELECT tujuan,kedaluwarsa_pada FROM tautan_masuk WHERE pengguna_id=(SELECT id FROM pengguna WHERE email=$1)`,[t.email]));
  assert.equal(tautan[0]!.tujuan,'atur_ulang');
  assert.equal(new Date(tautan[0]!.kedaluwarsa_pada).getTime(),clock.now().getTime()+3600_000);
  await kirimSemua();
  const msisdnT=(await baris('SELECT msisdn FROM pengguna WHERE email=$1',[t.email]))[0]!.msisdn;
  const pesan=wa.terkirim.filter(x=>x.teks.includes('/atur-sandi/')&&x.msisdn===msisdnT);
  assert.equal(pesan.length,1);
  // The response carries no link, and a malformed email is rejected as usual.
  assert.ok(!JSON.stringify(ada.body).includes('atur-sandi'));
  assert.equal((await kirim('bukan-email')).status,400);
  // The link from that message works.
  const link=pesan[0]!.teks.match(/https:\/\/\S+/)![0];
  const c=new Client(app);
  await c.ok('POST',`/api/auth/tautan/${tokenDari(link)}`,{sandi:'sandi-pulih-123'});
  assert.equal((await c.ok('GET','/api/saya')).email,t.email);
});

test('limits: forgot password per email and per IP, token guesses per IP, wrong password change', async()=>{
  const perEmail=testApi(db,{jedaLupaSandiMs:0,batasPerIp:1000}).app;
  const k=()=>new Client(perEmail);
  for(let i=0;i<3;i++)assert.equal((await k().req('POST','/api/auth/lupa-sandi',{email:'batas-1@contoh.id'})).status,200);
  assert.equal((await k().req('POST','/api/auth/lupa-sandi',{email:'batas-1@contoh.id'})).status,429);
  assert.equal((await k().req('POST','/api/auth/lupa-sandi',{email:'batas-2@contoh.id'})).status,200,'other emails are not locked out too');

  const perIp=testApi(db,{jedaLupaSandiMs:0,batasPerIp:3}).app;
  for(let i=0;i<3;i++)assert.equal((await new Client(perIp).req('POST','/api/auth/lupa-sandi',{email:`ip-${i}@contoh.id`})).status,200);
  assert.equal((await new Client(perIp).req('POST','/api/auth/lupa-sandi',{email:'ip-9@contoh.id'})).status,429);

  const tebak=testApi(db,{jedaLupaSandiMs:0,batasPerIp:3}).app;
  const palsu='A'.repeat(43);
  for(let i=0;i<3;i++)assert.equal((await new Client(tebak).req('GET',`/api/auth/tautan/${palsu}`)).status,404);
  assert.equal((await new Client(tebak).req('GET',`/api/auth/tautan/${palsu}`)).status,429);
  assert.equal((await new Client(tebak).req('POST',`/api/auth/tautan/${palsu}`,{sandi:'sandi-baru-123'})).status,429);

  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  for(let i=0;i<10;i++)assert.equal((await t.c.req('POST','/api/auth/ganti-sandi',{sandiLama:'salah-salah',sandiBaru:'sandi-baru-123'})).status,400);
  assert.equal((await t.c.req('POST','/api/auth/ganti-sandi',{sandiLama:'sandi-awal-1',sandiBaru:'sandi-baru-123'})).status,429);
});

test('change password: wrong old password is rejected, success revokes other sessions but not the current one', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  const lain=await masukSebagai(t.email,'sandi-awal-1');
  assert.equal((await new Client(app).req('POST','/api/auth/ganti-sandi',{sandiLama:'x',sandiBaru:'sandi-baru-123'})).status,401);
  const salah=await t.c.req('POST','/api/auth/ganti-sandi',{sandiLama:'bukan-sandinya',sandiBaru:'sandi-baru-123'});
  assert.equal(salah.status,400);assert.equal(salah.body.error,'SANDI_LAMA_SALAH');
  assert.equal((await t.c.req('POST','/api/auth/ganti-sandi',{sandiLama:'sandi-awal-1',sandiBaru:'pendek'})).status,400);
  await masukSebagai(t.email,'sandi-awal-1');
  assert.deepEqual(await t.c.ok('POST','/api/auth/ganti-sandi',{sandiLama:'sandi-awal-1',sandiBaru:'sandi-baru-123'}),{ok:true});
  assert.equal((await t.c.req('GET','/api/saya')).status,200,'current session stays');
  assert.equal((await lain.req('GET','/api/saya')).status,401,'other sessions are revoked');
  assert.equal((await new Client(app).req('POST','/api/auth/masuk',{email:t.email,sandi:'sandi-awal-1'})).status,401);
  await masukSebagai(t.email,'sandi-baru-123');
});

test('foreign origin is rejected for the new POST routes', async()=>{
  for(const url of ['/api/auth/lupa-sandi','/api/auth/ganti-sandi',`/api/auth/tautan/${'A'.repeat(43)}`,'/api/tim/'+'0'.repeat(8)+'-0000-4000-8000-000000000000/tautan-masuk']){
    const r=await app.inject({method:'POST',url,headers:{origin:'https://jahat.example','content-type':'application/json'},payload:'{}'});
    assert.equal(r.statusCode,403,url);
  }
});

test('deleting an institute also deletes sign-in links; link templates cannot be edited', async()=>{
  const owner=await lembaga();
  await undang(owner);
  const id=(await owner.ok('GET','/api/saya')).id;
  const pemicu=(await owner.ok('GET','/api/wa-templat')).map((x:any)=>x.pemicu);
  assert.ok(!pemicu.includes('tautan_masuk')&&!pemicu.includes('uji'));
  assert.equal((await owner.req('PUT','/api/wa-templat',{pemicu:'tautan_masuk',teks:'palsu {link}'})).status,400);
  await hapusLembaga(db,id);
  assert.equal((await baris('SELECT 1 FROM tautan_masuk WHERE lembaga_id=$1',[id])).length,0);
});

const POLA_TOKEN=/[A-Za-z0-9_-]{43}/;

test('repeated forgot-password does not cancel a still-fresh link and does not send again', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  const uid=(await baris('SELECT id FROM pengguna WHERE email=$1',[t.email]))[0]!.id;
  const kirim=()=>new Client(app).req('POST','/api/auth/lupa-sandi',{email:t.email});
  assert.equal((await kirim()).status,200);
  const pertama=await baris(`SELECT id FROM tautan_masuk WHERE pengguna_id=$1 AND dibatalkan_pada IS NULL`,[uid]);
  assert.equal((await kirim()).status,200);
  assert.deepEqual(await baris(`SELECT id FROM tautan_masuk WHERE pengguna_id=$1 AND dibatalkan_pada IS NULL`,[uid]),pertama);
  assert.equal((await baris(`SELECT 1 FROM tautan_masuk WHERE pengguna_id=$1`,[uid])).length,1);
  assert.equal((await baris(`SELECT 1 FROM kiriman_wa WHERE pemicu='tautan_masuk' AND objek_id=$1`,[pertama[0]!.id])).length,1);
  clock.set('2026-12-09T03:11:00Z');
  assert.equal((await kirim()).status,200);
  assert.equal((await baris(`SELECT 1 FROM tautan_masuk WHERE pengguna_id=$1`,[uid])).length,2,'after 10 minutes a new one may be created');
  awal();
});

test('no token remains in kiriman_wa in any final state', async()=>{
  const adaToken=(r:{teks:string})=>POLA_TOKEN.test(r.teks);
  const akhir:Array<{teks:string;status:string;alasan:string|null;nama:string}>=[];
  const catat=async(nama:string,u:{tautan:string})=>{const r=(await pesanDari(u.tautan))[0]!;akhir.push({nama,teks:r.teks,status:r.status,alasan:r.alasan});};

  // sent
  await kirimSemua();
  let o=await lembaga();let u=await undang(o);
  assert.ok(adaToken((await pesanDari(u.tautan))[0]!),'while queued the token is in the row');
  await kirimSemua();await catat('terkirim',u);
  // failed and tidak_pasti
  for(const [nama,hasil] of [['gagal','rejected'],['tidak_pasti','unknown']] as const){
    o=await lembaga();u=await undang(o);
    wa.gagalBerikutnya=hasil;
    await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
    wa.gagalBerikutnya=null;
    await catat(nama,u);
  }
  // replaced by a new link, link used, member deactivated
  o=await lembaga();u=await undang(o);await o.ok('POST',`/api/tim/${u.id}/tautan-masuk`);await catat('diganti',u);
  o=await lembaga();u=await undang(o);await new Client(app).ok('POST',`/api/auth/tautan/${tokenDari(u.tautan)}`,{sandi:'sandi-baru-123'});await catat('dipakai',u);
  o=await lembaga();u=await undang(o);await o.ok('PATCH',`/api/tim/${u.id}`,{aktif:false});await catat('nonaktif',u);
  // cancelled by the manager and marked manual
  o=await lembaga();u=await undang(o);
  const kid=(await o.ok('GET','/api/wa-kiriman')).find((k:any)=>k.pemicu==='tautan_masuk').id;
  await o.ok('POST',`/api/wa-kiriman/${kid}/batal`);await catat('dibatalkan_pengelola',u);
  o=await lembaga();u=await undang(o);
  const kid2=(await o.ok('GET','/api/wa-kiriman')).find((k:any)=>k.pemicu==='tautan_masuk').id;
  await o.req('POST',`/api/wa-kiriman/${kid2}/batal`);await o.ok('POST',`/api/wa-kiriman/${kid2}/manual`);await catat('manual',u);
  // number unlinked
  o=await lembaga();u=await undang(o);await o.ok('POST','/api/wa-lepas');await catat('nomor_dilepas',u);
  // expired (send deadline passed before it could be sent)
  o=await lembaga();u=await undang(o);
  clock.set('2026-12-13T03:00:00Z');
  await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);await catat('kedaluwarsa',u);
  awal();
  // process interrupted
  o=await lembaga();u=await undang(o);
  await db.query(`UPDATE kiriman_wa SET status='mengirim',mulai_kirim_pada=$1 WHERE pemicu='tautan_masuk' AND teks LIKE $2`,[new Date(clock.now().getTime()-3600_000),`%${tokenDari(u.tautan)}%`]);
  await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);await catat('proses_terputus',u);

  for(const r of akhir){
    assert.ok(!['antre','mengirim'].includes(r.status),`${r.nama}: status ${r.status}`);
    assert.ok(!POLA_TOKEN.test(r.teks),`${r.nama}: token still present (${r.status}/${r.alasan})`);
  }
  assert.equal((await baris(`SELECT count(*)::int AS n FROM kiriman_wa WHERE pemicu='tautan_masuk' AND status NOT IN ('antre','mengirim') AND teks ~ '[A-Za-z0-9_-]{43}'`))[0]!.n,0);
});

test('one number gets at most 3 link messages per 24 hours across institutes', async()=>{
  const hp=nomor();
  const hasil:string[]=[];
  for(let i=0;i<4;i++){const o=await lembaga();hasil.push((await undang(o,hp)).wa);}
  assert.deepEqual(hasil,['diantrekan','diantrekan','diantrekan','dibatasi']);
  const o=await lembaga();
  clock.set('2026-12-10T03:30:00Z');
  assert.equal((await undang(o,hp)).wa,'diantrekan','the 24-hour window slides');
  awal();
});

test('name and institute in the message are stripped of links and numbers, 40 characters max', async()=>{
  assert.equal(bersihkanNama('Awas www.jahat.com 081234567890 Budi','x'),'Awas Budi');
  assert.equal(bersihkanNama('Promo http://spam.id/x klik','x'),'Promo klik');
  assert.equal(bersihkanNama('0812-3456-7890','Anda'),'Anda');
  assert.equal(bersihkanNama('A'.repeat(100),'x').length,40);
  const owner=await lembaga();
  await owner.ok('PATCH','/api/lembaga',{nama:'Promo spam.id 0812345678901   Cerdas'});
  const u=await (async()=>{const email=`s-${unik()}@contoh.id`;const r=await owner.ok('POST','/api/tim',{nama:'Budi   https://jahat.example 081299998888',email,peran:'tutor',bahasa:'id',nomorWa:nomor()});return r as {tautan:string};})();
  await kirimSemua();
  const teks=wa.terkirim.find(t=>t.teks.includes(u.tautan))!.teks;
  assert.ok(teks.startsWith('Halo Budi, Promo Cerdas mengundang Anda'),teks);
  for(const x of ['jahat','spam','081299998888','0812345678901'])assert.ok(!teks.includes(x),x);
});

test('deactivating a member immediately cancels the link and its queued message', async()=>{
  const owner=await lembaga();
  const u=await undang(owner);
  await owner.ok('PATCH',`/api/tim/${u.id}`,{aktif:false});
  assert.equal((await baris('SELECT 1 FROM tautan_masuk WHERE pengguna_id=$1 AND dibatalkan_pada IS NOT NULL',[u.id])).length,1);
  const k=await baris(`SELECT status,alasan,teks FROM kiriman_wa WHERE pemicu='tautan_masuk' AND tujuan=(SELECT msisdn FROM pengguna WHERE id=$1)`,[u.id]);
  assert.deepEqual(k.map(x=>[x.status,x.alasan]),[['batal','TAUTAN_DIBATALKAN']]);
});

test('link messages go ahead of the old queue (without skipping the device delay)', async()=>{
  const owner=await lembaga();
  await owner.ok('PATCH','/api/lembaga',{kontakMsisdn:nomor()});
  await owner.ok('POST','/api/wa-uji',{});
  clock.set('2026-12-09T03:01:00Z');
  const u=await undang(owner);
  await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
  assert.ok(wa.terkirim.some(t=>t.teks.includes(u.tautan)),'the link is sent before the older test message');
  const sebelum=wa.terkirim.length;
  await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
  assert.equal(wa.terkirim.length,sebelum,'the delay between messages still applies');
  awal();
});

test('change password: new password equal to the old one is rejected; demo account is rejected', async()=>{
  const owner=await lembaga();
  const t=await anggotaBersandi(owner);
  const sama=await t.c.req('POST','/api/auth/ganti-sandi',{sandiLama:'sandi-awal-1',sandiBaru:'sandi-awal-1'});
  assert.equal(sama.status,400);assert.equal(sama.body.error,'SANDI_SAMA');
  const demo=new Client(app);await demo.ok('POST','/api/auth/demo');
  assert.equal((await demo.req('POST','/api/auth/ganti-sandi',{sandiLama:'apa-saja-123',sandiBaru:'sandi-baru-123'})).status,403);
});

test('reset link made on the server: works for an owner, once; nothing for an unknown address or a removed member', async()=>{
  awal();
  const email='pemilik-lupa@contoh.id',c=await daftarLembaga(app,'bimbel',email);
  assert.equal(await tautanDariServer(db,'tidak-ada@contoh.id',clock.now(),URL_PUBLIK),null);
  const h=await tautanDariServer(db,email,clock.now(),URL_PUBLIK);
  assert.ok(h!.tautan.startsWith(`${URL_PUBLIK}/atur-sandi/`));
  const pakai=()=>new Client(app).req('POST',`/api/auth/tautan/${tokenDari(h!.tautan)}`,{sandi:'sandi-baru-123'});
  assert.equal((await pakai()).status,200);
  assert.equal((await pakai()).status,404,'a link works once');
  assert.equal((await c.req('GET','/api/saya')).status,401,'old sessions end');
  assert.equal((await new Client(app).req('POST','/api/auth/masuk',{email,sandi:'sandi-baru-123'})).status,200);
  await db.query('UPDATE keanggotaan SET aktif=false WHERE pengguna_id=(SELECT id FROM pengguna WHERE email=$1)',[email]);
  assert.equal(await tautanDariServer(db,email,clock.now(),URL_PUBLIK),null);
});

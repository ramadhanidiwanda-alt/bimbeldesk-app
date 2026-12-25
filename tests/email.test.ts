import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { FakeEmail } from '../packages/email/src/fake.js';
import { MailketingError } from '../packages/email/src/mailketing.js';
import { kirimAntreanEmail,antreEmail,tataLetak } from '../packages/modules/src/email.js';
import { kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { lupaSandi } from '../packages/modules/src/tautan-masuk.js';
import { jalankanPutaran } from '../apps/worker/src/putaran.js';

const db=await freshDb();
const ALAMAT_BALAS='support@bimbeldesk.com';
const {app,wa,clock}=testApi(db,{jedaLupaSandiMs:0,email:{alamatBalas:ALAMAT_BALAS}});
const tanpaEmail=testApi(db,{jedaLupaSandiMs:0}).app;
const surel=new FakeEmail();
after(()=>db.end());

let urut=0;
const unik=()=>`${Date.now()}-${++urut}`;
const nomor=()=>`0812${String(Math.floor(Math.random()*1e8)).padStart(8,'0')}`;
const awal=()=>clock.set('2026-12-09T03:00:00Z');
const baris=async(sql:string,p:unknown[]=[])=>(await db.query(sql,p)).rows;
const lupa=(email:string,a=app)=>new Client(a).req('POST','/api/auth/lupa-sandi',{email});
const surelUntuk=(email:string)=>surel.terkirim.filter(x=>x.recipient===email);
const tautanDari=(html:string)=>html.match(/https:\/\/les\.test\/atur-sandi\/[A-Za-z0-9_-]{43}/)![0];

async function lembaga(opsi:{wa?:boolean}={}) {
  awal();
  const owner=await daftarLembaga(app,'bimbel');
  // Sign-up also queues a verification mail (tests/verifikasi-email.test.ts); these tests count other mail.
  await db.query(`UPDATE kiriman_email SET status='batal' WHERE pemicu='verifikasi_email' AND status='antre'`);
  if(opsi.wa!==false){await owner.ok('POST','/api/wa-sambung');assert.equal((await owner.ok('GET','/api/wa')).status,'terhubung');}
  return owner;
}
async function anggota(owner:Client,opsi:{nomorWa?:string|null;bahasa?:'id'|'en'}={}) {
  const email=`m-${unik()}@contoh.id`;
  const nomorWa=opsi.nomorWa===undefined?nomor():opsi.nomorWa;
  const r=await owner.ok('POST','/api/tim',{nama:'Kak Rani',email,sandi:'sandi-awal-1',peran:'tutor',tarifSesi:50000,nomorWa:nomorWa??undefined,bahasa:opsi.bahasa});
  await new Client(app).ok('POST','/api/auth/masuk',{email,sandi:'sandi-awal-1'});
  return {id:r.id as string,email};
}

test('forgot password sends the link by email from support@, even without WhatsApp, and the link works', async()=>{
  const owner=await lembaga({wa:false});
  const m=await anggota(owner,{nomorWa:null});
  assert.deepEqual([(await lupa(m.email)).status,(await lupa(m.email)).body],[200,{ok:true}]);
  const antre=await baris(`SELECT pengirim,tujuan,status,subjek FROM kiriman_email WHERE tujuan=$1`,[m.email]);
  assert.equal(antre.length,1,'a second request within 10 minutes queues nothing new');
  assert.deepEqual([antre[0]!.pengirim,antre[0]!.status],['support','antre']);
  assert.equal((await kirimAntreanEmail(db,surel,clock.now())).terkirim,1);
  const kirim=surelUntuk(m.email);
  assert.equal(kirim.length,1);
  assert.equal(kirim[0]!.pengirim,'support');
  assert.ok(kirim[0]!.html.includes(ALAMAT_BALAS));
  assert.ok(!kirim[0]!.html.includes('Murid'),'no other people\'s data');
  // After sending, the stored copy no longer holds the token.
  const tersimpan=(await baris(`SELECT status,html,message_id FROM kiriman_email WHERE tujuan=$1`,[m.email]))[0]!;
  assert.equal(tersimpan.status,'terkirim');assert.match(tersimpan.message_id,/^fake-email-/);
  assert.ok(!/atur-sandi\/[A-Za-z0-9_-]{43}/.test(tersimpan.html));
  assert.ok(tersimpan.html.includes('/atur-sandi/(disembunyikan)'));
  const c=new Client(app);
  await c.ok('POST',`/api/auth/tautan/${tautanDari(kirim[0]!.html).split('/atur-sandi/')[1]}`,{sandi:'sandi-baru-123'});
  assert.equal((await c.ok('GET','/api/saya')).email,m.email);
});

test('with WhatsApp connected the same link goes both ways; with email off nothing changes from before', async()=>{
  const owner=await lembaga();
  const m=await anggota(owner);
  await lupa(m.email);
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1`,[m.email])).length,1);
  await kirimAntreanEmail(db,surel,clock.now());
  assert.equal((await baris(`SELECT 1 FROM kiriman_wa k JOIN pengguna p ON p.msisdn=k.tujuan WHERE k.pemicu='tautan_masuk' AND p.email=$1`,[m.email])).length,1);
  for(let i=0;i<20;i++){
    const r=await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');
    if(r.terkirim+r.batal+r.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
  const lewatEmail=tautanDari(surelUntuk(m.email)[0]!.html);
  assert.ok(wa.terkirim.some(x=>x.teks.includes(lewatEmail)),'WhatsApp carries the same link');
  // Email off and no WhatsApp: no link is created at all (the old behaviour).
  const tanpaWa=await lembaga({wa:false});
  const n=await anggota(tanpaWa,{nomorWa:null});
  const sebelum=(await baris('SELECT count(*)::int AS n FROM tautan_masuk'))[0]!.n;
  assert.equal((await lupa(n.email,tanpaEmail)).status,200);
  assert.equal((await baris('SELECT count(*)::int AS n FROM tautan_masuk'))[0]!.n,sebelum);
});

test('unknown, deactivated and demo accounts get nothing; the answer is always the same', async()=>{
  const owner=await lembaga({wa:false});
  const m=await anggota(owner,{nomorWa:null});
  await owner.ok('PATCH',`/api/tim/${m.id}`,{aktif:false});
  const r1=await lupa('tidak-ada@contoh.id');const r2=await lupa(m.email);
  await new Client(app).req('POST','/api/auth/demo');
  const demo=(await baris(`SELECT p.email FROM pengguna p JOIN keanggotaan k ON k.pengguna_id=p.id JOIN lembaga l ON l.id=k.lembaga_id WHERE l.demo LIMIT 1`))[0]!.email;
  const r3=await lupa(demo);
  for(const r of [r1,r2,r3])assert.deepEqual([r.status,r.body],[200,{ok:true}]);
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=ANY($1::text[])`,[['tidak-ada@contoh.id',m.email,demo]])).length,0);
});

test('a used or replaced link cancels its queued email, and the email is in the recipient\'s language', async()=>{
  const owner=await lembaga({wa:false});
  const m=await anggota(owner,{nomorWa:null,bahasa:'en'});
  await lupa(m.email);
  const r=(await baris(`SELECT html,subjek FROM kiriman_email WHERE tujuan=$1`,[m.email]))[0]!;
  assert.equal(r.subjek,'Set a new password for BimbelDesk');
  await new Client(app).ok('POST',`/api/auth/tautan/${tautanDari(r.html).split('/atur-sandi/')[1]}`,{sandi:'sandi-baru-456'});
  const k=(await baris(`SELECT status,alasan,html FROM kiriman_email WHERE tujuan=$1`,[m.email]))[0]!;
  assert.deepEqual([k.status,k.alasan],['batal','TAUTAN_DIPAKAI']);
  assert.ok(!/atur-sandi\/[A-Za-z0-9_-]{43}/.test(k.html),'a cancelled row holds no token either');
  assert.equal(surelUntuk(m.email).length,0);
});

test('sender outcomes: not_sent retries later, unknown and rejected are never retried, stuck sends become unknown', async()=>{
  awal();
  const now=clock.now();
  const antre=async(kunci:string)=>{await antreEmail(db,{lembagaId:null,penggunaId:null,kunci,pemicu:'uji',objekId:null,pengirim:'finance',tujuan:`${kunci}@contoh.id`,
    subjek:'Uji',html:tataLetak({bahasa:'id',judul:'Uji',paragraf:['Isi <b>aman</b>'],alamatBalas:ALAMAT_BALAS}),now,batasKirim:new Date(now.getTime()+3600_000)});};
  const status=async(kunci:string)=>(await baris(`SELECT status,alasan,percobaan FROM kiriman_email WHERE kunci=$1`,[kunci]))[0]!;
  await antre('belum');surel.gagalBerikutnya='not_sent';
  await kirimAntreanEmail(db,surel,now);
  assert.deepEqual(await status('belum'),{status:'antre',alasan:'FAKE_NOT_SENT',percobaan:1});
  await kirimAntreanEmail(db,surel,new Date(now.getTime()+6*60_000));
  assert.equal((await status('belum')).status,'terkirim');
  assert.ok(surel.terkirim.at(-1)!.html.includes('Isi &lt;b&gt;aman&lt;/b&gt;'),'text is escaped');
  assert.equal(surel.terkirim.at(-1)!.pengirim,'finance');
  await antre('tidak-pasti');surel.gagalBerikutnya='unknown';
  await kirimAntreanEmail(db,surel,now);
  await kirimAntreanEmail(db,surel,new Date(now.getTime()+60*60_000));
  assert.deepEqual(await status('tidak-pasti'),{status:'tidak_pasti',alasan:'FAKE_UNKNOWN',percobaan:1});
  await antre('ditolak');surel.gagalBerikutnya='rejected';
  await kirimAntreanEmail(db,surel,now);
  assert.deepEqual(await status('ditolak'),{status:'gagal',alasan:'FAKE_REJECTED',percobaan:1});
  assert.equal(await antreEmail(db,{lembagaId:null,penggunaId:null,kunci:'ditolak',pemicu:'uji',objekId:null,pengirim:'support',tujuan:'x@contoh.id',subjek:'U',html:'<p>u</p>',now,batasKirim:now}),false,'the same key is never queued twice');
  await antre('macet');
  await db.query(`UPDATE kiriman_email SET status='mengirim',mulai_kirim_pada=$2 WHERE kunci=$1`,['macet',now]);
  await kirimAntreanEmail(db,surel,new Date(now.getTime()+11*60_000));
  assert.deepEqual(await status('macet'),{status:'tidak_pasti',alasan:'PROSES_TERPUTUS',percobaan:0});
  await antre('basi');
  await kirimAntreanEmail(db,surel,new Date(now.getTime()+2*3600_000));
  assert.equal((await status('basi')).alasan,'KEDALUWARSA');
});

test('email off: a member whose last branch has no WhatsApp still gets the link through a branch that has it', async()=>{
  const owner=await lembaga();
  const saya=await owner.ok('GET','/api/saya');
  const hp=nomor().replace(/^0/,'62');
  await db.query('UPDATE pengguna SET msisdn=$2 WHERE email=$1',[saya.email,hp]);
  const {id:cabang}=await owner.ok('POST','/api/cabang',{nama:'Cabang Timur'});
  await owner.ok('POST','/api/saya/lembaga',{lembagaId:cabang});
  assert.equal((await lupa(saya.email,tanpaEmail)).status,200);
  const r=await baris(`SELECT lembaga_id FROM kiriman_wa WHERE pemicu='tautan_masuk' AND tujuan=$1`,[hp]);
  assert.deepEqual(r.map(x=>x.lembaga_id),[saya.id],'queued through the branch with a connected number');
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1 AND pemicu<>'verifikasi_email'`,[saya.email])).length,0);
});

test('email limit: a burst sends one mail, unsent mail does not count, and over the limit no link replaces the valid one', async()=>{
  const owner=await lembaga({wa:false});
  const m=await anggota(owner,{nomorWa:null});
  const t0=Date.parse('2026-12-09T03:00:00Z');
  const pada=(menit:number)=>clock.set(new Date(t0+menit*60_000).toISOString());
  const aktif=()=>baris(`SELECT t.id FROM tautan_masuk t JOIN pengguna p ON p.id=t.pengguna_id WHERE p.email=$1 AND t.dibatalkan_pada IS NULL`,[m.email]);
  const minta=()=>lupaSandi(db,m.email,{now:clock.now(),publicAppUrl:'https://les.test',gatewayTersedia:false,email:{alamatBalas:ALAMAT_BALAS}});
  const keluar=()=>baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1 AND status='terkirim'`,[m.email]);
  // Called directly: the API's own per-email limit (3 per hour) is tested elsewhere.
  // Abuse: many requests within 10 minutes queue a single mail.
  for(const menit of [0,1,2,5,9]){pada(menit);await minta();}
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1`,[m.email])).length,1);
  // Replaced before it went out: cancelled, and it does not count toward the limit.
  pada(11);await minta();
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1 AND status='batal'`,[m.email])).length,1);
  await kirimAntreanEmail(db,surel,clock.now());
  for(let i=1;i<5;i++){pada(11+i*11);await minta();await kirimAntreanEmail(db,surel,clock.now());}
  assert.equal((await keluar()).length,5);
  const sebelum=await aktif();
  assert.equal(sebelum.length,1);
  pada(80);await minta();
  assert.deepEqual(await aktif(),sebelum,'the still-valid link is not replaced by one nobody receives');
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1`,[m.email])).length,6);
  // A day later the limit is free again.
  pada(25*60);await minta();
  assert.equal((await baris(`SELECT 1 FROM kiriman_email WHERE tujuan=$1`,[m.email])).length,7);
});

test('Mailketing account errors hold the queue, 429 waits, an invalid envelope fails at once', async()=>{
  awal();
  const now=clock.now();
  await db.query(`DELETE FROM kiriman_email WHERE status='antre'`);
  const antre=async(kunci:string,tujuan=`${kunci}@contoh.id`)=>{await antreEmail(db,{lembagaId:null,penggunaId:null,kunci,pemicu:'uji',objekId:null,pengirim:'support',tujuan,
    subjek:'Uji',html:'<p>uji</p>',now,batasKirim:new Date(now.getTime()+3600_000)});};
  const status=async(kunci:string)=>(await baris(`SELECT status,alasan,percobaan FROM kiriman_email WHERE kunci=$1`,[kunci]))[0]!;
  const tolak=(kode:string)=>({async kirim():Promise<{messageId:string}>{throw new MailketingError(kode,'rejected');}});
  await antre('akun-1');await antre('akun-2');
  const r=await kirimAntreanEmail(db,tolak('MAILKETING_REJECTED_402'),now);
  assert.deepEqual(r,{terkirim:0,batal:0,gagal:0});
  assert.deepEqual(await status('akun-1'),{status:'antre',alasan:'MAILKETING_REJECTED_402',percobaan:0});
  assert.deepEqual(await status('akun-2'),{status:'antre',alasan:null,percobaan:0},'the round stops: the rest is not tried');
  const setelah=async(kunci:string)=>new Date((await baris(`SELECT kirim_setelah FROM kiriman_email WHERE kunci=$1`,[kunci]))[0]!.kirim_setelah).getTime();
  assert.equal(await setelah('akun-1'),now.getTime()+5*60_000,'the held row waits 5 minutes');
  await antre('akun-3');
  await kirimAntreanEmail(db,tolak('MAILKETING_REJECTED_401'),now);
  assert.deepEqual(await status('akun-2'),{status:'antre',alasan:'MAILKETING_REJECTED_401',percobaan:0});
  assert.deepEqual(await status('akun-3'),{status:'antre',alasan:null,percobaan:0},'401 stops the round too');
  await kirimAntreanEmail(db,tolak('MAILKETING_REJECTED_429'),now);
  assert.deepEqual(await status('akun-3'),{status:'antre',alasan:'MAILKETING_REJECTED_429',percobaan:0});
  assert.equal(await setelah('akun-3'),now.getTime()+5*60_000);
  // Once the account is fine again everything goes out.
  await kirimAntreanEmail(db,surel,new Date(now.getTime()+6*60_000));
  for(const k of ['akun-1','akun-2','akun-3'])assert.equal((await status(k)).status,'terkirim');
  await antre('rusak');
  await kirimAntreanEmail(db,{async kirim(){throw new MailketingError('MAILKETING_ENVELOPE_INVALID','not_sent');}},now);
  assert.deepEqual(await status('rusak'),{status:'gagal',alasan:'MAILKETING_ENVELOPE_INVALID',percobaan:1});
});

test('finished mail older than 30 days is deleted; recent and queued mail stays', async()=>{
  awal();
  const now=clock.now();
  const tambah=async(kunci:string,status:string,umurHari:number)=>{
    const t=new Date(now.getTime()-umurHari*24*3600_000);
    await antreEmail(db,{lembagaId:null,penggunaId:null,kunci,pemicu:'uji',objekId:null,pengirim:'promo',tujuan:`${kunci}@contoh.id`,subjek:'U',html:'<p>u</p>',now:t,batasKirim:new Date(now.getTime()+3600_000)});
    if(status!=='antre')await db.query(`UPDATE kiriman_email SET status=$2,dikirim_pada=$3 WHERE kunci=$1`,[kunci,status,t]);
  };
  await tambah('lama-terkirim','terkirim',31);await tambah('lama-batal','batal',40);await tambah('baru-terkirim','terkirim',29);await tambah('lama-antre','antre',31);
  await jalankanPutaran({db,publicAppUrl:'https://les.test',gatewayUntuk:()=>null,now:()=>now,email:null},{paksa:true});
  const sisa=(await baris(`SELECT kunci FROM kiriman_email WHERE kunci LIKE 'lama-%' OR kunci LIKE 'baru-%' ORDER BY kunci`)).map(r=>r.kunci);
  assert.deepEqual(sisa,['baru-terkirim','lama-antre']);
});

test('worker with email off still cancels overdue mail, which masks its token', async()=>{
  const owner=await lembaga({wa:false});
  const m=await anggota(owner,{nomorWa:null});
  await lupa(m.email);
  assert.match((await baris(`SELECT html FROM kiriman_email WHERE tujuan=$1`,[m.email]))[0]!.html,/atur-sandi\/[A-Za-z0-9_-]{43}/);
  await jalankanPutaran({db,publicAppUrl:'https://les.test',gatewayUntuk:()=>null,now:()=>new Date(clock.now().getTime()+2*3600_000),email:null});
  const k=(await baris(`SELECT status,alasan,html FROM kiriman_email WHERE tujuan=$1`,[m.email]))[0]!;
  assert.deepEqual([k.status,k.alasan],['batal','KEDALUWARSA']);
  assert.ok(!/atur-sandi\/[A-Za-z0-9_-]{43}/.test(k.html));
});

test('the forgot-password page can ask which channel is used, without an account', async()=>{
  assert.deepEqual(await new Client(app).ok('GET','/api/auth/lupa-sandi'),{email:true});
  assert.deepEqual(await new Client(tanpaEmail).ok('GET','/api/auth/lupa-sandi'),{email:false});
});

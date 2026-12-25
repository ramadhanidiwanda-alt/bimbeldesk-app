import { test,after,beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { freshDb,TEST_URL,testApi,daftarLembaga,ctxOf,type Client } from './helpers.js';
import { Brankas } from '../packages/modules/src/rahasia.js';
import { daftarModel,panggilPenyedia,PENYEDIA,PenyediaGagal,KODE_PENYEDIA,type KodePenyedia,type Transport } from '../packages/ai/src/penyedia.js';
import * as kredit from '../packages/modules/src/kredit.js';
import { jalankanPutaran,jalankanPutaranLaporan } from '../apps/worker/src/putaran.js';
import { buatDraf,naratorTemplat,type Narator } from '../packages/modules/src/laporan.js';

/*
 * The institution's own AI key (BYOK, decision 0008). No network: every provider call goes to `kirim`.
 */
const KUNCI='sk-uji-RAHASIA-abcdefgh-7788',KUNCI2='sk-uji-LAINNYA-ijklmnop-9900';
const brankas=new Brankas(randomBytes(32));
let jawab:(url:string,init:RequestInit)=>Response|Promise<Response>=()=>{throw new Error('unexpected call');};
let panggilan:Array<{url:string;init:RequestInit;kunci:string;isi:any}>=[];
const kirim:Transport=async (url,init)=>{
  panggilan.push({url,init,kunci:new Headers(init.headers).get('authorization')?.replace('Bearer ','')??'',isi:init.body?JSON.parse(String(init.body)):null});
  return jawab(url,init);
};
const teks=(t:string)=>Response.json({choices:[{message:{content:t}}]});
const galat=(status:number,error:unknown)=>Response.json({error},{status});
const PEMBAHASAN='{"pembahasan":"Karena 2+2=4."}';

const db=await freshDb();
let kamiDipanggil=0;
const kami=async()=>{kamiDipanggil++;return PEMBAHASAN;};
const {app,clock,wa}=testApi(db,{brankas,aiTransport:kirim,penulisSoal:kami,berbayar:true});
// Our own AI not configured at all.
const tanpaKami=testApi(db,{brankas,aiTransport:kirim});
// The vault off.
const tanpaBrankas=testApi(db,{aiTransport:kirim,penulisSoal:kami,berbayar:true});
await Promise.all([app.ready(),tanpaKami.app.ready(),tanpaBrankas.app.ready()]);
after(()=>db.end());

/** Everything this process printed: the key may never be in it. */
let cetakan='';
for(const s of [process.stdout,process.stderr]){
  const asli=s.write.bind(s);
  s.write=((c:any,...r:any[])=>{cetakan+=String(c);return (asli as any)(c,...r);}) as typeof s.write;
}

beforeEach(()=>{panggilan=[];kamiDipanggil=0;clock.set('2026-12-09T03:00:00Z');tanpaKami.clock.set('2026-12-09T03:00:00Z');jawab=()=>teks(PEMBAHASAN);});

const soal={teks:'2+2?',opsi:['3','4'],kunci:1};
const simpan=(c:Client,o:Record<string,unknown>={})=>c.ok('PUT','/api/ai-kunci',{penyedia:'openai',model:'gpt-6-luna',kunci:KUNCI,...o});
const pakai=(c:Client)=>c.req('POST','/api/ai-soal/pembahasan',soal);
const pemakaian=async(c:Client)=>(await db.query(`SELECT jenis,berhasil,gagal,gratis,kunci_sendiri AS sendiri FROM pemakaian_ai WHERE lembaga_id=$1 ORDER BY id`,[(await ctxOf(db,c,clock.now)).lembagaId])).rows;
const mutasi=async(c:Client)=>(await db.query('SELECT 1 FROM mutasi_kredit WHERE lembaga_id=$1',[(await ctxOf(db,c,clock.now)).lembagaId])).rowCount;
/** The same browser session on another server instance. */
const di=(c:Client,lain:typeof tanpaKami)=>{const d=Object.assign(Object.create(Object.getPrototypeOf(c)),c,{app:lain.app}) as Client;return d;};

test('storing: only the last four characters come back; replace, change the model, remove', async()=>{
  const c=await daftarLembaga(app);
  const kosong=await c.ok('GET','/api/ai-kunci');
  assert.equal(kosong.aktif,true);
  assert.equal(kosong.tersimpan,null);
  assert.deepEqual(kosong.penyedia.map((p:any)=>p.kode).sort(),['anthropic','openai','openrouter','satupod']);
  const r=await simpan(c);
  assert.deepEqual({...r.tersimpan,diubahPada:null},{penyedia:'openai',model:'gpt-6-luna',petunjuk:'7788',diubahPada:null,galat:null});
  // The model alone: the stored key stays.
  const m=await c.ok('PUT','/api/ai-kunci',{penyedia:'openai',model:'gpt-6.2-sol'});
  assert.deepEqual([m.tersimpan.model,m.tersimpan.petunjuk],['gpt-6.2-sol','7788']);
  await pakai(c);
  assert.deepEqual([panggilan[0]!.kunci,panggilan[0]!.isi.model],[KUNCI,'gpt-6.2-sol']);
  // Another provider never receives the stored key.
  const lain=await c.req('PUT','/api/ai-kunci',{penyedia:'openrouter',model:'openai/gpt-6-luna'});
  assert.deepEqual([lain.status,lain.body.error],[400,'AI_KUNCI_WAJIB']);
  assert.equal((await c.req('POST','/api/ai-kunci/uji',{penyedia:'openrouter',model:'x'})).body.error,'AI_KUNCI_WAJIB');
  assert.equal((await c.req('POST','/api/ai-kunci/model',{penyedia:'openrouter'})).body.error,'AI_KUNCI_WAJIB');
  assert.equal(panggilan.length,1);
  assert.equal((await simpan(c,{kunci:KUNCI2})).tersimpan.petunjuk,'9900');
  await c.ok('DELETE','/api/ai-kunci');
  assert.equal((await c.ok('GET','/api/ai-kunci')).tersimpan,null);
  await pakai(c);
  assert.equal(kamiDipanggil,1,'without a key our AI is used again');
});

test('input: no free URL or provider, no key with spaces, no key in the model field', async()=>{
  const c=await daftarLembaga(app);
  for(const o of [{penyedia:'http://169.254.169.254/'},{penyedia:'custom'},{base:'http://10.0.0.1'},{kunci:'sk has spaces in it 123'},{kunci:'pendek'},{kunci:`${KUNCI}\r\nX-Evil: 1`},{model:''},{model:'a b'},{model:KUNCI},{model:`x/${KUNCI}`}]){
    const r=await c.req('PUT','/api/ai-kunci',{penyedia:'openai',model:'gpt-6-luna',kunci:KUNCI,...o});
    assert.equal(r.status,400,JSON.stringify(o));
    assert.ok(!JSON.stringify(r.body).includes(KUNCI));
  }
  // Off until its terms are settled: not offered, not accepted, and a key stored for it is not used.
  assert.equal((await c.req('PUT','/api/ai-kunci',{penyedia:'gemini',model:'gemini-3.8-flash',kunci:KUNCI})).status,400);
  await simpan(c);
  await db.query(`UPDATE rahasia_lembaga SET pengaturan='{"penyedia":"gemini","model":"x"}' WHERE lembaga_id=$1`,[(await ctxOf(db,c,clock.now)).lembagaId]);
  assert.equal((await pakai(c)).body.error,'AI_KUNCI_TIDAK_DIDUKUNG');
  assert.equal(panggilan.length+kamiDipanggil,0);
  for(const kode of KODE_PENYEDIA)assert.match(PENYEDIA[kode].base,/^https:\/\/[a-z.]+\//);
});

test('owner only, never in a demo, hidden while the vault is off', async()=>{
  const c=await daftarLembaga(app);
  const {lembagaId}=await ctxOf(db,c,clock.now);
  await simpan(c);
  for(const peran of ['admin','tutor']){
    await db.query('UPDATE keanggotaan SET peran=$2 WHERE lembaga_id=$1',[lembagaId,peran]);
    for(const [m,u,b] of [['GET','/api/ai-kunci'],['PUT','/api/ai-kunci',{penyedia:'openai',model:'x',kunci:KUNCI}],['DELETE','/api/ai-kunci'],['POST','/api/ai-kunci/uji',{}],['POST','/api/ai-kunci/model',{penyedia:'openai'}]] as const)
      assert.equal((await c.req(m,u,b)).status,403,`${peran} ${m} ${u}`);
    assert.equal((await c.req('GET','/api/ai-status')).status,peran==='admin'?200:403);
    // They do use it, and see that it is in use.
    assert.equal((await c.ok('GET','/api/ai-soal')).kunciSendiri,'OpenAI');
  }
  await db.query(`UPDATE keanggotaan SET peran='owner' WHERE lembaga_id=$1`,[lembagaId]);
  // Vault off with a key stored: still shown, and removable. Without one the section is hidden.
  const mati=await di(c,tanpaBrankas).ok('GET','/api/ai-kunci');
  assert.deepEqual([mati.aktif,mati.bisaDipakai,mati.tersimpan.petunjuk],[true,false,'7788']);
  await di(c,tanpaBrankas).ok('DELETE','/api/ai-kunci');
  assert.deepEqual(await di(c,tanpaBrankas).ok('GET','/api/ai-kunci'),{aktif:false});
  await simpan(c);
  assert.equal((await di(c,tanpaBrankas).req('PUT','/api/ai-kunci',{penyedia:'openai',model:'x',kunci:KUNCI})).body.error,'BRANKAS_MATI');
  await db.query('UPDATE lembaga SET demo=true WHERE id=$1',[lembagaId]);
  assert.deepEqual(await c.ok('GET','/api/ai-kunci'),{aktif:false});
  assert.equal((await c.req('PUT','/api/ai-kunci',{penyedia:'openai',model:'x',kunci:KUNCI})).body.error,'TIDAK_DI_DEMO');
});

test('institutions are separate: each uses its own key, and one without a key uses ours', async()=>{
  const a=await daftarLembaga(app),b=await daftarLembaga(app),tanpa=await daftarLembaga(app);
  await simpan(a);
  await simpan(b,{kunci:KUNCI2,penyedia:'openrouter',model:'openai/gpt-6-luna'});
  await pakai(a);await pakai(b);await pakai(tanpa);
  assert.deepEqual(panggilan.map(p=>[new URL(p.url).host,p.kunci]),[['api.openai.com',KUNCI],['openrouter.ai',KUNCI2]]);
  assert.equal(kamiDipanggil,1);
  assert.equal((await tanpa.ok('GET','/api/ai-kunci')).tersimpan,null);
  await a.ok('DELETE','/api/ai-kunci');
  assert.equal((await b.ok('GET','/api/ai-kunci')).tersimpan.petunjuk,'9900');
});

test('an own key takes no credit, no free use and no place in the plan\'s daily cap, but is recorded', async()=>{
  const c=await daftarLembaga(app);
  const ctx=await ctxOf(db,c,clock.now);
  await simpan(c);
  for(let i=0;i<3;i++)assert.equal((await pakai(c)).status,200);
  assert.equal(kamiDipanggil,0);
  assert.deepEqual(await pemakaian(c),Array(3).fill({jenis:'pembahasan',berhasil:true,gagal:false,gratis:false,sendiri:true}));
  assert.equal(await mutasi(c),0);
  assert.equal(await kredit.gratisTerpakai(db,ctx.lembagaId,ctx.zona,clock.now()),0);
  assert.equal(await kredit.soalHariIni(db,ctx.lembagaId,ctx.zona,clock.now()),0);
  assert.equal((await c.ok('GET','/api/ai-kunci')).bulanIni,3);
  const s=await c.ok('GET','/api/ai-soal');
  assert.deepEqual([s.tersedia,s.kunciSendiri,s.gratis,s.saldo,s.bisa.buat],[true,'OpenAI',undefined,undefined,true]);
  // The free allowance used up and no credit: the own key still works.
  await db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil,gratis,pada) SELECT $1,'pembahasan',true,true,$2 FROM generate_series(1,200)`,[ctx.lembagaId,clock.now()]);
  assert.equal((await pakai(c)).status,200);
  // The abuse ceiling does apply, and stops the call itself.
  await db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil,gratis,kunci_sendiri,pada) SELECT $1,'buat',true,false,true,$2 FROM generate_series(1,$3)`,[ctx.lembagaId,clock.now(),kredit.BATAS_SENDIRI.soal-4]);
  panggilan=[];
  const r=await pakai(c);
  assert.deepEqual([r.status,r.body.error,panggilan.length],[429,'KUOTA_AI_HABIS',0]);
});

test('works when our own AI is not configured', async()=>{
  const c=await daftarLembaga(tanpaKami.app);
  assert.equal((await pakai(c)).body.error,'AI_TIDAK_TERSEDIA');
  assert.equal((await c.ok('GET','/api/ai-status')).sumber,null);
  await simpan(c);
  assert.equal((await c.ok('GET','/api/ai-soal')).tersedia,true);
  assert.equal((await pakai(c)).body.pembahasan,'Karena 2+2=4.');
  assert.deepEqual(await c.ok('GET','/api/ai-status'),{sumber:'sendiri',penyedia:'OpenAI',galat:null,sifat:null});
});

const bocor=`Incorrect API key provided: ${KUNCI}. Prompt was: 2+2?`;
const KASUS:Array<[string,()=>Response|Promise<Response>,number,string]>=[
  ['401',()=>galat(401,{message:bocor,code:'invalid_api_key'}),422,'AI_KUNCI_DITOLAK'],
  ['403',()=>galat(403,{message:bocor}),422,'AI_KUNCI_DITOLAK'],
  ['Gemini 400 in a list',()=>Response.json([{error:{code:400,status:'INVALID_ARGUMENT',message:bocor,details:[{reason:'API_KEY_INVALID'}]}}],{status:400}),422,'AI_KUNCI_DITOLAK'],
  ['402',()=>galat(402,{message:bocor}),422,'AI_KUNCI_KUOTA'],
  ['OpenAI 429 quota',()=>galat(429,{message:bocor,type:'insufficient_quota',code:'credit_balance_exhausted'}),422,'AI_KUNCI_KUOTA'],
  ['Anthropic 429 spend limit',()=>galat(429,{message:bocor,type:'rate_limit_error',details:{error_code:'enforced_spend_limit_reached'}}),422,'AI_KUNCI_KUOTA'],
  ['Satupod key cap',()=>galat(403,{message:bocor,code:'KEY_SPEND_CAP_EXCEEDED'}),422,'AI_KUNCI_KUOTA'],
  ['429',()=>galat(429,{message:bocor,code:'rate_limit_exceeded'}),503,'AI_KUNCI_LAJU'],
  ['404',()=>galat(404,{message:bocor,code:'model_not_found'}),422,'AI_KUNCI_MODEL'],
  ['Satupod model',()=>galat(403,{message:bocor,code:'MODEL_NOT_ALLOWED'}),422,'AI_KUNCI_MODEL'],
  ['400',()=>galat(400,{message:bocor}),422,'AI_KUNCI_PERMINTAAN'],
  ['503',()=>new Response(bocor,{status:503}),503,'AI_KUNCI_PENYEDIA'],
  ['network',()=>{throw new Error(bocor);},503,'AI_KUNCI_PENYEDIA'],
  ['redirect',()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/'}}),503,'AI_KUNCI_PENYEDIA'],
  ['error inside a 200',()=>galat(200,{code:402,message:bocor}),422,'AI_KUNCI_KUOTA'],
  ['not JSON',()=>new Response(`<html>${bocor}`),503,'AI_KUNCI_PENYEDIA'],
  ['too large',()=>new Response('x'.repeat(3*1024*1024)),503,'AI_KUNCI_PENYEDIA'],
];
test('each failure of the own key gets its own plain reason; no fallback to our AI, no credit, no provider text', async()=>{
  const c=await daftarLembaga(app);
  await kredit.catatOperator(db,'tambah_manual',{lembagaId:(await ctxOf(db,c,clock.now)).lembagaId,jumlah:50,catatan:'transfer test',oleh:'Ops'},clock.now());
  await simpan(c);
  for(const [nama,f,status,kode] of KASUS){
    await simpan(c); // saving again clears the failure of the case before
    jawab=f;
    const r=await pakai(c);
    assert.deepEqual([r.status,r.body],[status,{error:kode}],nama);
    // The reason stays visible for the managers until the key works again.
    assert.equal((await c.ok('GET','/api/ai-status')).galat,kode,nama);
    assert.equal((await c.ok('GET','/api/ai-kunci')).tersimpan.galat,kode,nama);
  }
  assert.equal(kamiDipanggil,0);
  assert.equal(await mutasi(c),1,'only the top-up');
  assert.ok((await pemakaian(c)).every(p=>p.sendiri&&p.gagal&&!p.berhasil));
  // A model that answers nonsense is not a problem of the key.
  await simpan(c);
  jawab=()=>teks('no json here');
  const ngawur=await c.req('POST','/api/ai-soal/buat',{mapel:'M',topik:'t',jumlah:1,kesulitan:'mudah'});
  assert.deepEqual([ngawur.body.error,(await c.ok('GET','/api/ai-status')).galat],['AI_GAGAL',null]);
});

test('a key that cannot be opened is an error, not a reason to use our AI', async()=>{
  const c=await daftarLembaga(app);
  await simpan(c);
  assert.equal((await pakai(di(c,tanpaBrankas))).body.error,'BRANKAS_MATI');
  await db.query(`UPDATE rahasia_lembaga SET sandi=set_byte(sandi,length(sandi)-1,get_byte(sandi,length(sandi)-1)#1) WHERE lembaga_id=$1`,[(await ctxOf(db,c,clock.now)).lembagaId]);
  const r=await pakai(c);
  assert.deepEqual([r.status,r.body.error],[503,'RAHASIA_TIDAK_TERBACA']);
  assert.equal((await c.ok('GET','/api/ai-status')).galat,'RAHASIA_TIDAK_TERBACA');
  assert.equal(kamiDipanggil+panggilan.length,0);
});

test('test connection: unsaved values are not stored; the stored key clears or sets its notice; limited', async()=>{
  const c=await daftarLembaga(app);
  assert.equal((await c.req('POST','/api/ai-kunci/uji')).body.error,'AI_KUNCI_WAJIB');
  const baru={penyedia:'anthropic',model:'claude-haiku-5-5',kunci:KUNCI};
  jawab=()=>Response.json({stop_reason:'end_turn',content:[{type:'text',text:'OK'}]});
  assert.deepEqual(await c.ok('POST','/api/ai-kunci/uji',baru),{ok:true});
  jawab=()=>galat(400,{type:'invalid_request_error',message:'This API key is not scoped to a workspace'});
  const tolak=await c.req('POST','/api/ai-kunci/uji',baru);
  assert.deepEqual([tolak.status,tolak.body],[422,{error:'AI_KUNCI_PERMINTAAN'}]);
  assert.equal((await c.ok('GET','/api/ai-kunci')).tersimpan,null);
  await simpan(c);
  jawab=()=>galat(401,{message:bocor});
  assert.equal((await c.req('POST','/api/ai-kunci/uji',{})).body.error,'AI_KUNCI_DITOLAK');
  assert.equal((await c.ok('GET','/api/ai-kunci')).tersimpan.galat,'AI_KUNCI_DITOLAK');
  jawab=()=>teks('OK');
  assert.deepEqual(await c.ok('POST','/api/ai-kunci/uji',{}),{ok:true});
  assert.equal((await c.ok('GET','/api/ai-kunci')).tersimpan.galat,null);
  assert.deepEqual(await pemakaian(c),[],'a test is not a use');
  let terakhir=0;
  for(let i=0;i<10;i++)terakhir=(await c.req('POST','/api/ai-kunci/uji',{})).status;
  assert.equal(terakhir,429);
});

test('the model list: names only, cleaned; the provider host is fixed', async()=>{
  const c=await daftarLembaga(app);
  jawab=()=>Response.json({data:[{id:'models/gemini-3.8-flash'},{id:'text-embedding-9'},{id:'b-model'},{id:'b-model'},{id:'<script>'},{id:'no-chat',capabilities:{chat:false}}]});
  assert.deepEqual(await c.ok('POST','/api/ai-kunci/model',{penyedia:'openrouter',kunci:KUNCI}),{model:['b-model','gemini-3.8-flash']});
  assert.equal(panggilan[0]!.url,'https://openrouter.ai/api/v1/models');
});

test('each provider gets the request its documentation asks for', async()=>{
  const p={system:'S',user:'U',maxTokens:700,json:true};
  const isi=async(kode:KodePenyedia)=>{panggilan=[];jawab=kode==='anthropic'?()=>Response.json({stop_reason:'end_turn',content:[{type:'thinking',thinking:''},{type:'text',text:'hai'}]}):()=>teks('hai');
    assert.equal(await panggilPenyedia(kode,KUNCI,'m',kirim)(p),'hai');return panggilan[0]!;};
  const o=await isi('openai');
  assert.equal(o.url,'https://api.openai.com/v1/chat/completions');
  assert.equal(o.init.redirect,'error');
  assert.ok(o.init.signal);
  assert.deepEqual([o.isi.max_completion_tokens>700,o.isi.max_tokens,o.isi.store,o.isi.response_format],[true,undefined,false,{type:'json_object'}]);
  const a=await isi('anthropic');
  assert.equal(a.url,'https://api.anthropic.com/v1/messages');
  assert.deepEqual([a.isi.system,a.isi.messages,new Headers(a.init.headers).get('anthropic-version')],['S',[{role:'user',content:'U'}],'2026-10-21']);
  assert.equal((await isi('gemini')).url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal((await isi('openrouter')).url,'https://openrouter.ai/api/v1/chat/completions');
  const s=await isi('satupod');
  assert.equal(s.url,'https://api.satupod.com/v1/chat/completions');
  for(const x of [o,a,s])assert.equal(x.isi.temperature,undefined);
  jawab=()=>Response.json({stop_reason:'refusal',content:[]});
  assert.equal(await panggilPenyedia('anthropic',KUNCI,'m',kirim)(p),null);
  jawab=()=>{throw new Error(bocor);};
  await assert.rejects(daftarModel('openai',KUNCI,kirim),(e:unknown)=>e instanceof PenyediaGagal&&!e.message.includes('sk-')&&e.cause===undefined);
});

// ---------- Monthly reports: the worker ----------
async function denganSesi(murid=['Raka Pratama','Sinta Dewi']) {
  const c=await daftarLembaga(app);
  for(const nama of murid){
    const m=await c.ok('POST','/api/murid',{nama,jenjang:'SD 5',wali:{nama:`Wali ${nama}`,msisdn:`0816${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
    const s=(await c.ok('POST','/api/sesi',{judul:'Matematika',tanggal:'2026-12-02',jamMulai:'15:00',muridIds:[m.id]})).id;
    await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
    await c.ok('PUT',`/api/sesi/${s}/catatan`,{muridId:m.id,materi:'Pecahan',catatan:'Hubungi 081234567890 atau ibu@contoh.id'});
  }
  return {c,id:(await ctxOf(db,c,clock.now)).lembagaId};
}
const putaran=(narator?:Narator)=>jalankanPutaranLaporan({db,publicAppUrl:'https://les.test',gatewayUntuk:()=>wa,now:()=>new Date('2027-01-01T02:00:00Z'),narator,berbayar:true,aksesAi:{brankas,transport:kirim}},{paksa:true});
const sumber=async(id:string)=>(await db.query('SELECT sumber_evaluasi AS s FROM laporan_bulanan WHERE lembaga_id=$1 ORDER BY s',[id])).rows.map(r=>r.s);

test('worker reports use the own key without credit, first name only; without a key, ours as before', async()=>{
  const {c,id}=await denganSesi(),lain=await denganSesi();
  await kredit.catatOperator(db,'tambah_manual',{lembagaId:lain.id,jumlah:10,catatan:'transfer test',oleh:'Ops'},clock.now());
  await simpan(c);
  jawab=()=>teks('Bulan ini berjalan baik dan rajin berlatih.');
  let n=0;
  await putaran(async()=>{n++;return {teks:'Dari AI kami.',sumber:'ai'};});
  assert.deepEqual(await sumber(id),['ai','ai']);
  assert.equal(await mutasi(c),0);
  assert.equal(n,2,'our AI wrote only the other institution\'s two paragraphs');
  assert.deepEqual(await pemakaian(c),Array(2).fill({jenis:'laporan',berhasil:true,gagal:false,gratis:false,sendiri:true}));
  assert.equal(panggilan.length,2);
  const dikirim=JSON.stringify(panggilan.map(p=>p.isi));
  assert.match(dikirim,/Raka/);
  assert.doesNotMatch(dikirim,/Pratama|Dewi|081234567890|contoh\.id|Wali /);
});

test('worker reports: a broken own key gives the template and a notice; repaired, new drafts are written by AI', async()=>{
  const {c,id}=await denganSesi();
  await kredit.catatOperator(db,'tambah_manual',{lembagaId:id,jumlah:10,catatan:'transfer test',oleh:'Ops'},clock.now());
  await simpan(c);
  jawab=()=>galat(429,{message:bocor,type:'insufficient_quota'});
  let n=0;
  await putaran(async()=>{n++;return {teks:'Dari AI kami.',sumber:'ai'};});
  assert.deepEqual(await sumber(id),['templat','templat']);
  assert.deepEqual([n,await mutasi(c)],[0,1],'no silent fallback to our AI or to credit');
  assert.equal((await c.ok('GET','/api/ai-status')).galat,'AI_KUNCI_KUOTA');
  jawab=()=>teks('Bulan ini berjalan baik dan rajin berlatih.');
  clock.set('2027-01-02T03:00:00Z');
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  assert.deepEqual(await sumber(id),['ai','ai']);
  assert.equal((await c.ok('GET','/api/ai-status')).galat,null);
});

test('a passing failure is never "not working", and does not hide a lasting one', async()=>{
  const c=await daftarLembaga(app);
  await simpan(c);
  const status=async()=>{const s=await c.ok('GET','/api/ai-status');return [s.galat,s.sifat];};
  const coba=async(f:()=>Response)=>{jawab=f;await pakai(c);return status();};
  assert.deepEqual(await coba(()=>galat(429,{})),['AI_KUNCI_LAJU','sementara']);
  assert.deepEqual(await coba(()=>galat(503,{})),['AI_KUNCI_PENYEDIA','sementara']);
  // A refused request (an Anthropic key for the whole organization...) does not pass by itself, and is not hidden by a busy provider.
  assert.deepEqual(await coba(()=>galat(400,{type:'invalid_request_error'})),['AI_KUNCI_PERMINTAAN','periksa']);
  assert.deepEqual(await coba(()=>galat(503,{})),['AI_KUNCI_PERMINTAAN','periksa']);
  assert.deepEqual(await coba(()=>galat(401,{})),['AI_KUNCI_DITOLAK','menetap']);
  assert.deepEqual(await coba(()=>galat(503,{})),['AI_KUNCI_DITOLAK','menetap']);
  assert.deepEqual(await coba(()=>galat(402,{})),['AI_KUNCI_KUOTA','menetap']);
  assert.deepEqual(await coba(()=>teks(PEMBAHASAN)),[null,null]);
});

const BAGUS='Bulan ini berjalan baik dan rajin berlatih.';
const deps=(tgl:string,anggaranLaporanMs?:number)=>({db,publicAppUrl:'https://les.test',gatewayUntuk:()=>wa,now:()=>new Date(tgl),berbayar:true,aksesAi:{brankas,transport:kirim},anggaranLaporanMs});
const tertunda=async(id:string)=>(await db.query('SELECT periode,gagal_beruntun AS gagal FROM laporan_tertunda WHERE lembaga_id=$1',[id])).rows;

test('a hanging model holds up neither the messages nor, beyond its turn, other institutions; the rest is finished after day 3', async()=>{
  const a=await denganSesi(),b=await denganSesi();
  await simpan(a.c);await simpan(b.c);
  // The first call hangs until released; the message round must finish meanwhile.
  let lepas=()=>{};const tahan=new Promise<void>(r=>{lepas=r;});
  let dipanggil=()=>{};const mulai=new Promise<void>(r=>{dipanggil=r;});
  jawab=async()=>{dipanggil();await tahan;return teks(BAGUS);};
  const laporan=jalankanPutaranLaporan(deps('2027-01-03T02:00:00Z',0),{paksa:true});
  await mulai;
  const kirimPesan=await jalankanPutaran(deps('2027-01-03T02:00:00Z'),{paksa:true});
  assert.ok('kirim' in kirimPesan&&!('laporan' in kirimPesan));
  lepas();
  assert.equal((await laporan)!.lanjut,true);
  // No time left after one student each: both had their turn, both have one student waiting.
  assert.deepEqual([(await sumber(a.id)).length,(await sumber(b.id)).length],[1,1]);
  assert.equal((await tertunda(a.id)).length,1);
  // Day 4 and later: still finished, then nothing is left behind.
  jawab=()=>teks(BAGUS);
  await jalankanPutaranLaporan(deps('2027-01-04T02:00:00Z',0),{paksa:true});
  assert.deepEqual([await sumber(a.id),await sumber(b.id)],[['ai','ai'],['ai','ai']]);
  assert.deepEqual([await tertunda(a.id),await tertunda(b.id)],[[],[]]);
  assert.equal(panggilan.length,4,'nobody was written twice');
});

test('drafts for a month that never started do not begin after day 3', async()=>{
  const {id}=await denganSesi();
  await jalankanPutaranLaporan(deps('2027-01-04T02:00:00Z'),{paksa:true});
  assert.deepEqual(await sumber(id),[]);
});

const LIMA=['Ani','Budi','Citra','Dodi','Eka'];
/** Answers in this order, then keeps giving the last one. */
const berurutan=(...f:Array<()=>Response>)=>{let i=0;jawab=()=>f[Math.min(i++,f.length-1)]!();};
const mati=()=>galat(503,{}),bagus=()=>teks(BAGUS);
/** One student per round, until nothing is left. */
async function sampaiHabis(id:string) {
  for(let hari=3;hari<13;hari++){
    await jalankanPutaranLaporan(deps(`2027-01-${String(hari).padStart(2,'0')}T02:00:00Z`,0),{paksa:true});
    if(!(await tertunda(id)).length)return;
  }
  assert.fail('never finished');
}

test('one failure costs one paragraph; only three in a row, counted across rounds, end in the standard text', async()=>{
  const {c,id}=await denganSesi(LIMA);
  await simpan(c);
  berurutan(mati,bagus,mati,mati,bagus);
  await sampaiHabis(id);
  assert.deepEqual([panggilan.length,await sumber(id)],[5,['ai','ai','templat','templat','templat']]);

  const lain=await denganSesi(LIMA);
  await simpan(lain.c);
  panggilan=[];
  berurutan(bagus,mati);
  await jalankanPutaranLaporan(deps('2027-01-03T02:00:00Z',0),{paksa:true});
  await jalankanPutaranLaporan(deps('2027-01-03T03:00:00Z',0),{paksa:true});
  assert.deepEqual(await tertunda(lain.id),[{periode:'2026-12',gagal:1}]);
  await sampaiHabis(lain.id);
  assert.deepEqual([panggilan.length,await sumber(lain.id)],[4,['ai','templat','templat','templat','templat']],'after three in a row the model is not asked again');
  assert.equal((await lain.c.ok('GET','/api/ai-status')).galat,'AI_KUNCI_PENYEDIA');
});

test('a redo while the AI is away keeps the AI paragraphs with their facts, says so, and the next redo writes them', async()=>{
  const {c,id}=await denganSesi(LIMA);
  await simpan(c);
  const ctx=await ctxOf(db,c,clock.now);
  jawab=bagus;
  assert.equal((await c.ok('POST','/api/laporan-draf',{periode:'2026-12'})).diproses,5);
  const isi=async()=>(await db.query('SELECT murid_id,evaluasi,sumber_evaluasi,data FROM laporan_bulanan WHERE lembaga_id=$1 ORDER BY 1',[id])).rows;
  const semula=await isi();
  await db.query(`UPDATE catatan_sesi SET materi='Perkalian' WHERE lembaga_id=$1`,[id]);
  jawab=mati;panggilan=[];
  // In slices of one student, as a slow model would have it.
  let lanjut:{sejak?:string;gagalBeruntun?:number}={},ditahan=0,putaran=0;
  for(;;){
    clock.set(new Date(clock.now().getTime()+60_000).toISOString());
    const h=await buatDraf({...ctx,now:clock.now},{periode:'2026-12',...lanjut},naratorTemplat,true,{brankas,transport:kirim},0);
    ditahan+=h.ditahan;assert.equal(h.diproses,0);
    if(!h.sisa)break;
    assert.ok(++putaran<10,'ends');
    lanjut={sejak:h.sejak,gagalBeruntun:h.gagalBeruntun};
  }
  assert.deepEqual([ditahan,panggilan.length,await isi()],[5,3,semula]);
  jawab=()=>teks('Perkalian makin lancar.');
  clock.set(new Date(clock.now().getTime()+60_000).toISOString());
  assert.equal((await c.ok('POST','/api/laporan-draf',{periode:'2026-12'})).diproses,5);
  assert.ok((await isi()).every(x=>x.evaluasi==='Perkalian makin lancar.'&&JSON.stringify(x.data).includes('Perkalian')));
});

// ---------- Long rounds ----------
/** A paid institution (our AI, on credit) and a report round whose clock the narrator can move. */
async function putaranPanjang(selama:(ke:number,maju:(menit:number)=>void,bersih:()=>Promise<unknown>)=>Promise<void>) {
  const {c,id}=await denganSesi();
  await kredit.catatOperator(db,'tambah_manual',{lembagaId:id,jumlah:10,catatan:'transfer test',oleh:'Ops'},clock.now());
  let t=new Date('2027-01-02T02:00:00Z').getTime(),ke=0;
  const d={...deps(''),now:()=>new Date(t)};
  await db.query(`DELETE FROM laporan_tertunda`);
  await jalankanPutaranLaporan({...d,narator:async data=>{
    if(!['Raka Pratama','Sinta Dewi'].includes(data.murid.nama))return naratorTemplat(data);
    await selama(ke++,m=>{t+=m*60_000;},()=>jalankanPutaran(d,{paksa:true}));
    return {teks:BAGUS,sumber:'ai'};
  }},{paksa:true});
  const mutasi=(await db.query('SELECT jenis,jumlah FROM mutasi_kredit WHERE lembaga_id=$1 ORDER BY id',[id])).rows.map(x=>`${x.jenis} ${x.jumlah}`);
  return {id,mutasi,sumber:await sumber(id),pakai:await pemakaian(c)};
}

test('clean-up running during a long report round leaves the uses in flight alone', async()=>{
  // Other institutions' turns take 20 minutes before each of these paragraphs; its own call takes one.
  const h=await putaranPanjang(async(ke,maju,bersih)=>{
    if(ke===0){maju(1);await bersih();maju(20);return;}
    maju(1);await bersih();
  });
  assert.deepEqual(h.sumber,['ai','ai']);
  assert.ok(!h.mutasi.slice(-1)[0]!.startsWith('pengembalian'),'the second use, reserved 21 minutes into the round, is not refunded');
  assert.equal(h.pakai.at(-1)!.berhasil,true);
});

test('a use the clean-up closed first: the paragraph is kept, the credit stays refunded, once', async()=>{
  const h=await putaranPanjang(async(ke,maju,bersih)=>{if(ke===0){maju(16);await bersih();}});
  assert.deepEqual(h.sumber,['ai','ai']);
  assert.deepEqual(h.mutasi,['tambah_manual 10',`pemakaian -${kredit.BIAYA.laporan}`,`pengembalian ${kredit.BIAYA.laporan}`,`pemakaian -${kredit.BIAYA.laporan}`]);
  assert.deepEqual(h.pakai.map(p=>[p.berhasil,p.gagal]),[[false,true],[true,false]]);
});

test('unfinished reports go on in the next round 30 seconds later; finished ones wait half an hour', async()=>{
  const {c,id}=await denganSesi();
  await simpan(c);
  await db.query('DELETE FROM laporan_tertunda WHERE lembaga_id<>$1',[id]);
  jawab=bagus;
  const jalan=(detik:number)=>jalankanPutaranLaporan({...deps('',0),now:()=>new Date(new Date('2027-02-03T02:00:00Z').getTime()+detik*1000)});
  await db.query(`INSERT INTO laporan_tertunda(lembaga_id,periode) VALUES ($1,'2026-12')`,[id]);
  assert.equal((await jalan(0))!.lanjut,true);
  assert.equal((await sumber(id)).length,1);
  const dua=await jalan(30);
  assert.ok(dua,'runs again after 30 seconds');
  assert.deepEqual([dua.lanjut,await sumber(id)],[false,['ai','ai']]);
  assert.equal(await jalan(60),null);
  assert.ok(await jalan(30+30*60));
});

test('the worker process itself runs the report loop, and stops on SIGTERM', async()=>{
  const {id}=await denganSesi();
  // Left over from day 3, so that the real date of this test run does not matter.
  await db.query(`INSERT INTO laporan_tertunda(lembaga_id,periode) VALUES ($1,'2026-12') ON CONFLICT DO NOTHING`,[id]);
  await db.query(`UPDATE sesi SET tanggal='2026-11-02' WHERE lembaga_id=$1`,[id]);
  await db.query(`UPDATE laporan_tertunda SET periode='2026-11' WHERE lembaga_id=$1`,[id]);
  // Only what it needs: no WhatsApp, email, payment or AI settings reach this process.
  const p=spawn(process.execPath,['--import','tsx','apps/worker/src/main.ts'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,DATABASE_URL:TEST_URL},stdio:['ignore','ignore','pipe']});
  let galatProses='';p.stderr.on('data',d=>{galatProses+=String(d);});
  const keluar=new Promise<number|null>(r=>p.on('exit',r));
  try {
    for(let i=0;i<200&&(await sumber(id)).length<2&&p.exitCode===null;i++)await new Promise(r=>setTimeout(r,100));
    assert.deepEqual(await sumber(id),['templat','templat'],galatProses);
  } finally {p.kill('SIGTERM');}
  assert.equal(await keluar,0,galatProses);
});

test('"Create drafts" is bounded: it returns how many remain, and continuing does each student once', async()=>{
  const {c,id}=await denganSesi();
  await simpan(c);
  const ctx=await ctxOf(db,c,clock.now);
  const potong=(o={})=>buatDraf(ctx,{periode:'2026-12',...o},naratorTemplat,true,{brankas,transport:kirim},0);
  jawab=()=>teks(BAGUS);
  const satu=await potong();
  assert.deepEqual([satu.diproses,satu.sisa,satu.gagalBeruntun],[1,1,0]);
  clock.set('2026-12-09T03:01:00Z');
  const dua=await potong({sejak:satu.sejak,gagalBeruntun:satu.gagalBeruntun});
  assert.deepEqual([dua.diproses,dua.sisa,dua.sejak],[1,0,satu.sejak]);
  assert.deepEqual([await sumber(id),panggilan.length],[['ai','ai'],2]);
});

test('two runs at once never write, or pay for, the same student twice', async()=>{
  const {c,id}=await denganSesi();
  await simpan(c);
  let lepas=()=>{};const tahan=new Promise<void>(r=>{lepas=r;});
  let dipanggil=()=>{};const mulai=new Promise<void>(r=>{dipanggil=r;});
  jawab=async()=>{dipanggil();await tahan;return teks(BAGUS);};
  const satu=c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  await mulai;
  const dua=c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  // The second run skips the student in hand and takes the other one.
  while(panggilan.length<2)await new Promise(r=>setTimeout(r,5));
  lepas();
  const [x,y]=await Promise.all([satu,dua]);
  assert.equal(x.diproses+y.diproses>=2,true);
  assert.equal(y.dikerjakanLain,1);
  assert.deepEqual([panggilan.length,await sumber(id)],[2,['ai','ai']]);
  assert.equal((await db.query('SELECT 1 FROM laporan_ditulis')).rowCount,0);
  // A run that died: its claim holds for a while, then no longer.
  await db.query(`DELETE FROM laporan_bulanan WHERE lembaga_id=$1`,[id]);
  await db.query(`INSERT INTO laporan_ditulis SELECT lembaga_id,id,'2026-12',gen_random_uuid(),now()+interval '1 minute' FROM murid WHERE lembaga_id=$1`,[id]);
  const tunggu=await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  assert.deepEqual([tunggu.diproses,tunggu.sisa,tunggu.dikerjakanLain],[0,0,2]);
  await db.query(`UPDATE laporan_ditulis SET sampai=now()-interval '1 second'`);
  assert.equal((await c.ok('POST','/api/laporan-draf',{periode:'2026-12'})).diproses,2);
});

test('the key is in no response, log or audit row, and nowhere in the database in clear', async()=>{
  const c=await daftarLembaga(app);
  const jawaban:unknown[]=[await simpan(c)];
  for(const f of [()=>teks(PEMBAHASAN),()=>galat(401,{message:bocor}),()=>{throw new Error(bocor);}]){
    jawab=f;
    jawaban.push(await pakai(c),await c.req('POST','/api/ai-kunci/uji',{}),await c.req('POST','/api/ai-kunci/model',{penyedia:'openai'}));
  }
  for(const u of ['/api/ai-kunci','/api/ai-status','/api/ai-soal','/api/saya'])jawaban.push(await c.req('GET',u));
  const semua=JSON.stringify(jawaban);
  for(const k of [KUNCI,KUNCI2,'RAHASIA-abc','Incorrect API key'])assert.ok(!semua.includes(k)&&!cetakan.includes(k),k);
  const audit=(await db.query(`SELECT * FROM audit_log WHERE lembaga_id=$1 AND aksi LIKE 'rahasia%'`,[(await ctxOf(db,c,clock.now)).lembagaId])).rows;
  assert.equal(audit.length,1);
  // bytea prints as hex, so a key stored in clear there would only show in that form.
  const bentuk=['sk-uji-','Incorrect API key'].flatMap(k=>[k,Buffer.from(k).toString('hex')]).map(k=>`%${k}%`);
  const temukan=async(t:string)=>(await db.query(`SELECT 1 FROM ${t} x WHERE x::text LIKE ANY($1)`,[bentuk])).rowCount;
  assert.equal(await temukan(`(SELECT '${KUNCI}'::text AS a,NULL::bytea AS b UNION ALL SELECT '',convert_to('${KUNCI}','UTF8'))`),2,'the search itself finds a key in text and in bytea');
  const tabel=(await db.query<{t:string}>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`)).rows;
  assert.ok(tabel.length>20);
  for(const {t} of tabel)assert.equal(await temukan(`"${t}"`),0,t);
});

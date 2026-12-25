import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,ctxOf } from './helpers.js';
import { AppError } from '../packages/modules/src/errors.js';
import * as ai from '../packages/modules/src/tryout-ai.js';
import type { Ctx } from '../packages/modules/src/context.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

async function ctxBaru(extra:Partial<Ctx>={}):Promise<Ctx> {
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  return {...await ctxOf(db,c,clock.now),...extra};
}
const tetap=(teks:string|null):ai.PenulisSoal=>async()=>teks;
const kode=async(p:Promise<unknown>)=>{try {await p;return 'OK';} catch(e){return e instanceof AppError?`${e.status} ${e.code}`:String(e);}};
const pakai=async(ctx:Ctx)=>(await db.query('SELECT count(*)::int AS n,count(*) FILTER (WHERE berhasil)::int AS ok FROM pemakaian_ai WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0];

test('buat: JSON inside code fences and prose; key letters become indexes; invalid items dropped', async()=>{
  const ctx=await ctxBaru();
  let diminta:Parameters<ai.PenulisSoal>[0]|null=null;
  const balasan='Berikut soalnya:\n```json\n'+JSON.stringify({soal:[
    {teks:'2+2 = ?',opsi:['A. 3','B. 4','C. 5','D. 6'],kunci:'B',pembahasan:'2 ditambah 2 sama dengan 4.'},
    {teks:'Ibu kota Jawa Barat?',opsi:['Bandung','Bogor','Bekasi','Depok'],kunci:'Bandung'},
    {teks:'Tanpa opsi cukup',opsi:['satu'],kunci:'A'},
    {teks:'Kunci di luar opsi',opsi:['x','y'],kunci:'E'},
    {teks:'Tanpa kunci',opsi:['x','y']},
    {teks:'',opsi:['x','y'],kunci:'A'},
  ]})+'\n```\nSemoga membantu.';
  const r=await ai.buatSoal(ctx,async p=>{diminta=p;return balasan;},ai.buatInput.parse({mapel:'Matematika',topik:'Penjumlahan',jumlah:5,kesulitan:'mudah'}));
  assert.deepEqual(r.soal,[
    {teks:'2+2 = ?',opsi:['3','4','5','6'],kunci:1,pembahasan:'2 ditambah 2 sama dengan 4.'},
    {teks:'Ibu kota Jawa Barat?',opsi:['Bandung','Bogor','Bekasi','Depok'],kunci:0,pembahasan:null},
  ]);
  assert.equal(diminta!.json,true);
  assert.match(diminta!.system,/bahasa Indonesia/);
  assert.deepEqual(await pakai(ctx),{n:1,ok:1});
});

test('buat: never returns more questions than asked', async()=>{
  const ctx=await ctxBaru();
  const banyak=JSON.stringify({soal:Array.from({length:5},(_,i)=>({teks:`Soal ${i}`,opsi:['a','b','c','d'],kunci:0}))});
  const r=await ai.buatSoal(ctx,tetap(banyak),ai.buatInput.parse({mapel:'IPA',topik:'x',jumlah:2,kesulitan:'sedang',bahasa:'en'}));
  assert.equal(r.soal.length,2);
});

test('rapikan: keeps items without a key (kunci null); a bare array is accepted', async()=>{
  const ctx=await ctxBaru();
  const r=await ai.rapikanSoal(ctx,tetap(JSON.stringify([{soal:'Hewan berkaki dua?',pilihan:['Ayam','Kucing','Sapi']},{teks:'5x2?',opsi:['10','12'],jawaban:'a'}])),
    ai.rapikanInput.parse({teks:'1. Hewan berkaki dua? a. Ayam b. Kucing c. Sapi\n2. 5x2? a. 10 b. 12 Kunci: a'}));
  assert.deepEqual(r.soal,[{teks:'Hewan berkaki dua?',opsi:['Ayam','Kucing','Sapi'],kunci:null,pembahasan:null},{teks:'5x2?',opsi:['10','12'],kunci:0,pembahasan:null}]);
});

test('pembahasan: from JSON; unusable output -> AI_GAGAL, still counted', async()=>{
  const ctx=await ctxBaru();
  const input=ai.pembahasanInput.parse({teks:'2+2?',opsi:['3','4'],kunci:1});
  assert.deepEqual(await ai.buatPembahasan(ctx,tetap('{"pembahasan":"Karena 2+2=4."}'),input),{pembahasan:'Karena 2+2=4.'});
  assert.equal(await kode(ai.buatPembahasan(ctx,tetap(null),input)),'502 AI_GAGAL');
  assert.equal(await kode(ai.buatSoal(ctx,tetap('{"soal":[]}'),ai.buatInput.parse({mapel:'M',topik:'t',jumlah:1,kesulitan:'sulit'}))),'502 AI_GAGAL');
  assert.equal(await kode(ai.buatSoal(ctx,async()=>{throw new Error('jaringan');},ai.buatInput.parse({mapel:'M',topik:'t',jumlah:1,kesulitan:'sulit'}))),'502 AI_GAGAL');
  assert.deepEqual(await pakai(ctx),{n:4,ok:1});
  assert.equal(ai.pembahasanInput.safeParse({teks:'x',opsi:['a','b'],kunci:2}).success,false);
});

test('not configured -> AI_TIDAK_TERSEDIA and nothing is counted', async()=>{
  const ctx=await ctxBaru();
  assert.equal(await kode(ai.rapikanSoal(ctx,null,ai.rapikanInput.parse({teks:'x'}))),'503 AI_TIDAK_TERSEDIA');
  assert.deepEqual(await ai.statusAi(ctx,null),{tersedia:false,sisaHariIni:ai.BATAS_HARIAN,batasHarian:ai.BATAS_HARIAN,berbayar:false,bisa:{buat:true,rapikan:true,pembahasan:true}});
  assert.deepEqual(await pakai(ctx),{n:0,ok:0});
  assert.equal(ai.penulisDariEnv({}),null);
  assert.equal(ai.penulisDariEnv({LLM_BASE_URL:'https://api.satupod.com/v1',LLM_API_KEY:'k'}),null);
  assert.equal(typeof ai.penulisDariEnv({LLM_BASE_URL:'https://api.satupod.com/v1',LLM_API_KEY:'k',LLM_MODEL_SOAL:'m'}),'function');
});

test('billing off: daily quota per institution, reset at local midnight; demo institutions get less', async()=>{
  const ctx=await ctxBaru();
  const ok=tetap('{"pembahasan":"ok"}');
  const input=ai.pembahasanInput.parse({teks:'x',opsi:['a','b'],kunci:0});
  for(let i=0;i<ai.BATAS_HARIAN;i++)await ai.buatPembahasan(ctx,ok,input);
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,input)),'429 KUOTA_AI_HABIS');
  assert.equal((await ai.statusAi(ctx,ok)).sisaHariIni,0);
  // 16:59 UTC = 23:59 WIB still the same day; 17:00 UTC = 00:00 WIB next day.
  clock.set('2026-12-09T16:59:00Z');
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,input)),'429 KUOTA_AI_HABIS');
  clock.set('2026-12-09T17:00:00Z');
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,input)),'OK');

  const demo=await ctxBaru({demo:true});
  for(let i=0;i<ai.BATAS_DEMO;i++)await ai.buatPembahasan(demo,ok,input);
  assert.equal(await kode(ai.buatPembahasan(demo,ok,input)),'429 KUOTA_AI_HABIS');
  assert.deepEqual(await ai.statusAi(demo,ok),{tersedia:true,sisaHariIni:0,batasHarian:ai.BATAS_DEMO,berbayar:false,bisa:{buat:false,rapikan:false,pembahasan:false}});
});

test('quota is per institution', async()=>{
  const a=await ctxBaru(),b=await ctxBaru();
  const ok=tetap('{"pembahasan":"ok"}');
  await ai.buatPembahasan(a,ok,ai.pembahasanInput.parse({teks:'x',opsi:['a','b'],kunci:0}));
  assert.equal((await ai.statusAi(b,ok)).sisaHariIni,ai.BATAS_HARIAN);
});

test('LaTeX and \\ce{} formulas keep their backslashes through parsing', ()=>{
  const raw=JSON.stringify({soal:[{teks:'Hitung $\\int_0^1 x^{2}\\,dx$ dan setarakan $\\ce{CH4 + 2O2 -> CO2 + 2H2O}$',opsi:['$\\frac{1}{3}$','$\\frac{1}{2}$','$1$','$2$'],kunci:'A',pembahasan:'$\\int_0^1 x^2\\,dx = \\frac{1}{3}$'}]});
  const [s]=ai.olahDaftarSoal(raw,true)??[];
  assert.ok(s);
  assert.match(s.teks,/\$\\int_0\^1 x\^\{2\}\\,dx\$/);
  assert.match(s.teks,/\\ce\{CH4 \+ 2O2 -> CO2 \+ 2H2O\}/);
  assert.equal(s.opsi[0],'$\\frac{1}{3}$');
  assert.equal(s.kunci,0);
});

test('parallel requests cannot exceed the quota (reserved before the model call)', async()=>{
  const ctx=await ctxBaru();
  let dipanggil=0;
  const lambat:ai.PenulisSoal=async()=>{dipanggil++;await new Promise(r=>setTimeout(r,30));return '{"pembahasan":"Karena 2+2=4."}';};
  const hasil=await Promise.allSettled(Array.from({length:ai.BATAS_HARIAN+10},()=>ai.buatPembahasan(ctx,lambat,{teks:'2+2?',opsi:['3','4'],kunci:1,bahasa:'id'})));
  assert.equal(hasil.filter(h=>h.status==='fulfilled').length,ai.BATAS_HARIAN);
  assert.equal(dipanggil,ai.BATAS_HARIAN);
  assert.ok(hasil.filter(h=>h.status==='rejected').every(h=>(h as PromiseRejectedResult).reason.code==='KUOTA_AI_HABIS'));
});

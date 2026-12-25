import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,ORIGIN,type Client } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { BATAS_HARIAN } from '../packages/modules/src/gambar-soal.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

const JPEG='data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]).toString('base64');
const WEBP='data:image/webp;base64,'+Buffer.concat([Buffer.from('RIFF'),Buffer.from([0,0,0,0]),Buffer.from('WEBPVP8 ')]).toString('base64');
const BUKAN='data:image/png;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
const tok=(id:string)=>`[gambar:${id}]`;

let seq=0;
const nomor=()=>`0814${String(++seq).padStart(3,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;

async function publik(token:string,id:string) {
  const r=await app.inject({method:'GET',url:`/api/publik/tryout/${token}/gambar?id=${id}`,headers:{origin:ORIGIN}});
  return r;
}

/** Institution with one student in a class, a tryout and one uploaded image per role (question, option, explanation). */
async function siapkan(extra:Record<string,unknown>={}) {
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const m=await c.ok('POST','/api/murid',{nama:'Ani',jenjang:'SMA',wali:{nama:'Wali Ani',msisdn:nomor()}});
  const kelas=await c.ok('POST','/api/jadwal',{judul:'Kelas',hari:3,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  const g={soal:(await c.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL})).id,opsi:(await c.ok('POST','/api/gambar-soal',{dataUrl:JPEG})).id,
    bahas:(await c.ok('POST','/api/gambar-soal',{dataUrl:WEBP})).id,lepas:(await c.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL})).id};
  const t=await c.ok('POST','/api/tryout',{judul:'Fisika',jadwalIds:[kelas.id],...extra});
  const d=await c.ok('GET',`/api/tryout/${t.id}`);
  await c.ok('POST',`/api/tryout/${t.id}/soal`,{bagianId:d.bagian[0].id,sumber:'manual',
    soal:[{teks:`Perhatikan rangkaian ${tok(g.soal)} berikut. $R=\\frac{V}{I}$`,opsi:[`${tok(g.opsi)}`,'2 ohm'],kunci:1,pembahasan:`Lihat ${tok(g.bahas)}`}]});
  const token=(await c.ok('GET',`/api/tryout/${t.id}`)).tautan.split('/t/')[1] as string;
  return {c,t,g,token};
}

test('upload: jpeg/png/webp by magic bytes; other content and >1 MB rejected; staff GET scoped to the institution', async()=>{
  const {c,g}=await siapkan();
  const r=await app.inject({method:'GET',url:`/api/gambar-soal/${g.soal}`,headers:{origin:ORIGIN,cookie:c.cookie}});
  assert.equal(r.statusCode,200);
  assert.equal(r.headers['content-type'],'image/png');
  assert.match(String(r.headers['cache-control']),/immutable/);
  assert.equal(r.headers['x-content-type-options'],'nosniff');
  assert.equal((await c.req('GET',`/api/gambar-soal/${g.opsi}`)).status,200);
  assert.equal((await c.req('POST','/api/gambar-soal',{dataUrl:BUKAN})).body.error,'GAMBAR_TIDAK_SAH');
  assert.equal((await c.req('POST','/api/gambar-soal',{dataUrl:'data:image/gif;base64,R0lGODlh'})).body.error,'GAMBAR_TIDAK_SAH');
  const besar='data:image/jpeg;base64,'+Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(1024*1024)]).toString('base64');
  assert.equal((await c.req('POST','/api/gambar-soal',{dataUrl:besar})).body.error,'GAMBAR_TERLALU_BESAR');
  const lain=await daftarLembaga(app,'bimbel');
  assert.equal((await lain.req('GET',`/api/gambar-soal/${g.soal}`)).status,404);
  assert.equal((await new (c.constructor as new(a:typeof app)=>Client)(app).req('GET',`/api/gambar-soal/${g.soal}`)).status,401);
});

test('question writes: foreign image token -> 404, more than 10 tokens -> 400, own tokens accepted everywhere', async()=>{
  const {c,t,g}=await siapkan();
  const lain=await daftarLembaga(app,'bimbel');
  const asing=(await lain.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL})).id;
  const d=await c.ok('GET',`/api/tryout/${t.id}`);
  const bagianId=d.bagian[0].id,soalId=d.bagian[0].soal[0].id;
  const soal=(teks:string)=>({bagianId,sumber:'manual',soal:[{teks,opsi:['a','b'],kunci:0}]});
  assert.equal((await c.req('POST',`/api/tryout/${t.id}/soal`,soal(`x ${tok(asing)}`))).status,404);
  assert.equal((await c.req('POST',`/api/tryout/${t.id}/soal`,soal(`x ${tok('00000000-0000-4000-8000-000000000000')}`))).status,404);
  const sebelas=Array.from({length:11},()=>tok(g.soal)).join(' ');
  const r=await c.req('POST',`/api/tryout/${t.id}/soal`,soal(sebelas));
  assert.equal(r.status,400);
  assert.equal(r.body.detail.fields[0].message,'GAMBAR_TERLALU_BANYAK');
  // Ten across text, options and explanation is the limit.
  const lima=Array.from({length:5},()=>tok(g.soal)).join(' ');
  assert.equal((await c.req('POST',`/api/tryout/${t.id}/soal`,{bagianId,sumber:'ai',soal:[{teks:lima,opsi:[tok(g.opsi),'b'],kunci:0,pembahasan:lima}]})).status,400);
  await c.ok('POST',`/api/tryout/${t.id}/soal`,{bagianId,sumber:'ai',soal:[{teks:lima,opsi:[tok(g.opsi),'b'],kunci:0,pembahasan:Array.from({length:4},()=>tok(g.bahas)).join('')}]});
  assert.equal((await c.req('PATCH',`/api/tryout-soal/${soalId}`,{pembahasan:tok(asing)})).status,404);
  assert.equal((await c.req('PATCH',`/api/tryout-soal/${soalId}`,{opsi:['a',tok(asing)]})).status,404);
  await c.ok('PATCH',`/api/tryout-soal/${soalId}`,{opsi:['a',tok(g.lepas)]});
  assert.equal((await c.req('POST','/api/bank-soal',{teks:tok(asing),opsi:['a','b'],kunci:0})).status,404);
  const b=await c.ok('POST','/api/bank-soal',{teks:tok(g.soal),opsi:['a','b'],kunci:0});
  assert.equal((await c.req('PATCH',`/api/bank-soal/${b.id}`,{teks:tok(asing)})).status,404);
  await c.ok('PATCH',`/api/bank-soal/${b.id}`,{teks:`${tok(g.soal)} ${tok(g.opsi)}`});
  const imp=await c.req('POST',`/api/tryout/${t.id}/impor-soal`,{bagianId,simpan:true,baris:[{teks:`x ${tok(asing)}`,a:'1',b:'2',kunci:'A'}]});
  assert.equal(imp.status,404);
});

test('public image: only for images this tryout uses, only while open or closed; explanation images only when explanations show', async()=>{
  const {c,t,g,token}=await siapkan({tampilHasil:'setelah_ditutup',tampilPembahasan:true});
  // Draft: nothing.
  assert.equal((await publik(token,g.soal)).statusCode,404);
  await c.ok('POST',`/api/tryout/${t.id}/buka`);
  const r=await publik(token,g.soal);
  assert.equal(r.statusCode,200);
  assert.equal(r.headers['content-type'],'image/png');
  assert.equal(r.headers['cache-control'],'private, max-age=3600');
  assert.equal((await publik(token,g.opsi)).statusCode,200,'option image');
  assert.equal((await publik(token,g.bahas)).statusCode,404,'explanation image hidden while open');
  assert.equal((await publik(token,g.lepas)).statusCode,404,'image of the institution not used by this tryout');
  assert.equal((await publik(token,'not-a-uuid')).statusCode,404);
  await c.ok('POST',`/api/tryout/${t.id}/tutup`);
  assert.equal((await publik(token,g.soal)).statusCode,200,'still served after closing');
  assert.equal((await publik(token,g.bahas)).statusCode,200,'explanation image after closing');
  // Explanations switched off: never served.
  await c.ok('PATCH',`/api/tryout/${t.id}`,{tampilPembahasan:false});
  assert.equal((await publik(token,g.bahas)).statusCode,404);
  // Results shown right away: explanation images while open too.
  const x=await siapkan({tampilHasil:'langsung',tampilPembahasan:true});
  await x.c.ok('POST',`/api/tryout/${x.t.id}/buka`);
  assert.equal((await publik(x.token,x.g.bahas)).statusCode,200);
  // Another tryout's token and another institution's image: 404.
  assert.equal((await publik(x.token,g.soal)).statusCode,404,'image of another institution through another tryout');
  const y=await x.c.ok('POST','/api/tryout',{judul:'Lain'});
  const yd=await x.c.ok('GET',`/api/tryout/${y.id}`);
  await x.c.ok('POST',`/api/tryout/${y.id}/soal`,{bagianId:yd.bagian[0].id,sumber:'manual',soal:[{teks:'tanpa gambar',opsi:['a','b'],kunci:0}]});
  const ytoken=yd.tautan.split('/t/')[1];
  assert.equal((await publik(ytoken,x.g.soal)).statusCode,404,'draft tryout of the same institution');
});

test('daily upload quota per institution, reset at local midnight', async()=>{
  const {c}=await siapkan();
  const awal=(await db.query<{n:number}>(`SELECT count(*)::int AS n FROM gambar_soal g JOIN keanggotaan k ON k.lembaga_id=g.lembaga_id
    JOIN sesi_login s ON s.pengguna_id=k.pengguna_id WHERE s.token=$1`,[c.token()])).rows[0]!.n;
  for(let i=awal;i<BATAS_HARIAN;i++)await c.ok('POST','/api/gambar-soal',{dataUrl:JPEG});
  const r=await c.req('POST','/api/gambar-soal',{dataUrl:JPEG});
  assert.equal(r.status,429);
  assert.equal(r.body.error,'KUOTA_GAMBAR_HABIS');
  const lain=await daftarLembaga(app,'bimbel');
  await lain.ok('POST','/api/gambar-soal',{dataUrl:JPEG});
  clock.set('2026-12-09T17:00:01Z');// 00:00:01 WIB the next day
  await c.ok('POST','/api/gambar-soal',{dataUrl:JPEG});
});

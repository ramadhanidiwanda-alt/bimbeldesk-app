import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga } from './helpers.js';
import { seedObjek } from './seed.js';
import { FakeMidtrans } from '../packages/midtrans/src/fake.js';
import { randomBytes } from 'node:crypto';
import { Brankas } from '../packages/modules/src/rahasia.js';
import { ctxOf } from './helpers.js';

/*
 * Tenant isolation guard (plan §1.2). Three claims, each tested against
 * ALL routes registered on the server — new routes are picked up automatically:
 *   1. routes with an id answer 404 for an id owned by another institute, with a VALID body
 *      (so the 404 is not masked by a 400 validation error);
 *   2. that attempt does not change the owner's data;
 *   3. list routes (GET without an id) never include ids owned by another institute.
 */
const db=await freshDb();
// Billing on, so the plan and order routes are really exercised instead of answering 404 for everyone.
// The vault and a sender that never leaves the machine, so the webhook routes work too.
const {app,routes,clock}=testApi(db,{berbayar:true,midtrans:new FakeMidtrans(),brankas:new Brankas(randomBytes(32)),kirimWebhook:async()=>({status:200})});
await app.ready();
after(()=>db.end());

// /api/v1 takes a key instead of a session: tests/api-publik.test.ts makes the same three claims for every route there.
const privat=(u:string)=>u.startsWith('/api/')&&!u.startsWith('/api/publik/')&&!u.startsWith('/api/auth/')&&!u.startsWith('/api/v1');
/** With Pro, so the routes that need it (API keys, webhooks) are reached instead of refused. */
const lembagaPro=async()=>{
  const c=await daftarLembaga(app,'bimbel');
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan) VALUES ($1,'pro','2026-12-01','2027-12-01','test grant')`,[(await ctxOf(db,c,clock.now)).penggunaId]);
  return c;
};

test('routes with an id: 404 for another institute\'s id, owner\'s data unchanged', async()=>{
  const a=await lembagaPro();
  const b=await lembagaPro();
  const seedA=await seedObjek(a,db);
  const seedB=await seedObjek(b,db);
  const berId=routes.filter(r=>privat(r.url)&&r.url.includes('/:'));
  assert.ok(berId.length>=20,`only ${berId.length} routes with an id`);
  const sebelum=await snapshot(a,routes,seedA.ids);
  const belumDiuji:string[]=[];
  for(const r of berId){
    assert.equal((r.url.match(/:/g)??[]).length,1,`${r.url}: one parameter per route (convention)`);
    const prefix=r.url.split('/')[2]!;
    const idA=seedA.ids[prefix];
    if(!idA){belumDiuji.push(`${r.method} ${r.url}`);continue;}
    const url=r.url.replace(/:[a-zA-Z]+/,idA);
    // The body uses B's objects (e.g. B's muridId), so only the id in the path is foreign.
    const res=await b.req(r.method,url,seedB.body(r.method,r.url));
    assert.equal(res.status,404,`${r.method} ${r.url} as another institute -> ${res.status} ${JSON.stringify(res.body)}`);
  }
  assert.deepEqual(belumDiuji,[],'route has no sample object in tests/seed.ts');
  assert.deepEqual(await snapshot(a,routes,seedA.ids),sebelum,'institute A\'s data was changed by institute B\'s call');
});

test('list routes do not include another institute\'s data', async()=>{
  const a=await lembagaPro();
  const b=await lembagaPro();
  await seedObjek(a,db);
  const seedB=await seedObjek(b,db);
  const daftar=routes.filter(r=>r.method==='GET'&&privat(r.url)&&!r.url.includes('/:'));
  assert.ok(daftar.length>=5);
  for(const r of daftar){
    const res=await a.req('GET',r.url);
    assert.ok(res.status<400,`GET ${r.url} -> ${res.status}`);
    const teks=JSON.stringify(res.body);
    for(const [jenis,id] of Object.entries(seedB.ids))assert.ok(!teks.includes(id),`GET ${r.url} includes ${jenis} owned by another institute`);
  }
});

test('an id owned by another institute in the BODY is also rejected with 404', async()=>{
  const a=await lembagaPro();
  const b=await lembagaPro();
  const A=(await seedObjek(a,db)).ids;
  const B=(await seedObjek(b,db)).ids;
  const kasus:Array<[string,string,unknown]>=[
    ['POST','/api/murid',{nama:'X',waliId:A.wali}],
    ['POST','/api/paket',{muridId:A.murid,programId:B.program}],
    ['POST','/api/paket',{muridId:B.murid,programId:A.program}],
    ['POST','/api/jadwal',{judul:'X',hari:1,jamMulai:'10:00',muridIds:[A.murid]}],
    ['POST','/api/jadwal',{judul:'X',hari:1,jamMulai:'10:00',muridIds:[B.murid],tutorId:A.tim}],
    ['PATCH',`/api/jadwal/${B.jadwal}`,{muridIds:[A.murid]}],
    ['PATCH',`/api/jadwal/${B.jadwal}`,{tutorId:A.tim}],
    ['POST',`/api/jadwal/${B.jadwal}/murid`,{muridId:A.murid}],
    ['POST','/api/sesi',{judul:'X',tanggal:'2026-12-09',jamMulai:'10:00',muridIds:[A.murid]}],
    ['POST','/api/sesi',{judul:'X',tanggal:'2026-12-09',jamMulai:'10:00',muridIds:[B.murid],tutorId:A.tim}],
    ['POST',`/api/sesi/${B.sesi}/kehadiran`,{muridId:A.murid,status:'hadir'}],
    ['PUT',`/api/sesi/${B.sesi}/catatan`,{muridId:A.murid,materi:'x'}],
    ['POST','/api/kelas-nilai',{nama:'X',tahunAjaran:'2026/2027',semester:1,salinDari:A['kelas-nilai']}],
    ['PUT',`/api/kelas-nilai/${B['kelas-nilai']}/tutor`,{tutorIds:[A.tim]}],
    ['POST',`/api/kelas-nilai/${B['kelas-nilai']}/siswa`,{siswa:[{nama:'X',muridId:A.murid}]}],
    ['PUT',`/api/kelas-nilai/${B['kelas-nilai']}/urutan`,{siswaIds:[A['siswa-nilai']]}],
    ['POST',`/api/kelas-nilai/${B['kelas-nilai']}/mapel`,{nama:['X'],salinMapelId:A['mapel-nilai']}],
    ['PUT',`/api/kelas-nilai/${B['kelas-nilai']}/catatan`,{catatan:[{siswaId:A['siswa-nilai'],sikapPredikat:'A',sikapDeskripsi:null,sakit:null,izin:null,alpa:null,ekskul:[],catatan:null,versi:0}]}],
    ['POST',`/api/kelas-nilai/${B['kelas-nilai']}/terbit`,{siswaIds:[A['siswa-nilai']],izinkanBelumLengkap:true}],
    ['POST',`/api/kelas-nilai/${B['kelas-nilai']}/terbit`,{terbitUlang:[A['siswa-nilai']],izinkanBelumLengkap:true}],
    ['PATCH',`/api/siswa-nilai/${B['siswa-nilai']}`,{muridId:A.murid}],
    ['PUT',`/api/siswa-nilai/${B['siswa-nilai']}/deskripsi`,{mapelId:A['mapel-nilai'],teks:'X'}],
    ['POST',`/api/siswa-nilai/${B['siswa-nilai']}/deskripsi-ai`,{mapelId:A['mapel-nilai']}],
    ['PUT',`/api/mapel-nilai/${B['mapel-nilai']}/komponen`,{komponen:[{id:A['komponen-nilai'],nama:'X',bobot:100,dihitung:true}]}],
    ['PUT',`/api/mapel-nilai/${B['mapel-nilai']}/nilai`,{sel:[{penilaianId:A.penilaian,siswaId:B['siswa-nilai'],nilai:1,versi:0}]}],
    ['PUT',`/api/mapel-nilai/${B['mapel-nilai']}/nilai`,{sel:[{penilaianId:B.penilaian,siswaId:A['siswa-nilai'],nilai:1,versi:0}]}],
    ['POST',`/api/komponen-nilai/${B['komponen-nilai']}/tryout`,{tryoutId:A.tryout}],
    ['POST','/api/tagihan',{muridId:A.murid,jenis:'lain',deskripsi:'x',jumlah:1}],
  ];
  for(const [m,u,body] of kasus){
    const r=await b.req(m,u,body);
    assert.equal(r.status,404,`${m} ${u} ${JSON.stringify(body)} -> ${r.status} ${JSON.stringify(r.body)}`);
  }
});

async function snapshot(c:Awaited<ReturnType<typeof daftarLembaga>>,rs:typeof routes,ids:Record<string,string>) {
  const out:Record<string,unknown>={};
  for(const r of rs.filter(r=>r.method==='GET'&&privat(r.url)&&r.url.includes('/:'))){
    const url=r.url.replace(/:[a-zA-Z]+/,ids[r.url.split('/')[2]!]??'x');
    const res=await c.req('GET',url);
    assert.equal(res.status,200,`GET ${url} by its owner`);
    out[url]=res.body;
  }
  return out;
}

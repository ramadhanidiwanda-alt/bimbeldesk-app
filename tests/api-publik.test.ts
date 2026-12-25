import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { freshDb,testApi,daftarLembaga,ctxOf,type Client } from './helpers.js';
import { seedObjek } from './seed.js';
import { RUTE,BATAS_KUNCI_SALAH } from '../apps/api/src/v1/index.js';
import { perMetode } from '../apps/api/src/v1/uang.js';
import { AREA_API,CAKUPAN } from '../packages/modules/src/kunci-api.js';
import { Brankas } from '../packages/modules/src/rahasia.js';

/*
 * The public API. The isolation, scope and response-schema tests walk over every route the server really
 * registered under /api/v1, so a new resource is covered (or fails here) without anyone remembering it.
 */
const db=await freshDb();
const opsi={brankas:new Brankas(randomBytes(32)),kirimWebhook:async()=>({status:200}),batasApiPerMenit:100_000};
const {app,routes,clock}=testApi(db,opsi);
const bayar=testApi(db,{...opsi,berbayar:true});
await app.ready();await bayar.app.ready();
after(()=>db.end());

type Jawab={status:number;body:any;kepala:Record<string,unknown>};
async function v1(kunci:string|null,metode:string,url:string,body?:unknown,kepala:Record<string,string>={},di=app):Promise<Jawab> {
  const r=await di.inject({method:metode as 'GET',url:`/api/v1${url}`,headers:{...(kunci?{authorization:`Bearer ${kunci}`}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...kepala},
    ...(body!==undefined?{payload:JSON.stringify(body)}:{})});
  let json:any=null;try{json=r.json();}catch{}
  return {status:r.statusCode,body:json,kepala:r.headers};
}
const buatKunci=async(c:Client,cakupan:string[]=CAKUPAN,extra:object={})=>await c.ok('POST','/api/kunci-api',{nama:'Dashboard',cakupan,...extra}) as {id:string;kunci:string};

/** One institution with an object of every kind; `ids` per first path segment. */
async function lembaga() {
  // A server of its own to set up with (same database and clock): the parent-page form in the seed is limited per address.
  const c=await daftarLembaga(testApi(db,{...opsi,now:clock.now}).app,'bimbel');
  const s=await seedObjek(c,db);
  const {ids}=s;
  const spp=await c.ok('POST','/api/program',{tipe:'spp',nama:'Bulanan',harga:300000});
  const tagihan=await c.ok('POST','/api/tagihan',{muridId:ids.murid,jenis:'buku',deskripsi:'Buku',jumlah:50000});
  const k=await buatKunci(c);
  return {c,ctx:await ctxOf(db,c,clock.now),kunci:k.kunci,kunciId:k.id,murid:ids.murid!,tutor:ids.tim!,spp:spp.id as string,tagihanBuku:tagihan.id as string,internal:ids,
    ids:{students:ids.murid!,guardians:ids.wali!,programs:ids.program!,packages:ids.paket!,classes:ids.jadwal!,sessions:ids.sesi!,invoices:ids.tagihan!,payments:ids.pembayaran!,reports:ids.laporan!,tryouts:ids.tryout!,'grade-classes':ids['kelas-nilai']!,'grade-subjects':ids['mapel-nilai']!,assessments:ids.penilaian!,'report-cards':ids['rapor-nilai']!} as Record<string,string>};
}
type L=Awaited<ReturnType<typeof lembaga>>;
/** A valid body for every write, made of this institution's own ids. */
const CONTOH:Record<string,(l:L)=>unknown>={
  'POST /students':l=>({name:'Sari',grade_level:'SMP 8',guardian_id:l.ids.guardians}),
  'PATCH /students/{id}':()=>({name:'Budi Baru',birth_date:'2012-02-29'}),
  'PATCH /guardians/{id}':()=>({relation:'Ibu'}),
  'POST /programs':()=>({type:'package',name:'IPA 4x',price:200000,sessions:4,valid_days:30}),
  'PATCH /programs/{id}':()=>({price:450000}),
  'POST /packages':l=>({student_id:l.murid,program_id:l.ids.programs,discount:{percent:10,reason:'sibling'}}),
  'POST /packages/{id}/renew':()=>({create_invoice:false}),
  'POST /packages/{id}/pause':()=>undefined,
  'POST /packages/{id}/resume':()=>undefined,
  'POST /classes':l=>({title:'IPA',weekday:2,start_time:'15:00',student_ids:[l.murid]}),
  'PATCH /classes/{id}':()=>({title:'Mat baru',capacity:5}),
  'POST /classes/{id}/students':l=>({student_id:l.murid}),
  'POST /sessions':l=>({title:'Tambahan',date:'2026-12-09',start_time:'09:00',student_ids:[l.murid]}),
  'POST /sessions/{id}/cancel':()=>undefined,
  'POST /sessions/{id}/attendance':l=>({student_id:l.murid,status:'sick'}),
  'POST /sessions/{id}/notes':l=>({student_id:l.murid,topic:'Pecahan',result:'needs_practice',score:70}),
  'POST /invoices':l=>({student_id:l.murid,type:'books',description:'Modul',amount:75000}),
  'POST /invoices/{id}/cancel':()=>undefined,
  'POST /payments':l=>({invoice_id:l.ids.invoices,amount:1000,method:'transfer'}),
  'POST /payments/{id}/cancel':()=>({reason:'salah catat'}),
  'POST /tutor-fees':l=>({tutor_id:l.tutor,period:'2026-11'}),
  'PATCH /reports/{id}':()=>({evaluation:'Bagus.'}),
  'POST /reports/{id}/approve':()=>undefined,
  'POST /assessments/{id}/grades':l=>({grades:[{roster_id:l.internal['siswa-nilai'],score:85.5,remedial_score:null,version:1}]}),
};
const isiId=(jalur:string,ids:Record<string,string>)=>{const id=ids[jalur.split('/')[1]!];assert.ok(!jalur.includes('{id}')||id,`${jalur}: no sample id`);return jalur.replace('{id}',id??'');};
/** Everything an institution's key can read, for "nothing changed". */
const potret=async(l:L)=>{
  const out:Record<string,unknown>={};
  for(const r of RUTE.filter(r=>r.metode==='GET')){const h=await v1(l.kunci,'GET',isiId(r.jalur,l.ids));assert.equal(h.status,200,`${r.jalur} ${JSON.stringify(h.body)}`);out[r.jalur]=h.body;}
  return out;
};

test('the registry is all there is under /api/v1, each write has a sample, and the OpenAPI document has every route',async()=>{
  const nyata=routes.filter(r=>r.url.startsWith('/api/v1')&&r.method!=='HEAD'&&r.url!=='/api/v1/*').map(r=>`${r.method} ${r.url.slice(7).replace(/:id/,'{id}')}`).sort();
  assert.deepEqual(nyata,[...RUTE.map(r=>`${r.metode} ${r.jalur}`),'GET /openapi.json'].sort());
  assert.deepEqual(RUTE.filter(r=>r.metode!=='GET'&&!CONTOH[`${r.metode} ${r.jalur}`]).map(r=>r.jalur),[],'write without a sample body');
  const d=await v1(null,'GET','/openapi.json');
  assert.equal(d.status,200);
  assert.equal(d.body.openapi,'3.1.0');
  assert.deepEqual(Object.entries(d.body.paths).flatMap(([p,m])=>Object.keys(m as object).map(k=>`${k.toUpperCase()} ${p}`)).sort(),RUTE.map(r=>`${r.metode} ${r.jalur}`).sort());
  assert.equal(new Set(RUTE.map(r=>r.nama)).size,RUTE.length,'operationId twice');
  // Every $ref resolves, and every scope is used by some route.
  for(const [,ref] of JSON.stringify(d.body).matchAll(/"#\/components\/schemas\/([^"]+)"/g))assert.ok(d.body.components.schemas[ref!],ref!);
  assert.deepEqual([...new Set(RUTE.map(r=>r.cakupan).filter(Boolean))].sort(),[...CAKUPAN].sort());
  assert.ok(Object.keys(AREA_API).length>=12);
});

test('every route answers with the shape the OpenAPI document promises, and nothing internal',async()=>{
  const l=await lembaga();
  const dok=(await v1(null,'GET','/openapi.json')).body;
  // The promise to customers is open (fields may be added), so the document must not close its answers...
  assert.ok(!JSON.stringify([dok.components.schemas,Object.values(dok.paths).flatMap((p:any)=>Object.values(p).map((o:any)=>o.responses))]).includes('"additionalProperties":false'),'answers may gain fields');
  // ...but a field that is not in it yet must fail here, so for this test they are closed again.
  const tutup=(x:any):any=>Array.isArray(x)?x.map(tutup):x&&typeof x==='object'?{...Object.fromEntries(Object.entries(x).map(([k,v])=>[k,tutup(v)])),...(x.type==='object'&&x.properties&&x.additionalProperties===undefined?{additionalProperties:false}:{})}:x;
  const ajv=new Ajv2020({strict:false,validateFormats:false,allErrors:true});
  ajv.addSchema({...tutup(dok),$id:'api'});
  assert.equal(ajv.validate({$ref:'api#/components/schemas/Tutor'},{id:'x',name:'x',email:'x'}),false,'an extra field is noticed');
  const sah=(r:typeof RUTE[number],h:Jawab)=>{
    assert.equal(h.status,r.status,`${r.metode} ${r.jalur} ${JSON.stringify(h.body)}`);
    const tunjuk=`api#/paths/${r.jalur.replaceAll('/','~1').replaceAll('{','%7B').replaceAll('}','%7D')}/${r.metode.toLowerCase()}/responses/${r.status}/content/application~1json/schema`;
    assert.ok(ajv.validate({$ref:tunjuk},h.body),`${r.metode} ${r.jalur}: ${ajv.errorsText()} ${JSON.stringify(h.body)}`);
  };
  const rahasia=(await db.query<{token_portal:string}>('SELECT token_portal FROM wali WHERE lembaga_id=$1',[l.ctx.lembagaId])).rows.map(r=>r.token_portal);
  const tokenTryout=(await db.query<{token:string}>('SELECT token FROM tryout WHERE lembaga_id=$1',[l.ctx.lembagaId])).rows.map(r=>r.token);
  await l.c.ok('PATCH',`/api/murid/${l.murid}`,{catatan:'CATATAN INTERNAL STAF'});
  for(const r of RUTE.filter(r=>r.metode==='GET')){
    const h=await v1(l.kunci,'GET',isiId(r.jalur,l.ids));
    sah(r,h);
    const teks=JSON.stringify(h.body);
    for(const x of [...rahasia,...tokenTryout,'CATATAN INTERNAL','data:image','@contoh.id','hash_sandi'])assert.ok(!teks.includes(x!),`${r.jalur} leaks ${x}`);
    if(h.body.data&&!['/reports'].includes(r.jalur)&&r.jalur!=='/tutor-fees')assert.ok(h.body.data.length>0,`${r.jalur} is empty, so its rows were not checked`);
  }
  // Writes in an order that lets each succeed; a fee needs a session in a finished month.
  const lalu=await l.c.ok('POST','/api/sesi',{judul:'November',tanggal:'2026-11-20',jamMulai:'10:00',muridIds:[l.murid],tutorId:l.tutor});
  await l.c.ok('POST',`/api/sesi/${lalu.id}/kehadiran`,{muridId:l.murid,status:'hadir'});
  const kosong=await l.c.ok('POST','/api/sesi',{judul:'Kosong',tanggal:'2026-12-09',jamMulai:'20:00',muridIds:[l.murid]});
  const khusus:Record<string,string>={'POST /sessions/{id}/cancel':kosong.id,'POST /invoices/{id}/cancel':l.tagihanBuku};
  for(const r of RUTE.filter(r=>r.metode!=='GET')){
    const n=`${r.metode} ${r.jalur}`;
    sah(r,await v1(l.kunci,r.metode,khusus[n]?r.jalur.replace('{id}',khusus[n]!):isiId(r.jalur,l.ids),CONTOH[n]!(l)));
  }
  assert.equal((await v1(l.kunci,'GET','/tutor-fees?period=2026-11')).body.data[0].paid.sessions,1);
  const tulis=(await db.query<{data:any}>(`SELECT data FROM audit_log WHERE lembaga_id=$1 AND aksi='kunci_api.menulis'`,[l.ctx.lembagaId])).rows;
  assert.equal(tulis.length,RUTE.filter(r=>r.metode!=='GET').length,'each write leaves a trail');
});

test('another institution\'s ids: 404 on every route, in the path and in the body; nothing changes; lists never leak',async()=>{
  const a=await lembaga(),b=await lembaga();
  const sebelum=await potret(a);
  for(const r of RUTE.filter(r=>r.jalur.includes('{id}'))){
    const h=await v1(b.kunci,r.metode,isiId(r.jalur,a.ids),CONTOH[`${r.metode} ${r.jalur}`]?.(b));
    assert.equal(h.status,404,`${r.metode} ${r.jalur} -> ${h.status} ${JSON.stringify(h.body)}`);
    assert.equal(h.body.error.code,'not_found');
    assert.equal((await v1(b.kunci,r.metode,r.jalur.replace('{id}','bukan-uuid'),CONTOH[`${r.metode} ${r.jalur}`]?.(b))).status,404);
  }
  const badan:Array<[string,string,unknown]>=[
    ['POST','/students',{name:'X',guardian_id:a.ids.guardians}],
    ['POST','/packages',{student_id:a.murid,program_id:b.ids.programs}],['POST','/packages',{student_id:b.murid,program_id:a.ids.programs}],
    ['POST','/classes',{title:'X',weekday:1,start_time:'10:00',student_ids:[a.murid]}],['POST','/classes',{title:'X',weekday:1,start_time:'10:00',student_ids:[b.murid],tutor_id:a.tutor}],
    ['PATCH',`/classes/${b.ids.classes}`,{student_ids:[a.murid]}],['PATCH',`/classes/${b.ids.classes}`,{tutor_id:a.tutor}],['POST',`/classes/${b.ids.classes}/students`,{student_id:a.murid}],
    ['POST','/sessions',{title:'X',date:'2026-12-09',start_time:'10:00',student_ids:[a.murid]}],['POST','/sessions',{title:'X',date:'2026-12-09',start_time:'10:00',student_ids:[b.murid],tutor_id:a.tutor}],
    ['POST',`/sessions/${b.ids.sessions}/attendance`,{student_id:a.murid,status:'present'}],['POST',`/sessions/${b.ids.sessions}/notes`,{student_id:a.murid,topic:'x'}],
    ['POST','/invoices',{student_id:a.murid,type:'other',description:'x',amount:1}],['POST','/payments',{invoice_id:a.ids.invoices,amount:1,method:'cash'}],['POST','/tutor-fees',{tutor_id:a.tutor,period:'2026-11'}],
    ['POST',`/assessments/${b.ids.assessments}/grades`,{grades:[{roster_id:a.internal['siswa-nilai'],score:1,remedial_score:null,version:1}]}],
  ];
  for(const [m,u,body] of badan){const h=await v1(b.kunci,m,u,body);assert.equal(h.status,404,`${m} ${u} ${JSON.stringify(body)} -> ${h.status} ${JSON.stringify(h.body)}`);}
  // Lists, also when a filter or a cursor names the other institution's row.
  const semuaA=[...Object.values(a.ids),a.tutor];
  for(const r of RUTE.filter(r=>r.metode==='GET'&&!r.jalur.includes('{id}'))){
    const teks=JSON.stringify((await v1(b.kunci,'GET',r.jalur)).body);
    for(const id of semuaA)assert.ok(!teks.includes(id),`${r.jalur} leaks ${id}`);
  }
  for(const u of [`/students?guardian_id=${a.ids.guardians}`,`/packages?student_id=${a.murid}`,`/classes?student_id=${a.murid}`,`/attendance?student_id=${a.murid}`,`/invoices?student_id=${a.murid}`,`/payments?invoice_id=${a.ids.invoices}`,`/sessions?student_id=${a.murid}`])
    assert.deepEqual((await v1(b.kunci,'GET',u)).body.data,[],u);
  const kursorA=Buffer.from(a.murid).toString('base64url');
  for(const u of ['/students','/invoices','/packages'])assert.equal((await v1(b.kunci,'GET',`${u}?cursor=${kursorA}`)).body.error.code,'invalid_cursor');
  assert.deepEqual(await potret(a),sebelum,'institution A changed');
});

test('scopes: each route needs exactly its own, and a key may only be given known ones',async()=>{
  const l=await lembaga();
  for(const r of RUTE.filter(r=>r.cakupan)){
    await db.query('UPDATE kunci_api SET cakupan=$2 WHERE id=$1',[l.kunciId,CAKUPAN.filter(c=>c!==r.cakupan)]);
    const h=await v1(l.kunci,r.metode,isiId(r.jalur,l.ids),CONTOH[`${r.metode} ${r.jalur}`]?.(l));
    assert.equal(h.status,403,`${r.metode} ${r.jalur}`);
    assert.equal(h.body.error.code,'missing_scope');
    assert.equal(h.body.error.details.required,r.cakupan);
  }
  assert.equal((await l.c.req('POST','/api/kunci-api',{nama:'X',cakupan:['team:write']})).status,400);
  assert.equal((await l.c.req('POST','/api/kunci-api',{nama:'X',cakupan:[]})).status,400);
});

test('scopes by shape: reading needs :read, changing needs :write, of the area the address names',()=>{
  const AREA:Record<string,string>={'tutor-fees':'tutor_fees',tutors:'classes','grade-classes':'grades','grade-subjects':'grades',assessments:'grades','report-cards':'grades'};
  for(const r of RUTE.filter(r=>r.jalur!=='/institution')){
    const [,awal,,akhir]=r.jalur.split('/');
    const area=awal==='sessions'&&['attendance','notes'].includes(akhir!)?'attendance':AREA[awal!]??awal;
    assert.equal(r.cakupan,`${area}:${r.metode==='GET'?'read':'write'}`,`${r.metode} ${r.jalur}`);
  }
  assert.equal(RUTE.find(r=>r.jalur==='/institution')!.cakupan,null);
});

test('a change answers with the row, so it needs the read scope too: PATCH {} is no way to read phone numbers',async()=>{
  const l=await lembaga();
  for(const r of RUTE.filter(r=>r.metode!=='GET')){
    const baca=r.cakupan!.replace(':write',':read');
    await db.query('UPDATE kunci_api SET cakupan=$2 WHERE id=$1',[l.kunciId,CAKUPAN.filter(c=>c!==baca)]);
    const h=await v1(l.kunci,r.metode,isiId(r.jalur,l.ids),r.metode==='PATCH'?{}:CONTOH[`${r.metode} ${r.jalur}`]!(l));
    assert.equal(h.status,403,`${r.metode} ${r.jalur}`);assert.equal(h.body.error.details.required,baca);
  }
  const h=await l.c.req('POST','/api/kunci-api',{nama:'X',cakupan:['guardians:write']});
  assert.equal(h.status,400);assert.match(JSON.stringify(h.body),/CAKUPAN_TULIS_PERLU_BACA/);
});

test('a failure after the change (audit row or saved answer) takes the change and its event back',async()=>{
  const l=await lembaga();
  await l.c.ok('POST','/api/webhook',{url:'https://hooks.bimbel-contoh.com/x',peristiwa:['payment.recorded','student.created']});
  await db.query(`CREATE FUNCTION uji_tolak() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'uji'; END $$`);
  const keadaan=async()=>(await db.query(`SELECT (SELECT count(*)::int FROM pembayaran WHERE lembaga_id=$1) AS bayar,(SELECT count(*)::int FROM murid WHERE lembaga_id=$1) AS murid,(SELECT count(*)::int FROM peristiwa_webhook WHERE lembaga_id=$1) AS peristiwa,
    (SELECT count(*)::int FROM audit_log WHERE lembaga_id=$1) AS jejak,(SELECT count(*)::int FROM idempotensi_api) AS idem`,[l.ctx.lembagaId])).rows[0];
  const awal=await keadaan(),bayar={invoice_id:l.ids.invoices,amount:1000,method:'cash'};
  for(const [tabel,syarat] of [['audit_log',`WHEN (NEW.aksi='kunci_api.menulis')`],['idempotensi_api','']]){
    await db.query(`CREATE TRIGGER uji_tolak BEFORE INSERT ON ${tabel} FOR EACH ROW ${syarat} EXECUTE FUNCTION uji_tolak()`);
    try {
      for(const [u,b] of [['/payments',bayar],['/students',{name:'Baru',guardian_id:l.ids.guardians}]] as const){
        const h=await v1(l.kunci,'POST',u,b,{'idempotency-key':`gagal-${tabel}${u.slice(1)}`});
        assert.equal(h.status,500,`${tabel} ${u}`);assert.equal(h.body.error.code,'internal_error');
        assert.deepEqual(await keadaan(),awal,`${tabel} ${u}`);
      }
    } finally {await db.query(`DROP TRIGGER uji_tolak ON ${tabel}`);}
  }
  assert.equal((await v1(l.kunci,'POST','/payments',bayar,{'idempotency-key':'gagal-audit_logpayments'})).status,201,'the same key works afterwards');
});

test('paging goes on when the rows of a page stop matching the filter meanwhile',async()=>{
  const c=await daftarLembaga(app),{kunci}=await buatKunci(c),ctx=await ctxOf(db,c,clock.now);
  const m:string[]=[];for(let i=0;i<5;i++)m.push((await v1(kunci,'POST','/students',{name:`Murid ${i}`,guardian:{name:'W',phone:`0812333300${10+i}`}})).body.id);
  /** Walks a filtered list two at a time and changes each row it gets, as a customer's program would. */
  const jalani=async(u:string,ubah:(id:string)=>Promise<Jawab>)=>{
    const dapat:string[]=[];let kursor:string|null=null;
    do {
      const h:Jawab=await v1(kunci,'GET',`${u}&limit=2${kursor?`&cursor=${kursor}`:''}`);
      assert.equal(h.status,200,`${u} ${JSON.stringify(h.body)}`);
      for(const x of h.body.data){dapat.push(x.id);const g=await ubah(x.id);assert.ok(g.status<300,JSON.stringify(g.body));}
      kursor=h.body.next_cursor;
    } while(kursor);
    return dapat.sort();
  };
  const p:string[]=[];for(let i=0;i<5;i++)p.push((await v1(kunci,'POST','/programs',{type:'package',name:`P${i}`,price:1000,sessions:4,valid_days:30})).body.id);
  const k:string[]=[];for(const x of m)k.push((await v1(kunci,'POST','/packages',{student_id:x,program_id:p[0],create_invoice:false})).body.package.id);
  assert.deepEqual(await jalani('/packages?status=active',id=>v1(kunci,'POST',`/packages/${id}/pause`)),[...k].sort());
  assert.deepEqual(await jalani('/programs?active=true',id=>v1(kunci,'PATCH',`/programs/${id}`,{active:false})),[...p].sort());
  const j:string[]=[];for(let i=0;i<5;i++)j.push((await v1(kunci,'POST','/classes',{title:`K${i}`,weekday:1+i,start_time:'10:00',student_ids:[m[0]]})).body.id);
  assert.deepEqual(await jalani('/classes?active=true',id=>v1(kunci,'PATCH',`/classes/${id}`,{active:false})),[...j].sort());
  const s=await c.ok('POST','/api/sesi',{judul:'S',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:m});
  for(const x of m)await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:x,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const lap=(await db.query<{id:string}>('SELECT id FROM laporan_bulanan WHERE lembaga_id=$1',[ctx.lembagaId])).rows.map(r=>r.id);
  assert.equal(lap.length,5);
  assert.deepEqual(await jalani('/reports?period=2026-12&status=draft',id=>v1(kunci,'POST',`/reports/${id}/approve`)),lap.sort());
});

test('paging of reports, tutor fees and tutors survives a rename, a fee that disappears and a tutor who leaves',async()=>{
  const c=await daftarLembaga(app),{kunci}=await buatKunci(c),ctx=await ctxOf(db,c,clock.now);
  const m:string[]=[];for(let i=0;i<4;i++)m.push((await v1(kunci,'POST','/students',{name:`Murid ${i}`,guardian:{name:'W',phone:`0812333311${10+i}`}})).body.id);
  const s=await c.ok('POST','/api/sesi',{judul:'S',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:m});
  for(const x of m)await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:x,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const jalani=async(u:string,idDari:(x:any)=>string,ubah:(id:string)=>Promise<unknown>)=>{
    const dapat:string[]=[];let kursor:string|null=null;
    do {
      const h:Jawab=await v1(kunci,'GET',`${u}limit=1${kursor?`&cursor=${kursor}`:''}`);
      assert.equal(h.status,200,`${u} ${JSON.stringify(h.body)}`);
      for(const x of h.body.data){dapat.push(idDari(x));await ubah(idDari(x));}
      kursor=h.body.next_cursor;
    } while(kursor);
    return dapat.sort();
  };
  assert.deepEqual(await jalani('/reports?period=2026-12&',x=>x.student.id,id=>v1(kunci,'PATCH',`/students/${id}`,{name:'Zzz'})),[...m].sort());
  const tutor:string[]=[];
  for(let i=0;i<4;i++){
    const id=(await db.query<{id:string}>(`INSERT INTO pengguna(nama,email) VALUES ($1,$2) RETURNING id`,[`Tutor ${i}`,`${randomUUID()}@contoh.test`])).rows[0]!.id;
    await db.query(`INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran,tarif_sesi) VALUES ($1,$2,'tutor',1000)`,[ctx.lembagaId,id]);
    const x=await c.ok('POST','/api/sesi',{judul:'T',tanggal:'2026-11-10',jamMulai:`0${i+1}:00`,muridIds:[m[0]],tutorId:id});
    await c.ok('POST',`/api/sesi/${x.id}/kehadiran`,{muridId:m[0],status:'hadir'});tutor.push(id);
  }
  assert.deepEqual(await jalani('/tutor-fees?period=2026-11&',x=>x.tutor.id,id=>db.query('UPDATE sesi SET dibatalkan_pada=now() WHERE tutor_id=$1',[id])),[...tutor].sort());
  assert.deepEqual((await v1(kunci,'GET','/tutor-fees?period=2026-11')).body.data,[]);
  assert.deepEqual((await jalani('/tutors?',x=>x.id,id=>id===ctx.penggunaId?Promise.resolve():db.query('UPDATE keanggotaan SET aktif=false WHERE lembaga_id=$1 AND pengguna_id=$2',[ctx.lembagaId,id]))).length,5);
  assert.deepEqual((await v1(kunci,'GET','/tutors')).body.data.map((t:any)=>t.id),[ctx.penggunaId]);
});

test('grades: the shared calculator, no final grade while incomplete, versions guard every score, and only published report cards leave',async()=>{
  const l=await lembaga(),c=l.c,kelas=(await c.ok('POST','/api/kelas-nilai',{nama:'8B',tahunAjaran:'2026/2027',semester:2})).id;
  await c.ok('POST',`/api/kelas-nilai/${kelas}/siswa`,{siswa:[{nama:'Budi',nis:'123',nisn:'0099887766',muridId:l.murid},{nama:'Tanpa Murid'}]});
  const mapel=(await c.ok('POST',`/api/kelas-nilai/${kelas}/mapel`,{nama:['IPA']})).ids[0];
  await c.ok('PUT',`/api/mapel-nilai/${mapel}/komponen`,{komponen:[{nama:'Harian',bobot:40,dihitung:true},{nama:'Akhir',bobot:60,dihitung:true}],hapusBerisi:true});
  const d=await v1(l.kunci,'GET',`/grade-classes/${kelas}`);
  assert.equal(d.status,200);assert.ok(!JSON.stringify(d.body).includes('0099887766'),'no national number');
  const [budi,lepas]=d.body.students,[harian,akhir]=d.body.subjects[0].components.map((k:any)=>k.assessments[0].id);
  assert.deepEqual([budi.student_id,budi.student_number,lepas.student_id],[l.murid,'123',null]);
  const simpan=(id:string,...grades:unknown[])=>v1(l.kunci,'POST',`/assessments/${id}/grades`,{grades});
  const g=(roster_id:string,score:number|null,version:number,remedial_score:number|null=null)=>({roster_id,score,remedial_score,version});
  assert.deepEqual((await simpan(harian,g(budi.roster_id,60,0,90),g(lepas.roster_id,80,0))).body.saved.map((s:any)=>s.version),[1,1]);
  const lembar=async()=>(await v1(l.kunci,'GET',`/grade-subjects/${mapel}/grades`)).body.students;
  assert.deepEqual([(await lembar())[0].final_grade,(await lembar())[0].incomplete_reason,(await lembar())[0].missing_count],[null,'missing_scores',1]);
  assert.deepEqual((await lembar())[0].scores,[{assessment_id:harian,score:60,remedial_score:90,version:1},{assessment_id:akhir,score:null,remedial_score:null,version:0}]);
  await simpan(akhir,g(budi.roster_id,80.5,0));
  // Remedial 90 counts up to the passing grade of 75: 75 x 40% + 80.5 x 60% = 78.3.
  const [b1,b2]=await lembar();
  assert.deepEqual([b1.final_grade,b1.letter,b1.passed,b1.incomplete_reason],[78,'C',true,null]);assert.equal(b2.final_grade,null);
  assert.deepEqual((await v1(l.kunci,'GET',`/grade-classes/${kelas}/grades`)).body.students.map((s:any)=>s.subjects[0].final_grade),[78,null]);

  // A teacher changes one score in the app: the program's older version loses, the other row is saved.
  await c.ok('PUT',`/api/mapel-nilai/${mapel}/nilai`,{sel:[{penilaianId:harian,siswaId:budi.roster_id,nilai:70,versi:1}]});
  const h=await simpan(harian,g(budi.roster_id,10,1),g(lepas.roster_id,81,1));
  assert.equal(h.status,200);
  assert.deepEqual(h.body,{assessment_id:harian,saved:[{roster_id:lepas.roster_id,version:2}],conflicts:[{roster_id:budi.roster_id,score:70,remedial_score:null,version:2}],skipped:[]});
  assert.equal((await lembar())[0].scores[0].score,70);
  assert.deepEqual((await simpan(harian,g(budi.roster_id,70,1))).body.conflicts,[],'the same value again is no conflict');
  const lebih=await simpan(harian,g(lepas.roster_id,50,2),g(budi.roster_id,101,2));
  assert.equal(lebih.status,400);assert.deepEqual([lebih.body.error.code,lebih.body.error.details],['score_above_maximum',{roster_id:budi.roster_id,maximum:100}]);
  assert.equal((await lembar())[1].scores[0].score,81,'nothing of it was saved');
  // Leaving the remedial score out must not empty it unnoticed.
  assert.deepEqual((await v1(l.kunci,'POST',`/assessments/${harian}/grades`,{grades:[{roster_id:budi.roster_id,score:1,version:2}]})).body.error.details.fields.map((f:any)=>f.path),['grades.0.remedial_score']);
  assert.equal((await simpan(harian,g(budi.roster_id,null,2,50))).status,400);
  assert.equal((await simpan(harian,g(budi.roster_id,70.123,2))).status,400);

  // Report cards: nothing before publishing, then the frozen content of the latest revision.
  await c.ok('PUT',`/api/siswa-nilai/${budi.roster_id}/deskripsi`,{mapelId:mapel,teks:'DESKRIPSI DRAF'});
  const kartu=async()=>(await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards`)).body.data;
  const baca=async()=>JSON.stringify([await kartu(),await lembar(),(await v1(l.kunci,'GET',`/grade-classes/${kelas}`)).body,(await v1(l.kunci,'GET',`/grade-classes/${kelas}/grades`)).body]);
  assert.deepEqual(await kartu(),[]);assert.ok(!(await baca()).includes('DESKRIPSI DRAF'));
  await c.ok('POST',`/api/kelas-nilai/${kelas}/terbit`,{izinkanBelumLengkap:true});
  const satu=(await kartu()).find((r:any)=>r.roster_id===budi.roster_id);
  assert.equal((await kartu()).find((r:any)=>r.roster_id===lepas.roster_id).student_id,null);
  assert.deepEqual([satu.revision,satu.student_id,satu.subjects[0].final_grade,satu.subjects[0].description,satu.complete],[1,l.murid,76,'DESKRIPSI DRAF',true]);
  await simpan(harian,g(budi.roster_id,100,2));await c.ok('PUT',`/api/siswa-nilai/${budi.roster_id}/deskripsi`,{mapelId:mapel,teks:'DRAF KEDUA'});
  assert.deepEqual((await v1(l.kunci,'GET',`/report-cards/${satu.id}`)).body,satu,'frozen');assert.ok(!(await baca()).includes('DRAF KEDUA'));
  await c.ok('POST',`/api/kelas-nilai/${kelas}/terbit`,{izinkanBelumLengkap:true});
  assert.equal((await v1(l.kunci,'GET',`/report-cards/${satu.id}`)).status,404,'an older revision');
  assert.equal((await kartu()).find((r:any)=>r.roster_id===budi.roster_id).revision,2);
  const hal=await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards?limit=1`);
  assert.equal((await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards?limit=1&cursor=${hal.body.next_cursor}`)).body.next_cursor,null);

  await c.ok('PATCH',`/api/kelas-nilai/${kelas}`,{aktif:false});
  assert.equal((await simpan(harian,g(budi.roster_id,1,3))).body.error.code,'grade_class_archived');
  assert.equal((await lembar())[0].final_grade,88);
});

test('report cards: the student they were published for, gone when withdrawn, back when published again',async()=>{
  const l=await lembaga(),c=l.c,kelas=(await c.ok('POST','/api/kelas-nilai',{nama:'9A',tahunAjaran:'2026/2027',semester:1})).id;
  await c.ok('POST',`/api/kelas-nilai/${kelas}/siswa`,{siswa:[{nama:'Budi',muridId:l.murid}]});
  await c.ok('POST',`/api/kelas-nilai/${kelas}/mapel`,{nama:['IPA']});
  const terbit=()=>c.ok('POST',`/api/kelas-nilai/${kelas}/terbit`,{izinkanBelumLengkap:true});
  const kartu=async()=>(await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards`)).body.data as any[];
  await terbit();
  const [satu]=await kartu();
  await c.ok('PATCH',`/api/siswa-nilai/${satu.roster_id}`,{muridId:null});
  assert.equal((await v1(l.kunci,'GET',`/grade-classes/${kelas}`)).body.students[0].student_id,null);
  assert.equal((await kartu())[0].student_id,l.murid,'not the link of today');
  assert.equal((await v1(l.kunci,'GET',`/report-cards/${satu.id}`)).body.student_id,l.murid);
  await c.ok('POST',`/api/siswa-nilai/${satu.roster_id}/tarik`);
  assert.deepEqual(await kartu(),[]);
  assert.equal((await v1(l.kunci,'GET',`/report-cards/${satu.id}`)).status,404);
  assert.equal((await v1(l.kunci,'GET','/grade-classes')).body.data.find((k:any)=>k.id===kelas).published_count,0);
  await c.ok('POST',`/api/kelas-nilai/${kelas}/terbit`,{terbitUlang:[satu.roster_id],izinkanBelumLengkap:true});
  const [dua]=await kartu();
  assert.deepEqual([dua.revision,dua.student_id],[2,null]);
});

test('paging report cards goes on when the last card of a page is withdrawn, or its student leaves, in between',async()=>{
  const l=await lembaga(),c=l.c,kelas=(await c.ok('POST','/api/kelas-nilai',{nama:'9C',tahunAjaran:'2026/2027',semester:1})).id;
  await c.ok('POST',`/api/kelas-nilai/${kelas}/siswa`,{siswa:['Ani','Budi','Cici','Dodi'].map(nama=>({nama}))});
  await c.ok('POST',`/api/kelas-nilai/${kelas}/mapel`,{nama:['IPA']});
  await c.ok('POST',`/api/kelas-nilai/${kelas}/terbit`,{izinkanBelumLengkap:true});
  const hal=(kursor:string|null)=>v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards?limit=1${kursor?`&cursor=${kursor}`:''}`);
  const semua=(await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards`)).body.data.map((r:any)=>r.roster_id);
  const satu=await hal(null);
  await c.ok('POST',`/api/siswa-nilai/${semua[0]}/tarik`);
  const dua=await hal(satu.body.next_cursor);
  assert.equal(dua.status,200,JSON.stringify(dua.body));assert.equal(dua.body.data[0].roster_id,semua[1]);
  await c.ok('DELETE',`/api/siswa-nilai/${semua[1]}`);
  const tiga=await hal(dua.body.next_cursor);
  assert.equal(tiga.status,200,JSON.stringify(tiga.body));assert.deepEqual(tiga.body.data.map((r:any)=>r.roster_id),[semua[2]]);
  const lain=await lembaga();
  assert.equal((await v1(l.kunci,'GET',`/grade-classes/${kelas}/report-cards?cursor=${Buffer.from(lain.internal['siswa-nilai']!).toString('base64url')}`)).body.error.code,'invalid_cursor');
});

test('saving scores: rows that left the class are skipped, the rest is saved, unknown ids stay a 404; a key acts as the owner',async()=>{
  const l=await lembaga(),lain=await lembaga(),c=l.c,kelas=(await c.ok('POST','/api/kelas-nilai',{nama:'9B',tahunAjaran:'2026/2027',semester:1})).id;
  await c.ok('POST',`/api/kelas-nilai/${kelas}/siswa`,{siswa:['Ani','Budi','Cici'].map(nama=>({nama}))});
  await c.ok('POST',`/api/kelas-nilai/${kelas}/mapel`,{nama:['IPA']});
  // Assigned to a tutor: the key is not the tutor.
  await c.ok('PUT',`/api/kelas-nilai/${kelas}/tutor`,{tutorIds:[l.tutor]});
  const d=(await v1(l.kunci,'GET',`/grade-classes/${kelas}`)).body,id=d.subjects[0].components[0].assessments[0].id,[a,b,x]=d.students.map((s:any)=>s.roster_id);
  const simpan=(...r:Array<[string,number]>)=>v1(l.kunci,'POST',`/assessments/${id}/grades`,{grades:r.map(([roster_id,version])=>({roster_id,score:80,remedial_score:null,version}))});
  assert.equal((await simpan([a,0])).status,200);
  await c.ok('DELETE',`/api/siswa-nilai/${a}`);await c.ok('DELETE',`/api/siswa-nilai/${b}`); // with and without a grade
  const h=await simpan([a,1],[b,0],[x,0]);
  assert.equal(h.status,200);
  assert.deepEqual(h.body,{assessment_id:id,saved:[{roster_id:x,version:1}],conflicts:[],skipped:[a,b]});
  const asing=await simpan([x,1],[lain.internal['siswa-nilai']!,0]),takAda=await simpan([x,1],[randomUUID(),0]);
  assert.deepEqual([asing.status,takAda.status],[404,404]);
  assert.deepEqual({...asing.body.error,request_id:0},{...takAda.body.error,request_id:0},'another institution looks like nobody');
});

test('updated_since also notices a new sibling and a renamed guardian',async()=>{
  const l=await lembaga();
  const lalu=(await v1(l.kunci,'GET',`/guardians/${l.ids.guardians}`)).body.updated_at;
  await new Promise(r=>setTimeout(r,15));
  const adik=(await v1(l.kunci,'POST','/students',{name:'Adik',guardian_id:l.ids.guardians})).body;
  const wali=(await v1(l.kunci,'GET',`/guardians?updated_since=${new Date(Date.parse(lalu)+1).toISOString()}`)).body.data;
  assert.deepEqual(wali.map((w:any)=>[w.id,w.student_ids.includes(adik.id)]),[[l.ids.guardians,true]]);
  await new Promise(r=>setTimeout(r,15));
  await v1(l.kunci,'PATCH',`/guardians/${l.ids.guardians}`,{name:'Nama Baru'});
  const murid=(await v1(l.kunci,'GET',`/students?updated_since=${new Date(Date.parse(adik.updated_at)+1).toISOString()}`)).body.data;
  assert.deepEqual(murid.map((m:any)=>[m.id,m.guardian.name]).sort(),[[adik.id,'Nama Baru'],[l.murid,'Nama Baru']].sort());
});

test('a key is shown once, stored as a hash, listed without itself, and dies when revoked, expired or its maker is no longer the owner',async()=>{
  const c=await daftarLembaga(app),ctx=await ctxOf(db,c,clock.now);
  const k=await buatKunci(c,['students:read'],{berlakuHari:7});
  assert.match(k.kunci,/^bd_live_[0-9a-f]{48}$/);
  const isiDb=JSON.stringify([(await db.query('SELECT * FROM kunci_api WHERE id=$1',[k.id])).rows,(await db.query('SELECT * FROM audit_log WHERE lembaga_id=$1',[ctx.lembagaId])).rows]);
  assert.ok(!isiDb.includes(k.kunci.slice(12)));
  assert.ok(!JSON.stringify(await c.ok('GET','/api/kunci-api')).includes(k.kunci.slice(12)));
  assert.equal((await v1(k.kunci,'GET','/students')).status,200);
  // last-used is written, but not again within minutes.
  const pakai=async()=>(await db.query<{t:Date}>('SELECT terakhir_dipakai_pada AS t FROM kunci_api WHERE id=$1',[k.id])).rows[0]!.t.toISOString();
  const t0=await pakai();
  clock.set('2026-12-09T03:04:00Z');await v1(k.kunci,'GET','/students');assert.equal(await pakai(),t0);
  clock.set('2026-12-09T03:06:00Z');await v1(k.kunci,'GET','/students');assert.notEqual(await pakai(),t0);
  clock.set('2026-12-16T03:00:01Z');
  assert.equal((await v1(k.kunci,'GET','/students')).body.error.code,'key_expired');
  clock.set('2026-12-09T03:00:00Z');

  const k2=await buatKunci(c);
  await db.query(`UPDATE keanggotaan SET peran='admin' WHERE lembaga_id=$1 AND pengguna_id=$2`,[ctx.lembagaId,ctx.penggunaId]);
  assert.equal((await v1(k2.kunci,'GET','/students')).body.error.code,'key_owner_changed');
  assert.equal((await c.req('GET','/api/kunci-api')).status,403,'keys are the owner\'s only');
  assert.equal((await c.req('POST','/api/kunci-api',{nama:'X',cakupan:['students:read']})).status,403);
  await db.query(`UPDATE keanggotaan SET peran='owner',aktif=false WHERE lembaga_id=$1 AND pengguna_id=$2`,[ctx.lembagaId,ctx.penggunaId]);
  assert.equal((await v1(k2.kunci,'GET','/students')).body.error.code,'key_owner_changed');
  await db.query(`UPDATE keanggotaan SET aktif=true WHERE lembaga_id=$1 AND pengguna_id=$2`,[ctx.lembagaId,ctx.penggunaId]);
  assert.equal((await v1(k2.kunci,'GET','/students')).status,200);

  await c.ok('POST',`/api/kunci-api/${k2.id}/cabut`);
  const h=await v1(k2.kunci,'GET','/students');
  assert.equal(h.status,401);assert.equal(h.body.error.code,'key_revoked');assert.equal(h.kepala['www-authenticate'],'Bearer');
  assert.equal((await c.req('POST',`/api/kunci-api/${k2.id}/cabut`)).status,404);
  assert.deepEqual((await db.query<{aksi:string}>(`SELECT aksi FROM audit_log WHERE lembaga_id=$1 AND aksi LIKE 'kunci_api.%' ORDER BY id`,[ctx.lembagaId])).rows.map(r=>r.aksi),['kunci_api.dibuat','kunci_api.dibuat','kunci_api.dicabut']);
});

test('at most 20 working keys per institution',async()=>{
  const c=await daftarLembaga(app);
  for(let i=0;i<20;i++)await buatKunci(c,['students:read']);
  const h=await c.req('POST','/api/kunci-api',{nama:'X',cakupan:['students:read']});
  assert.equal(h.status,409);assert.equal(h.body.error,'BATAS_KUNCI_API');
});

test('no keys or webhooks in a demo institution',async()=>{
  const c=await daftarLembaga(app),ctx=await ctxOf(db,c,clock.now),k=await buatKunci(c);
  await db.query('UPDATE lembaga SET demo=true WHERE id=$1',[ctx.lembagaId]);
  for(const [u,b] of [['/api/kunci-api',{nama:'X',cakupan:['students:read']}],['/api/webhook',{url:'https://a.bimbel-contoh.com/x',peristiwa:['student.created']}]] as const)
    assert.equal((await c.req('POST',u,b)).body.error,'TIDAK_DI_DEMO');
  assert.equal((await v1(k.kunci,'GET','/students')).status,401);
});

test('with billing on: Pro to make a key, and Pro again at every request',async()=>{
  const c=await daftarLembaga(bayar.app),ctx=await ctxOf(db,c,clock.now);
  assert.equal((await c.req('POST','/api/kunci-api',{nama:'X',cakupan:['students:read']})).body.error,'FITUR_PRO');
  assert.equal((await c.ok('GET','/api/kunci-api')).boleh,false);
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan) VALUES ($1,'pro','2026-11-09','2026-12-09T12:00:00Z','test grant')`,[ctx.penggunaId]);
  const k=await buatKunci(c);
  assert.equal((await v1(k.kunci,'GET','/students',undefined,{},bayar.app)).status,200);
  bayar.clock.set('2026-12-13T00:00:00Z'); // past the grace period
  const h=await v1(k.kunci,'GET','/students',undefined,{},bayar.app);
  assert.equal(h.status,403);assert.equal(h.body.error.code,'plan_required');
  await c.ok('POST',`/api/kunci-api/${k.id}/cabut`); // revoking never needs the plan
  bayar.clock.set('2026-12-09T03:00:00Z');
});

test('a cookie opens nothing under /api/v1, a key opens nothing outside it, and browsers are refused',async()=>{
  const l=await lembaga();
  const cookie=await v1(null,'GET','/students',undefined,{cookie:l.c.cookie});
  assert.equal(cookie.status,401);assert.equal(cookie.body.error.code,'missing_key');
  for(const u of ['/api/murid','/api/kunci-api','/api/tagihan','/api/v1x/students','/api//v1/students']){
    const h=await app.inject({method:'GET',url:u,headers:{authorization:`Bearer ${l.kunci}`}});
    assert.ok([401,404].includes(h.statusCode),`${u} -> ${h.statusCode}`);
  }
  assert.equal((await app.inject({method:'POST',url:'/api/murid',headers:{authorization:`Bearer ${l.kunci}`,'content-type':'application/json'},payload:'{}'})).statusCode,401);
  // An escaped spelling of the address is the same route with the same rules.
  assert.equal((await app.inject({method:'GET',url:'/api/%761/students',headers:{cookie:l.c.cookie}})).statusCode,401);
  for(const tanda of [{origin:'https://dashboard-saya.com'},{origin:'http://localhost:5173'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-origin'}] as Record<string,string>[]){
    const h=await v1(l.kunci,'GET','/students',undefined,tanda);
    assert.equal(h.status,403);assert.equal(h.body.error.code,'browser_not_allowed');
    assert.deepEqual(Object.keys(h.kepala).filter(k=>k.startsWith('access-control')),[]);
  }
  const pra=await app.inject({method:'OPTIONS',url:'/api/v1/students',headers:{origin:'https://x.com','access-control-request-method':'GET'}});
  assert.equal(pra.statusCode,403);assert.equal(pra.headers['access-control-allow-origin'],undefined);
});

test('errors have one shape, name public fields, and never repeat the key',async()=>{
  const l=await lembaga();
  const bentuk=(h:Jawab,status:number,code:string)=>{
    assert.equal(h.status,status,JSON.stringify(h.body));assert.equal(h.body.error.code,code);assert.ok(h.body.error.message);
    assert.equal(h.body.error.request_id,h.kepala['x-request-id']);assert.ok(!JSON.stringify(h.body).includes(l.kunci));return h.body.error;
  };
  bentuk(await v1(l.kunci,'GET','/tidak-ada'),404,'not_found');
  bentuk(await v1(null,'GET','/students'),401,'missing_key');
  bentuk(await v1(l.kunci.slice(0,-1),'GET','/students'),401,'invalid_key');
  assert.deepEqual(bentuk(await v1(l.kunci,'POST','/students',{name:'',guardian:{name:'Ibu',phone:'123'}}),400,'invalid_request').details.fields.map((f:any)=>f.path),['name','guardian.phone']);
  bentuk(await v1(l.kunci,'POST','/students',{name:'X'}),400,'invalid_request');
  bentuk(await v1(l.kunci,'GET','/students?limt=5'),400,'invalid_request');
  bentuk(await v1(l.kunci,'GET','/students?limit=101'),400,'invalid_request');
  bentuk(await v1(l.kunci,'GET','/students?cursor=xx'),400,'invalid_cursor');
  bentuk(await v1(l.kunci,'GET','/sessions?from=2026-01-01&to=2026-03-01'),400,'date_out_of_range');
  assert.equal(bentuk(await v1(l.kunci,'POST','/payments',{invoice_id:l.ids.invoices,amount:900000,method:'cash'}),400,'amount_exceeds_balance').details.balance,399000);
  bentuk(await v1(l.kunci,'POST','/invoices',{student_id:l.murid,type:'books',description:'x',amount:10,discount:{amount:20}}),400,'discount_exceeds_amount');
  bentuk(await v1(l.kunci,'POST',`/sessions/${l.ids.sessions}/cancel`),409,'session_has_attendance');
  const rusak=await app.inject({method:'POST',url:'/api/v1/students',headers:{authorization:`Bearer ${l.kunci}`,'content-type':'application/json'},payload:'{rusak'});
  assert.equal(rusak.json().error.code,'invalid_json');
  const teks=await app.inject({method:'POST',url:'/api/v1/students',headers:{authorization:`Bearer ${l.kunci}`,'content-type':'text/plain'},payload:'halo'});
  assert.equal(teks.statusCode,415);assert.equal(teks.json().error.code,'unsupported_media_type');
});

test('a payment method added later (online, or one nobody has named yet) never breaks an answer, and cannot be recorded by hand',async()=>{
  const l=await lembaga();
  await db.query('ALTER TABLE pembayaran DROP CONSTRAINT IF EXISTS pembayaran_metode_check');
  for(const [dalam,luar] of [['online','online'],['dompet_baru','other']]){
    // Payments are append-only: a row of its own, the way the gateway will write one.
    const id=(await db.query<{id:string}>(`INSERT INTO pembayaran(lembaga_id,tagihan_id,nomor,jumlah,metode,dibayar_pada) SELECT lembaga_id,tagihan_id,$2,1,$3,dibayar_pada FROM pembayaran WHERE id=$1 RETURNING id`,
      [l.ids.payments,`KW-UJI-${dalam}`,dalam])).rows[0]!.id;
    assert.equal((await v1(l.kunci,'GET',`/payments/${id}`)).body.method,luar);
    assert.equal((await v1(l.kunci,'GET','/payments')).body.data.find((p:any)=>p.id===id).method,luar);
  }
  assert.deepEqual(perMetode({tunai:1,transfer:2,online:3,lain:4,dompet_baru:5}),{cash:1,transfer:2,online:3,other:9});
  const h=await v1(l.kunci,'POST','/payments',{invoice_id:l.ids.invoices,amount:1,method:'online'});assert.equal(h.status,400);assert.equal(h.body.error.code,'invalid_request');
});

test('lists: pages join up without gaps or repeats, and filters filter',async()=>{
  const c=await daftarLembaga(app),{kunci}=await buatKunci(c);
  const buat=async(i:number)=>(await v1(kunci,'POST','/students',{name:`Murid ${i}`,guardian:{name:`Wali ${i}`,phone:`08123456${String(1000+i)}`}})).body.id as string;
  const ids:string[]=[];
  for(let i=0;i<7;i++)ids.push(await buat(i));
  const semua=async(u:string,limit:number)=>{
    const out:string[]=[];let cursor:string|null=null;
    do {const h:Jawab=await v1(kunci,'GET',`${u}${u.includes('?')?'&':'?'}limit=${limit}${cursor?`&cursor=${cursor}`:''}`);assert.equal(h.status,200);assert.ok(h.body.data.length<=limit);out.push(...h.body.data.map((x:any)=>x.id));cursor=h.body.next_cursor;} while(cursor);
    return out;
  };
  for(const n of [1,3,7,100])assert.deepEqual(await semua('/students',n),[...ids].reverse());
  assert.equal((await semua('/guardians',2)).length,7);
  await v1(kunci,'PATCH',`/students/${ids[2]}`,{active:false,stop_reason:'moved'});
  assert.deepEqual(await semua('/students?active=false',2),[ids[2]]);
  assert.equal((await db.query(`SELECT 1 FROM murid_berhenti WHERE murid_id=$1 AND alasan='pindah'`,[ids[2]])).rowCount,1);
  assert.deepEqual(await semua('/students?q=murid%203',2),[ids[3]]);
  assert.deepEqual(await semua('/students?q=%25',2),[],'% is a letter here, not a wildcard');
  const batas=(await v1(kunci,'GET',`/students/${ids[2]}`)).body.updated_at;
  assert.deepEqual(await semua(`/students?updated_since=${batas}`,2),[ids[2]]);
  // Invoices: a status filter is derived, so pages are filled across portions.
  const t:string[]=[];
  for(const [i,m] of ids.entries()){if(i===2)continue;clock.set(`2026-12-09T03:00:0${i}Z`);t.push((await v1(kunci,'POST','/invoices',{student_id:m,type:'books',description:`B${i}`,amount:1000*(i+1)})).body.id);}
  await v1(kunci,'POST','/payments',{invoice_id:t[0],amount:1000,method:'cash'});
  await v1(kunci,'POST','/payments',{invoice_id:t[3],amount:1,method:'cash'});
  await v1(kunci,'POST',`/invoices/${t[5]}/cancel`);
  assert.deepEqual(await semua('/invoices',2),[...t].reverse());
  assert.deepEqual(await semua('/invoices?status=open',1),[t[4],t[3],t[2],t[1]]);
  assert.deepEqual(await semua('/invoices?status=partial',5),[t[3]]);
  assert.deepEqual(await semua('/invoices?status=paid',5),[t[0]]);
  assert.deepEqual(await semua('/invoices?status=cancelled',5),[t[5]]);
  assert.equal((await semua('/payments',1)).length,2);
  assert.deepEqual(await semua('/payments?from=2026-12-10',1),[]);
});

test('sessions: weekly classes appear for the dates asked, attendance follows the package rules',async()=>{
  const l=await lembaga();
  const minggu=(await v1(l.kunci,'GET','/sessions?from=2026-12-14&to=2026-12-20')).body.data;
  assert.deepEqual(minggu.map((s:any)=>[s.title,s.date,s.start_time]),[['Nanti','2026-12-16','10:00'],['Mat Budi','2026-12-16','16:00']]);
  const hariIni=(await v1(l.kunci,'GET','/sessions')).body.data;
  assert.deepEqual(hariIni.map((s:any)=>s.date),['2026-12-09','2026-12-09']);
  assert.equal(hariIni[0].recorded_count,1);
  const kelas=hariIni[1].id;
  const h=await v1(l.kunci,'POST',`/sessions/${kelas}/attendance`,{student_id:l.murid,status:'present'});
  assert.equal(h.body.package.remaining_sessions,6);
  assert.equal((await v1(l.kunci,'POST',`/sessions/${kelas}/attendance`,{student_id:l.murid,status:'excused'})).body.package,null);
  assert.equal((await v1(l.kunci,'GET',`/packages/${l.ids.packages}`)).body.remaining_sessions,7);
  assert.equal((await v1(l.kunci,'POST',`/sessions/${minggu[0].id}/attendance`,{student_id:l.murid,status:'present'})).body.error.code,'session_in_future');
});

test('reading past dates never makes sessions; from today on the weekly classes appear',async()=>{
  const l=await lembaga();
  await db.query(`UPDATE jadwal SET berlaku_mulai='2026-11-01' WHERE lembaga_id=$1`,[l.ctx.lembagaId]);
  const jumlah=async()=>(await db.query<{n:number}>(`SELECT count(*)::int AS n FROM sesi WHERE lembaga_id=$1 AND tanggal<'2026-12-09'`,[l.ctx.lembagaId])).rows[0]!.n;
  const awal=await jumlah();
  const h=await v1(l.kunci,'GET','/sessions?from=2026-11-20&to=2026-12-16');
  assert.equal(await jumlah(),awal);
  assert.ok(h.body.data.some((s:any)=>s.date==='2026-12-16'));
});

test('Idempotency-Key: the first answer again, another body refused, one row when many arrive at once, per key, and a failure is not kept',async()=>{
  const l=await lembaga(),lain=(await buatKunci(l.c)).kunci;
  const hitung=async()=>(await db.query<{n:number}>('SELECT count(*)::int AS n FROM pembayaran WHERE lembaga_id=$1',[l.ctx.lembagaId])).rows[0]!.n;
  const awal=await hitung(),isi={invoice_id:l.ids.invoices,amount:5000,method:'cash'};
  const satu=await v1(l.kunci,'POST','/payments',isi,{'idempotency-key':'bayar-1'});
  const dua=await v1(l.kunci,'POST','/payments',isi,{'idempotency-key':'bayar-1'});
  assert.equal(satu.status,201);assert.equal(dua.status,201);assert.deepEqual(dua.body,satu.body);
  assert.equal(dua.kepala['idempotent-replayed'],'true');assert.equal(satu.kepala['idempotent-replayed'],undefined);
  assert.equal(await hitung(),awal+1);
  const beda=await v1(l.kunci,'POST','/payments',{...isi,amount:6000},{'idempotency-key':'bayar-1'});
  assert.equal(beda.status,422);assert.equal(beda.body.error.code,'idempotency_key_reused');
  assert.equal((await v1(l.kunci,'POST','/invoices',{student_id:l.murid,type:'books',description:'x',amount:1},{'idempotency-key':'bayar-1'})).status,422);
  const ramai=await Promise.all(Array.from({length:8},()=>v1(l.kunci,'POST','/payments',isi,{'idempotency-key':'ramai'})));
  assert.deepEqual([...new Set(ramai.map(r=>r.status))],[201]);
  assert.equal(new Set(ramai.map(r=>r.body.id)).size,1);
  assert.equal(await hitung(),awal+2);
  assert.notEqual((await v1(lain,'POST','/payments',isi,{'idempotency-key':'ramai'})).body.id,ramai[0]!.body.id,'keys do not share');
  // Refused writes keep nothing, neither the answer nor a half-done change.
  assert.equal((await v1(l.kunci,'POST','/payments',{...isi,amount:99_000_000},{'idempotency-key':'gagal'})).status,400);
  assert.equal((await v1(l.kunci,'POST','/payments',isi,{'idempotency-key':'gagal'})).status,201);
  assert.equal((await v1(l.kunci,'POST','/payments',isi,{'idempotency-key':'ada spasi'})).body.error.code,'invalid_idempotency_key');
  const {hapusIdempotensiLama}=await import('../packages/modules/src/kunci-api.js');
  assert.equal(await hapusIdempotensiLama(db,clock.now()),0);
  assert.ok(await hapusIdempotensiLama(db,new Date(clock.now().getTime()+25*3600_000))>=3);
});

test('rate limit: headers on every answer, 429 with Retry-After, each key on its own, and it opens again',async()=>{
  const x=testApi(db,{...opsi,batasApiPerMenit:3});
  await x.app.ready();
  const c=await daftarLembaga(x.app),a=await buatKunci(c),b=await buatKunci(c);
  const sisa:unknown[]=[];
  for(let i=0;i<3;i++){const h=await v1(a.kunci,'GET','/institution',undefined,{},x.app);assert.equal(h.status,200);sisa.push(h.kepala['ratelimit-remaining']);assert.equal(h.kepala['ratelimit-limit'],'3');}
  assert.deepEqual(sisa,['2','1','0']);
  const h=await v1(a.kunci,'GET','/institution',undefined,{},x.app);
  assert.equal(h.status,429);assert.equal(h.body.error.code,'rate_limited');assert.equal(h.kepala['retry-after'],'60');
  assert.equal((await v1(b.kunci,'GET','/institution',undefined,{},x.app)).status,200);
  x.clock.set('2026-12-09T03:01:00Z');
  assert.equal((await v1(a.kunci,'GET','/institution',undefined,{},x.app)).status,200);
});

test('bad keys are limited per address, and a good key from that address still works',async()=>{
  const x=testApi(db,opsi);await x.app.ready();
  const {kunci}=await buatKunci(await daftarLembaga(x.app));
  const palsu=`bd_live_${randomBytes(24).toString('hex')}`;
  for(let i=0;i<BATAS_KUNCI_SALAH;i++)assert.equal((await v1(palsu,'GET','/students',undefined,{},x.app)).status,401);
  const h=await v1(palsu,'GET','/students',undefined,{},x.app);
  assert.equal(h.status,429);assert.equal(h.body.error.code,'too_many_bad_keys');assert.equal(h.kepala['retry-after'],'900');
  assert.equal((await v1(kunci,'GET','/students',undefined,{},x.app)).status,200);
});

test('an unexpected failure says nothing about its cause and is logged without the key',async()=>{
  const l=await lembaga(),asli=console.error,log:string[]=[];
  console.error=(...a:unknown[])=>{log.push(a.map(x=>x instanceof Error?`${x.stack}`:String(x)).join(' '));};
  try {
    await db.query('ALTER TABLE program RENAME COLUMN harga TO harga_x');
    const h=await v1(l.kunci,'GET','/programs');
    assert.equal(h.status,500);assert.equal(h.body.error.code,'internal_error');assert.ok(!JSON.stringify(h.body).includes('harga'));
    assert.ok(log.some(x=>x.includes(h.body.error.request_id)));assert.ok(!log.join().includes(l.kunci));
  } finally {console.error=asli;await db.query('ALTER TABLE program RENAME COLUMN harga_x TO harga');}
  assert.equal((await v1(l.kunci,'GET',`/programs/${randomUUID()}`)).status,404);
});

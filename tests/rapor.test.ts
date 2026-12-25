import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga } from './helpers.js';
import { deskripsiCocok,deskripsiTemplat } from '../packages/modules/src/rapor.js';
import { hitungNilai } from '../packages/shared/src/nilai.js';
import { tambahKredit } from '../packages/modules/src/kredit.js';
import { randomBytes } from 'node:crypto';
import { Brankas } from '../packages/modules/src/rahasia.js';
import type { Transport } from '../packages/ai/src/penyedia.js';
import { withTransaction } from '../packages/database/src/client.js';

const db=await freshDb();
const dipanggil:Array<{system:string;user:string}>=[];
let jawabAi:(()=>string|null)=()=>null;
const penulisSoal=async(p:{system:string;user:string})=>{dipanggil.push(p);return jawabAi();};
const {app,clock}=testApi(db,{penulisSoal});
const berbayar=testApi(db,{penulisSoal,berbayar:true});
const tanpaAi=testApi(db);
await Promise.all([app.ready(),berbayar.app.ready(),tanpaAi.app.ready()]);
after(()=>db.end());

type C=Awaited<ReturnType<typeof daftarLembaga>>;
const NILAI=[80,75,90,78,84];
/** A class with one subject, every student graded as in NILAI plus their position. */
async function kelasIsi(c:C,siswa:Array<{nama:string;muridId?:string}>=[{nama:'Andi Saputra'},{nama:'Budi Santoso'}]) {
  const {id}=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1,waliKelas:'Bu Sari'});
  await c.ok('POST',`/api/kelas-nilai/${id}/siswa`,{siswa});
  await c.ok('POST',`/api/kelas-nilai/${id}/mapel`,{nama:['Matematika'],kkm:75});
  const k=await c.ok('GET',`/api/kelas-nilai/${id}`);
  const p=k.mapel[0].komponen.map((x:any)=>x.penilaian[0].id) as string[],s=k.siswa.map((x:any)=>x.id) as string[];
  await c.ok('PUT',`/api/mapel-nilai/${k.mapel[0].id}/nilai`,{sel:p.flatMap((penilaianId,i)=>s.map((siswaId,j)=>({penilaianId,siswaId,nilai:NILAI[i]!+j,versi:0})))});
  return {id:id as string,m:k.mapel[0],p,s};
}
const kosong={sikapPredikat:null,sikapDeskripsi:null,sakit:null,izin:null,alpa:null,ekskul:[],catatan:null,versi:0};

test('the template description states only facts, in both languages, and nothing while incomplete',()=>{
  const skema={kkm:75,ambang:{a:90,b:80,c:70},aturanRemedial:'maks_kkm' as const,komponen:[{id:'a',nama:'PR',bobot:50,dihitung:true,penilaian:[{id:'1',nama:'PR 1',maks:100}]},{id:'b',nama:'UH',bobot:50,dihitung:true,penilaian:[{id:'2',nama:'UH 1',maks:100}]}]};
  const h=(a:number|null,b:number)=>hitungNilai(skema,id=>({nilai:id==='1'?a:b,remedial:null}));
  assert.equal(deskripsiTemplat('Andi Saputra','IPA',75,h(90.5,70),'id'),'Andi mencapai nilai 80 dan memenuhi batas tuntas 75 untuk IPA. Hasil terbaik pada PR (90,5). Masih perlu latihan pada UH (70).');
  assert.equal(deskripsiTemplat('Andi Saputra','Science',75,h(60,60),'en'),'Andi earned 60 and has not yet met the passing grade of 75 for Science.');
  assert.equal(deskripsiTemplat('Andi','IPA',75,h(null,70),'id'),null);
  assert.equal(deskripsiCocok('Nilai 81 dan 90,5',{a:81,b:90.5}),true);
  assert.equal(deskripsiCocok('Nilai 8',{a:81}),false);
});

test('publishing freezes the report; a change makes revision 2 and revision 1 stays as it was',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasIsi(c);
  let d=await c.ok('GET',`/api/kelas-nilai/${id}/rapor`);
  assert.equal(d.siswa[0].isi.mapel[0].akhir,81);assert.equal(d.siswa[0].isi.mapel[0].predikat,'B');assert.equal(d.siswa[0].terbit,null);
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{}),{terbit:2,tetap:0,ditarik:0});
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{}),{terbit:0,tetap:2,ditarik:0},'nothing changed: no new revision');
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[4],siswaId:s[0],nilai:100,versi:1}]});
  d=await c.ok('GET',`/api/kelas-nilai/${id}/rapor`);
  assert.equal(d.siswa[0].terbit.berubah,true);assert.equal(d.siswa[1].terbit.berubah,false);
  assert.equal((await c.ok('GET',`/api/kelas-nilai/${id}/cetak`))[0].isi.mapel[0].akhir,81,'print shows what was published');
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{siswaIds:[s[0]]}),{terbit:1,tetap:0,ditarik:0});
  const rev=await c.ok('GET',`/api/siswa-nilai/${s[0]}/rapor`);
  assert.deepEqual(rev.map((r:any)=>r.revisi),[2,1]);
  assert.equal((await c.ok('GET',`/api/rapor-nilai/${rev[1].id}`)).isi.mapel[0].akhir,81);
  const baru=await c.ok('GET',`/api/rapor-nilai/${rev[0].id}`);
  assert.equal(baru.isi.mapel[0].akhir,86);assert.equal(baru.terbaru,true);
  await assert.rejects(db.query(`UPDATE rapor SET isi='{}'`));
  await assert.rejects(db.query('DELETE FROM rapor'));
  // Renaming or removing things later does not reach into a published report.
  await c.ok('PATCH',`/api/siswa-nilai/${s[1]}`,{nama:'Nama Baru'});
  await c.ok('DELETE',`/api/mapel-nilai/${m.id}`);
  const cetak=await c.ok('GET',`/api/kelas-nilai/${id}/cetak`);
  assert.equal(cetak[1].isi.siswa.nama,'Budi Santoso');assert.equal(cetak[1].isi.mapel.length,1);
});

test('publishing is refused for wrong weights, missing grades and an empty class; missing can be accepted',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasIsi(c);
  const komponen=m.komponen.map((k:any)=>({id:k.id,nama:k.nama,bobot:k.bobot,dihitung:k.dihitung}));
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/komponen`,{komponen:[{...komponen[0],bobot:25},...komponen.slice(1)]});
  let r=await c.req('POST',`/api/kelas-nilai/${id}/terbit`,{izinkanBelumLengkap:true});
  assert.equal(r.status,409);assert.deepEqual(r.body,{error:'BOBOT_BELUM_100',detail:{mapel:['Matematika']}});
  assert.deepEqual((await c.ok('GET',`/api/kelas-nilai/${id}/rapor`)).bobotSalah,['Matematika']);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/komponen`,{komponen});
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:null,versi:1}]});
  r=await c.req('POST',`/api/kelas-nilai/${id}/terbit`,{});
  assert.deepEqual(r.body,{error:'NILAI_BELUM_LENGKAP',detail:{siswa:1}});
  assert.equal((await c.ok('GET',`/api/kelas-nilai/${id}/cetak`)).length,0,'all or nothing');
  await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{izinkanBelumLengkap:true});
  const x=(await c.ok('GET',`/api/kelas-nilai/${id}/cetak`))[0].isi;
  assert.equal(x.mapel[0].akhir,null);assert.equal(x.lengkap,false);assert.equal(x.mapel[0].deskripsi,null);
  const {id:k2}=await c.ok('POST','/api/kelas-nilai',{nama:'7B',tahunAjaran:'2026/2027',semester:1});
  assert.equal((await c.req('POST',`/api/kelas-nilai/${k2}/terbit`,{})).body.error,'KELAS_KOSONG');
});

test('conduct, absences, extracurriculars and the note reach the report; conflicts are returned',async()=>{
  const c=await daftarLembaga(app);
  const {id,s}=await kelasIsi(c);
  const isi={sikapPredikat:'A',sikapDeskripsi:'Santun.',sakit:2,izin:0,alpa:null,ekskul:[{nama:'Pramuka',keterangan:'Aktif'}],catatan:'Pertahankan.'};
  assert.deepEqual((await c.ok('PUT',`/api/kelas-nilai/${id}/catatan`,{catatan:[{siswaId:s[0],...isi,versi:0}]})).tersimpan,[{siswaId:s[0],versi:1}]);
  const r=await c.ok('PUT',`/api/kelas-nilai/${id}/catatan`,{catatan:[{siswaId:s[0],...isi,sakit:3,versi:0},{siswaId:s[1],...kosong,izin:1}]});
  assert.equal(r.bentrok.length,1);assert.equal(r.bentrok[0].sakit,2);assert.equal(r.tersimpan[0].siswaId,s[1]);
  const x=(await c.ok('GET',`/api/kelas-nilai/${id}/rapor`)).siswa[0].isi;
  assert.deepEqual(x.sikap,{predikat:'A',deskripsi:'Santun.'});assert.deepEqual(x.hadir,{sakit:2,izin:0,alpa:null});
  assert.deepEqual(x.ekskul,[{nama:'Pramuka',keterangan:'Aktif'}]);assert.equal(x.catatan,'Pertahankan.');
  assert.equal(x.mapel[0].akhir,81,'conduct is separate from the academic grade');
});

test('a description of the teacher\'s own is used, flagged when its numbers no longer match, and can be reset',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasIsi(c);
  await c.ok('PUT',`/api/siswa-nilai/${s[0]}/deskripsi`,{mapelId:m.id,teks:'Andi mendapat 81, hebat.'});
  const baca=async()=>(await c.ok('GET',`/api/kelas-nilai/${id}/rapor`)).siswa[0].mapel[0];
  let d=await baca();
  assert.deepEqual([d.deskripsi,d.sendiri,d.periksa],['Andi mendapat 81, hebat.',true,false]);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[4],siswaId:s[0],nilai:100,versi:1}]});
  d=await baca();assert.equal(d.periksa,true);
  await c.ok('PUT',`/api/siswa-nilai/${s[0]}/deskripsi`,{mapelId:m.id,teks:null});
  d=await baca();assert.equal(d.sendiri,false);assert.match(d.deskripsi,/^Andi mencapai nilai 86 /);
});

test('AI description: only the first name and facts are sent, invented numbers are refused, nothing is saved',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,s}=await kelasIsi(c,[{nama:'Andi Saputra'}]);
  await c.ok('PATCH',`/api/siswa-nilai/${s[0]}`,{nis:'778899'});
  dipanggil.length=0;
  jawabAi=()=>'Andi mendapat nilai 81 dan sudah tuntas. Teruslah berlatih.';
  const r=await c.ok('POST',`/api/siswa-nilai/${s[0]}/deskripsi-ai`,{mapelId:m.id});
  assert.equal(r.teks,'Andi mendapat nilai 81 dan sudah tuntas. Teruslah berlatih.');
  const kirim=dipanggil[0]!.user;
  assert.match(kirim,/"nama":"Andi"/);
  for(const x of ['Saputra','778899','7A','Bimbel','Bu Sari'])assert.ok(!kirim.includes(x),x);
  assert.equal((await c.ok('GET',`/api/kelas-nilai/${id}/rapor`)).siswa[0].mapel[0].sendiri,false);
  jawabAi=()=>'Andi mendapat nilai 95.';
  assert.equal((await c.req('POST',`/api/siswa-nilai/${s[0]}/deskripsi-ai`,{mapelId:m.id})).body.error,'AI_GAGAL');
  const c2=await daftarLembaga(tanpaAi.app);
  const b=await kelasIsi(c2);
  assert.equal((await c2.req('POST',`/api/siswa-nilai/${b.s[0]}/deskripsi-ai`,{mapelId:b.m.id})).body.error,'AI_TIDAK_TERSEDIA');
});

test('AI description with billing on: needs credit, costs one, and a failure gives it back',async()=>{
  const c=await daftarLembaga(berbayar.app);
  const {m,s}=await kelasIsi(c);
  const url=`/api/siswa-nilai/${s[0]}/deskripsi-ai`;
  assert.equal((await c.req('POST',url,{mapelId:m.id})).status,402);
  const lembagaId=(await c.ok('GET','/api/saya')).id;
  await withTransaction(db,tx=>tambahKredit(tx,{lembagaId,jumlah:2,jenis:'tambah_manual',catatan:'uji coba',dicatatOleh:'uji',now:clock.now()}));
  const saldo=async()=>(await c.ok('GET','/api/kredit')).saldo;
  jawabAi=()=>'Andi sudah tuntas.';
  await c.ok('POST',url,{mapelId:m.id});
  assert.equal(await saldo(),1);
  jawabAi=()=>{throw new Error('mati');};
  assert.equal((await c.req('POST',url,{mapelId:m.id})).status,502);
  assert.equal(await saldo(),1);
  const r=await db.query('SELECT jenis,berhasil,gagal,gratis FROM pemakaian_ai WHERE lembaga_id=$1 ORDER BY id',[lembagaId]);
  assert.deepEqual(r.rows,[{jenis:'rapor',berhasil:true,gagal:false,gratis:false},{jenis:'rapor',berhasil:false,gagal:true,gratis:false}]);
  // The new kind does not use up the tryout allowance, and the constraint from 0034 still holds.
  const k=await c.ok('GET','/api/kredit');
  assert.equal(k.gratis.terpakai,0);assert.equal(k.biaya.rapor,1);
  await assert.rejects(db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil,gratis,kunci_sendiri) VALUES ($1,'rapor',false,true,true)`,[lembagaId]),/sendiri_bukan_gratis/);
  await assert.rejects(db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil) VALUES ($1,'lain',false)`,[lembagaId]),/jenis_check/);
});

test('AI description on the institution\'s own key: their provider is called, ours is not, no credit is needed',async()=>{
  const kirim:string[]=[];
  let balas=()=>Response.json({choices:[{message:{content:'Andi sudah tuntas dengan nilai 81.'}}]});
  const transport:Transport=async(_url,init)=>{kirim.push(String(init.body));return balas();};
  const {app:a}=testApi(db,{penulisSoal,berbayar:true,brankas:new Brankas(randomBytes(32)),aiTransport:transport});
  await a.ready();
  const c=await daftarLembaga(a);
  const {m,s}=await kelasIsi(c);
  await c.ok('PUT','/api/ai-kunci',{penyedia:'openai',model:'model-uji',kunci:'sk-uji-1234567890abcdef'});
  dipanggil.length=0;
  const url=`/api/siswa-nilai/${s[0]}/deskripsi-ai`;
  assert.equal((await c.ok('POST',url,{mapelId:m.id})).teks,'Andi sudah tuntas dengan nilai 81.');
  assert.equal(kirim.length,1);assert.equal(dipanggil.length,0);assert.ok(!kirim[0]!.includes('Saputra'));
  balas=()=>new Response('{}',{status:401});
  const r=await c.req('POST',url,{mapelId:m.id});
  assert.equal(r.status,422);assert.match(r.body.error,/^AI_KUNCI_/);
  assert.equal(dipanggil.length,0,'no silent fallback to our key');
});

test('parent page: the published report of a linked student, latest revision only, not another family\'s',async()=>{
  const c=await daftarLembaga(app);
  const a=await c.ok('POST','/api/murid',{nama:'Andi',wali:{nama:'Bu Andi',msisdn:'081277700011'}});
  const b=await c.ok('POST','/api/murid',{nama:'Budi',wali:{nama:'Bu Budi',msisdn:'081277700012'}});
  const {id,m,p,s}=await kelasIsi(c,[{nama:'Andi Saputra',muridId:a.id},{nama:'Budi Santoso',muridId:b.id},{nama:'Tanpa Tautan'}]);
  const token=async(w:string)=>String((await c.ok('GET',`/api/wali/${w}`)).tautanPortal).split('/w/')[1]!;
  const ta=await token(a.waliId),tb=await token(b.waliId);
  const baca=async(t:string)=>(await c.ok('GET',`/api/publik/wali/${t}`)).murid[0].rapor;
  assert.deepEqual(await baca(ta),[],'a draft is not shown');
  await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{});
  const [r]=await baca(ta);
  assert.equal(r.kelas,'7A');assert.equal(r.semester,1);
  const isi=await c.ok('GET',`/api/publik/wali/${ta}/rapor/${r.id}`);
  assert.equal(isi.isi.siswa.nama,'Andi Saputra');assert.equal(isi.bahasa,'id');
  assert.equal((await c.req('GET',`/api/publik/wali/${tb}/rapor/${r.id}`)).status,404);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[4],siswaId:s[0],nilai:100,versi:1}]});
  assert.equal((await c.ok('GET',`/api/publik/wali/${ta}/rapor/${r.id}`)).isi.mapel[0].akhir,81,'an unpublished change is not visible');
  await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{});
  const lagi=await baca(ta);
  assert.equal(lagi.length,1);assert.notEqual(lagi[0].id,r.id);
  assert.equal((await c.req('GET',`/api/publik/wali/${ta}/rapor/${r.id}`)).status,404,'the replaced revision is no longer shown');
  // Unlinking says nothing about what was published: that is taken back by withdrawing or publishing again.
  await c.ok('PATCH',`/api/siswa-nilai/${s[0]}`,{muridId:null});
  assert.equal((await baca(ta)).length,1);
  await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{});
  assert.deepEqual(await baca(ta),[]);
});

/** Two families, and one roster row linked to the first child. */
async function duaKeluarga() {
  const c=await daftarLembaga(app);
  const a=await c.ok('POST','/api/murid',{nama:'Andi',wali:{nama:'Bu Andi',msisdn:'081277700021'}});
  const b=await c.ok('POST','/api/murid',{nama:'Budi',wali:{nama:'Bu Budi',msisdn:'081277700022'}});
  const k=await kelasIsi(c,[{nama:'Andi Saputra',muridId:a.id}]);
  const token=async(w:string)=>String((await c.ok('GET',`/api/wali/${w}`)).tautanPortal).split('/w/')[1]!;
  const ta=await token(a.waliId),tb=await token(b.waliId);
  const baca=async(t:string)=>(await c.ok('GET',`/api/publik/wali/${t}`)).murid[0].rapor as any[];
  const terbit=()=>c.ok('POST',`/api/kelas-nilai/${k.id}/terbit`,{});
  const draf=async()=>(await c.ok('GET',`/api/kelas-nilai/${k.id}/rapor`)).siswa[0].terbit;
  return {c,a,b,...k,ta,tb,baca,terbit,draf};
}

test('linked to the wrong child: the new guardian never sees the earlier report, publishing again moves it',async()=>{
  const {c,b,s,ta,tb,baca,terbit,draf}=await duaKeluarga();
  await terbit();
  const [r]=await baca(ta);
  await c.ok('PATCH',`/api/siswa-nilai/${s[0]}`,{muridId:b.id});
  assert.deepEqual(await baca(tb),[],'the report of the previous child is not shown to the new guardian');
  assert.equal((await c.req('GET',`/api/publik/wali/${tb}/rapor/${r.id}`)).status,404);
  assert.deepEqual([(await draf()).berubah,(await draf()).tautanLain],[true,true],'the class page says that it has to be published again');
  assert.deepEqual(await terbit(),{terbit:1,tetap:0,ditarik:0},'the same content for another guardian is a new revision');
  assert.deepEqual(await baca(ta),[]);
  assert.equal((await baca(tb)).length,1);
  assert.equal((await c.req('GET',`/api/publik/wali/${ta}/rapor/${r.id}`)).status,404);
});

test('withdrawing: off the parent page and out of the class print, kept on file, back only by publishing again',async()=>{
  const {c,id,s,ta,baca,terbit,draf}=await duaKeluarga();
  assert.deepEqual(await c.ok('POST',`/api/siswa-nilai/${s[0]}/tarik`),{ditarik:false},'nothing is published yet');
  await terbit();
  const [r]=await baca(ta);
  assert.deepEqual(await c.ok('POST',`/api/siswa-nilai/${s[0]}/tarik`),{ditarik:true});
  assert.deepEqual(await c.ok('POST',`/api/siswa-nilai/${s[0]}/tarik`),{ditarik:false},'twice is once');
  assert.deepEqual(await baca(ta),[]);
  assert.equal((await c.req('GET',`/api/publik/wali/${ta}/rapor/${r.id}`)).status,404);
  assert.deepEqual(await c.ok('GET',`/api/kelas-nilai/${id}/cetak`),[]);
  assert.equal((await c.ok('GET','/api/kelas-nilai'))[0].jumlahTerbit,0);
  assert.ok((await draf()).ditarikPada);
  assert.ok((await c.ok('GET',`/api/rapor-nilai/${r.id}`)).ditarikPada,'the teacher can still open it');
  assert.ok((await c.ok('GET',`/api/siswa-nilai/${s[0]}/rapor`))[0].ditarikPada);
  const log=await db.query(`SELECT data FROM audit_log WHERE aksi='nilai.rapor_ditarik' AND data->>'siswaId'=$1`,[s[0]]);
  assert.deepEqual(log.rows,[{data:{siswaId:s[0],sebab:'tarik'}}]);
  await assert.rejects(db.query('DELETE FROM rapor_ditarik'));
  await assert.rejects(db.query('UPDATE rapor_ditarik SET sampai_revisi=9'));
  // A screen from before the withdrawal sends the whole class, or even this student by id: neither brings it back.
  await c.ok('POST',`/api/kelas-nilai/${id}/siswa`,{siswa:[{nama:'Siswa Tetangga'}]});
  const tetangga=(await c.ok('GET',`/api/kelas-nilai/${id}`)).siswa.at(-1).id;
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{siswaIds:[s[0],tetangga],izinkanBelumLengkap:true}),{terbit:1,tetap:0,ditarik:1});
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{izinkanBelumLengkap:true}),{terbit:0,tetap:1,ditarik:1});
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{siswaIds:[s[0]]}),{terbit:0,tetap:0,ditarik:1},'only withdrawn ones is no error');
  assert.equal((await baca(ta)).length,0);assert.ok((await draf()).ditarikPada);
  assert.equal((await c.req('POST',`/api/kelas-nilai/${id}/terbit`,{siswaIds:[tetangga],terbitUlang:[s[0]],izinkanBelumLengkap:true})).status,404,'named, but not among the chosen students');
  assert.deepEqual(await c.ok('POST',`/api/kelas-nilai/${id}/terbit`,{siswaIds:[s[0]],terbitUlang:[s[0]]}),{terbit:1,tetap:0,ditarik:0},'unchanged content, but it has to be published again to be seen');
  assert.equal((await baca(ta)).length,1);assert.equal((await draf()).ditarikPada,null);
});

test('removing a student takes the report off the parent page; an archived class can still withdraw',async()=>{
  const x=await duaKeluarga();
  await x.terbit();
  const [r]=await x.baca(x.ta);
  await x.c.ok('DELETE',`/api/siswa-nilai/${x.s[0]}`);
  assert.deepEqual(await x.baca(x.ta),[]);
  assert.equal((await x.c.ok('GET',`/api/siswa-nilai/${x.s[0]}/rapor`)).length,1,'its versions stay readable for the teacher');
  assert.ok((await x.c.ok('GET',`/api/rapor-nilai/${r.id}`)).ditarikPada);
  assert.deepEqual(await x.c.ok('POST',`/api/siswa-nilai/${x.s[0]}/tarik`),{ditarik:false},'no 404 for a removed student');
  const y=await duaKeluarga();
  await y.terbit();
  await y.c.ok('PATCH',`/api/kelas-nilai/${y.id}`,{aktif:false});
  assert.deepEqual(await y.c.ok('POST',`/api/siswa-nilai/${y.s[0]}/tarik`),{ditarik:true});
  assert.deepEqual(await y.baca(y.ta),[]);
});

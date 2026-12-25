import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga } from './helpers.js';
import { BANK_SIAP } from '../packages/modules/src/bank-siap-data.js';

const db=await freshDb();
const {app}=testApi(db);
after(()=>db.end());

test('starter questions are well formed and cover every level and subject', ()=>{
  const kode=BANK_SIAP.map(s=>s.kode);
  assert.equal(new Set(kode).size,kode.length,'codes are unique');
  for(const s of BANK_SIAP){
    assert.match(s.kode,/^[a-z0-9-]{3,40}$/);
    assert.ok(s.opsi.length>=2&&s.opsi.length<=5,`${s.kode}: 2 to 5 options`);
    assert.ok(s.kunci>=0&&s.kunci<s.opsi.length,`${s.kode}: key points at an option`);
    assert.equal(new Set(s.opsi).size,s.opsi.length,`${s.kode}: options differ`);
    assert.ok(s.teks.length<=4000&&s.pembahasan.length>0&&s.pembahasan.length<=4000,`${s.kode}: text lengths`);
    assert.ok(s.opsi.every(o=>o.trim().length>0&&o.length<=1000),`${s.kode}: option lengths`);
    assert.ok(s.topik.length<=120&&s.mapel.length<=80&&s.jenjang.length<=40);
    // Indonesian copy style: no em or en dashes.
    assert.ok(![s.teks,s.pembahasan,...s.opsi].some(x=>/[–—]/.test(x)),`${s.kode}: no long dashes`);
  }
  const per=new Map<string,number>();
  for(const s of BANK_SIAP)per.set(`${s.jenjang}/${s.mapel}`,(per.get(`${s.jenjang}/${s.mapel}`)??0)+1);
  assert.deepEqual([...per.keys()].sort(),['SD/Bahasa Indonesia','SD/Matematika','SMA/UTBK/Bahasa Inggris','SMA/UTBK/Penalaran Kuantitatif','SMP/IPA','SMP/Matematika']);
  for(const [k,n] of per)assert.ok(n>=10&&n<=15,`${k}: ${n} questions`);
});

test('browse, copy into the bank once, copy again after removing', async()=>{
  const c=await daftarLembaga(app);
  const daftar=await c.ok('GET','/api/bank-siap');
  assert.equal(daftar.length,BANK_SIAP.length);
  assert.ok(daftar.every((s:any)=>s.disalin===false));
  assert.deepEqual(await c.ok('GET','/api/bank-soal'),[]);

  const r=await c.ok('POST','/api/bank-siap/salin',{kode:['sd-mat-01','smp-ipa-04','sd-mat-01']});
  assert.deepEqual(r,{disalin:2,sudahAda:0});
  const bank=await c.ok('GET','/api/bank-soal');
  assert.equal(bank.length,2);
  const ipa=bank.find((s:any)=>s.mapel==='IPA');
  assert.equal(ipa.sumber,'siap');assert.equal(ipa.jenjang,'SMP');assert.equal(ipa.topik,'Fotosintesis');
  assert.equal(ipa.opsi[ipa.kunci],'glukosa dan oksigen');
  assert.ok(ipa.pembahasan.length>0);

  // Copying again does not duplicate.
  assert.deepEqual(await c.ok('POST','/api/bank-siap/salin',{kode:['sd-mat-01','sd-mat-02']}),{disalin:1,sudahAda:1});
  assert.equal((await c.ok('GET','/api/bank-soal')).length,3);
  const ditandai=(await c.ok('GET','/api/bank-siap')).filter((s:any)=>s.disalin).map((s:any)=>s.kode).sort();
  assert.deepEqual(ditandai,['sd-mat-01','sd-mat-02','smp-ipa-04']);

  // An owner's edit is their own copy; removing it allows a fresh copy.
  await c.ok('PATCH',`/api/bank-soal/${ipa.id}`,{teks:'Versi saya'});
  await c.ok('DELETE',`/api/bank-soal/${ipa.id}`);
  assert.deepEqual(await c.ok('POST','/api/bank-siap/salin',{kode:['smp-ipa-04']}),{disalin:1,sudahAda:0});

  // Another institution sees none of these copies.
  const lain=await daftarLembaga(app);
  assert.ok((await lain.ok('GET','/api/bank-siap')).every((s:any)=>!s.disalin));
  assert.deepEqual(await lain.ok('GET','/api/bank-soal'),[]);
});

test('unknown codes and bad input are rejected', async()=>{
  const c=await daftarLembaga(app);
  assert.equal((await c.req('POST','/api/bank-siap/salin',{kode:['tidak-ada']})).status,404);
  assert.equal((await c.req('POST','/api/bank-siap/salin',{kode:[]})).status,400);
  assert.equal((await c.req('POST','/api/bank-siap/salin',{kode:['SD MAT']})).status,400);
  assert.deepEqual(await c.ok('GET','/api/bank-soal'),[],'nothing copied');
});

test('add starter questions straight into a tryout section', async()=>{
  const c=await daftarLembaga(app);
  const {id}=await c.ok('POST','/api/tryout',{judul:'TO UTBK'});
  const d=await c.ok('GET',`/api/tryout/${id}`);
  const bagianId=d.bagian[0].id;
  await c.ok('POST','/api/bank-siap/salin',{kode:['utbk-pk-02']});
  const r=await c.ok('POST',`/api/tryout/${id}/ambil-siap`,{bagianId,kode:['utbk-pk-01','utbk-pk-02','utbk-ing-06']});
  assert.deepEqual(r,{ditambah:3});
  const soal=(await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal;
  assert.equal(soal.length,3);
  assert.equal(soal[0].teks,BANK_SIAP.find(s=>s.kode==='utbk-pk-01')!.teks,'input order kept');
  assert.equal(soal[2].opsi[soal[2].kunci],'had');
  assert.ok(soal.every((s:any)=>s.asalSoalId),'linked to the bank copy');
  assert.equal((await c.ok('GET','/api/bank-soal')).length,3,'the already copied question is reused');

  // Another institution's tryout: 404, and nothing lands in the caller's bank.
  const lain=await daftarLembaga(app);
  assert.equal((await lain.req('POST',`/api/tryout/${id}/ambil-siap`,{bagianId,kode:['sd-mat-01']})).status,404);
  assert.deepEqual(await lain.ok('GET','/api/bank-soal'),[]);
  // A section of another tryout of the same institution: 404.
  const dua=await c.ok('POST','/api/tryout',{judul:'TO lain'});
  assert.equal((await c.req('POST',`/api/tryout/${dua.id}/ambil-siap`,{bagianId,kode:['sd-mat-01']})).status,404);
});

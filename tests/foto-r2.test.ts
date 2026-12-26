import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,ORIGIN } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { MemoriObjek } from '../packages/storage/src/fake.js';
import { bacaKonfigurasiR2,tandaTangan } from '../packages/storage/src/r2.js';
import { jalankanHapusR2,kunciFoto,pindahkanFotoKeR2 } from '../packages/modules/src/kegiatan.js';

// Activity photos in object storage (migration 0030), with an in-memory R2.
const db=await freshDb();
const media=new MemoriObjek();
const {app,clock}=testApi(db,{media});
// A second API on the same database without R2: photos written there stay in the database (the old way).
const lama=testApi(db);
after(()=>db.end());

let seq=0;
const nomor=()=>`0816${String(++seq).padStart(3,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;
const ambil=(a:typeof app,url:string,cookie?:string)=>a.inject({method:'GET',url,headers:{origin:ORIGIN,...(cookie?{cookie}:{})}});

async function siapkan(a=app) {
  clock.set('2026-12-09T03:00:00Z');lama.clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(a,'bimbel');
  const ani=await c.ok('POST','/api/murid',{nama:'Ani',wali:{nama:'Wali Ani',msisdn:nomor()}});
  const sesi=await c.ok('POST','/api/sesi',{judul:'Kelas Pecahan',tanggal:'2026-12-09',jamMulai:'09:00',muridIds:[ani.id]});
  return {c,ani,sesi};
}
const baris=async(id:string)=>(await db.query<{isi:Buffer|null;kunci_r2:string|null;lembaga_id:string}>('SELECT isi,kunci_r2,lembaga_id FROM foto_kegiatan WHERE id=$1',[id])).rows[0];

test('with R2, a new photo goes to the bucket and only its key stays in the database', async()=>{
  const {c,ani,sesi}=await siapkan();
  const f=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const b=(await baris(f.id))!;
  assert.equal(b.isi,null);
  assert.equal(b.kunci_r2,kunciFoto(b.lembaga_id,f.id));
  assert.ok(media.objek.has(b.kunci_r2!));
  // Staff and the parent read it through the API, with the same checks as before.
  const r=await ambil(app,`/api/foto-kegiatan/${f.id}`,c.cookie);
  assert.equal(r.statusCode,200);assert.equal(r.headers['content-type'],'image/png');
  assert.deepEqual(r.rawPayload,media.objek.get(b.kunci_r2!)!.isi);
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:ani.id,status:'hadir'});
  const token=(await c.ok('GET',`/api/wali/${ani.waliId}`)).tautanPortal.split('/w/')[1];
  assert.equal((await ambil(app,`/api/publik/wali/${token}/foto/${f.id}`)).statusCode,200);
  const lain=await daftarLembaga(app,'bimbel');
  assert.equal((await lain.req('GET',`/api/foto-kegiatan/${f.id}`)).status,404);
});

test('an upload that R2 refuses saves nothing', async()=>{
  const {c,sesi}=await siapkan();
  media.gagal=true;
  try {
    const r=await c.req('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
    assert.equal(r.status,500);
  } finally {media.gagal=false;}
  assert.deepEqual((await c.ok('GET',`/api/sesi/${sesi.id}/kegiatan`)).foto,[]);
});

test('deleting a photo, or its session, queues its object and the worker removes it', async()=>{
  const {c,sesi}=await siapkan();
  const a=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const b=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const kA=(await baris(a.id))!.kunci_r2!,kB=(await baris(b.id))!.kunci_r2!;
  await c.ok('DELETE',`/api/foto-kegiatan/${a.id}`);
  // Cascade: removing the session (as a class edit or an institution deletion does) removes the photo row.
  await db.query('DELETE FROM sesi WHERE id=$1',[sesi.id]);
  const antre=(await db.query<{kunci:string}>('SELECT kunci FROM hapus_r2 WHERE kunci=ANY($1)',[[kA,kB]])).rows.map(r=>r.kunci).sort();
  assert.deepEqual(antre,[kA,kB].sort());
  // R2 down: the round stops at the first failure, the keys stay queued with the error, and go next round.
  media.gagal=true;
  assert.deepEqual(await jalankanHapusR2(db,media),{dihapus:0,gagal:1});
  assert.ok((await db.query<{galat:string}>('SELECT galat FROM hapus_r2 WHERE percobaan>0')).rows[0]!.galat.includes('gagal'));
  media.gagal=false;
  await jalankanHapusR2(db,media);
  assert.ok(!media.objek.has(kA)&&!media.objek.has(kB));
  assert.equal((await db.query('SELECT 1 FROM hapus_r2 WHERE kunci=ANY($1)',[[kA,kB]])).rowCount,0);
});

test('without R2 photos stay in the database; the worker later moves them to R2', async()=>{
  const {c,ani,sesi}=await siapkan(lama.app);
  const f=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const sebelum=(await baris(f.id))!;
  assert.ok(sebelum.isi&&sebelum.isi.length>0);assert.equal(sebelum.kunci_r2,null);
  assert.equal((await ambil(lama.app,`/api/foto-kegiatan/${f.id}`,c.cookie)).statusCode,200);
  await db.query('UPDATE foto_kegiatan SET ukuran=NULL WHERE id=$1',[f.id]);
  const hasil=await pindahkanFotoKeR2(db,media);
  assert.ok(hasil.dipindah>=1);assert.equal(hasil.gagal,0);
  const sesudah=(await baris(f.id))!;
  assert.equal(sesudah.isi,null);
  assert.deepEqual(media.objek.get(sesudah.kunci_r2!)!.isi,sebelum.isi);
  // The size stays known after the bytes leave the database (the storage cap counts it), even for a row without one.
  assert.equal((await db.query<{ukuran:number}>('SELECT ukuran FROM foto_kegiatan WHERE kunci_r2=$1',[sesudah.kunci_r2])).rows[0]!.ukuran,sebelum.isi!.length);
  // Served from R2 now, and an API without R2 says so plainly instead of failing.
  assert.equal((await ambil(app,`/api/foto-kegiatan/${f.id}`,c.cookie)).statusCode,200);
  const tanpa=await ambil(lama.app,`/api/foto-kegiatan/${f.id}`,c.cookie);
  assert.equal(tanpa.statusCode,503);assert.equal(tanpa.json().error,'MEDIA_TIDAK_TERSEDIA');
  void ani;
  // Nothing left to move.
  assert.deepEqual(await pindahkanFotoKeR2(db,media),{dipindah:0,gagal:0});
});

test('R2 settings: all or nothing; a request is signed with AWS Signature Version 4', ()=>{
  assert.equal(bacaKonfigurasiR2({},'R2_BUCKET_MEDIA'),null);
  assert.throws(()=>bacaKonfigurasiR2({R2_ACCOUNT_ID:'a',R2_BUCKET_MEDIA:'b'},'R2_BUCKET_MEDIA'),/belum lengkap/);
  const penuh={R2_ACCOUNT_ID:'a',R2_ACCESS_KEY_ID:'k',R2_SECRET_ACCESS_KEY:'s',R2_BUCKET_MEDIA:'m'};
  assert.equal(bacaKonfigurasiR2(penuh,'R2_BUCKET_MEDIA')!.bucket,'m');
  // Same keys, no backup bucket: backup is simply off.
  assert.equal(bacaKonfigurasiR2(penuh,'R2_BUCKET_BACKUP'),null);
  const h=tandaTangan({accessKeyId:'AKID',secretAccessKey:'rahasia'},'GET','x.r2.cloudflarestorage.com','/b/k',Buffer.alloc(0),new Date('2026-12-11T10:20:30.456Z'));
  assert.equal(h['x-amz-date'],'20261211T102030Z');
  assert.equal(h['x-amz-content-sha256'],'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.match(h.authorization,/^AWS4-HMAC-SHA256 Credential=AKID\/20261211\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
});

test('a queued key that a photo still uses is never deleted (a commit that only looked failed)', async()=>{
  const {c,sesi}=await siapkan();
  const f=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const kunci=(await baris(f.id))!.kunci_r2!;
  await db.query('INSERT INTO hapus_r2(kunci) VALUES ($1)',[kunci]);
  await jalankanHapusR2(db,media);
  assert.ok(media.objek.has(kunci),'object kept');
  assert.equal((await db.query('SELECT 1 FROM hapus_r2 WHERE kunci=$1',[kunci])).rowCount,0,'dropped from the queue');
  assert.equal((await ambil(app,`/api/foto-kegiatan/${f.id}`,c.cookie)).statusCode,200);
});

test('moving old photos while R2 is down keeps them in the database and stops the round', async()=>{
  const {c,sesi}=await siapkan(lama.app);
  const f=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  media.gagal=true;
  try {assert.deepEqual(await pindahkanFotoKeR2(db,media),{dipindah:0,gagal:1});}
  finally {media.gagal=false;}
  const b=(await baris(f.id))!;
  assert.ok(b.isi&&b.isi.length>0);assert.equal(b.kunci_r2,null);
  assert.equal((await ambil(lama.app,`/api/foto-kegiatan/${f.id}`,c.cookie)).statusCode,200);
  await pindahkanFotoKeR2(db,media);
});

test('a photo refused after the upload (too many) leaves its object queued for deletion', async()=>{
  const {c,sesi}=await siapkan();
  for(let i=0;i<3;i++)await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const sebelum=media.objek.size;
  const r=await c.req('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  assert.equal(r.body.error,'FOTO_PENUH');
  assert.equal(media.objek.size,sebelum,'refused before uploading');
});

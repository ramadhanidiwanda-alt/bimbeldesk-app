import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga,ctxOf } from './helpers.js';
import { BATAS_PAKET,MASA_TENGGANG_HARI,paketEfektifLembaga,paketEfektifPemilik,pemakaianBatas,waOtomatisSejak } from '../packages/modules/src/hak.js';
import { ingatkanAkhirPro,paketPengguna } from '../packages/modules/src/langganan.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';
import * as kredit from '../packages/modules/src/kredit.js';
import * as ai from '../packages/modules/src/tryout-ai.js';
import { naratorBerkredit,type Narator } from '../packages/modules/src/laporan.js';
import { jalankanPutaran } from '../apps/worker/src/putaran.js';
import { PNG_KECIL } from './seed.js';
import { FakeEmail } from '../packages/email/src/fake.js';
import { AppError } from '../packages/modules/src/errors.js';

/*
 * Plan limits (decision 0006, hak.ts): every cap for each plan with
 * billing on and none with it off, the grace period, automatic WhatsApp gating without back-fill,
 * per-plan AI, Pro renewal reminders, the demo and tenant isolation.
 */
const db=await freshDb();
after(()=>db.end());
const on=testApi(db,{berbayar:true});
const off=testApi(db);

const HARI=86_400_000;
const AWAL='2026-12-09T03:00:00Z'; // 10:00 WIB
const reset=()=>{on.clock.set(AWAL);off.clock.set(AWAL);};
const nomor=()=>`0811${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
const penggunaId=async(c:Client)=>(await db.query<{pengguna_id:string}>('SELECT pengguna_id FROM sesi_login WHERE token=$1',[c.token()])).rows[0]!.pengguna_id;
const lembagaId=async(c:Client)=>(await c.ok('GET','/api/saya')).id as string;
async function beriPro(c:Client,mulai:string|Date,sampai:string|Date){
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan,pada) VALUES ($1,'pro',$2,$3,'test grant',$2)`,[await penggunaId(c),new Date(mulai),new Date(sampai)]);
}
async function beriSeumurHidup(c:Client,mulai:string|Date=AWAL){
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,catatan,pada) VALUES ($1,'seumur_hidup',$2,'test seat',$2)`,[await penggunaId(c),new Date(mulai)]);
}
const tambahMurid=(c:Client,nama='Murid')=>c.req('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:nomor()}});
async function isiMurid(c:Client,n:number){const ids:string[]=[];for(let i=0;i<n;i++){const r=await tambahMurid(c,`M${i}`);assert.equal(r.status,200,JSON.stringify(r.body));ids.push(r.body.id);}return ids;}
const tambahTim=(c:Client,peran:'admin'|'tutor'='tutor',sandi?:string)=>c.req('POST','/api/tim',{nama:'Anggota',email:`tim-${Math.random().toString(36).slice(2)}@contoh.id`,peran,...sandi?{sandi}:{} });
const kode=async(p:Promise<unknown>)=>{try {await p;return 'OK';} catch(e){return e instanceof AppError?`${e.status} ${e.code}`:String(e);}};

// ---------- The plan itself ----------

test('the limits table matches the owner\'s decision', ()=>{
  assert.deepEqual(BATAS_PAKET.gratis,{lembaga:1,muridAktif:15,tim:1,kelasNilai:1,waOtomatis:false,penyimpanan:200*1024**2,aiGratisBulanan:10,aiHarian:5,premium:false});
  assert.deepEqual(BATAS_PAKET.seumur_hidup,{lembaga:3,muridAktif:null,tim:null,kelasNilai:null,waOtomatis:true,penyimpanan:2*1024**3,aiGratisBulanan:0,aiHarian:30,premium:false});
  assert.deepEqual(BATAS_PAKET.pro,{lembaga:20,muridAktif:null,tim:null,kelasNilai:null,waOtomatis:true,penyimpanan:10*1024**3,aiGratisBulanan:100,aiHarian:100,premium:true});
  assert.equal(MASA_TENGGANG_HARI,3);
});

test('grace period boundaries: Pro counts until end + 3 days, then the account falls back', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const pid=await penggunaId(c);
  const sampai=new Date('2027-01-09T03:00:00Z');
  await beriPro(c,AWAL,sampai);
  const pada=async(t:number)=>paketEfektifPemilik(db,pid,new Date(t));
  const sebelum=await pada(sampai.getTime()-1);
  assert.deepEqual(sebelum,{jenis:'pro',sampai:sampai.toISOString(),tenggangSampai:new Date(sampai.getTime()+3*HARI).toISOString(),dalamTenggang:false,batas:BATAS_PAKET.pro});
  assert.equal((await pada(sampai.getTime())).dalamTenggang,true);
  assert.equal((await pada(sampai.getTime()+3*HARI-1)).jenis,'pro');
  assert.equal((await pada(sampai.getTime()+3*HARI)).jenis,'gratis');
  assert.deepEqual(await pada(sampai.getTime()+3*HARI),{jenis:'gratis',sampai:null,tenggangSampai:null,dalamTenggang:false,batas:BATAS_PAKET.gratis});
  // The shop's view agrees on the grace period.
  assert.equal((await paketPengguna(db,pid,new Date(sampai.getTime()+3*HARI-1))).jenis,'pro');
  assert.equal((await paketPengguna(db,pid,new Date(sampai.getTime()+3*HARI))).jenis,'gratis');
  // The institution's plan is its owner's.
  assert.equal((await paketEfektifLembaga(db,await lembagaId(c),new Date(AWAL))).jenis,'pro');
  // A lifetime seat bought while Pro runs: Pro (the larger plan) until it ends, then lifetime.
  await beriSeumurHidup(c);
  assert.equal((await pada(sampai.getTime()-1)).jenis,'pro');
  assert.deepEqual(await pada(sampai.getTime()+3*HARI),{jenis:'seumur_hidup',sampai:null,tenggangSampai:null,dalamTenggang:false,batas:BATAS_PAKET.seumur_hidup});
});

test('automatic WhatsApp runs from the start of the unbroken run of grants', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const pid=await penggunaId(c);
  await beriPro(c,'2026-10-01T00:00:00Z','2026-11-01T00:00:00Z');
  // Renewed inside the grace period: one run.
  await beriPro(c,'2026-11-03T00:00:00Z','2026-12-03T00:00:00Z');
  assert.equal((await waOtomatisSejak(db,pid,new Date('2026-12-01T00:00:00Z')))?.toISOString(),'2026-10-01T00:00:00.000Z');
  assert.equal(await waOtomatisSejak(db,pid,new Date('2026-12-20T00:00:00Z')),null,'ended, grace over');
  // Came back after a gap: a new run.
  await beriPro(c,'2026-12-20T00:00:00Z','2027-01-20T00:00:00Z');
  assert.equal((await waOtomatisSejak(db,pid,new Date('2026-12-21T00:00:00Z')))?.toISOString(),'2026-12-20T00:00:00.000Z');
});

// ---------- Students ----------

test('free plan: 15 active students; the 16th is refused with BATAS_MURID; billing off has no cap', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const ids=await isiMurid(c,15);
  const r=await tambahMurid(c);
  assert.equal(r.status,403);assert.equal(r.body.error,'BATAS_MURID');
  assert.deepEqual(r.body.detail,{batas:15,paket:'gratis',sisa:0,diminta:1});
  // Soft limit: existing students keep working (edits, sessions, attendance, invoices).
  await c.ok('PATCH',`/api/murid/${ids[0]}`,{nama:'Masih Bisa Diubah'});
  const s=(await c.ok('POST','/api/sesi',{judul:'Les',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[ids[0]]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:ids[0],status:'hadir'});
  await c.ok('POST','/api/tagihan',{muridId:ids[1],jenis:'buku',deskripsi:'Modul',jumlah:10000,jatuhTempo:'2026-12-20'});
  // Deactivating makes room; re-activating when full is refused.
  await c.ok('PATCH',`/api/murid/${ids[0]}`,{aktif:false});
  await c.ok('POST','/api/murid',{nama:'Baru',wali:{nama:'Wali Baru',msisdn:nomor()}});
  const lagi=await c.req('PATCH',`/api/murid/${ids[0]}`,{aktif:true});
  assert.equal(lagi.status,403);assert.equal(lagi.body.error,'BATAS_MURID');
  // Saying "active" to an already active student is not a re-activation.
  await c.ok('PATCH',`/api/murid/${ids[1]}`,{aktif:true});
  assert.equal((await pemakaianBatas(db,await lembagaId(c))).muridAktif,15);

  const bebas=await daftarLembaga(off.app);
  await isiMurid(bebas,17);
});

test('lifetime and Pro: no student cap; when Pro and its grace end, adding stops but nothing is locked', async()=>{
  reset();
  const s=await daftarLembaga(on.app);
  await beriSeumurHidup(s);
  await isiMurid(s,17);
  const p=await daftarLembaga(on.app);
  await beriPro(p,AWAL,'2026-12-20T03:00:00Z');
  const ids=await isiMurid(p,17);
  on.clock.set('2026-12-23T02:59:00Z'); // still in grace
  await p.ok('POST','/api/murid',{nama:'Masa Tenggang',wali:{nama:'W',msisdn:nomor()}});
  on.clock.set('2026-12-23T03:00:00Z'); // grace over
  const r=await tambahMurid(p);
  assert.equal(r.status,403);assert.deepEqual(r.body.detail,{batas:15,paket:'gratis',sisa:0,diminta:1});
  assert.equal((await p.ok('GET','/api/murid')).filter((m:{aktif:boolean})=>m.aktif).length,18,'no student is deactivated');
  await p.ok('PATCH',`/api/murid/${ids[0]}`,{catatan:'still editable'});
  reset();
});

test('import: the preview shows room left; a file past the cap saves nothing; one that fits saves', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await isiMurid(c,13);
  const baris=(n:number)=>Array.from({length:n},(_,i)=>({nama:`Impor ${i}`,namaWali:`Wali ${i}`,nomorWali:nomor()}));
  const tiga=baris(3);
  const pratinjau=await c.ok('POST','/api/impor-murid',{baris:tiga});
  assert.deepEqual(pratinjau.batasMurid,{batas:15,sisa:2,paket:'gratis'});
  const r=await c.req('POST','/api/impor-murid',{baris:tiga,simpan:true});
  assert.equal(r.status,403);assert.equal(r.body.error,'BATAS_MURID');
  assert.deepEqual(r.body.detail,{batas:15,paket:'gratis',sisa:2,diminta:3});
  assert.equal((await pemakaianBatas(db,await lembagaId(c))).muridAktif,13,'nothing saved');
  const ok=await c.ok('POST','/api/impor-murid',{baris:baris(2),simpan:true});
  assert.equal(ok.disimpan,2);assert.deepEqual(ok.batasMurid,{batas:15,sisa:0,paket:'gratis'});

  const bebas=await daftarLembaga(off.app);
  await isiMurid(bebas,14);
  const b=await bebas.ok('POST','/api/impor-murid',{baris:baris(5),simpan:true});
  assert.equal(b.disimpan,5);assert.equal(b.batasMurid,null);
});

test('parallel requests cannot pass the student cap', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await isiMurid(c,14);
  const hasil=await Promise.all(Array.from({length:6},(_,i)=>tambahMurid(c,`Paralel ${i}`)));
  assert.equal(hasil.filter(r=>r.status===200).length,1);
  assert.ok(hasil.filter(r=>r.status!==200).every(r=>r.body.error==='BATAS_MURID'));
  assert.equal((await pemakaianBatas(db,await lembagaId(c))).muridAktif,15);
  // Parallel re-activations too.
  const p=await daftarLembaga(on.app);
  const ids=await isiMurid(p,15);
  for(const id of ids.slice(0,4))await p.ok('PATCH',`/api/murid/${id}`,{aktif:false});
  await isiMurid(p,3);
  const re=await Promise.all(ids.slice(0,4).map(id=>p.req('PATCH',`/api/murid/${id}`,{aktif:true})));
  assert.equal(re.filter(r=>r.status===200).length,1);
  assert.equal((await pemakaianBatas(db,await lembagaId(p))).muridAktif,15);
});

// ---------- Team ----------

test('free plan: one admin or tutor besides the owner, by password or by invite; re-activation counts', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const a=await tambahTim(c,'admin','rahasia-123');
  assert.equal(a.status,200);
  const t=await tambahTim(c,'tutor');
  assert.equal(t.status,403);assert.equal(t.body.error,'BATAS_TIM');assert.deepEqual(t.body.detail,{batas:1,paket:'gratis'});
  const t2=await tambahTim(c,'tutor','rahasia-123');
  assert.equal(t2.body.error,'BATAS_TIM');
  // The owner is not counted; deactivating makes room; re-activating when full is refused.
  await c.ok('PATCH',`/api/tim/${a.body.id}`,{aktif:false});
  const undangan=await tambahTim(c,'tutor');
  assert.equal(undangan.status,200);assert.ok(undangan.body.tautan);
  const re=await c.req('PATCH',`/api/tim/${a.body.id}`,{aktif:true});
  assert.equal(re.status,403);assert.equal(re.body.error,'BATAS_TIM');
  // Other changes to a member are not limited.
  await c.ok('PATCH',`/api/tim/${a.body.id}`,{tarifSesi:50000});
  assert.equal((await pemakaianBatas(db,await lembagaId(c))).tim,1);

  const bebas=await daftarLembaga(off.app);
  for(let i=0;i<3;i++)assert.equal((await tambahTim(bebas,'tutor')).status,200);
});

test('a tutor from another branch counts too, once the plan has dropped; Pro and lifetime have no team cap', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await beriPro(c,AWAL,'2026-12-20T03:00:00Z');
  const utama=await lembagaId(c);
  const email=`dua-cabang-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Tutor Dua Cabang',email,peran:'tutor',sandi:'rahasia-123'});
  for(let i=0;i<3;i++)assert.equal((await tambahTim(c,'tutor')).status,200);
  const cabang=(await c.ok('POST','/api/cabang',{nama:'Cabang Timur'})).id;
  await c.ok('POST','/api/saya/lembaga',{lembagaId:cabang});
  assert.equal((await tambahTim(c,'admin')).status,200);
  on.clock.set('2026-12-24T00:00:00Z'); // Pro and grace over: the branch has 1 member, the cap
  const r=await c.req('POST','/api/tim',{nama:'Tutor Dua Cabang',email,peran:'tutor'});
  assert.equal(r.status,403);assert.equal(r.body.error,'BATAS_TIM');
  // Nothing is removed in the main institution.
  await c.ok('POST','/api/saya/lembaga',{lembagaId:utama});
  assert.equal((await pemakaianBatas(db,utama)).tim,4);
  reset();
  const s=await daftarLembaga(on.app);
  await beriSeumurHidup(s);
  for(let i=0;i<3;i++)assert.equal((await tambahTim(s,'tutor')).status,200);
});

test('parallel requests cannot pass the team cap', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const hasil=await Promise.all(Array.from({length:4},()=>tambahTim(c,'tutor','rahasia-123')));
  assert.equal(hasil.filter(r=>r.status===200).length,1);
  assert.equal((await pemakaianBatas(db,await lembagaId(c))).tim,1);
});

// ---------- Institutions ----------

test('institutions per plan: free 1, lifetime 3, Pro 20; one detail shape', async()=>{
  reset();
  const g=await daftarLembaga(on.app);
  const r=await g.req('POST','/api/cabang',{nama:'Cabang Dua'});
  assert.equal(r.status,403);assert.deepEqual(r.body,{error:'PERLU_PRO',detail:{batas:1,paket:'gratis'}});
  const s=await daftarLembaga(on.app);
  await beriSeumurHidup(s);
  await s.ok('POST','/api/cabang',{nama:'Cabang Dua'});
  await s.ok('POST','/api/cabang',{nama:'Cabang Tiga'});
  const r3=await s.req('POST','/api/cabang',{nama:'Cabang Empat'});
  assert.equal(r3.status,403);assert.deepEqual(r3.body,{error:'PERLU_PRO',detail:{batas:3,paket:'seumur_hidup'}});
  const p=await daftarLembaga(on.app);
  await beriPro(p,AWAL,'2027-01-09T03:00:00Z');
  const pid=await penggunaId(p);
  for(let i=1;i<20;i++){
    const l=await db.query<{id:string}>(`INSERT INTO lembaga(nama,mode) VALUES ($1,'bimbel') RETURNING id`,[`Isi ${i}`]);
    await db.query(`INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran) VALUES ($1,$2,'owner')`,[l.rows[0]!.id,pid]);
  }
  const r20=await p.req('POST','/api/cabang',{nama:'Satu Lagi'});
  assert.equal(r20.status,403);assert.deepEqual(r20.body,{error:'BATAS_CABANG',detail:{batas:20,paket:'pro'}});
  // Billing off: the free account may add branches as before.
  const bebas=await daftarLembaga(off.app);
  await bebas.ok('POST','/api/cabang',{nama:'Cabang Bebas'});
});

// ---------- /api/saya ----------

test('/api/saya: plan and usage with billing on, null with it off', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await isiMurid(c,2);
  await tambahTim(c,'tutor','rahasia-123');
  const saya=await c.ok('GET','/api/saya');
  assert.equal(saya.berbayar,true);
  assert.deepEqual(saya.paket,{jenis:'gratis',sampai:null,tenggangSampai:null,dalamTenggang:false,batas:BATAS_PAKET.gratis});
  assert.deepEqual(saya.pemakaian,{muridAktif:2,tim:1});
  await beriPro(c,AWAL,'2026-12-10T00:00:00Z');
  on.clock.set('2026-12-11T00:00:00Z');
  const tenggang=(await c.ok('GET','/api/saya')).paket;
  assert.deepEqual({jenis:tenggang.jenis,sampai:tenggang.sampai,tenggangSampai:tenggang.tenggangSampai,dalamTenggang:tenggang.dalamTenggang},
    {jenis:'pro',sampai:'2026-12-10T00:00:00.000Z',tenggangSampai:'2026-12-13T00:00:00.000Z',dalamTenggang:true});
  reset();
  const b=await daftarLembaga(off.app);
  const s=await b.ok('GET','/api/saya');
  assert.equal(s.berbayar,false);assert.equal(s.paket,null);assert.equal(s.pemakaian,null);
});

// ---------- Tenant isolation and the demo ----------

test('one owner\'s plan and usage never leak into another institution', async()=>{
  reset();
  const pro=await daftarLembaga(on.app);
  await beriPro(pro,AWAL,'2027-01-09T03:00:00Z');
  await isiMurid(pro,16);
  const lain=await daftarLembaga(on.app);
  const saya=await lain.ok('GET','/api/saya');
  assert.equal(saya.paket.jenis,'gratis');assert.deepEqual(saya.pemakaian,{muridAktif:0,tim:0});
  await isiMurid(lain,15);
  assert.equal((await tambahMurid(lain)).body.error,'BATAS_MURID');
  assert.equal((await tambahMurid(pro)).status,200);
});

test('demo institutions are not limited by the student and team caps', async()=>{
  reset();
  const d=new Client(on.app);await d.ok('POST','/api/auth/demo');
  const awal=(await d.ok('GET','/api/saya')).pemakaian.muridAktif;
  await isiMurid(d,Math.max(0,16-awal));
  assert.equal((await tambahMurid(d)).status,200);
  for(let i=0;i<2;i++)assert.equal((await tambahTim(d,'tutor','rahasia-123')).status,200);
});

// ---------- Storage ----------

test('storage: each plan has its cap, shared over the owner\'s institutions; only new uploads are refused', async()=>{
  reset();
  const batas=BATAS_PAKET.seumur_hidup.penyimpanan;
  const siapkan=async(api:typeof on,seumur=true)=>{
    const c=await daftarLembaga(api.app);
    if(seumur)await beriSeumurHidup(c);
    const m=await c.ok('POST','/api/murid',{nama:'Ani',wali:{nama:'Wali Ani',msisdn:nomor()}});
    const s=await c.ok('POST','/api/sesi',{judul:'Les',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[m.id]});
    const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Modul',jumlah:10000,jatuhTempo:'2026-12-20'});
    const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:10000,metode:'transfer'});
    const foto=(await c.ok('POST',`/api/sesi/${s.id}/foto`,{dataUrl:PNG_KECIL})).id as string;
    return {c,foto,unggah:{foto:`/api/sesi/${s.id}/foto`,gambar:'/api/gambar-soal',bukti:`/api/pembayaran/${b.id??b.pembayaranId}/bukti`}};
  };
  const {c,foto,unggah}=await siapkan(on);
  const png=Buffer.from(PNG_KECIL.split(',')[1]!,'base64').length;
  assert.equal((await c.ok('GET','/api/langganan')).penyimpananTerpakai,png);
  // Room for exactly one more file, then full for every kind of upload.
  await db.query('UPDATE foto_kegiatan SET ukuran=$2 WHERE id=$1',[foto,batas-png]);
  await c.ok('POST',unggah.gambar,{dataUrl:PNG_KECIL});
  for(const url of Object.values(unggah)){
    const r=await c.req('POST',url,{dataUrl:PNG_KECIL});
    assert.equal(r.status,403,url);assert.equal(r.body.error,'BATAS_PENYIMPANAN');
    assert.deepEqual(r.body.detail,{batas,paket:'seumur_hidup',terpakai:batas});
  }
  // Another institution of the same owner shares the cap; another account does not.
  const utama=await lembagaId(c);
  const cabang=await c.ok('POST','/api/cabang',{nama:'Cabang Dua'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:cabang.id});
  assert.equal((await c.req('POST',unggah.gambar,{dataUrl:PNG_KECIL})).body.error,'BATAS_PENYIMPANAN');
  const lain=await daftarLembaga(on.app);await beriSeumurHidup(lain);
  await lain.ok('POST',unggah.gambar,{dataUrl:PNG_KECIL});
  // What is stored stays readable, and deleting a photo makes room.
  await c.ok('POST','/api/saya/lembaga',{lembagaId:utama});
  await c.ok('DELETE',`/api/foto-kegiatan/${foto}`);
  for(const url of Object.values(unggah))await c.ok('POST',url,{dataUrl:PNG_KECIL});
  // Pro on top raises the cap to 10 GB; billing off never checks.
  const p=await siapkan(on);
  await db.query('UPDATE foto_kegiatan SET ukuran=$2 WHERE id=$1',[p.foto,batas-1]);
  assert.equal((await p.c.req('POST',unggah.gambar,{dataUrl:PNG_KECIL})).status,403);
  await beriPro(p.c,AWAL,'2027-01-09T03:00:00Z');
  await p.c.ok('POST',unggah.gambar,{dataUrl:PNG_KECIL});
  // One row holds at most 2 GB (int), so five of them fill the 10 GB.
  await db.query('UPDATE foto_kegiatan SET ukuran=2147483647 WHERE id=$1',[p.foto]);
  await db.query(`INSERT INTO foto_kegiatan SELECT (jsonb_populate_record(f,jsonb_build_object('id',gen_random_uuid()))).* FROM foto_kegiatan f,generate_series(1,4) WHERE f.id=$1`,[p.foto]);
  const penuh=await p.c.req('POST',unggah.gambar,{dataUrl:PNG_KECIL});
  assert.equal(penuh.status,403);assert.equal(penuh.body.detail.paket,'pro');assert.equal(penuh.body.detail.batas,BATAS_PAKET.pro.penyimpanan);
  // The free plan: 200 MB, full for every kind of upload; a bigger plan makes room at once.
  const g=await siapkan(on,false),batasGratis=BATAS_PAKET.gratis.penyimpanan;
  await db.query('UPDATE foto_kegiatan SET ukuran=$2 WHERE id=$1',[g.foto,batasGratis-png]);
  await g.c.ok('POST',g.unggah.gambar,{dataUrl:PNG_KECIL});
  for(const url of Object.values(g.unggah)){
    const r=await g.c.req('POST',url,{dataUrl:PNG_KECIL});
    assert.equal(r.status,403,url);assert.deepEqual(r.body.detail,{batas:batasGratis,paket:'gratis',terpakai:batasGratis});
  }
  await beriPro(g.c,AWAL,'2027-01-09T03:00:00Z');
  for(const url of Object.values(g.unggah))await g.c.ok('POST',url,{dataUrl:PNG_KECIL});
  // Pro over: back to 200 MB. What is stored stays; only new uploads stop.
  on.clock.set('2027-01-13T03:00:00Z');
  assert.equal((await g.c.req('POST',g.unggah.gambar,{dataUrl:PNG_KECIL})).body.error,'BATAS_PENYIMPANAN');
  assert.ok((await g.c.ok('GET','/api/langganan')).penyimpananTerpakai>batasGratis);
  reset();
  const o=await siapkan(off);
  await db.query('UPDATE foto_kegiatan SET ukuran=$2 WHERE id=$1',[o.foto,batas-1]);
  await o.c.ok('POST',unggah.gambar,{dataUrl:PNG_KECIL});
});

// ---------- AI ----------

const pemakai=(lembagaId:string,now:Date,demo=false):kredit.Pemakai=>({lembagaId,zona:'Asia/Jakarta',demo,penggunaId:null,now});
async function pakai(p:kredit.Pemakai,n:number){for(let i=0;i<n;i++)await kredit.selesaikan(db,(await kredit.cadangkan(db,p,'pembahasan',true))!,true,p.now);}
const kemarinPenuh=(lembagaId:string,n:number,now:Date)=>db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil,gratis,pada) SELECT $1,'pembahasan',true,true,$2 FROM generate_series(1,$3)`,
  [lembagaId,new Date(now.getTime()-HARI),n]);

test('AI: each plan has its own daily cap and monthly allowance; billing off keeps the old ceiling', async()=>{
  reset();
  const now=new Date(AWAL);
  for(const jenis of ['gratis','seumur_hidup','pro'] as const){
    const c=await daftarLembaga(on.app);
    if(jenis==='seumur_hidup')await beriSeumurHidup(c);
    if(jenis==='pro')await beriPro(c,AWAL,'2027-01-09T03:00:00Z');
    const l=await lembagaId(c);
    const b=BATAS_PAKET[jenis];
    // Lifetime has no monthly allowance: every use needs credit from the first one.
    if(b.aiGratisBulanan===0){
      assert.equal(await kredit.cadangkan(db,pemakai(l,now),'pembahasan',true),null,`${jenis}: no allowance, no credit`);
      await kredit.catatOperator(db,'tambah_manual',{lembagaId:l,jumlah:b.aiHarian,catatan:'test top-up',oleh:'Ops'},now);
    }
    // Daily cap, free and paid alike.
    await pakai(pemakai(l,now),b.aiHarian);
    assert.equal(await kode(kredit.cadangkan(db,pemakai(l,now),'pembahasan',true)),'429 KUOTA_AI_HABIS',jenis);
    const ctx=await ctxOf(db,c,on.clock.now);
    const st=await ai.statusAi(ctx,async()=>'{}',true);
    assert.equal(st.batasHarian,b.aiHarian);assert.equal(st.gratis!.batas,b.aiGratisBulanan);
    // Monthly allowance: once used up, the next use needs credit.
    const besok=new Date(now.getTime()+HARI);
    await kemarinPenuh(l,Math.max(0,b.aiGratisBulanan-b.aiHarian),besok);
    assert.equal(await kredit.cadangkan(db,pemakai(l,besok),'pembahasan',true),null,`${jenis}: allowance used up, no credit`);
    await kredit.catatOperator(db,'tambah_manual',{lembagaId:l,jumlah:5,catatan:'test top-up',oleh:'Ops'},besok);
    const r=(await kredit.cadangkan(db,pemakai(l,besok),'pembahasan',true))!;
    assert.equal(r.gratis,false);
  }
  // Billing off: the earlier ceiling (BATAS_HARIAN), all free.
  const c=await daftarLembaga(off.app);
  const l=await lembagaId(c);
  for(let i=0;i<kredit.BATAS_HARIAN;i++)await kredit.selesaikan(db,(await kredit.cadangkan(db,pemakai(l,now),'pembahasan',false))!,true,now);
  assert.equal(await kode(kredit.cadangkan(db,pemakai(l,now),'pembahasan',false)),'429 KUOTA_AI_HABIS');
});

test('AI: Pro\'s larger allowance ends with its grace period', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await beriPro(c,AWAL,'2026-12-10T03:00:00Z');
  const l=await lembagaId(c);
  const dalam=new Date('2026-12-13T02:00:00Z');
  await kemarinPenuh(l,20,dalam);
  assert.equal((await kredit.cadangkan(db,pemakai(l,dalam),'pembahasan',true))!.gratis,true,'Pro in grace: 100 free');
  const lewat=new Date('2026-12-13T04:00:00Z');
  assert.equal(await kredit.cadangkan(db,pemakai(l,lewat),'pembahasan',true),null,'free plan: 10 free, used up');
});

test('report paragraphs need credit on every plan; the demo keeps its small allowance', async()=>{
  reset();
  const now=new Date(AWAL);
  const naratorAi:Narator=async()=>({teks:'Paragraf AI.',sumber:'ai'});
  const data={murid:{nama:'Uji',jenjang:null},periode:'2026-12',kehadiran:{hadir:1,izin:0,sakit:0,alpa:0,total:1},sesi:[],nilai:{rataRata:null,awal:null,akhir:null},
    capaian:{paham:0,perlu_latihan:0,belum:0},perluDilatih:[],paket:null};
  for(const jenis of ['gratis','seumur_hidup','pro'] as const){
    const c=await daftarLembaga(on.app);
    if(jenis==='seumur_hidup')await beriSeumurHidup(c);
    if(jenis==='pro')await beriPro(c,AWAL,'2027-01-09T03:00:00Z');
    const l=await lembagaId(c);
    const n=naratorBerkredit(db,{lembagaId:l,zona:'Asia/Jakarta',demo:false},()=>now,naratorAi);
    assert.equal((await n(data,'id')).sumber,'templat',jenis);
    await kredit.catatOperator(db,'tambah_manual',{lembagaId:l,jumlah:1,catatan:'test top-up',oleh:'Ops'},now);
    assert.equal((await n(data,'id')).sumber,'ai',jenis);
    assert.equal(await kredit.saldoKredit(db,l),0);
  }
  const d=new Client(on.app);await d.ok('POST','/api/auth/demo');
  const r=await kredit.cadangkan(db,pemakai(await lembagaId(d),now,true),'laporan',true);
  assert.equal(r?.gratis,true);
});

// ---------- Automatic WhatsApp ----------

const URL_PUBLIK='https://les.test';
const jadwalkan=(berbayar=true)=>jadwalkanSemua(db,on.clock.now(),URL_PUBLIK,{berbayar});
async function kirimSemua(){
  for(let i=0;i<60;i++){
    const r=await kirimAntrean(db,()=>on.wa,on.clock.now(),()=>0,URL_PUBLIK);
    if(r.terkirim+r.batal+r.gagal===0)break;
    on.clock.set(new Date(on.clock.now().getTime()+21_000).toISOString());
  }
}
const kiriman=async(c:Client)=>(await c.ok('GET','/api/wa-kiriman')).filter((k:{pemicu:string})=>k.pemicu!=='tautan_masuk') as Array<{pemicu:string;status:string;teks:string}>;
async function siapWa(){
  reset();
  const c=await daftarLembaga(on.app);
  await c.ok('PATCH','/api/lembaga',{kontakMsisdn:nomor()});
  const m=await c.ok('POST','/api/murid',{nama:'Dina',wali:{nama:'Bu Dina',msisdn:nomor()}});
  await c.ok('POST','/api/wa-sambung');
  assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');
  return {c,m};
}
async function peristiwa(c:Client,m:{id:string},deskripsi:string){
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi,jumlah:10000,jatuhTempo:'2026-12-30'});
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:5000,metode:'tunai'});
  return t;
}

test('WhatsApp, free plan: no automatic message of any family is created; with billing off they are', async()=>{
  const {c,m}=await siapWa();
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'Mat 3x',jumlahPertemuan:3,masaBerlakuHari:30,harga:0});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01'});
  const s=(await c.ok('POST','/api/sesi',{judul:'Les',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'}); // quota: 2 left
  await peristiwa(c,m,'Modul'); // invoice issued, payment receipt
  await c.ok('POST','/api/jadwal',{judul:'Mat',hari:4,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  await jadwalkan();
  on.clock.set('2026-12-09T11:01:00Z'); await jadwalkan(); // 18:01 WIB: tomorrow's schedule
  on.clock.set('2026-12-09T13:01:00Z'); await jadwalkan(); // 20:01 WIB: owner summary
  assert.deepEqual(await kiriman(c),[]);
  // A person's own actions are not gated: the test message and the invite link.
  await c.ok('POST','/api/wa-uji',{});
  assert.equal((await kiriman(c)).filter(k=>k.pemicu==='uji').length,1);
  // The same facts with billing off make messages.
  on.clock.set('2026-12-09T04:00:00Z');
  await jadwalkan(false);
  const pemicu=new Set((await kiriman(c)).map(k=>k.pemicu));
  for(const p of ['sisa_sedikit','tagihan_terbit','pembayaran'])assert.ok(pemicu.has(p),p);
});

test('WhatsApp, Pro and lifetime: automatic messages are created', async()=>{
  for(const jenis of ['pro','seumur_hidup']){
    const {c,m}=await siapWa();
    if(jenis==='pro')await beriPro(c,'2026-12-01T00:00:00Z','2027-01-09T03:00:00Z');else await beriSeumurHidup(c,'2026-12-01T00:00:00Z');
    on.clock.set('2026-12-09T04:00:00Z');
    await peristiwa(c,m,'Modul');
    await jadwalkan();
    assert.deepEqual((await kiriman(c)).map(k=>k.pemicu).sort(),['pembayaran','tagihan_terbit'],jenis);
  }
});

test('WhatsApp: when Pro ends nothing new is queued but what was queued is still sent; renewal resumes without back-fill', async()=>{
  const {c,m}=await siapWa();
  await beriPro(c,'2026-12-01T00:00:00Z','2026-12-10T00:00:00Z');
  // Last hour of the grace period: an invoice is queued, not yet sent.
  on.clock.set('2026-12-12T23:30:00Z');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Sebelum',jumlah:10000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  assert.deepEqual((await kiriman(c)).map(k=>[k.pemicu,k.status]),[['tagihan_terbit','antre']]);
  // Grace over: a new invoice makes no message; the queued one is still sent (07:00 WIB, past quiet hours).
  on.clock.set('2026-12-13T00:30:00Z');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Selama gratis',jumlah:20000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  on.clock.set('2026-12-13T01:00:00Z');
  await jadwalkan();
  await kirimSemua();
  let semua=await kiriman(c);
  assert.equal(semua.length,1);assert.equal(semua[0]!.status,'terkirim');assert.match(semua[0]!.teks,/Sebelum/);
  // Renewed at 10:00 WIB: the invoice from the gap is not sent afterwards, a new one is.
  on.clock.set('2026-12-13T03:00:00Z');
  await beriPro(c,'2026-12-13T03:00:00Z','2027-01-13T03:00:00Z');
  await jadwalkan();
  assert.equal((await kiriman(c)).length,1,'no back-fill');
  on.clock.set('2026-12-13T03:10:00Z');
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Sesudah',jumlah:30000,jatuhTempo:'2026-12-30'});
  await jadwalkan();
  semua=await kiriman(c);
  assert.equal(semua.length,2);
  assert.ok(semua.some(k=>k.status==='antre'&&/Sesudah/.test(k.teks)));
  assert.ok(!semua.some(k=>/Selama gratis/.test(k.teks)));
  reset();
});

test('WhatsApp: the worker gates by plan only with billing on; demo institutions are never gated', async()=>{
  const {c,m}=await siapWa();
  on.clock.set('2026-12-09T04:00:00Z');
  await peristiwa(c,m,'Modul');
  await jalankanPutaran({db,publicAppUrl:URL_PUBLIK,gatewayUntuk:()=>null,now:on.clock.now,berbayar:true},{paksa:true});
  assert.deepEqual(await kiriman(c),[]);
  await db.query('UPDATE lembaga SET demo=true WHERE id=$1',[await lembagaId(c)]);
  await jadwalkan();
  assert.equal((await kiriman(c)).length,2);
  reset();
});

// ---------- Pro renewal reminders ----------

test('renewal reminders: 7 days and 1 day before the end, and on it; once each; lifetime holders get the lifetime wording', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  const sampai=new Date('2027-01-20T03:00:00Z');
  await beriPro(c,AWAL,sampai);
  const pid=await penggunaId(c);
  const seumur=await daftarLembaga(on.app);
  await beriPro(seumur,AWAL,sampai);
  await beriSeumurHidup(seumur);
  const o={publicAppUrl:URL_PUBLIK,alamatBalas:'support@bimbeldesk.test'};
  const spid=await penggunaId(seumur);
  const semua=async()=>(await db.query<{kunci:string;subjek:string;html:string;pengguna_id:string}>(`SELECT kunci,subjek,html,pengguna_id FROM kiriman_email
    WHERE pemicu='pro_berakhir' AND pengguna_id=ANY($1::uuid[]) ORDER BY dibuat_pada`,[[pid,spid]])).rows;
  const surat=async()=>(await semua()).filter(x=>x.pengguna_id===pid);
  const pada=(ms:number)=>new Date(sampai.getTime()+ms);
  await ingatkanAkhirPro(db,pada(-8*HARI),o);
  assert.equal((await surat()).length,0);
  await ingatkanAkhirPro(db,pada(-7*HARI+3600_000),o);
  await ingatkanAkhirPro(db,pada(-6*HARI),o);
  assert.deepEqual((await surat()).map(s=>s.subjek),['Your BimbelDesk Pro ends in 7 days']);
  await ingatkanAkhirPro(db,pada(-HARI+60_000),o);
  await ingatkanAkhirPro(db,pada(-3600_000),o);
  await ingatkanAkhirPro(db,pada(60_000),o);
  await ingatkanAkhirPro(db,pada(2*HARI),o);
  await ingatkanAkhirPro(db,pada(3*HARI),o);
  const s=await surat();
  assert.deepEqual(s.map(x=>x.subjek),['Your BimbelDesk Pro ends in 7 days','Your BimbelDesk Pro ends tomorrow','Your BimbelDesk Pro has ended']);
  // The lifetime holder is reminded too, told they fall back to the lifetime seat, not to free.
  const lain=(await semua()).filter(x=>x.pengguna_id===spid);
  assert.equal(lain.length,3);
  assert.match(lain[0]!.html,/founders&#39; lifetime seat/);assert.doesNotMatch(lain[0]!.html,/free plan/);
  assert.doesNotMatch(s[0]!.html,/lifetime seat/);
  assert.match(s[2]!.html,/3 more days/);assert.match(s[2]!.html,/23 January 2027/);assert.match(s[2]!.html,/https:\/\/les\.test\/harga/);
  // A renewal is a new period: its reminders go again.
  await beriPro(c,sampai,'2027-02-20T03:00:00Z');
  await ingatkanAkhirPro(db,new Date('2027-02-14T03:00:00Z'),o);
  assert.equal((await surat()).length,4);
});

test('renewal reminders run in the worker only with billing on and email configured, and are sent once', async()=>{
  reset();
  const c=await daftarLembaga(on.app);
  await db.query('UPDATE pengguna SET bahasa=$2 WHERE id=$1',[await penggunaId(c),'id']);
  await beriPro(c,AWAL,'2026-12-12T03:00:00Z');
  const surel=new FakeEmail();
  const putaran=(berbayar:boolean,email:FakeEmail|null)=>jalankanPutaran({db,publicAppUrl:URL_PUBLIK,gatewayUntuk:()=>null,now:on.clock.now,berbayar,email,alamatBalas:'support@bimbeldesk.test'},{paksa:true});
  const email=(await c.ok('GET','/api/saya')).email;
  const milik=async()=>surel.terkirim.filter(e=>e.recipient===email.toLowerCase());
  await putaran(false,surel);
  await putaran(true,null);
  assert.equal((await milik()).length,0);
  await putaran(true,surel);
  await putaran(true,surel);
  const kirim=await milik();
  assert.equal(kirim.length,1);assert.equal(kirim[0]!.subject,'Pro BimbelDesk Anda berakhir 7 hari lagi');assert.equal(kirim[0]!.pengirim,'support');
});

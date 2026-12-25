import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { bersihkanDemo } from '../packages/modules/src/demo.js';
import { jadwalkanSemua,kirimAntrean } from '../packages/modules/src/whatsapp.js';
import { FakeWhatsapp } from '../packages/whatsapp/src/fake.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

test('demo: complete sample institute, fake WhatsApp, deleted after 24 hours along with its facts', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const c=new Client(app);
  await c.ok('POST','/api/auth/demo');
  const saya=await c.ok('GET','/api/saya');
  assert.equal(saya.demo,true);
  // Six active students, and two who stopped (for the owner's trends).
  const murid=await c.ok('GET','/api/murid');
  assert.equal(murid.filter((m:any)=>m.aktif).length,6);
  assert.equal(murid.length,8);
  assert.equal((await c.ok('GET','/api/daftar-tunggu')).length,1);
  assert.ok((await c.ok('GET','/api/hari-ini')).length>=1);
  const piutang=await c.ok('GET','/api/piutang');
  assert.ok(piutang.total>0);
  assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');
  // A finished sample tryout built from the ready-made bank, with results shared.
  const to=await c.ok('GET','/api/tryout');
  assert.equal(to.length,1);assert.equal(to[0].status,'ditutup');assert.equal(to[0].selesai,5);assert.ok(to[0].hasilDibagikanPada);
  const hasil=await c.ok('GET',`/api/tryout/${to[0].id}/hasil`);
  assert.deepEqual(hasil.peringkat.map((p:any)=>p.nilai).sort((a:number,b:number)=>b-a),[100,90,80,70,60]);
  assert.ok((await c.ok('GET','/api/bank-siap')).length>=60,'the ready-made bank is there for the demo too');
  const demoWa=new FakeWhatsapp({selaluMasuk:true});
  const t=(await c.ok('GET','/api/tagihan?status=terbuka'))[0];
  clock.set('2026-12-09T03:10:00Z');
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1000,metode:'tunai'});
  await jadwalkanSemua(db,clock.now(),'https://les.test');
  await kirimAntrean(db,l=>l.demo?demoWa:null,clock.now(),()=>0,'https://les.test');
  assert.equal(demoWa.terkirim.length,1,'demo messages go only to the fake gateway');
  const lain=await daftarLembaga(app,'privat');
  // lembaga.dibuat_pada uses the database clock (real time), so measure cleanup relative to now.
  const sekarang=Date.now();
  assert.equal(await bersihkanDemo(db,new Date(sekarang+60_000)),0);
  assert.equal(await bersihkanDemo(db,new Date(sekarang+25*3600_000)),1);
  assert.equal((await c.req('GET','/api/saya')).status,401);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM pengguna WHERE email LIKE $1',['demo-%'])).rows[0].n,0);
  assert.equal((await lain.req('GET','/api/saya')).status,200,'other institutes are untouched');
});

test('student import: preview flags errors per row; save only when all rows are valid', async()=>{
  const c=await daftarLembaga(app,'privat');
  const baris=[{nama:'Ani',namaWali:'Bu Ani',nomorWali:'0812-3000-0001'},{nama:'Budi',namaWali:'Pak Budi',nomorWali:'12345'},
    {nama:'',namaWali:'X',nomorWali:'0812-3000-0002'},{nama:'Ani',namaWali:'Bu Ani',nomorWali:'+62 812 3000 0001'}];
  const p=await c.ok('POST','/api/impor-murid',{baris});
  assert.equal(p.valid,false);
  assert.deepEqual(p.baris.map((b:any)=>b.salah),[[],['NOMOR_TIDAK_VALID'],['NAMA_KOSONG'],['MURID_SUDAH_ADA']]);
  const gagal=await c.ok('POST','/api/impor-murid',{baris,simpan:true});
  assert.equal(gagal.disimpan,0);assert.equal((await c.ok('GET','/api/murid')).length,0);
  const ok=await c.ok('POST','/api/impor-murid',{baris:[baris[0],{nama:'Adik Ani',namaWali:'Bu Ani',nomorWali:'081230000001'}],simpan:true});
  assert.equal(ok.disimpan,2);
  const murid=await c.ok('GET','/api/murid');
  assert.equal(murid.length,2);assert.equal(murid[0].waliId,murid[1].waliId);
  assert.equal((await c.ok('POST','/api/impor-murid',{baris:[baris[0]]})).baris[0].salah[0],'MURID_SUDAH_ADA');
});

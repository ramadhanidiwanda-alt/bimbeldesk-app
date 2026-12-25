import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());
const nomor=()=>`0813${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
const DES='/api/kalender?dari=2026-12-01&sampai=2026-12-31';

async function siapkan() {
  clock.set('2026-12-09T03:00:00Z'); // Wednesday 10:00 WIB
  const c=await daftarLembaga(app,'bimbel');
  const a=await c.ok('POST','/api/murid',{nama:'Ayu',wali:{nama:'Ibu Ayu',msisdn:nomor()}});
  const b=await c.ok('POST','/api/murid',{nama:'Bima',wali:{nama:'Ibu Bima',msisdn:nomor()}});
  // Two Wednesday classes for the same tutor that overlap: 16:00–17:30 and 17:00–18:00.
  const mat=await c.ok('POST','/api/jadwal',{judul:'Mat',hari:3,jamMulai:'16:00',durasiMenit:90,muridIds:[a.id,b.id],berlakuMulai:'2026-12-01'});
  const fis=await c.ok('POST','/api/jadwal',{judul:'Fis',hari:3,jamMulai:'17:00',durasiMenit:60,muridIds:[a.id],berlakuMulai:'2026-12-01'});
  return {c,a,b,mat,fis};
}
const di=(k:any,tanggal:string,judul:string)=>k.item.find((i:any)=>i.tanggal===tanggal&&i.judul===judul);

test('projects recurring schedules onto dates without writing; merges real sessions; statuses and clashes', async()=>{
  const {c,a,mat}=await siapkan();
  const extra=await c.ok('POST','/api/sesi',{judul:'Susulan',tanggal:'2026-12-12',jamMulai:'10:00',muridIds:[a.id]});
  // 2 Dec (past): Mat gets attendance for one of two students; Fis stays unrecorded.
  const hari2=await c.ok('GET','/api/hari-ini?tanggal=2026-12-02');
  const mat2=hari2.find((s:any)=>s.judul==='Mat');
  await c.ok('POST',`/api/sesi/${mat2.id}/kehadiran`,{muridId:a.id,status:'hadir'});
  // 16 Dec: Mat cancelled.
  const hari16=await c.ok('GET','/api/hari-ini?tanggal=2026-12-16');
  await c.ok('POST',`/api/sesi/${hari16.find((s:any)=>s.judul==='Mat').id}/batal`);
  const sebelum=(await db.query('SELECT count(*)::int AS n FROM sesi')).rows[0].n;

  const k=await c.ok('GET',DES);
  assert.equal(k.item.length,11,'5 Wednesdays x 2 classes + 1 extra session');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM sesi')).rows[0].n,sebelum,'reading the calendar writes nothing');
  assert.equal(di(k,'2026-12-02','Mat').status,'sebagian');
  assert.equal(di(k,'2026-12-02','Fis').status,'belum_dicatat');
  assert.equal(di(k,'2026-12-09','Mat').status,'akan_datang');
  assert.equal(di(k,'2026-12-09','Mat').sesiId,null,'not materialized yet');
  assert.equal(di(k,'2026-12-09','Mat').jadwalId,mat.id);
  assert.equal(di(k,'2026-12-09','Mat').jumlahMurid,2);
  assert.equal(di(k,'2026-12-16','Mat').status,'batal');
  const s=di(k,'2026-12-12','Susulan');
  assert.deepEqual({id:s.sesiId,tambahan:s.tambahan,status:s.status},{id:extra.id,tambahan:true,status:'akan_datang'});
  // Overlapping classes clash, except on the day one of them is cancelled.
  assert.equal(di(k,'2026-12-09','Mat').bentrok,true);assert.equal(di(k,'2026-12-09','Fis').bentrok,true);
  assert.equal(di(k,'2026-12-16','Fis').bentrok,false);
  assert.equal(di(k,'2026-12-12','Susulan').bentrok,false);
  // Summary: 10 running sessions (one cancelled); 2 Dec is past: 2 sessions, neither fully recorded.
  assert.deepEqual({sesi:k.ringkasan.sesi,batal:k.ringkasan.batal,belum:k.ringkasan.belumDicatat,persen:k.ringkasan.persenTercatat},{sesi:10,batal:1,belum:2,persen:0});
  assert.equal(k.ringkasan.jamMengajar,(4*90+5*60+90)/60);
  assert.equal(k.ringkasan.perTutor.length,1);
  // Finishing Mat on 2 Dec makes it 'selesai' and lifts the recorded share to 50%.
  await c.ok('POST',`/api/sesi/${mat2.id}/kehadiran`,{muridId:(await c.ok('GET',`/api/sesi/${mat2.id}`)).murid.find((m:any)=>m.nama==='Bima').muridId,status:'izin'});
  const k2=await c.ok('GET',DES);
  assert.equal(di(k2,'2026-12-02','Mat').status,'selesai');assert.equal(k2.ringkasan.persenTercatat,50);
});

test('range validation and the default range', async()=>{
  const {c}=await siapkan();
  assert.equal((await c.req('GET','/api/kalender?dari=2026-12-01&sampai=2027-01-20')).status,400,'more than 42 days');
  assert.equal((await c.req('GET','/api/kalender?dari=2026-12-10&sampai=2026-12-01')).status,400,'reversed');
  assert.equal((await c.req('GET','/api/kalender?dari=2026-12-01')).status,400,'half a range');
  assert.equal((await c.req('GET','/api/kalender?dari=2026-13-01&sampai=2026-12-01')).status,400);
  const k=await c.ok('GET','/api/kalender');
  assert.deepEqual([k.dari,k.sampai],['2026-12-01','2026-12-31']);
  assert.equal((await c.ok('GET','/api/kalender?dari=2026-11-30&sampai=2027-01-10')).item.length>0,true,'a 42-day grid is allowed');
});

test('a tutor sees only their own sessions; another institution sees none', async()=>{
  const {c,a}=await siapkan();
  const tag=Math.random().toString(36).slice(2,8);
  const tutor=await c.ok('POST','/api/tim',{nama:'Tutor Rina',email:`rina-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:1});
  await c.ok('POST','/api/jadwal',{judul:'Kimia',hari:5,jamMulai:'15:00',muridIds:[a.id],tutorId:tutor.id,berlakuMulai:'2026-12-01'});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email:`rina-${tag}@contoh.id`,sandi:'rahasia-123'});
  const kt=await t.ok('GET',DES);
  assert.ok(kt.item.length>0);
  assert.ok(kt.item.every((i:any)=>i.judul==='Kimia'&&i.tutorId===tutor.id));
  assert.equal((await c.ok('GET',DES)).ringkasan.perTutor.length,2);
  const lain=await daftarLembaga(app,'bimbel');
  assert.equal((await lain.ok('GET',DES)).item.length,0);
});

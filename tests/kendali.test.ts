import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb,testApi,daftarLembaga,ORIGIN,type Client } from './helpers.js';
import { LIBUR_NASIONAL,liburPada } from '../packages/modules/src/libur.js';
import { buatXlsx } from '../packages/modules/src/xlsx.js';

/*
 * The owner in control (migration 0029): Excel export, trends, national holidays, class capacity
 * and waiting list.
 */
const db=await freshDb();
after(()=>db.end());
const on=testApi(db,{berbayar:true});
const off=testApi(db);
const nomor=()=>`0811${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
const tambahMurid=async(c:Client,nama:string)=>(await c.ok('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:nomor()}})).id as string;
const penggunaId=async(c:Client)=>(await db.query<{pengguna_id:string}>('SELECT pengguna_id FROM sesi_login WHERE token=$1',[c.token()])).rows[0]!.pengguna_id;

async function unduh(app:typeof off.app,c:Client) {
  return app.inject({method:'POST',url:'/api/ekspor',headers:{origin:ORIGIN,cookie:c.cookie,'content-type':'application/json'},payload:'{}'});
}

test('xlsx writer: a valid zip that unzip can list and read, text never becomes a formula', ()=>{
  const isi=buatXlsx([{nama:'Murid: A/B',kolom:['Nama','Nilai'],baris:[['=1+1 & <b>',3],['Siti',null]]},{nama:'Murid: A/B',kolom:['X'],baris:[]}]);
  const dir=mkdtempSync(join(tmpdir(),'xlsx-'));
  try {
    const f=join(dir,'a.xlsx');writeFileSync(f,isi);
    const daftar=execFileSync('unzip',['-l',f]).toString();
    for(const n of ['[Content_Types].xml','xl/workbook.xml','xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml','xl/styles.xml'])assert.ok(daftar.includes(n),n);
    execFileSync('unzip',['-tq',f]);
    const lembar=execFileSync('unzip',['-p',f,'xl/worksheets/sheet1.xml']).toString();
    assert.ok(lembar.includes('=1+1 &amp; &lt;b&gt;'));
    assert.ok(!lembar.includes('<f>'));
    const wb=execFileSync('unzip',['-p',f,'xl/workbook.xml']).toString();
    assert.ok(wb.includes('name="Murid  A B"')&&wb.includes('name="Murid  A B 2"'),wb);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('export: owner only, every download audited; with billing on only Pro may export', async()=>{
  const c=await daftarLembaga(off.app);
  const m=await tambahMurid(c,'Budi Santoso');
  const program=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  await c.ok('POST','/api/paket',{muridId:m,programId:program.id,mulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'Mat SMP',hari:3,jamMulai:'16:00',muridIds:[m],kapasitas:4});
  assert.deepEqual(await c.ok('GET','/api/ekspor'),{boleh:true});
  const r=await unduh(off.app,c);
  assert.equal(r.statusCode,200,r.body);
  assert.match(String(r.headers['content-type']),/spreadsheetml/);
  assert.match(String(r.headers['content-disposition']),/^attachment; filename="bimbel-\d+-2026-12-09\.xlsx"$/);
  assert.equal(r.rawPayload.subarray(0,4).toString('hex'),'504b0304');
  const dir=mkdtempSync(join(tmpdir(),'ekspor-'));
  try {
    const f=join(dir,'e.xlsx');writeFileSync(f,r.rawPayload);
    const wb=execFileSync('unzip',['-p',f,'xl/workbook.xml']).toString();
    for(const n of ['Students','Guardians','Packages','Weekly classes','Attendance','Invoices','Payments','Tutor fees'])assert.ok(wb.includes(`name="${n}"`),n);
    assert.ok(execFileSync('unzip',['-p',f,'xl/worksheets/sheet1.xml']).toString().includes('Budi Santoso'));
    assert.ok(execFileSync('unzip',['-p',f,'xl/worksheets/sheet4.xml']).toString().includes('Mat SMP'));
  } finally {rmSync(dir,{recursive:true,force:true});}
  const audit=await db.query(`SELECT data FROM audit_log WHERE aksi='data.diekspor' ORDER BY id DESC LIMIT 1`);
  assert.equal(audit.rows[0].data.baris.murid,1);
  assert.equal(audit.rows[0].data.baris.paket,1);

  // An admin may not export.
  const email=`admin-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Admin',email,sandi:'rahasia-123',peran:'admin'});
  const { Client:K }=await import('./helpers.js');
  const admin=new K(off.app);
  await admin.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await unduh(off.app,admin)).statusCode,403);

  // Billing on: the free plan is refused with FITUR_PRO, Pro may export.
  const p=await daftarLembaga(on.app);
  assert.deepEqual(await p.ok('GET','/api/ekspor'),{boleh:false});
  const ditolak=await unduh(on.app,p);
  assert.equal(ditolak.statusCode,403);
  assert.equal(JSON.parse(ditolak.body).error,'FITUR_PRO');
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan,pada) VALUES ($1,'pro',$2,$3,'test',$2)`,
    [await penggunaId(p),new Date('2026-12-01T00:00:00Z'),new Date('2027-01-01T00:00:00Z')]);
  assert.equal((await unduh(on.app,p)).statusCode,200);
});

test('holidays: the built-in list has no duplicates and stays inside 2026 and 2027', ()=>{
  assert.equal(new Set(LIBUR_NASIONAL.map(l=>l.tanggal)).size,LIBUR_NASIONAL.length);
  assert.ok(LIBUR_NASIONAL.every(l=>/^202[67]-\d{2}-\d{2}$/.test(l.tanggal)));
  assert.equal(liburPada('2026-08-17')?.jenis,'nasional');
  assert.equal(liburPada('2026-12-24')?.jenis,'cuti_bersama');
  assert.equal(liburPada('2026-12-23'),null);
});

test('holidays: flagged by default, skipped when the owner chooses, cancelled in one action without touching attendance', async()=>{
  const c=await daftarLembaga(off.app);
  const a=await tambahMurid(c,'Ani');
  const kamis=await c.ok('POST','/api/jadwal',{judul:'Kamis',hari:4,jamMulai:'15:00',muridIds:[a],berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'Jumat',hari:5,jamMulai:'15:00',muridIds:[a],berlakuMulai:'2026-12-01'});
  // Default 'tandai': the session on Christmas Eve (cuti bersama) is created, and the calendar names the day.
  const hari=await c.ok('GET','/api/hari-ini?tanggal=2026-12-24');
  assert.equal(hari.length,1);
  const kal=await c.ok('GET','/api/kalender?dari=2026-12-01&sampai=2026-12-31');
  assert.deepEqual(kal.libur.map((l:any)=>l.tanggal),['2026-12-24','2026-12-25']);
  assert.equal(kal.aturanLibur,'tandai');
  assert.ok(kal.item.some((i:any)=>i.tanggal==='2026-12-25'));

  // 'lewati': no session on Christmas Day, nor a projection on the calendar. The existing 24th stays.
  const s=await c.ok('PATCH','/api/lembaga',{liburNasional:'lewati'});
  assert.equal(s.liburNasional,'lewati');
  assert.deepEqual(await c.ok('GET','/api/hari-ini?tanggal=2026-12-25'),[]);
  const kal2=await c.ok('GET','/api/kalender?dari=2026-12-01&sampai=2026-12-31');
  assert.ok(!kal2.item.some((i:any)=>i.tanggal==='2026-12-25'));
  assert.ok(kal2.item.some((i:any)=>i.tanggal==='2026-12-24'&&i.sesiId===hari[0].id));

  // One action cancels the holiday's sessions; the cancellation is a timestamp, nothing is deleted.
  const r=await c.ok('POST','/api/libur-nasional/batalkan',{tanggal:'2026-12-24'});
  assert.deepEqual(r,{dibatalkan:1,berisiAbsen:0});
  const sesi=await db.query('SELECT dibatalkan_pada FROM sesi WHERE jadwal_id=$1',[kamis.id]);
  assert.equal(sesi.rowCount,1);assert.ok(sesi.rows[0].dibatalkan_pada);
  assert.equal((await c.req('POST','/api/libur-nasional/batalkan',{tanggal:'2026-12-23'})).status,400);
  const daftar=await c.ok('GET','/api/libur-nasional');
  assert.equal(daftar.aturan,'lewati');
  assert.ok(daftar.libur.some((l:any)=>l.tanggal==='2027-03-10'));
});

test('capacity and waiting list: a full class refuses, the student waits, Home offers the freed seat', async()=>{
  const c=await daftarLembaga(off.app);
  const [a,b,d]=[await tambahMurid(c,'A'),await tambahMurid(c,'B'),await tambahMurid(c,'D')];
  assert.equal((await c.req('POST','/api/jadwal',{judul:'X',hari:2,jamMulai:'10:00',muridIds:[a,b,d],kapasitas:2})).body.error,'KELAS_PENUH');
  const j=await c.ok('POST','/api/jadwal',{judul:'Kelas kecil',hari:2,jamMulai:'10:00',muridIds:[a,b],kapasitas:2});
  const penuh=await c.req('POST',`/api/jadwal/${j.id}/murid`,{muridId:d});
  assert.equal(penuh.status,409);
  assert.equal(penuh.body.error,'KELAS_PENUH');
  // Adding someone already in stays a no-op even when full.
  await c.ok('POST',`/api/jadwal/${j.id}/murid`,{muridId:a});
  await c.ok('POST',`/api/jadwal/${j.id}/tunggu`,{muridId:d});
  await c.ok('POST',`/api/jadwal/${j.id}/tunggu`,{muridId:d});
  assert.equal((await c.req('POST',`/api/jadwal/${j.id}/tunggu`,{muridId:a})).body.error,'SUDAH_DI_KELAS');
  const t=await c.ok('GET',`/api/jadwal/${j.id}/tunggu`);
  assert.deepEqual([t.kapasitas,t.terisi,t.kursiKosong,t.menunggu.length],[2,2,0,1]);
  assert.deepEqual(await c.ok('GET','/api/daftar-tunggu'),[]);
  assert.equal((await c.ok('GET',`/api/jadwal/${j.id}`)).jumlahTunggu,1);
  // Still full: moving in is refused.
  assert.equal((await c.req('POST',`/api/jadwal/${j.id}/tunggu-masuk`,{muridId:d})).body.error,'KELAS_PENUH');

  // B stops (with a reason): a seat frees up and Home shows the card.
  await c.ok('PATCH',`/api/murid/${b}`,{aktif:false,alasanBerhenti:'pindah',catatanBerhenti:'Pindah kota'});
  const siap=await c.ok('GET','/api/daftar-tunggu');
  assert.equal(siap.length,1);
  assert.equal(siap[0].berikut.muridId,d);
  await c.ok('POST',`/api/jadwal/${j.id}/tunggu-masuk`,{muridId:d});
  assert.deepEqual(await c.ok('GET','/api/daftar-tunggu'),[]);
  const kelas=await c.ok('GET',`/api/jadwal/${j.id}`);
  assert.ok(kelas.murid.some((m:any)=>m.id===d));
  assert.equal(kelas.jumlahTunggu,0);
  const baris=await db.query(`SELECT hasil FROM daftar_tunggu WHERE murid_id=$1`,[d]);
  assert.deepEqual(baris.rows.map(r=>r.hasil),['masuk']);
  // Taking someone off the list closes the row instead of deleting it.
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{kapasitas:3});
  const e=await tambahMurid(c,'E');
  await c.ok('POST',`/api/jadwal/${j.id}/tunggu`,{muridId:e});
  await c.ok('POST',`/api/jadwal/${j.id}/tunggu-batal`,{muridId:e});
  assert.equal((await c.req('POST',`/api/jadwal/${j.id}/tunggu-batal`,{muridId:e})).status,404);
  assert.equal((await db.query(`SELECT hasil FROM daftar_tunggu WHERE murid_id=$1`,[e])).rows[0].hasil,'batal');
});

test('trends: active students, new students, stops with reasons and money in, per month; owner only', async()=>{
  const c=await daftarLembaga(off.app);
  const a=await tambahMurid(c,'Ani'),b=await tambahMurid(c,'Bayu');
  const s=await c.ok('POST','/api/sesi',{judul:'Mat',tanggal:'2026-12-08',jamMulai:'10:00',muridIds:[a,b]});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:a,status:'hadir'});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:b,status:'alpa'});
  const tg=await c.ok('POST','/api/tagihan',{muridId:a,jenis:'lain',deskripsi:'Les',jumlah:300000});
  await c.ok('POST',`/api/tagihan/${tg.id}/bayar`,{jumlah:300000,metode:'tunai',dibayarPada:'2026-12-05'});
  await c.ok('PATCH',`/api/murid/${b}`,{aktif:false,alasanBerhenti:'biaya'});
  // Switching off again (already off) records nothing new; switching back on and off records a second stop.
  await c.ok('PATCH',`/api/murid/${b}`,{aktif:false});
  const r=await c.ok('GET','/api/tren');
  assert.equal(r.bulan.length,12);
  assert.equal(r.bulan[0].periode,'2026-01');
  const des=r.bulan.at(-1);
  assert.deepEqual([des.periode,des.muridAktif,des.muridBaru,des.berhenti,des.uangMasuk],['2026-12',2,2,1,300000]);
  assert.deepEqual(r.alasanBerhenti,[{alasan:'biaya',jumlah:1}]);
  assert.equal(r.berhentiTerakhir[0].nama,'Bayu');
  assert.equal((await c.ok('GET','/api/tren?bulan=6')).bulan.length,6);
  // The stop is a fact: it cannot be edited.
  await assert.rejects(db.query(`UPDATE murid_berhenti SET alasan='lulus'`),/FAKTA_APPEND_ONLY/);
  // Not for admins.
  const email=`admin-tren-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Admin',email,sandi:'rahasia-123',peran:'admin'});
  const { Client:K }=await import('./helpers.js');
  const admin=new K(off.app);
  await admin.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await admin.req('GET','/api/tren')).status,403);
});

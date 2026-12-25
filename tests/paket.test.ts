import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

async function siapkan(mode:'privat'|'bimbel'='privat',jumlah=8) {
  const c=await daftarLembaga(app,mode);
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:`Paket ${jumlah}x`,jumlahPertemuan:jumlah,masaBerlakuHari:30,harga:300000});
  const nomor=`0813${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
  const m=await c.ok('POST','/api/murid',{nama:'Sinta',wali:{nama:'Pak Sinta',msisdn:nomor}});
  return {c,prog,m};
}
async function sesi(c:Client,muridIds:string[],tanggal:string) {
  return (await c.ok('POST','/api/sesi',{judul:'Les',tanggal,jamMulai:'15:00',muridIds})).id as string;
}

test('buy a package, attendance deducts quota, derived status is correct', async()=>{
  clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB
  const {c,prog,m}=await siapkan('privat',3);
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01',buatTagihan:false});
  let d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.sisa,3);assert.equal(d.status,'aktif');assert.equal(d.kedaluwarsa,'2026-12-30');
  const s1=await sesi(c,[m.id],'2026-12-02');
  const r=await c.ok('POST',`/api/sesi/${s1}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal(r.paket.sisa,2);
  const s2=await sesi(c,[m.id],'2026-12-03');
  await c.ok('POST',`/api/sesi/${s2}/kehadiran`,{muridId:m.id,status:'izin'});
  d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.sisa,2,'excused absence does not deduct (default rule)');
  const s3=await sesi(c,[m.id],'2026-12-04');
  await c.ok('POST',`/api/sesi/${s3}/kehadiran`,{muridId:m.id,status:'alpa'});
  const s4=await sesi(c,[m.id],'2026-12-05');
  await c.ok('POST',`/api/sesi/${s4}/kehadiran`,{muridId:m.id,status:'hadir'});
  d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.sisa,0);assert.equal(d.status,'habis');
  const s5=await sesi(c,[m.id],'2026-12-06');
  const tanpa=await c.ok('POST',`/api/sesi/${s5}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal(tanpa.tanpaPaket,true,'no package with remaining sessions -> warned, not negative');
  // Change s1 from present -> sick: one session is returned.
  await c.ok('POST',`/api/sesi/${s1}/kehadiran`,{muridId:m.id,status:'sakit'});
  d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.sisa,1);
  assert.ok(d.mutasi.length>=5,'history intact');
});

test('a future session cannot be marked', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const {c,prog,m}=await siapkan();
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,buatTagihan:false});
  const s=await sesi(c,[m.id],'2026-12-10');
  const r=await c.req('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal(r.body.error,'SESI_BELUM_TERJADI');
});

test('freezing extends expiry by the number of frozen days', async()=>{
  clock.set('2026-12-01T03:00:00Z');
  const {c,prog,m}=await siapkan();
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,buatTagihan:false});
  assert.equal((await c.ok('GET',`/api/paket/${p.id}`)).kedaluwarsaEfektif,'2026-12-30');
  await c.ok('POST',`/api/paket/${p.id}/beku`);
  assert.equal((await c.req('POST',`/api/paket/${p.id}/beku`)).body.error,'PAKET_SUDAH_DIBEKUKAN');
  clock.set('2026-12-11T03:00:00Z');
  let d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.status,'dibekukan');assert.equal(d.kedaluwarsaEfektif,'2027-01-09');
  // A session during the freeze does not deduct from the frozen package.
  const s=await sesi(c,[m.id],'2026-12-11');
  assert.equal((await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'})).tanpaPaket,true);
  await c.ok('POST',`/api/paket/${p.id}/lanjut`);
  clock.set('2026-12-20T03:00:00Z');
  d=await c.ok('GET',`/api/paket/${p.id}`);
  assert.equal(d.status,'aktif');assert.equal(d.kedaluwarsaEfektif,'2027-01-09');
});

test('the package expiring soonest is used first; renewing creates a new package', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const {c,prog,m}=await siapkan('privat',2);
  const lama=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-11-20',buatTagihan:false});
  const baru=await c.ok('POST',`/api/paket/${lama.id}/perpanjang`,{buatTagihan:false});
  const s=await sesi(c,[m.id],'2026-12-09');
  const r=await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal(r.paket.id,lama.id);
  const d=await c.ok('GET',`/api/paket/${baru.id}`);
  assert.equal(d.perpanjanganDari,lama.id);assert.equal(d.sisa,2);
});

test('corrections require a reason and are logged; the ledger rejects UPDATE/DELETE', async()=>{
  const {c,prog,m}=await siapkan();
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,buatTagihan:false});
  assert.equal((await c.req('POST',`/api/paket/${p.id}/koreksi`,{delta:1})).status,400);
  const d=await c.ok('POST',`/api/paket/${p.id}/koreksi`,{delta:-2,alasan:'dua pertemuan sebelum pakai aplikasi'});
  assert.equal(d.sisa,6);
  await assert.rejects(db.query('UPDATE mutasi_kuota SET delta=100 WHERE paket_id=$1',[p.id]),/FAKTA_APPEND_ONLY/);
  await assert.rejects(db.query('DELETE FROM mutasi_kuota WHERE paket_id=$1',[p.id]),/FAKTA_APPEND_ONLY/);
});

test('property: independent model — remaining always = bought + corrections − deducting sessions, never negative', async()=>{
  clock.set('2026-12-28T03:00:00Z');
  const {c,prog,m}=await siapkan('privat',30);
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01',buatTagihan:false});
  const memotong=new Set(['hadir','alpa']);
  const statusList=['hadir','alpa','izin','sakit'] as const;
  let rng=12345;const rand=(n:number)=>{rng=(rng*1103515245+12345)%2147483648;return rng%n;};
  // Model: latest status per session, computed without reading the database.
  const sesiIds:string[]=[];const terakhir=new Map<string,string>();let koreksi=0;
  for(let i=0;i<70;i++){
    const aksi=rand(10);
    if((aksi<3&&sesiIds.length<20)||sesiIds.length===0){
      sesiIds.push(await sesi(c,[m.id],`2026-12-${String(1+rand(27)).padStart(2,'0')}`));
    } else if(aksi<9){
      const s=sesiIds[rand(sesiIds.length)]!;const st=statusList[rand(4)]!;
      await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:st});
      terakhir.set(s,st);
    } else {
      await c.ok('POST',`/api/paket/${p.id}/koreksi`,{delta:1,alasan:'uji properti'});koreksi++;
    }
    const d=await c.ok('GET',`/api/paket/${p.id}`);
    const terpotong=[...terakhir.values()].filter(st=>memotong.has(st)).length;
    assert.equal(d.sisa,30+koreksi-terpotong,`step ${i}`);
    assert.ok(d.sisa>=0);
    assert.equal(d.mutasi.reduce((t:number,x:any)=>t+x.delta,0),d.sisa);
  }
});

test('an excused absence changed to present after the package ran out uses the new package, not a negative balance', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const {c,prog,m}=await siapkan('privat',1);
  const p1=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01',buatTagihan:false});
  const s1=await sesi(c,[m.id],'2026-12-02');
  await c.ok('POST',`/api/sesi/${s1}/kehadiran`,{muridId:m.id,status:'izin'});
  const s2=await sesi(c,[m.id],'2026-12-03');
  await c.ok('POST',`/api/sesi/${s2}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal((await c.ok('GET',`/api/paket/${p1.id}`)).sisa,0);
  const p2=await c.ok('POST',`/api/paket/${p1.id}/perpanjang`,{buatTagihan:false});
  const r=await c.ok('POST',`/api/sesi/${s1}/kehadiran`,{muridId:m.id,status:'hadir'});
  assert.equal((await c.ok('GET',`/api/paket/${p1.id}`)).sisa,0,'old package is not negative');
  // New package starts today; the 2 Dec session is before its start: recorded without a package.
  assert.equal(r.tanpaPaket,true);
  assert.equal((await c.ok('GET',`/api/paket/${p2.id}`)).sisa,1);
  // present -> excused -> present on a package with remaining sessions stays consistent
  const s3=await sesi(c,[m.id],'2026-12-09');
  await c.ok('POST',`/api/sesi/${s3}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST',`/api/sesi/${s3}/kehadiran`,{muridId:m.id,status:'izin'});
  assert.equal((await c.ok('GET',`/api/paket/${p2.id}`)).sisa,1);
  await c.ok('POST',`/api/sesi/${s3}/kehadiran`,{muridId:m.id,status:'alpa'});
  assert.equal((await c.ok('GET',`/api/paket/${p2.id}`)).sisa,0);
  assert.equal((await c.req('POST',`/api/paket/${p1.id}/perpanjang`,{buatTagihan:false})).status,409,'duplicate renewal is rejected');
});

test('concurrent attendance on the last remaining session deducts only once', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const {c,prog,m}=await siapkan('privat',1);
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01',buatTagihan:false});
  const s=await Promise.all(['2026-12-02','2026-12-03','2026-12-04'].map(t=>sesi(c,[m.id],t)));
  const hasil=await Promise.all(s.map(id=>c.ok('POST',`/api/sesi/${id}/kehadiran`,{muridId:m.id,status:'hadir'})));
  assert.equal(hasil.filter(h=>!h.tanpaPaket).length,1);
  assert.equal((await c.ok('GET',`/api/paket/${p.id}`)).sisa,0);
});

test('a session inside a closed freeze period does not deduct from the package', async()=>{
  clock.set('2026-12-05T03:00:00Z');
  const {c,prog,m}=await siapkan();
  const p=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-12-01',buatTagihan:false});
  await c.ok('POST',`/api/paket/${p.id}/beku`);
  clock.set('2026-12-10T03:00:00Z');
  await c.ok('POST',`/api/paket/${p.id}/lanjut`);
  const sBeku=await sesi(c,[m.id],'2026-12-07');
  assert.equal((await c.ok('POST',`/api/sesi/${sBeku}/kehadiran`,{muridId:m.id,status:'hadir'})).tanpaPaket,true);
  const sLanjut=await sesi(c,[m.id],'2026-12-10');
  assert.equal((await c.ok('POST',`/api/sesi/${sLanjut}/kehadiran`,{muridId:m.id,status:'hadir'})).paket.id,p.id);
});

test('a tutor only sees and marks their own sessions', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const {c,prog,m}=await siapkan('bimbel');
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,buatTagihan:false});
  await c.ok('POST','/api/tim',{nama:'Kak A',email:`ka-${Date.now()}@contoh.id`,sandi:'rahasia-123',peran:'tutor'});
  const tim=await c.ok('GET','/api/tim');
  const tutorA=tim.find((t:any)=>t.nama==='Kak A');
  const sOwner=await sesi(c,[m.id],'2026-12-09');
  const sTutor=(await c.ok('POST','/api/sesi',{judul:'Les A',tanggal:'2026-12-09',jamMulai:'17:00',muridIds:[m.id],tutorId:tutorA.id})).id;
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email:tutorA.email,sandi:'rahasia-123'});
  const hari=await t.ok('GET','/api/hari-ini?tanggal=2026-12-09');
  assert.deepEqual(hari.map((s:any)=>s.id),[sTutor]);
  assert.equal((await t.req('POST',`/api/sesi/${sOwner}/kehadiran`,{muridId:m.id,status:'hadir'})).status,404);
  await t.ok('POST',`/api/sesi/${sTutor}/kehadiran`,{muridId:m.id,status:'hadir'});
  await t.ok('PUT',`/api/sesi/${sTutor}/catatan`,{muridId:m.id,materi:'Pecahan',capaian:'perlu_latihan',nilai:70});
  assert.equal((await t.req('GET','/api/murid')).status,403);
  const lain=await c.ok('POST','/api/murid',{nama:'Bukan murid A',wali:{nama:'W',msisdn:`0819${String(Date.now()).slice(-7)}`}});
  assert.equal((await t.req('POST','/api/sesi',{judul:'X',tanggal:'2026-12-09',jamMulai:'18:00',muridIds:[lain.id]})).status,404,'a tutor cannot pull other students');
  assert.equal((await t.req('POST','/api/paket',{muridId:m.id,programId:prog.id})).status,403);
});

test('weekly schedule is materialised into sessions; changing the schedule does not touch marked sessions', async()=>{
  clock.set('2026-12-09T03:00:00Z'); // Wednesday
  const {c,prog,m}=await siapkan();
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id,buatTagihan:false});
  const j=await c.ok('POST','/api/jadwal',{judul:'Mat',hari:3,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  const hari=await c.ok('GET','/api/hari-ini?tanggal=2026-12-09');
  assert.equal(hari.length,1);assert.equal(hari[0].jamMulai,'16:00');
  assert.equal((await c.ok('GET','/api/hari-ini?tanggal=2026-12-09')).length,1,'idempoten');
  await c.ok('POST',`/api/sesi/${hari[0].id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('GET','/api/hari-ini?tanggal=2026-12-16');
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{jamMulai:'17:00'});
  assert.equal((await c.ok('GET','/api/hari-ini?tanggal=2026-12-09'))[0].jamMulai,'16:00','marked session unchanged');
  assert.equal((await c.ok('GET','/api/hari-ini?tanggal=2026-12-16'))[0].jamMulai,'17:00','upcoming sessions follow the new schedule');
  assert.equal((await c.ok('GET','/api/hari-ini?tanggal=2026-12-10')).length,0,'Thursday is empty');
  assert.equal((await c.req('GET','/api/hari-ini?tanggal=2030-01-01')).body.error,'TANGGAL_DI_LUAR_JANGKAUAN');
  // PATCH without a duration does not change the duration; a cancelled session stays cancelled after the schedule changes.
  const j2=await c.ok('POST','/api/jadwal',{judul:'IPA',hari:3,jamMulai:'19:00',durasiMenit:45,muridIds:[m.id],berlakuMulai:'2026-12-01'});
  await c.ok('PATCH',`/api/jadwal/${j2.id}`,{judul:'IPA 2'});
  assert.equal((await c.ok('GET',`/api/jadwal/${j2.id}`)).durasiMenit,45);
  const s23=(await c.ok('GET','/api/hari-ini?tanggal=2026-12-23')).find((x:any)=>x.judul==='IPA 2');
  await c.ok('POST',`/api/sesi/${s23.id}/batal`);
  await c.ok('PATCH',`/api/jadwal/${j2.id}`,{judul:'IPA 3'});
  assert.equal((await c.ok('GET',`/api/sesi/${s23.id}`)).batal,true);
  assert.equal((await c.req('POST','/api/jadwal',{judul:'X',hari:1,jamMulai:'10:00',muridIds:[m.id],berlakuMulai:'2026-12-10',berlakuSampai:'2026-12-01'})).status,400);
  assert.equal((await c.req('POST','/api/paket',{muridId:m.id,programId:prog.id,mulai:'2026-13-45'})).status,400);
});

test('a guardian with the same number is reused for siblings', async()=>{
  const c=await daftarLembaga(app,'privat');
  const a=await c.ok('POST','/api/murid',{nama:'Kakak',wali:{nama:'Ibu',msisdn:'0812-1111-2222'}});
  const b=await c.ok('POST','/api/murid',{nama:'Adik',wali:{nama:'Ibu',msisdn:'+62 812 1111 2222'}});
  assert.equal(a.waliId,b.waliId);
  const w=await c.ok('GET',`/api/wali/${a.waliId}`);
  assert.match(w.tautanPortal,/^https:\/\/les\.test\/w\/[A-Za-z0-9_-]{22}$/);
  const baru=await c.ok('POST',`/api/wali/${a.waliId}/putar-token`);
  assert.notEqual(baru.tautanPortal,w.tautanPortal);
});

test('student list says whether a student has a class coming up', async()=>{
  clock.set('2026-12-09T03:00:00Z'); // Wednesday
  const {c,m}=await siapkan('privat',8);
  const terjadwal=async()=>(await c.ok('GET','/api/murid')).find((x:any)=>x.id===m.id).terjadwal as boolean;
  assert.equal(await terjadwal(),false,'a new student is in no class');
  const j=await c.ok('POST','/api/jadwal',{judul:'Matematika',hari:1,jamMulai:'16:00',durasiMenit:90,muridIds:[m.id]});
  assert.equal(await terjadwal(),true,'weekly class');
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{berlakuMulai:'2026-11-01',berlakuSampai:'2026-12-08'});
  assert.equal(await terjadwal(),false,'a class that ended yesterday does not count');
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{berlakuSampai:null,aktif:false});
  assert.equal(await terjadwal(),false,'an inactive class does not count');
  await sesi(c,[m.id],'2026-12-01');
  assert.equal(await terjadwal(),false,'a past one-off session does not count');
  const s=await sesi(c,[m.id],'2026-12-12');
  assert.equal(await terjadwal(),true,'an upcoming one-off session counts');
  await c.ok('POST',`/api/sesi/${s}/batal`);
  assert.equal(await terjadwal(),false,'a cancelled session does not count');
});

test('a student can be added to one class without touching the others in it', async()=>{
  clock.set('2026-12-09T03:00:00Z'); // Wednesday
  const {c,m}=await siapkan('privat',8);
  const lain=await c.ok('POST','/api/murid',{nama:'Raka',wali:{nama:'Bu Raka',msisdn:'081399990001'}});
  const j=await c.ok('POST','/api/jadwal',{judul:'Fisika',hari:3,jamMulai:'16:00',durasiMenit:90,muridIds:[lain.id],berlakuMulai:'2026-12-01'});
  // Sessions on 2 Dec (past) and 16 Dec (upcoming) already exist before the student joins.
  const lalu=(await c.ok('GET','/api/hari-ini?tanggal=2026-12-02')).find((s:any)=>s.judul==='Fisika');
  const depan=(await c.ok('GET','/api/hari-ini?tanggal=2026-12-16')).find((s:any)=>s.judul==='Fisika');
  await c.ok('POST',`/api/sesi/${lalu.id}/kehadiran`,{muridId:lain.id,status:'hadir'});
  await c.ok('POST',`/api/jadwal/${j.id}/murid`,{muridId:m.id});
  await c.ok('POST',`/api/jadwal/${j.id}/murid`,{muridId:m.id}); // twice is harmless
  const d=await c.ok('GET',`/api/jadwal/${j.id}`);
  assert.deepEqual(d.murid.map((x:any)=>x.id).sort(),[lain.id,m.id].sort());
  const ids=async(id:string)=>(await c.ok('GET',`/api/sesi/${id}`)).murid.map((x:any)=>x.muridId);
  assert.ok((await ids(depan.id)).includes(m.id),'an upcoming session already created gets the student');
  assert.deepEqual(await ids(lalu.id),[lain.id],'a past session is left alone');
  assert.equal((await c.ok('GET',`/api/sesi/${lalu.id}`)).murid[0].status,'hadir','attendance kept');
  const detail=await c.ok('GET',`/api/murid/${m.id}`);
  assert.deepEqual(detail.jadwal.map((x:any)=>[x.judul,x.hari,x.jamMulai]),[['Fisika',3,'16:00']],'student page lists the class');
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{aktif:false});
  assert.deepEqual((await c.ok('GET',`/api/murid/${m.id}`)).jadwal,[],'an inactive class is not listed');
  const r=await c.req('POST',`/api/jadwal/${j.id}/murid`,{muridId:lain.id});
  assert.equal(r.status,409,'inactive class');
  await c.ok('PATCH',`/api/jadwal/${j.id}`,{aktif:true,berlakuSampai:'2026-12-08'});
  assert.equal((await c.req('POST',`/api/jadwal/${j.id}/murid`,{muridId:lain.id})).status,409,'a class that has ended');
});

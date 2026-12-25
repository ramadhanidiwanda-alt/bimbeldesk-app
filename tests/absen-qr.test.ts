import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client,ORIGIN } from './helpers.js';
import { namaSingkat } from '../packages/modules/src/absen-qr.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(async()=>{await app.close();await db.end();});

// The default clock is Wednesday 9 December 2026, 10:00 WIB.
const HARI='2026-12-09';

/** A public request: no session cookie, like a student's phone. */
async function publik(method:'GET'|'POST',token:string,body?:unknown,ip='10.0.0.1') {
  const res=await app.inject({method,url:`/api/publik/absen/${token}`,remoteAddress:ip,
    headers:{origin:ORIGIN,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{payload:JSON.stringify(body)}:{})});
  let json:any=null;try{json=res.json();}catch{}
  return {status:res.statusCode,body:json};
}

async function siapkan() {
  const owner=await daftarLembaga(app,'bimbel');
  const tag=Math.random().toString(36).slice(2,8);
  const rani=await owner.ok('POST','/api/tim',{nama:'Kak Rani Contoh',email:`rani-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:50000});
  const dimas=await owner.ok('POST','/api/tim',{nama:'Pak Dimas Contoh',email:`dimas-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:65000});
  const program=await owner.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  const murid:any[]=[];
  for(const nama of ['Budi Santoso','Budi Setiawan','Citra Lestari','Dewi']){
    const m=await owner.ok('POST','/api/murid',{nama,jenjang:'SMP',wali:{nama:`Wali ${nama}`,msisdn:`0812${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
    const p=await owner.ok('POST','/api/paket',{muridId:m.id,programId:program.id,mulai:'2026-12-01'});
    murid.push({...m,paketId:p.id});
  }
  const sesiRani=await owner.ok('POST','/api/sesi',{judul:'Matematika Rani',tanggal:HARI,jamMulai:'10:00',durasiMenit:90,tutorId:rani.id,muridIds:[murid[0].id,murid[1].id,murid[2].id]});
  const sesiDimas=await owner.ok('POST','/api/sesi',{judul:'Fisika Dimas',tanggal:HARI,jamMulai:'10:00',durasiMenit:90,tutorId:dimas.id,muridIds:[murid[3].id]});
  const besok=await owner.ok('POST','/api/sesi',{judul:'Matematika Rani besok',tanggal:'2026-12-10',jamMulai:'15:00',durasiMenit:90,tutorId:rani.id,muridIds:[murid[0].id]});
  const tutor=new Client(app);
  await tutor.ok('POST','/api/auth/masuk',{email:`rani-${tag}@contoh.id`,sandi:'rahasia-123'});
  return {owner,tutor,rani,dimas,murid,sesiRani:sesiRani.id as string,sesiDimas:sesiDimas.id as string,besok:besok.id as string};
}

test('names on the public roster are shortened, but stay unique', ()=>{
  assert.deepEqual(namaSingkat(['Budi Santoso','Citra Lestari Putri','Dewi']),['Budi S.','Citra L.','Dewi']);
  assert.deepEqual(namaSingkat(['Budi Santoso','Budi Setiawan']),['Budi Santoso','Budi Setiawan']);
});

test('tutor home: only their own sessions and their own fee, never finance', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const s=await siapkan();
  const h=await s.tutor.ok('GET','/api/saya/hari-ini');
  assert.equal(h.hariIni,HARI);
  assert.equal(h.hari.length,4);
  assert.deepEqual(h.hari[0].sesi.map((x:any)=>x.id),[s.sesiRani]);
  assert.deepEqual(h.hari[1].sesi.map((x:any)=>x.id),[s.besok]);
  assert.equal(h.honor.bulanIni.periode,'2026-12');
  assert.equal(h.honor.bulanLalu.periode,'2026-11');
  assert.equal(h.honor.bulanIni.tarif,50000);
  assert.equal(h.honor.bulanIni.sesi,0);
  const teks=JSON.stringify(h);
  assert.ok(!teks.includes(s.sesiDimas)&&!teks.includes('Dimas')&&!teks.includes('65000'),'another tutor leaks into the tutor home');

  await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/kehadiran`,{muridId:s.murid[0].id,status:'hadir'});
  const h2=await s.tutor.ok('GET','/api/saya/hari-ini');
  assert.equal(h2.honor.bulanIni.sesi,1);
  assert.equal(h2.honor.bulanIni.jumlah,50000);

  // The owner gets their own view too: they teach nothing here, so no sessions and no fee, and no tutor's fee.
  const o=await s.owner.ok('GET','/api/saya/hari-ini?hari=2');
  assert.equal(o.hari.length,2);
  assert.deepEqual(o.hari.flatMap((d:any)=>d.sesi),[]);
  assert.equal(o.honor.bulanIni.jumlah,0);

  // The existing fee and finance routes stay closed to tutors on the API.
  const honor=await s.tutor.ok('GET','/api/honor?periode=2026-12');
  assert.deepEqual(honor.map((x:any)=>x.tutorId),[s.rani.id]);
  for(const u of ['/api/keuangan','/api/ringkasan','/api/pembayaran','/api/piutang','/api/tim'])
    assert.equal((await s.tutor.req('GET',u)).status,403,`${u} must be closed to tutors`);
  assert.equal((await s.tutor.req('GET','/api/saya/hari-ini?hari=30')).status,400);
});

test('QR attendance: marks present once, deducts like staff, never overrides staff', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const s=await siapkan();
  // A tutor cannot open the code of another tutor's session.
  assert.equal((await s.tutor.req('POST',`/api/sesi/${s.sesiDimas}/qr`)).status,404);
  assert.equal((await s.tutor.req('GET',`/api/sesi/${s.sesiDimas}/qr`)).status,404);
  // Tomorrow's session is outside its window today.
  const luar=await s.tutor.req('POST',`/api/sesi/${s.besok}/qr`);
  assert.equal(luar.status,409);assert.equal(luar.body.error,'ABSEN_QR_DI_LUAR_WAKTU');

  const awal=await s.tutor.ok('GET',`/api/sesi/${s.sesiRani}/qr`);
  assert.equal(awal.token,null);assert.equal(awal.bisaDibuka,true);
  const qr=await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/qr`);
  assert.match(qr.token,/^[A-Za-z0-9_-]{22}$/);
  assert.equal(qr.tautan,`https://les.test/h/${qr.token}`);
  // Opening it again (an admin on another screen) shows the same code.
  assert.equal((await s.owner.ok('POST',`/api/sesi/${s.sesiRani}/qr`)).token,qr.token);

  const hal=await publik('GET',qr.token);
  assert.equal(hal.status,200);
  assert.equal(hal.body.judul,'Matematika Rani');
  assert.deepEqual(hal.body.murid.map((m:any)=>m.nama),['Budi Santoso','Budi Setiawan','Citra L.']);
  assert.ok(!JSON.stringify(hal.body).includes('Wali'),'guardian data on the public page');

  const sisaAwal=(await s.owner.ok('GET',`/api/paket/${s.murid[0].paketId}`)).sisa;
  const r1=await publik('POST',qr.token,{muridId:s.murid[0].id});
  assert.equal(r1.status,200);assert.deepEqual(r1.body,{status:'tercatat'});
  assert.equal((await s.owner.ok('GET',`/api/paket/${s.murid[0].paketId}`)).sisa,sisaAwal-1,'one session deducted, as when staff tap Present');
  // Scanning twice deducts nothing more.
  assert.deepEqual((await publik('POST',qr.token,{muridId:s.murid[0].id})).body,{status:'sudah'});
  assert.equal((await s.owner.ok('GET',`/api/paket/${s.murid[0].paketId}`)).sisa,sisaAwal-1);

  // Staff marked a student excused: the QR does not turn that into present.
  await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/kehadiran`,{muridId:s.murid[1].id,status:'izin'});
  assert.deepEqual((await publik('POST',qr.token,{muridId:s.murid[1].id})).body,{status:'sudah'});
  // A student of another session cannot be marked through this code.
  assert.equal((await publik('POST',qr.token,{muridId:s.murid[3].id})).status,404);

  const sesi=await s.tutor.ok('GET',`/api/sesi/${s.sesiRani}`);
  const status=Object.fromEntries(sesi.murid.map((m:any)=>[m.muridId,m.status]));
  assert.equal(status[s.murid[0].id],'hadir');assert.equal(status[s.murid[1].id],'izin');assert.equal(status[s.murid[2].id],null);
  const st=await s.tutor.ok('GET',`/api/sesi/${s.sesiRani}/qr`);
  assert.deepEqual(st.masuk.map((m:any)=>m.muridId),[s.murid[0].id]);
  assert.ok((await publik('GET',qr.token)).body.murid.find((m:any)=>m.id===s.murid[0].id).sudah);

  // Staff correct a wrong check-in on the normal screen: the quota comes back.
  await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/kehadiran`,{muridId:s.murid[0].id,status:'alpa'});
  await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/kehadiran`,{muridId:s.murid[0].id,status:'izin'});
  assert.equal((await s.owner.ok('GET',`/api/paket/${s.murid[0].paketId}`)).sisa,sisaAwal);
});

test('QR link is short-lived: closes after the session, early on request, and for unknown tokens', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const s=await siapkan();
  const qr=await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/qr`);
  // 10:00 + 90 minutes + 30 minutes = 12:00 WIB (05:00 UTC).
  clock.set('2026-12-09T04:59:00Z');
  assert.equal((await publik('GET',qr.token)).status,200);
  clock.set('2026-12-09T05:00:00Z');
  const lewat=await publik('GET',qr.token);
  assert.equal(lewat.status,410);assert.equal(lewat.body.error,'ABSEN_QR_KEDALUWARSA');
  assert.equal((await publik('POST',qr.token,{muridId:s.murid[2].id})).status,410);
  assert.equal((await s.tutor.ok('GET',`/api/sesi/${s.sesiRani}/qr`)).token,null);
  assert.equal((await s.tutor.req('POST',`/api/sesi/${s.sesiRani}/qr`)).status,409);

  clock.set('2026-12-09T03:00:00Z');
  const s2=await siapkan();
  const qr2=await s2.tutor.ok('POST',`/api/sesi/${s2.sesiRani}/qr`);
  await s2.tutor.ok('DELETE',`/api/sesi/${s2.sesiRani}/qr`);
  assert.equal((await publik('GET',qr2.token)).status,410);
  // A new code after closing is a different one.
  const qr3=await s2.tutor.ok('POST',`/api/sesi/${s2.sesiRani}/qr`);
  assert.notEqual(qr3.token,qr2.token);
  assert.equal((await publik('GET','tidak-ada-token-seperti-ini-1234')).status,404);
  assert.equal((await publik('GET','pendek')).status,404);
});

test('QR check-ins are rate-limited per IP', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const s=await siapkan();
  const qr=await s.tutor.ok('POST',`/api/sesi/${s.sesiRani}/qr`);
  let kode=0;
  for(let i=0;i<130&&kode!==429;i++)kode=(await publik('POST',qr.token,{muridId:s.murid[0].id},'10.9.9.9')).status;
  assert.equal(kode,429);
  // Another phone on another address is not blocked.
  assert.equal((await publik('POST',qr.token,{muridId:s.murid[2].id},'10.9.9.10')).status,200);
});

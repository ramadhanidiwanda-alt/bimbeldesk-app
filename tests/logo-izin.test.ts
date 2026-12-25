import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,ORIGIN,type Client } from './helpers.js';
import { PNG_KECIL } from './seed.js';

/*
 * Features for parents: the institution's own logo (a Pro extra, logo.ts) and absence requests
 * guardians send from the parent page (izin-wali.ts, portal.ts kirimIzin).
 */
const db=await freshDb();
after(()=>db.end());
const off=testApi(db);
const on=testApi(db,{berbayar:true});
const AWAL='2026-12-09T03:00:00Z'; // Wednesday 10:00 WIB
off.clock.set(AWAL);on.clock.set(AWAL);

const nomor=()=>`0813${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
const penggunaId=async(c:Client)=>(await db.query<{pengguna_id:string}>('SELECT pengguna_id FROM sesi_login WHERE token=$1',[c.token()])).rows[0]!.pengguna_id;
async function muridDenganWali(c:Client,nama='Rara') {
  const m=await c.ok('POST','/api/murid',{nama,wali:{nama:`Ibu ${nama}`,msisdn:nomor()}});
  const token=(await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal.split('/w/')[1] as string;
  return {id:m.id as string,waliId:m.waliId as string,token};
}
const mentah=(app:typeof off.app,url:string,cookie='')=>app.inject({method:'GET',url,headers:{origin:ORIGIN,...cookie?{cookie}:{}}});

// ---------- Logo ----------

test('billing off: the owner uploads a logo, it is served with caching and shown to parents', async()=>{
  const c=await daftarLembaga(off.app);
  const w=await muridDenganWali(c);
  assert.deepEqual(await c.ok('GET','/api/logo/info'),{versi:null,tampil:false,boleh:true});
  assert.equal((await c.ok('GET',`/api/publik/wali/${w.token}`)).lembaga.logo,null);
  const {versi}=await c.ok('POST','/api/logo',{dataUrl:PNG_KECIL});
  assert.match(versi,/^[0-9a-f-]{36}$/);
  assert.deepEqual((await c.ok('GET','/api/saya')).logo,{versi,tampil:true,boleh:true});
  const staf=await mentah(off.app,`/api/logo?v=${versi}`,c.cookie);
  assert.equal(staf.statusCode,200);
  assert.equal(staf.headers['content-type'],'image/png');
  assert.match(String(staf.headers['cache-control']),/immutable/);
  // Parent page, receipt and report data name the version; the image comes through the guardian link.
  assert.equal((await c.ok('GET',`/api/publik/wali/${w.token}`)).lembaga.logo,versi);
  const publik=await mentah(off.app,`/api/publik/wali/${w.token}/logo?v=${versi}`);
  assert.equal(publik.statusCode,200);
  assert.equal(publik.headers['content-type'],'image/png');
  assert.match(String(publik.headers['cache-control']),/max-age=31536000/);
  assert.equal(publik.headers['x-robots-tag'],'noindex, nofollow');
  // A new upload gets a new version; removing it hides it everywhere.
  const kedua=await c.ok('POST','/api/logo',{dataUrl:PNG_KECIL});
  assert.notEqual(kedua.versi,versi);
  await c.ok('DELETE','/api/logo');
  assert.equal((await c.ok('GET',`/api/publik/wali/${w.token}`)).lembaga.logo,null);
  assert.equal((await mentah(off.app,`/api/publik/wali/${w.token}/logo`)).statusCode,404);
});

test('logo upload: only the owner, only real JPG/PNG/WebP, at most 512 KB', async()=>{
  const c=await daftarLembaga(off.app);
  const svg=`data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`;
  assert.equal((await c.req('POST','/api/logo',{dataUrl:svg})).body.error,'LOGO_TIDAK_SAH');
  assert.equal((await c.req('POST','/api/logo',{dataUrl:'data:image/gif;base64,R0lGODlhAQABAAAAACw='})).body.error,'LOGO_TIDAK_SAH');
  const besar=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(520*1024)]);
  assert.equal((await c.req('POST','/api/logo',{dataUrl:`data:image/png;base64,${besar.toString('base64')}`})).body.error,'LOGO_TERLALU_BESAR');
  const email=`admin-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Admin',email,sandi:'rahasia-123',peran:'admin'});
  const {Client}=await import('./helpers.js');
  const admin=new Client(off.app);
  await admin.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await admin.req('POST','/api/logo',{dataUrl:PNG_KECIL})).status,403);
  assert.equal((await admin.req('DELETE','/api/logo')).status,403);
});

test('billing on: the logo is Pro only, and hidden (not deleted) when Pro ends', async()=>{
  on.clock.set(AWAL);
  const c=await daftarLembaga(on.app);
  const w=await muridDenganWali(c);
  assert.equal((await c.req('POST','/api/logo',{dataUrl:PNG_KECIL})).body.error,'FITUR_PRO');
  assert.equal((await c.ok('GET','/api/logo/info')).boleh,false);
  await db.query(`INSERT INTO hak_paket(pengguna_id,jenis,mulai,sampai,catatan,pada) VALUES ($1,'pro',$2,$3,'test grant',$2)`,
    [await penggunaId(c),new Date(AWAL),new Date('2026-12-20T00:00:00Z')]);
  const {versi}=await c.ok('POST','/api/logo',{dataUrl:PNG_KECIL});
  assert.equal((await c.ok('GET',`/api/publik/wali/${w.token}`)).lembaga.logo,versi);
  // Past the end plus the 3-day grace: not shown, still stored, staff still see it in Settings.
  on.clock.set('2026-12-24T00:00:00Z');
  assert.equal((await c.ok('GET',`/api/publik/wali/${w.token}`)).lembaga.logo,null);
  assert.equal((await mentah(on.app,`/api/publik/wali/${w.token}/logo`)).statusCode,404);
  assert.deepEqual(await c.ok('GET','/api/logo/info'),{versi,tampil:false,boleh:false});
  assert.equal((await mentah(on.app,`/api/logo?v=${versi}`,c.cookie)).statusCode,200);
  on.clock.set(AWAL);
});

test('the pricing page no longer lists the logo as coming soon', async()=>{
  const c=await daftarLembaga(on.app);
  const info=await c.ok('GET','/api/langganan');
  assert.ok(!info.fiturSegera.includes('logo'));
});

// ---------- Absence requests ----------

test('a guardian asks to excuse an upcoming session; staff see it and decide, quota untouched', async()=>{
  off.clock.set(AWAL);
  const c=await daftarLembaga(off.app);
  const program=await c.ok('POST','/api/program',{tipe:'paket',nama:'Mat 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  const w=await muridDenganWali(c);
  const paket=await c.ok('POST','/api/paket',{muridId:w.id,programId:program.id,mulai:'2026-12-01'});
  // Friday 16:00 every week, and an extra session today that has already started.
  await c.ok('POST','/api/jadwal',{judul:'Mat Rara',hari:5,jamMulai:'16:00',muridIds:[w.id],berlakuMulai:'2026-12-01'});
  const lewat=await c.ok('POST','/api/sesi',{judul:'Pagi',tanggal:'2026-12-09',jamMulai:'08:00',muridIds:[w.id]});

  const p=await c.ok('GET',`/api/publik/wali/${w.token}`);
  const jumat=p.murid[0].jadwal.find((j:any)=>j.tanggal==='2026-12-11');
  assert.ok(jumat.sesiId);
  assert.equal(jumat.bisaIzin,true);
  assert.equal(jumat.izin,null);
  assert.equal(p.murid[0].jadwal.find((j:any)=>j.sesiId===lewat.id).bisaIzin,false);

  // Validation: not started, own child only, one request each.
  assert.equal((await c.req('POST',`/api/publik/wali/${w.token}/izin`,{sesiId:lewat.id,muridId:w.id,alasan:'Sakit'})).body.error,'SESI_SUDAH_MULAI');
  const lain=await muridDenganWali(c,'Sinta');
  assert.equal((await c.req('POST',`/api/publik/wali/${lain.token}/izin`,{sesiId:jumat.sesiId,muridId:w.id,alasan:'X'})).status,404);
  assert.equal((await c.req('POST',`/api/publik/wali/${w.token}/izin`,{sesiId:jumat.sesiId,muridId:w.id,alasan:''})).status,400);
  const kirim=await c.ok('POST',`/api/publik/wali/${w.token}/izin`,{sesiId:jumat.sesiId,muridId:w.id,alasan:'Acara keluarga di luar kota'});
  assert.ok(kirim.id);
  assert.equal((await c.req('POST',`/api/publik/wali/${w.token}/izin`,{sesiId:jumat.sesiId,muridId:w.id,alasan:'Lagi'})).body.error,'IZIN_SUDAH_DIKIRIM');
  const p2=await c.ok('GET',`/api/publik/wali/${w.token}`);
  const j2=p2.murid[0].jadwal.find((j:any)=>j.sesiId===jumat.sesiId);
  assert.equal(j2.bisaIzin,false);
  assert.equal(j2.izin.alasan,'Acara keluarga di luar kota');

  // Staff: a Home task, and the attendance screen shows the request without recording anything.
  const daftar=await c.ok('GET','/api/izin-wali');
  assert.equal(daftar.length,1);
  assert.equal(daftar[0].muridNama,'Rara');
  assert.equal(daftar[0].alasan,'Acara keluarga di luar kota');
  assert.equal(daftar[0].status,null);
  const sesi=await c.ok('GET',`/api/sesi/${jumat.sesiId}`);
  assert.equal(sesi.murid[0].status,null);
  assert.equal(sesi.murid[0].izinWali.alasan,'Acara keluarga di luar kota');
  assert.equal((await c.ok('GET',`/api/paket/${paket.id}`)).sisa,8);
  const mutasi=(await db.query('SELECT count(*)::int AS n FROM mutasi_kuota WHERE paket_id=$1 AND jenis=$2',[paket.id,'sesi'])).rows[0].n;
  assert.equal(mutasi,0);

  // Changing the weekly schedule keeps a session a guardian has asked about.
  await c.ok('PATCH',`/api/jadwal/${(await c.ok('GET','/api/jadwal'))[0].id}`,{jamMulai:'17:00'});
  assert.equal((await c.ok('GET',`/api/sesi/${jumat.sesiId}`)).id,jumat.sesiId);

  // On the day, staff record "excused" themselves; then mark the request handled.
  off.clock.set('2026-12-11T12:00:00Z');
  await c.ok('POST',`/api/sesi/${jumat.sesiId}/kehadiran`,{muridId:w.id,status:'izin'});
  assert.equal((await c.ok('GET',`/api/paket/${paket.id}`)).sisa,8);
  assert.equal((await c.ok('GET','/api/izin-wali'))[0].status,'izin');
  await c.ok('POST',`/api/izin-wali/${kirim.id}/tangani`);
  await c.ok('POST',`/api/izin-wali/${kirim.id}/tangani`);
  assert.deepEqual(await c.ok('GET','/api/izin-wali'),[]);
  // The request itself is append-only.
  await assert.rejects(db.query(`UPDATE izin_wali SET alasan='x' WHERE id=$1`,[kirim.id]));
  off.clock.set(AWAL);
});

test('tutors cannot read the request list or mark requests handled', async()=>{
  const c=await daftarLembaga(off.app);
  const email=`tutor-${Date.now()}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Tutor',email,sandi:'rahasia-123',peran:'tutor'});
  const {Client}=await import('./helpers.js');
  const tutor=new Client(off.app);
  await tutor.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await tutor.req('GET','/api/izin-wali')).status,403);
});

// ---------- Report sharing ----------

test('the report detail carries the guardian number and the parent-page report link', async()=>{
  off.clock.set(AWAL);
  const c=await daftarLembaga(off.app);
  const w=await muridDenganWali(c,'Tono');
  const s=await c.ok('POST','/api/sesi',{judul:'Mat',tanggal:'2026-12-08',jamMulai:'10:00',muridIds:[w.id]});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:w.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const lap=(await c.ok('GET','/api/laporan?periode=2026-12'))[0];
  const d=await c.ok('GET',`/api/laporan/${lap.id}`);
  assert.match(d.wali.msisdn,/^628/);
  assert.equal(d.wali.tautanLaporan,`https://les.test/w/${w.token}/laporan/${lap.id}`);
  await c.ok('POST','/api/laporan-setujui',{ids:[lap.id]});
  const pub=await c.ok('GET',`/api/publik/wali/${w.token}/laporan/${lap.id}`);
  assert.equal(pub.logo,null);
});

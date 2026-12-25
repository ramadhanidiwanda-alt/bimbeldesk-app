import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { jadwalkanSemua,kirimAntrean,TEMPLAT_BAWAAN,PEMICU } from '../packages/modules/src/whatsapp.js';
import { naratorTemplat,type DataLaporan } from '../packages/modules/src/laporan.js';
import { PERINTAH } from '../packages/modules/src/laporan-ai.js';
import { namaPeriode,tanggalPanjang,tanggalPanjangEn,namaPeriodeEn } from '../packages/shared/src/time.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db,{jedaLupaSandiMs:0});
after(()=>db.end());

const URL_PUBLIK='https://les.test';
let urut=0;
const unik=()=>`${Date.now()}-${++urut}`;
const nomor=()=>`0812${String(Math.floor(Math.random()*1e8)).padStart(8,'0')}`;
const BAKU=/^[a-z_]+$/;

async function kirimSemua() {
  for(let i=0;i<30;i++){
    const r=await kirimAntrean(db,()=>wa,clock.now(),()=>0,URL_PUBLIK);
    if(r.terkirim+r.batal+r.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
}
async function lembaga(opsi:{bahasa?:'en'|'id'}={}) {
  clock.set('2026-12-09T03:00:00Z'); // 10:00 WIB
  const c=new Client(app);
  await c.ok('POST','/api/auth/daftar',{nama:'Owner',email:`o-${unik()}@contoh.id`,sandi:'rahasia-123',namaLembaga:`Bimbel ${unik()}`,mode:'bimbel',nomorWa:nomor(),
    ...(opsi.bahasa?{bahasa:opsi.bahasa}:{})});
  await c.ok('POST','/api/wa-sambung');
  assert.equal((await c.ok('GET','/api/wa')).status,'terhubung');
  return c;
}
async function anggota(owner:Client,peran:'tutor'|'admin',bahasa?:'en'|'id') {
  const email=`a-${unik()}@contoh.id`;
  const r=await owner.ok('POST','/api/tim',{nama:'Kak Dika',email,sandi:'sandi-awal-1',peran,tarifSesi:50000,nomorWa:nomor(),...(bahasa?{bahasa}:{})});
  const c=new Client(app);await c.ok('POST','/api/auth/masuk',{email,sandi:'sandi-awal-1'});
  return {id:r.id as string,c};
}
const pesan=async(c:Client,pemicu:string):Promise<string[]>=>(await c.ok('GET','/api/wa-kiriman')).filter((k:any)=>k.pemicu===pemicu&&k.status==='terkirim').map((k:any)=>k.teks as string);

test('migration and /api/saya: user language defaults to en, institute guardian language defaults to id', async()=>{
  const c=await lembaga();
  const s=await c.ok('GET','/api/saya');
  assert.equal(s.bahasa,'en');assert.equal(s.bahasaWali,'id');
  const kolom=(await db.query(`SELECT table_name,column_name,column_default FROM information_schema.columns WHERE column_name IN ('bahasa','bahasa_wali') ORDER BY 1`)).rows;
  assert.deepEqual(kolom.map(k=>`${k.table_name}.${k.column_name}`),['lembaga.bahasa_wali','pengguna.bahasa']);
  assert.equal((await db.query(`SELECT 1 FROM pg_constraint WHERE conrelid='pengguna'::regclass AND pg_get_constraintdef(oid) LIKE '%bahasa%'`)).rowCount,1);
});

test('PATCH /api/saya: change own language, strict validation, does not touch other users', async()=>{
  const owner=await lembaga();
  const tutor=await anggota(owner,'tutor');
  const lain=await lembaga();
  assert.deepEqual(await tutor.c.ok('PATCH','/api/saya',{bahasa:'id'}),{ok:true});
  assert.equal((await tutor.c.ok('GET','/api/saya')).bahasa,'id');
  assert.equal((await owner.ok('GET','/api/saya')).bahasa,'en','owner does not change too');
  assert.equal((await lain.ok('GET','/api/saya')).bahasa,'en','other institutes do not change');
  assert.equal((await tutor.c.ok('GET','/api/saya')).bahasaWali,'id','guardian language belongs to the institute, unchanged');
  assert.deepEqual(await owner.ok('PATCH','/api/saya',{bahasa:'id'}),{ok:true});
  assert.equal((await owner.ok('GET','/api/saya')).bahasa,'id');
  for(const body of [{bahasa:'fr'},{bahasa:''},{},{bahasa:'en',email:'x@contoh.id'},{bahasa:'en',bahasaWali:'en'},{bahasa:null}])
    assert.equal((await owner.req('PATCH','/api/saya',body)).status,400,JSON.stringify(body));
  assert.equal((await new Client(app).req('PATCH','/api/saya',{bahasa:'id'})).status,401);
  assert.equal((await owner.ok('GET','/api/saya')).bahasa,'id','a rejected request changes nothing');
});

test('PATCH /api/saya: anyone changes their own display name, trimmed, audited, and only theirs', async()=>{
  const owner=await lembaga();
  const tutor=await anggota(owner,'tutor');
  assert.deepEqual(await tutor.c.ok('PATCH','/api/saya',{nama:'  Kak Dika Pratama  '}),{ok:true});
  assert.equal((await tutor.c.ok('GET','/api/saya')).namaPengguna,'Kak Dika Pratama','trimmed');
  assert.equal((await owner.ok('GET','/api/saya')).namaPengguna,'Owner','the owner keeps their name');
  const tim=await owner.ok('GET','/api/tim');
  assert.ok(tim.some((a:any)=>a.id===tutor.id&&a.nama==='Kak Dika Pratama'),'the team list shows the new name');
  // Name and language together; the language is unchanged when only the name is sent.
  assert.deepEqual(await owner.ok('PATCH','/api/saya',{nama:'Bu Rina',bahasa:'id'}),{ok:true});
  let s=await owner.ok('GET','/api/saya');
  assert.equal(s.namaPengguna,'Bu Rina');assert.equal(s.bahasa,'id');
  await owner.ok('PATCH','/api/saya',{nama:'Bu Rina S.'});
  s=await owner.ok('GET','/api/saya');
  assert.equal(s.namaPengguna,'Bu Rina S.');assert.equal(s.bahasa,'id','language untouched by a name-only change');
  for(const body of [{nama:''},{nama:'   '},{nama:'x'.repeat(121)},{nama:null},{nama:42},{}])
    assert.equal((await owner.req('PATCH','/api/saya',body)).status,400,JSON.stringify(body).slice(0,60));
  assert.equal((await new Client(app).req('PATCH','/api/saya',{nama:'Penyusup'})).status,401);
  assert.equal((await owner.ok('GET','/api/saya')).namaPengguna,'Bu Rina S.','a rejected request changes nothing');
  // A mixed body with one bad field changes nothing; a strict schema refuses an unknown field next to a valid name.
  for(const body of [{nama:'Nama Lain',bahasa:'fr'},{nama:'Nama Lain',email:'x@contoh.id'}])
    assert.equal((await owner.req('PATCH','/api/saya',body)).status,400,JSON.stringify(body));
  assert.equal((await owner.ok('GET','/api/saya')).namaPengguna,'Bu Rina S.');
  // 120 characters is the limit (the column allows 1 to 120).
  await owner.ok('PATCH','/api/saya',{nama:'n'.repeat(120)});
  assert.equal((await owner.ok('GET','/api/saya')).namaPengguna,'n'.repeat(120));
  // A language-only change writes no name audit row.
  await owner.ok('PATCH','/api/saya',{bahasa:'en'});
  const audit=await db.query<{pengguna_id:string;nama:string}>(`SELECT a.pengguna_id,p.nama FROM audit_log a JOIN pengguna p ON p.id=a.pengguna_id
    WHERE a.lembaga_id=$1 AND a.aksi='pengguna.nama_diubah' ORDER BY a.id`,[s.id]);
  assert.deepEqual(audit.rows.map(r=>r.nama),['Kak Dika Pratama','n'.repeat(120),'n'.repeat(120),'n'.repeat(120)],
    'one row per name change (tutor once, owner three times), each under the person who changed it');
  assert.equal(new Set(audit.rows.slice(1).map(r=>r.pengguna_id)).size,1);
  assert.notEqual(audit.rows[0]!.pengguna_id,audit.rows[1]!.pengguna_id);
});

test('POST /api/auth/daftar accepts an optional language (default en)', async()=>{
  const dasar={nama:'A',sandi:'rahasia-123',namaLembaga:'Les Bahasa',mode:'privat'};
  const a=new Client(app);await a.ok('POST','/api/auth/daftar',{...dasar,email:`d1-${unik()}@contoh.id`});
  assert.equal((await a.ok('GET','/api/saya')).bahasa,'en');
  const b=new Client(app);await b.ok('POST','/api/auth/daftar',{...dasar,email:`d2-${unik()}@contoh.id`,bahasa:'id'});
  const s=await b.ok('GET','/api/saya');assert.equal(s.bahasa,'id');assert.equal(s.bahasaWali,'id');
  assert.equal((await new Client(app).req('POST','/api/auth/daftar',{...dasar,email:`d3-${unik()}@contoh.id`,bahasa:'xx'})).status,400);
});

test('demo: user en, institute id', async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/demo');
  const s=await c.ok('GET','/api/saya');
  assert.equal(s.demo,true);assert.equal(s.bahasa,'en');assert.equal(s.bahasaWali,'id');
});

test('PATCH /api/lembaga bahasaWali: owner allowed; admin and tutor 403 (same as other institute fields); unknown value 400', async()=>{
  const owner=await lembaga();
  const admin=await anggota(owner,'admin');
  const tutor=await anggota(owner,'tutor');
  assert.equal((await tutor.c.req('PATCH','/api/lembaga',{bahasaWali:'en'})).status,403);
  assert.equal((await admin.c.req('PATCH','/api/lembaga',{bahasaWali:'en'})).status,403);
  assert.equal((await owner.req('PATCH','/api/lembaga',{bahasaWali:'fr'})).status,400);
  const r=await owner.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  assert.equal(r.bahasaWali,'en');assert.equal((await owner.ok('GET','/api/saya')).bahasaWali,'en');
  assert.equal((await tutor.c.ok('GET','/api/saya')).bahasaWali,'en');
  // Other fields do not reset the guardian language to the default.
  assert.equal((await owner.ok('PATCH','/api/lembaga',{kota:'Bandung'})).bahasaWali,'en');
  assert.equal((await owner.ok('PATCH','/api/lembaga',{bahasaWali:'id'})).bahasaWali,'id');
});

test('guardian portal: top-level language = institute guardian language (portal, report, receipt)', async()=>{
  const c=await lembaga();
  const m=await c.ok('POST','/api/murid',{nama:'Raka Pratama',wali:{nama:'Bu Raka',msisdn:nomor()}});
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'Iuran',jumlah:50000});
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:50000,metode:'tunai'});
  const token=(await c.ok('GET',`/api/wali/${m.waliId}`)).tautanPortal.split('/w/')[1];
  const publik=new Client(app);
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}`)).bahasa,'id');
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}/kuitansi/${b.id}`)).bahasa,'id');
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}`)).bahasa,'en');
  const k=await publik.ok('GET',`/api/publik/wali/${token}/kuitansi/${b.id}`);
  assert.equal(k.bahasa,'en');assert.equal(k.jumlah,50000);
  // Report approved.
  const s=(await c.ok('POST','/api/sesi',{judul:'Matematika',tanggal:'2026-12-02',jamMulai:'15:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const [l]=await c.ok('GET','/api/laporan?periode=2026-12');
  await c.ok('POST','/api/laporan-setujui',{ids:[l.id]});
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}/laporan/${l.id}`)).bahasa,'en');
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'id'});
  assert.equal((await publik.ok('GET',`/api/publik/wali/${token}/laporan/${l.id}`)).bahasa,'id');
});

test('messages to guardians: Indonesian by default, English after bahasaWali changes, dates follow; user language has no effect', async()=>{
  const id=await lembaga({bahasa:'en'}); // user en, guardian id
  const m1=await id.ok('POST','/api/murid',{nama:'Dina',wali:{nama:'Bu Dina',msisdn:nomor()}});
  await id.ok('POST','/api/tagihan',{muridId:m1.id,jenis:'lain',deskripsi:'Buku',jumlah:480000,jatuhTempo:'2026-12-20'});
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  const indo=(await pesan(id,'tagihan_terbit'))[0]!;
  assert.match(indo,/^Halo Bu Dina, tagihan .* untuk Dina: Buku sebesar Rp480\.000, jatuh tempo 20 Desember 2026\./);

  const en=await lembaga({bahasa:'id'}); // user id, guardian switched to en
  await en.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  const m2=await en.ok('POST','/api/murid',{nama:'Dina',wali:{nama:'Bu Dina',msisdn:nomor()}});
  await en.ok('POST','/api/tagihan',{muridId:m2.id,jenis:'lain',deskripsi:'Books',jumlah:480000,jatuhTempo:'2026-12-20'});
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  const inggris=(await pesan(en,'tagihan_terbit'))[0]!;
  assert.match(inggris,/^Hello Bu Dina, invoice .* for Dina: Books for Rp480\.000, due 20 December 2026\./);
  assert.doesNotMatch(inggris,/Halo|Desember|jatuh tempo/);
});

test('queued messages follow the guardian language at send time; manager-written text is not translated', async()=>{
  const c=await lembaga();
  const m=await c.ok('POST','/api/murid',{nama:'Eko',wali:{nama:'Pak Eko',msisdn:nomor()}});
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'SPP',jumlah:100000,jatuhTempo:'2026-12-30'});
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  assert.match((await c.ok('GET','/api/wa-kiriman?status=antre')).find((k:any)=>k.pemicu==='tagihan_terbit').teks,/^Halo Pak Eko/);
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  await c.ok('PUT','/api/wa-templat',{pemicu:'pembayaran',teks:'Lunas ya {nama_wali}! {nominal}'});
  await kirimSemua();
  assert.match((await pesan(c,'tagihan_terbit'))[0]!,/^Hello Pak Eko, invoice .* due 30 December 2026/);
  // Custom text stays as written, whatever the language.
  const b=await c.ok('POST',`/api/tagihan/${(await c.ok('GET',`/api/tagihan?muridId=${m.id}`))[0].id}/bayar`,{jumlah:100000,metode:'tunai'});
  assert.ok(b.id);
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  assert.equal((await pesan(c,'pembayaran'))[0],'Lunas ya Pak Eko! Rp100.000');
  const t=await c.ok('GET','/api/wa-templat');
  assert.equal(t.find((x:any)=>x.pemicu==='pembayaran').teks,'Lunas ya {nama_wali}! {nominal}');
  assert.equal(t.find((x:any)=>x.pemicu==='pembayaran').bawaan,TEMPLAT_BAWAAN.en.pembayaran);
  // The manual reminder also uses the guardian language.
  const m2=await c.ok('POST','/api/murid',{nama:'Fani',wali:{nama:'Bu Fani',msisdn:nomor()}});
  const t2=await c.ok('POST','/api/tagihan',{muridId:m2.id,jenis:'lain',deskripsi:'Les',jumlah:70000,jatuhTempo:'2026-12-12'});
  await c.ok('POST','/api/tagihan/ingatkan',{ids:[t2.id]});
  assert.match((await c.ok('GET','/api/wa-kiriman?status=antre')).find((k:any)=>k.pemicu==='jatuh_tempo').teks,/^Hello Bu Fani, a reminder about invoice .* due 12 December 2026/);
});

test('GET /api/wa-templat: defaults by guardian language (to guardians) and owner language (to staff); unedited text follows the language', async()=>{
  const c=await lembaga(); // owner en, guardian id
  let t=await c.ok('GET','/api/wa-templat');
  const by=(p:string)=>t.find((x:any)=>x.pemicu===p);
  assert.equal(by('jadwal_besok').bawaan,TEMPLAT_BAWAAN.id.jadwal_besok);
  assert.equal(by('jadwal_besok').teks,TEMPLAT_BAWAAN.id.jadwal_besok);
  assert.equal(by('ringkasan_owner').bawaan,TEMPLAT_BAWAAN.en.ringkasan_owner);
  assert.equal(by('tutor_belum_catat').bawaan,TEMPLAT_BAWAAN.en.tutor_belum_catat);
  assert.deepEqual(t.map((x:any)=>x.pemicu),PEMICU.filter(p=>p!=='uji'&&p!=='tautan_masuk'));
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  await c.ok('PATCH','/api/saya',{bahasa:'id'});
  t=await c.ok('GET','/api/wa-templat');
  assert.equal(by('jadwal_besok').teks,TEMPLAT_BAWAAN.en.jadwal_besok);
  assert.equal(by('ringkasan_owner').bawaan,TEMPLAT_BAWAAN.id.ringkasan_owner);
  // Disabling a template does not freeze its language.
  await c.ok('PUT','/api/wa-templat',{pemicu:'laporan',aktif:false});
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'id'});
  t=await c.ok('GET','/api/wa-templat');
  assert.equal(by('laporan').aktif,false);assert.equal(by('laporan').teks,TEMPLAT_BAWAAN.id.laporan);
});

test('every trigger has default id and en templates with the same variables', () => {
  for(const p of PEMICU){
    const v=(s:string)=>[...s.matchAll(/\{([a-z_]+)\}/g)].map(x=>x[1]!).sort();
    assert.deepEqual(v(TEMPLAT_BAWAAN.en[p]),v(TEMPLAT_BAWAAN.id[p]),p);
    if(p!=='tautan_masuk')assert.ok(TEMPLAT_BAWAAN.en[p].length>0&&TEMPLAT_BAWAAN.en[p]!==TEMPLAT_BAWAAN.id[p],p);
  }
  for(const p of PEMICU)for(const x of TEMPLAT_BAWAAN.en[p].matchAll(/\{([^}]*)\}/g))assert.match(x[1]!,BAKU);
});

test('messages to staff follow the recipient\'s language: test to owner, tutor has not logged, owner summary', async()=>{
  const c=await lembaga(); // owner en
  await c.ok('POST','/api/wa-uji',{});
  await c.ok('PATCH','/api/saya',{bahasa:'id'});
  await c.ok('POST','/api/wa-uji',{});
  await kirimSemua();
  const uji=await pesan(c,'uji');
  assert.equal(uji.length,2);
  assert.ok(uji.some(x=>/^Test message from Bimbel .*If you received this/.test(x)));
  assert.ok(uji.some(x=>/^Pesan uji dari Bimbel .*pengingat otomatis sudah siap/.test(x)));
  await c.ok('PATCH','/api/saya',{bahasa:'en'});

  // Two tutors, one en and one id, same kind of session: each message follows their own language (guardian id).
  const tEn=await anggota(c,'tutor','en'),tId=await anggota(c,'tutor','id');
  const m=await c.ok('POST','/api/murid',{nama:'Tono',wali:{nama:'Ibu',msisdn:nomor()}});
  await c.ok('POST','/api/jadwal',{judul:'IPA',hari:3,jamMulai:'15:00',muridIds:[m.id],tutorId:tEn.id,berlakuMulai:'2026-12-01'});
  await c.ok('POST','/api/jadwal',{judul:'IPS',hari:3,jamMulai:'15:00',muridIds:[m.id],tutorId:tId.id,berlakuMulai:'2026-12-01'});
  await c.ok('GET','/api/hari-ini?tanggal=2026-12-09');
  clock.set('2026-12-09T12:05:00Z'); // 19:05 WIB
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  const tutor=await pesan(c,'tutor_belum_catat');
  assert.equal(tutor.length,2);
  assert.ok(tutor.some(x=>/^Hello Kak Dika, attendance for today's sessions is not complete yet:\n• IPA at 15:00\nPlease record it before 9 PM/.test(x)),tutor.join('|'));
  assert.ok(tutor.some(x=>/^Halo Kak Dika, absen sesi hari ini belum lengkap:\n• IPS pukul 15:00\nMohon dicatat/.test(x)),tutor.join('|'));

  // Daily summary to the owner contact, 20:00: owner language.
  clock.set('2026-12-09T13:05:00Z'); // 20:05 WIB
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);await kirimSemua();
  const r=await pesan(c,'ringkasan_owner');
  assert.equal(r.length,1);
  assert.match(r[0]!,/^Summary for 9 December 2026 — Bimbel .*\n• Sessions today: 2.*\n• Unpaid invoices: Rp0 from 0 invoices\n• Packages finished\/almost finished: 0$/s);
  // Queued message language follows the guardian language, not the owner's: no English-language guardian trigger here.
  assert.ok((await c.ok('GET','/api/wa-kiriman')).filter((k:any)=>k.pemicu==='jadwal_besok').every((k:any)=>!/Hello/.test(k.teks)));
});

test('tomorrow\'s schedule to guardians: date and "pukul/at" follow the guardian language', async()=>{
  const c=await lembaga();
  const tutor=await anggota(c,'tutor');
  const m=await c.ok('POST','/api/murid',{nama:'Gita',wali:{nama:'Bu Gita',msisdn:nomor()}});
  await c.ok('POST','/api/jadwal',{judul:'Matematika',hari:4,jamMulai:'15:30',muridIds:[m.id],tutorId:tutor.id,berlakuMulai:'2026-12-01'});
  clock.set('2026-12-09T11:00:00Z'); // 18:00 WIB
  await jadwalkanSemua(db,clock.now(),URL_PUBLIK);
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  await kirimSemua();
  const p=(await pesan(c,'jadwal_besok'))[0]!;
  assert.equal(p,"Hello Bu Gita, a reminder of tomorrow's sessions, 10 December 2026:\n• Gita: Matematika at 15:30\n\nBimbel "+p!.split('Bimbel ')[1]);
});

test('sign-in link to a member follows the recipient\'s pengguna.bahasa (en by default, id if chosen); name and link are still sanitised', async()=>{
  const c=await lembaga();
  const email=`u-${unik()}@contoh.id`;
  const en=await c.ok('POST','/api/tim',{nama:'Budi https://jahat.example',email,peran:'tutor',nomorWa:nomor()});
  const id=await c.ok('POST','/api/tim',{nama:'Sari',email:`u-${unik()}@contoh.id`,peran:'tutor',nomorWa:nomor(),bahasa:'id'});
  assert.equal(en.wa,'diantrekan');assert.equal(id.wa,'diantrekan');
  await kirimSemua();
  const teks=await pesan(c,'tautan_masuk');
  assert.equal(teks.length,2);
  // The outbox list masks the token; the real message is at the gateway.
  const asli=(tautan:string)=>wa.terkirim.find(x=>x.teks.includes(tautan))!.teks;
  const e=asli(en.tautan),i=asli(id.tautan);
  assert.match(e,/^Hi Budi, Bimbel.* has invited you to use BimbelDesk\. Set your password with this link \(valid for 3 days\): https:\/\/les\.test\/atur-sandi\//);
  assert.ok(!e.includes('jahat'));
  assert.match(i,/^Halo Sari, Bimbel.* mengundang Anda memakai BimbelDesk\. Buat kata sandi lewat tautan ini \(berlaku 3 hari\): https:/);
  // Reset, language changed by the member via PATCH /api/saya.
  const ang=await anggota(c,'tutor','en');
  await ang.c.ok('PATCH','/api/saya',{bahasa:'id'});
  const ulang=await c.ok('POST',`/api/tim/${ang.id}/tautan-masuk`);
  assert.equal(ulang.tujuan,'atur_ulang');await kirimSemua();
  assert.match(asli(ulang.tautan),/^Halo Kak Dika, ini tautan untuk membuat kata sandi baru di BimbelDesk Bimbel.* \(berlaku 1 jam\)/);
  const ang2=await anggota(c,'tutor','en');
  const u2=await c.ok('POST',`/api/tim/${ang2.id}/tautan-masuk`);await kirimSemua();
  assert.match(asli(u2.tautan),/^Hi Kak Dika, here is the link to set a new password for BimbelDesk at Bimbel.* \(valid for 1 hour\)/);
  // The outbox still masks the token in both languages.
  for(const k of (await c.ok('GET','/api/wa-kiriman')).filter((k:any)=>k.pemicu==='tautan_masuk'))assert.match(k.teks,/atur-sandi\/\(disembunyikan\)/);
});

test('date format: English "9 December 2026", Indonesian "9 Desember 2026"', () => {
  assert.equal(tanggalPanjangEn('2026-12-09'),'9 December 2026');
  assert.equal(tanggalPanjang('2026-12-09','en'),'9 December 2026');
  assert.equal(tanggalPanjang('2026-12-09'),'9 Desember 2026');
  assert.equal(namaPeriodeEn('2026-05'),'May 2026');
  assert.equal(namaPeriode('2026-05'),'Mei 2026');
  assert.equal(namaPeriode('2026-08','id'),'Agustus 2026');
  assert.equal(namaPeriode('2026-08','en'),'August 2026');
});

const DATA:DataLaporan={murid:{nama:'Raka Pratama',jenjang:'SD 5'},periode:'2026-12',kehadiran:{hadir:3,izin:1,sakit:0,alpa:1,total:5},
  sesi:[{tanggal:'2026-12-02',judul:'M',tutor:'T',status:'hadir',materi:'Pecahan',capaian:'paham',nilai:70,pr:null,catatan:null},
    {tanggal:'2026-12-09',judul:'M',tutor:'T',status:'hadir',materi:'Desimal',capaian:'perlu_latihan',nilai:85,pr:null,catatan:null}],
  nilai:{rataRata:78,awal:70,akhir:85},capaian:{paham:1,perlu_latihan:1,belum:0},perluDilatih:['Desimal'],paket:null};

test('template evaluation paragraph follows the guardian language; Indonesian by default; LLM prompt matches the language', async()=>{
  const id=await naratorTemplat(DATA);
  assert.equal(id.sumber,'templat');
  assert.match(id.teks,/^Pada Desember 2026, Raka mengikuti 3 dari 5 pertemuan \(1 izin\)\. Raka sudah memahami Pecahan\./);
  assert.match(id.teks,/Nilai latihan naik dari 70 ke 85\..*Ada 1 pertemuan tanpa kabar.*Saran di rumah: ulangi latihan Desimal/);
  const en=await naratorTemplat(DATA,'en');
  assert.equal(en.teks,'In December 2026, Raka attended 3 of 5 sessions (1 excused). Raka has understood Pecahan. Topics that still need practice: Desimal. Practice scores rose from 70 to 85. 1 session was missed without notice; please let us know in advance if Raka cannot attend. Suggestion for home: repeat the Desimal exercises for 10–15 minutes a few times a week.');
  assert.deepEqual((await naratorTemplat({...DATA,kehadiran:{hadir:0,izin:0,sakit:0,alpa:0,total:0}},'en')).teks,'No sessions have been recorded for Raka in December 2026.');
  assert.match((await naratorTemplat({...DATA,kehadiran:{hadir:0,izin:0,sakit:0,alpa:0,total:0}})).teks,/^Belum ada pertemuan/);
  assert.match(PERINTAH.en,/English/);assert.match(PERINTAH.id,/bahasa Indonesia/);
});

test('report draft is created in the institute guardian language; a custom narrator receives that language', async()=>{
  const dilihat:string[]=[];
  const {app:app2,clock:clock2}=testApi(db,{jedaLupaSandiMs:0,narator:async(d,b)=>{dilihat.push(b??'?');return naratorTemplat(d,b);}});
  clock2.set('2026-12-20T03:00:00Z');
  const c=new Client(app2);
  await c.ok('POST','/api/auth/daftar',{nama:'O',email:`l-${unik()}@contoh.id`,sandi:'rahasia-123',namaLembaga:'Les Lap',mode:'privat'});
  const m=await c.ok('POST','/api/murid',{nama:'Raka Pratama',wali:{nama:'Bu Raka',msisdn:nomor()}});
  const s=(await c.ok('POST','/api/sesi',{judul:'Matematika',tanggal:'2026-12-02',jamMulai:'15:00',muridIds:[m.id]})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const id=await c.ok('GET',`/api/laporan/${(await c.ok('GET','/api/laporan?periode=2026-12'))[0].id}`);
  assert.match(id.evaluasi,/^Pada Desember 2026, Raka mengikuti 1 dari 1 pertemuan\./);
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const en=await c.ok('GET',`/api/laporan/${id.id}`);
  assert.match(en.evaluasi,/^In December 2026, Raka attended 1 of 1 session\./);
  assert.deepEqual(dilihat,['id','en']);
});

test('system-generated invoice descriptions follow the guardian language; Indonesian output is unchanged', async()=>{
  const c=await lembaga(); // guardian id
  const m=await c.ok('POST','/api/murid',{nama:'Gita',wali:{nama:'Bu Gita',msisdn:nomor()}});
  const paket=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:480000});
  const spp=await c.ok('POST','/api/program',{tipe:'spp',nama:'SPP Calistung',harga:250000});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:paket.id,mulai:'2026-12-01',buatTagihan:true});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:spp.id,mulai:'2026-11-01'});
  assert.equal((await c.ok('POST','/api/tagihan-spp',{periode:'2026-11'})).dibuat,1);
  let d=(await c.ok('GET',`/api/tagihan?muridId=${m.id}`)).map((t:any)=>t.deskripsi).sort();
  assert.deepEqual(d,['Paket Matematika 8x','SPP Calistung 2026-11']);
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  assert.equal((await c.ok('POST','/api/tagihan-spp',{periode:'2026-12'})).dibuat,1);
  const m2=await c.ok('POST','/api/murid',{nama:'Hana',wali:{nama:'Bu Hana',msisdn:nomor()}});
  await c.ok('POST','/api/paket',{muridId:m2.id,programId:paket.id,mulai:'2026-12-01',buatTagihan:true});
  d=(await c.ok('GET','/api/tagihan')).map((t:any)=>t.deskripsi);
  assert.ok(d.includes('SPP Calistung December 2026'));assert.ok(d.includes('Package Matematika 8x'));
});

test('PUT /api/wa-templat with teks null restores the default in the current language; staff templates carry the owner language', async()=>{
  const c=await lembaga(); // owner en, guardian id
  const by=(t:any[],p:string)=>t.find(x=>x.pemicu===p);
  let t=await c.ok('PUT','/api/wa-templat',{pemicu:'laporan',teks:'Laporan {nama_murid}: {link}'});
  assert.equal(by(t,'laporan').teks,'Laporan {nama_murid}: {link}');
  t=await c.ok('PUT','/api/wa-templat',{pemicu:'laporan',teks:null});
  assert.equal(by(t,'laporan').teks,TEMPLAT_BAWAAN.id.laporan);
  await c.ok('PATCH','/api/lembaga',{bahasaWali:'en'});
  t=await c.ok('GET','/api/wa-templat');
  assert.equal(by(t,'laporan').teks,TEMPLAT_BAWAAN.en.laporan);assert.equal(by(t,'laporan').bahasa,'en');
  assert.equal(by(t,'ringkasan_owner').bahasa,'en');
  // Resetting a template that was never saved, and toggling aktif without teks, leave the text alone.
  t=await c.ok('PUT','/api/wa-templat',{pemicu:'pembayaran',teks:null});
  assert.equal(by(t,'pembayaran').teks,TEMPLAT_BAWAAN.en.pembayaran);
  await c.ok('PUT','/api/wa-templat',{pemicu:'sisa_sedikit',teks:'Sisa {sisa}'});
  t=await c.ok('PUT','/api/wa-templat',{pemicu:'sisa_sedikit',aktif:false});
  assert.equal(by(t,'sisa_sedikit').teks,'Sisa {sisa}');
  await c.ok('PATCH','/api/saya',{bahasa:'id'});
  assert.equal(by(await c.ok('GET','/api/wa-templat'),'ringkasan_owner').bahasa,'id');
});

test('sign-in link response carries the recipient language; test message to a parent uses the guardian language', async()=>{
  const owner=await lembaga(); // owner en, guardian id
  const tutor=await anggota(owner,'tutor','id');
  assert.equal((await owner.ok('POST',`/api/tim/${tutor.id}/tautan-masuk`)).bahasa,'id');
  const tEn=await anggota(owner,'tutor','en');
  assert.equal((await owner.ok('POST',`/api/tim/${tEn.id}/tautan-masuk`)).bahasa,'en');
  const msisdn=nomor();
  await owner.ok('POST','/api/murid',{nama:'Ivan',wali:{nama:'Pak Ivan',msisdn}});
  await owner.ok('POST','/api/wa-uji',{msisdn});
  await owner.ok('POST','/api/wa-uji',{});
  await kirimSemua();
  const uji=await pesan(owner,'uji');
  assert.equal(uji.length,2);
  assert.ok(uji.some(x=>/^Pesan uji dari/.test(x)),'parent: guardian language (id)');
  assert.ok(uji.some(x=>/^Test message from/.test(x)),'own contact number: owner language (en)');
});

test('POST /api/auth/demo accepts an optional language', async()=>{
  const a=new Client(app);await a.ok('POST','/api/auth/demo',{bahasa:'id'});
  assert.equal((await a.ok('GET','/api/saya')).bahasa,'id');
  const b=new Client(app);await b.ok('POST','/api/auth/demo');
  assert.equal((await b.ok('GET','/api/saya')).bahasa,'en');
  assert.equal((await new Client(app).req('POST','/api/auth/demo',{bahasa:'fr'})).status,400);
});

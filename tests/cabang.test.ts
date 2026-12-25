import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,Client,daftarLembaga } from './helpers.js';
import { hapusLembaga } from '../packages/modules/src/demo.js';
import { BATAS_CABANG } from '../packages/modules/src/cabang.js';

/*
 * Multi-branch: each branch is its own institution, one account can belong to several and
 * switch between them. Isolation per institution stays exactly as in tenant.test.ts.
 */
const db=await freshDb();
const {app}=testApi(db);
after(()=>db.end());

let seq=0;
const nomor=()=>`0815${String(++seq).padStart(3,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;
const email=(s:string)=>`${s}-${++seq}-${Date.now()}@contoh.id`;
const masuk=async(e:string,sandi='rahasia-123')=>{const c=new Client(app);await c.ok('POST','/api/auth/masuk',{email:e,sandi});return c;};

test('owner creates a branch, switches, and each branch only sees its own data', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const a=await c.ok('GET','/api/saya');
  assert.deepEqual(a.lembagaSaya.map((l:{id:string})=>l.id),[a.id]);
  await c.ok('POST','/api/murid',{nama:'Murid Pusat',wali:{nama:'Wali Pusat',msisdn:nomor()}});

  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Timur',kota:'Bekasi'});
  // Creating doesn't switch: the owner is still in the first institution.
  assert.equal((await c.ok('GET','/api/saya')).id,a.id);
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});
  const sb=await c.ok('GET','/api/saya');
  assert.equal(sb.id,b);assert.equal(sb.nama,'Cabang Timur');assert.equal(sb.kota,'Bekasi');assert.equal(sb.peran,'owner');
  assert.equal(sb.mode,'bimbel','mode copied from the branch it was created from');
  assert.deepEqual(sb.lembagaSaya.map((l:{nama:string})=>l.nama),[a.nama,'Cabang Timur']);
  assert.deepEqual(await c.ok('GET','/api/murid'),[],'the new branch starts empty');
  const profil=await c.ok('GET','/api/profil-lembaga');
  assert.equal(profil.perlu,false,'onboarding questions are not asked again for a branch');

  await c.ok('POST','/api/murid',{nama:'Murid Timur',wali:{nama:'Wali Timur',msisdn:nomor()}});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:a.id});
  const murid=await c.ok('GET','/api/murid');
  assert.deepEqual(murid.map((m:{nama:string})=>m.nama),['Murid Pusat']);
});

test('switching to an institution you are not an active member of answers 404', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const lain=await daftarLembaga(app,'bimbel');
  const idLain=(await lain.ok('GET','/api/saya')).id;
  const r=await c.req('POST','/api/saya/lembaga',{lembagaId:idLain});
  assert.equal(r.status,404);
  assert.equal((await c.req('POST','/api/saya/lembaga',{lembagaId:'bukan-uuid'})).status,400);
  assert.equal((await c.req('POST','/api/saya/lembaga',{lembagaId:'00000000-0000-4000-8000-000000000000'})).status,404);
  assert.equal((await new Client(app).req('POST','/api/saya/lembaga',{lembagaId:idLain})).status,401);
});

test('only an owner of a real institution creates branches, up to the limit', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const e=email('adm');
  await c.ok('POST','/api/tim',{nama:'Admin',email:e,sandi:'rahasia-123',peran:'admin'});
  const admin=await masuk(e);
  assert.equal((await admin.req('POST','/api/cabang',{nama:'Cabang Admin'})).status,403);
  const demo=new Client(app);await demo.ok('POST','/api/auth/demo');
  const r=await demo.req('POST','/api/cabang',{nama:'Cabang Demo'});
  assert.equal(r.status,403);assert.equal(r.body.error,'DEMO_TIDAK_BISA_TAMBAH_CABANG');
  assert.equal((await c.req('POST','/api/cabang',{nama:'X'})).status,400,'name too short');

  const owner=(await c.ok('GET','/api/saya'));
  const pid=(await db.query<{id:string}>('SELECT id FROM pengguna WHERE email=$1',[owner.email])).rows[0]!.id;
  // Fill up to the limit directly (the route itself is rate limited).
  for(let i=1;i<BATAS_CABANG;i++){
    const l=await db.query<{id:string}>(`INSERT INTO lembaga(nama,mode) VALUES ($1,'bimbel') RETURNING id`,[`Isi ${i}`]);
    await db.query(`INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran) VALUES ($1,$2,'owner')`,[l.rows[0]!.id,pid]);
  }
  const penuh=await c.req('POST','/api/cabang',{nama:'Satu Lagi'});
  assert.equal(penuh.status,400);assert.equal(penuh.body.error,'BATAS_CABANG');
});

test('a tutor from the owner\'s other branch can be added; anyone else\'s account cannot', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const a=(await c.ok('GET','/api/saya')).id;
  const eTutor=email('tutor');
  const {id:tutorId}=await c.ok('POST','/api/tim',{nama:'Kak Dika',email:eTutor,sandi:'tutor-1234',peran:'tutor',tarifSesi:50000});
  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Barat'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});

  const r=await c.ok('POST','/api/tim',{nama:'Nama Lain',email:eTutor,sandi:'sandi-baru-99',peran:'tutor',tarifSesi:60000});
  assert.equal(r.id,tutorId);assert.equal(r.dariCabang,true);
  const tim=await c.ok('GET','/api/tim');
  const dika=tim.find((x:{id:string})=>x.id===tutorId);
  assert.equal(dika.nama,'Kak Dika','name of the existing account is kept');
  assert.equal(dika.tarifSesi,60000,'fee is per branch');
  assert.equal((await c.req('POST','/api/tim',{nama:'X',email:eTutor,peran:'tutor'})).body.error,'SUDAH_ANGGOTA');

  // Password unchanged, and the tutor now sees both branches.
  const tutor=await masuk(eTutor,'tutor-1234');
  const st=await tutor.ok('GET','/api/saya');
  assert.equal(st.lembagaSaya.length,2);
  await tutor.ok('POST','/api/saya/lembaga',{lembagaId:st.id===a?b:a});

  // Someone else's tutor: still 409, nothing is revealed.
  const lain=await daftarLembaga(app,'bimbel');
  const eLain=email('lain');
  await lain.ok('POST','/api/tim',{nama:'Tutor Lain',email:eLain,sandi:'rahasia-123',peran:'tutor'});
  const tolak=await c.req('POST','/api/tim',{nama:'X',email:eLain,peran:'tutor'});
  assert.equal(tolak.status,409);assert.equal(tolak.body.error,'EMAIL_SUDAH_TERDAFTAR');
  // An admin of the other branch is not the owner: their own account can't be pulled in either.
  const owner=(await lain.ok('GET','/api/saya')).email;
  assert.equal((await c.req('POST','/api/tim',{nama:'X',email:owner,peran:'admin'})).body.error,'EMAIL_SUDAH_TERDAFTAR');
});

test('deactivating a member in one branch keeps their session in another', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const a=(await c.ok('GET','/api/saya')).id;
  const e=email('tutor2');
  const {id:tutorId}=await c.ok('POST','/api/tim',{nama:'Kak Sari',email:e,sandi:'rahasia-123',peran:'tutor'});
  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Utara'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});
  await c.ok('POST','/api/tim',{nama:'Kak Sari',email:e,peran:'tutor'});

  const diA=await masuk(e);
  const diB=await masuk(e);await diB.ok('POST','/api/saya/lembaga',{lembagaId:b});
  if((await diA.ok('GET','/api/saya')).id!==a)await diA.ok('POST','/api/saya/lembaga',{lembagaId:a});

  await c.ok('PATCH',`/api/tim/${tutorId}`,{aktif:false});
  assert.equal((await diB.req('GET','/api/saya')).status,401,'session in the branch where they were deactivated ends');
  assert.equal((await diA.ok('GET','/api/saya')).id,a,'session in the other branch continues');
  assert.equal((await diA.req('POST','/api/saya/lembaga',{lembagaId:b})).status,404,'cannot switch back into it');
  // Signing in still works, and opens the branch where they are active.
  const lagi=await masuk(e);
  const s=await lagi.ok('GET','/api/saya');
  assert.equal(s.id,a);assert.equal(s.lembagaSaya.length,1);
});

test('sign-in opens the branch used last', async()=>{
  const e=email('owner');
  const c=await daftarLembaga(app,'bimbel',e);
  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Selatan'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});
  await c.ok('POST','/api/auth/keluar');
  const lagi=await masuk(e);
  assert.equal((await lagi.ok('GET','/api/saya')).id,b);
});

test('deleting a branch keeps accounts that still belong to another branch', async()=>{
  const e=email('owner-hapus');
  const c=await daftarLembaga(app,'bimbel',e);
  const a=(await c.ok('GET','/api/saya')).id;
  const eTutor=email('tutor-hapus');
  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Tutup'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});
  await c.ok('POST','/api/tim',{nama:'Hanya di B',email:eTutor,sandi:'rahasia-123',peran:'tutor'});
  await hapusLembaga(db,b);
  const sisa=await db.query<{email:string}>('SELECT email FROM pengguna WHERE email=ANY($1)',[[e,eTutor]]);
  assert.deepEqual(sisa.rows.map(r=>r.email),[e],'owner kept, tutor only in the deleted branch removed');
  // The owner's session was in the deleted branch; signing in again opens the remaining one.
  assert.equal((await c.req('GET','/api/saya')).status,401);
  assert.equal((await (await masuk(e)).ok('GET','/api/saya')).id,a);
});

test('the owner\'s branch summary matches each branch\'s own pages and leaves out other people\'s branches', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const a=(await c.ok('GET','/api/saya')).id;
  const isi=async(nama:string,harga:number,bayar:number)=>{
    const p=await c.ok('POST','/api/program',{tipe:'paket',nama:`Program ${nama}`,jumlahPertemuan:8,masaBerlakuHari:60,harga});
    const m=await c.ok('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:nomor()}});
    await c.ok('POST','/api/paket',{muridId:m.id,programId:p.id,mulai:'2026-12-01',buatTagihan:true});
    const t=(await c.ok('GET','/api/tagihan?status=terbuka')).find((x:{muridId:string})=>x.muridId===m.id);
    if(bayar)await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:bayar,metode:'tunai',dibayarPada:'2026-12-08'});
  };
  await isi('Ani',500000,200000);
  const {id:b}=await c.ok('POST','/api/cabang',{nama:'Cabang Dua'});
  await c.ok('POST','/api/saya/lembaga',{lembagaId:b});
  await isi('Banu',300000,300000);
  await isi('Cita',400000,0);

  // Someone else's institution where this owner is only a tutor: not in the summary.
  const lain=await daftarLembaga(app,'bimbel');
  const eOwner=(await c.ok('GET','/api/saya')).email;
  assert.equal((await lain.req('POST','/api/tim',{nama:'X',email:eOwner,peran:'tutor'})).status,409,'cannot even be added there');

  const r=await c.ok('GET','/api/cabang/ringkasan');
  assert.deepEqual(r.cabang.map((x:{id:string})=>x.id),[a,b]);
  for(const x of r.cabang){
    await c.ok('POST','/api/saya/lembaga',{lembagaId:x.id});
    const k=await c.ok('GET','/api/keuangan');
    assert.equal(x.uangMasuk,k.uangMasuk.total,`${x.nama}: money in`);
    assert.equal(x.ditagih,k.tagihan.netto,`${x.nama}: billed`);
    assert.equal(x.sisaSetelahHonor,k.sisaSetelahHonor,`${x.nama}: left after fees`);
  }
  assert.deepEqual([r.cabang[0].muridAktif,r.cabang[1].muridAktif],[1,2]);
  assert.deepEqual([r.cabang[0].uangMasuk,r.cabang[1].uangMasuk],[200000,300000]);
  assert.deepEqual([r.cabang[0].piutang,r.cabang[1].piutang],[300000,400000]);
  assert.equal(r.total.uangMasuk,500000);assert.equal(r.total.piutang,700000);assert.equal(r.total.muridAktif,3);

  // Admins and tutors don't get the cross-branch view.
  const e=email('adm-ringkas');
  await c.ok('POST','/api/tim',{nama:'Admin',email:e,sandi:'rahasia-123',peran:'admin'});
  assert.equal((await (await masuk(e)).req('GET','/api/cabang/ringkasan')).status,403);
});

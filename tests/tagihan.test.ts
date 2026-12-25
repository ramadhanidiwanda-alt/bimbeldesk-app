import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga } from './helpers.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

async function siapkan() {
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'privat');
  const nomor=`0815${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
  const m=await c.ok('POST','/api/murid',{nama:'Rafi',wali:{nama:'Bu Rafi',msisdn:nomor}});
  return {c,m};
}

test('buying a package issues an invoice; partial payment then paid in full; numbered receipt', async()=>{
  const {c,m}=await siapkan();
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'Fisika 8x',jumlahPertemuan:8,masaBerlakuHari:45,harga:500000});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id});
  const [t]=await c.ok('GET',`/api/tagihan?muridId=${m.id}`);
  assert.equal(t.jenis,'paket');assert.equal(t.jumlah,500000);assert.equal(t.status,'belum_bayar');
  assert.match(t.nomor,/^INV-202612-\d{4}$/);
  const b1=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:200000,metode:'transfer'});
  assert.match(b1.nomor,/^KW-202612-0001$/);
  let d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.status,'sebagian');assert.equal(d.sisa,300000);
  const lebih=await c.req('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:300001,metode:'tunai'});
  assert.equal(lebih.body.error,'MELEBIHI_SISA_TAGIHAN');
  await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:300000,metode:'tunai'});
  d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.status,'lunas');
  assert.equal((await c.req('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1,metode:'tunai'})).body.error,'TAGIHAN_SUDAH_LUNAS');
  const k=await c.ok('GET',`/api/pembayaran/${b1.id}`);
  assert.equal(k.totalDibayar,200000,'old receipt shows the balance at that time');assert.equal(k.sisaTagihan,300000);assert.equal(k.muridNama,'Rafi');
  assert.equal((await c.req('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1,metode:'tunai',dibayarPada:'2026-02-31'})).status,400,'invalid date = 400');
});

test('concurrent payments do not cause overpayment', async()=>{
  const {c,m}=await siapkan();
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'pendaftaran',deskripsi:'Uang pendaftaran',jumlah:100000});
  const hasil=await Promise.all(Array.from({length:5},()=>c.req('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:60000,metode:'tunai'})));
  assert.equal(hasil.filter(r=>r.status===200).length,1);
  const d=await c.ok('GET',`/api/tagihan/${t.id}`);
  assert.equal(d.dibayar,60000);
});

test('cancelling a payment restores the status; an invoice with payments cannot be cancelled', async()=>{
  const {c,m}=await siapkan();
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'Modul',jumlah:75000,diskon:5000,catatanDiskon:'diskon saudara'});
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:70000,metode:'tunai'});
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).status,'lunas');
  assert.equal((await c.req('POST',`/api/tagihan/${t.id}/batal`)).body.error,'TAGIHAN_SUDAH_ADA_PEMBAYARAN');
  assert.equal((await c.req('POST',`/api/pembayaran/${b.id}/batal`,{})).status,400,'reason required');
  await c.ok('POST',`/api/pembayaran/${b.id}/batal`,{alasan:'salah catat'});
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).status,'belum_bayar');
  await c.ok('POST',`/api/tagihan/${t.id}/batal`);
  assert.equal((await c.ok('GET',`/api/tagihan/${t.id}`)).status,'batal');
  await assert.rejects(db.query('UPDATE pembayaran SET jumlah=1 WHERE id=$1',[b.id]),/FAKTA_APPEND_ONLY/);
  await assert.rejects(db.query(`UPDATE pembayaran SET catatan='diubah' WHERE id=$1`,[b.id]),/FAKTA_APPEND_ONLY/);
  await assert.rejects(db.query('DELETE FROM pembayaran WHERE id=$1',[b.id]),/FAKTA_APPEND_ONLY/);
  assert.equal((await c.req('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'x',jumlah:10,diskon:11})).status,400);
});

test('monthly fee: issue once per month per student, idempotent', async()=>{
  const {c,m}=await siapkan();
  const spp=await c.ok('POST','/api/program',{tipe:'spp',nama:'SPP Calistung',harga:250000});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:spp.id,mulai:'2026-12-01'});
  assert.equal((await c.ok('GET',`/api/tagihan?muridId=${m.id}`)).length,0,'monthly fee is not billed at enrolment');
  assert.equal((await c.req('POST','/api/paket',{muridId:m.id,programId:spp.id})).body.error,'SPP_SUDAH_TERDAFTAR');
  assert.equal((await c.ok('POST','/api/tagihan-spp',{periode:'2026-12'})).dibuat,1);
  assert.equal((await c.ok('POST','/api/tagihan-spp',{periode:'2026-12'})).dibuat,0);
  assert.equal((await c.ok('POST','/api/tagihan-spp',{periode:'2026-11'})).dibuat,0,'not yet enrolled in November');
  const [t]=await c.ok('GET',`/api/tagihan?muridId=${m.id}`);
  assert.equal(t.jatuhTempo,'2026-12-10');assert.equal(t.periode,'2026-12');
});

test('receivables: total and overdue amounts computed from open invoices', async()=>{
  const {c,m}=await siapkan();
  await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'A',jumlah:100000,jatuhTempo:'2026-12-01'});
  const b=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'B',jumlah:50000,jatuhTempo:'2026-12-20'});
  await c.ok('POST',`/api/tagihan/${b.id}/bayar`,{jumlah:20000,metode:'tunai'});
  const p=await c.ok('GET','/api/piutang');
  assert.equal(p.total,130000);assert.equal(p.totalTerlambat,100000);
  assert.equal(p.tagihan[0].deskripsi,'A');assert.equal(p.tagihan[0].terlambatHari,8);
});

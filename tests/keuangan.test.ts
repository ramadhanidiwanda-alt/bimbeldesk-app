import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';

const db=await freshDb();
const {app,clock}=testApi(db);
await app.ready();
after(()=>db.end());

const HARI_INI='2026-12-09T03:00:00Z'; // Wednesday 10:00 WIB
let seq=0;
const nomorWa=()=>`0815${String(Date.now()%1e6).padStart(6,'0')}${++seq%10}`.slice(0,12);
const murid=(c:Client,nama:string)=>c.ok('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:nomorWa()}});
const bayar=(c:Client,id:string,jumlah:number,metode:string,dibayarPada:string)=>c.ok('POST',`/api/tagihan/${id}/bayar`,{jumlah,metode,dibayarPada});
const tagihanPaket=async(c:Client,paketId:string)=>(await c.ok('GET','/api/tagihan')).find((t:any)=>t.paketId===paketId);

/** One centre: a package, SPP for three students, a registration fee with a discount, a cancelled payment, a November invoice, one tutor. */
async function siapkan() {
  clock.set('2026-11-10T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const a=await murid(c,'Andi'),b=await murid(c,'Bela'),cc=await murid(c,'Caca'),d=await murid(c,'Dodi');
  const nov=await c.ok('POST','/api/tagihan',{muridId:a.id,jenis:'lain',deskripsi:'Try out',jumlah:200000,jatuhTempo:'2026-11-20'});
  await bayar(c,nov.id,200000,'tunai','2026-11-10');

  clock.set(HARI_INI);
  const mat=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  const reg=await c.ok('POST','/api/program',{tipe:'spp',nama:'Reguler',harga:300000});
  const pa=await c.ok('POST','/api/paket',{muridId:a.id,programId:mat.id});
  await bayar(c,(await tagihanPaket(c,pa.id)).id,400000,'tunai','2026-12-05');
  const sb=await c.ok('POST','/api/paket',{muridId:b.id,programId:reg.id});
  const sc=await c.ok('POST','/api/paket',{muridId:cc.id,programId:reg.id});
  await c.ok('POST','/api/tagihan-spp',{periode:'2026-12'});
  await bayar(c,(await tagihanPaket(c,sb.id)).id,300000,'transfer','2026-12-06');
  await bayar(c,(await tagihanPaket(c,sc.id)).id,100000,'transfer','2026-12-07');
  // Enrolled after this month's SPP was issued: not billed yet.
  await c.ok('POST','/api/paket',{muridId:d.id,programId:reg.id});
  const daftar=await c.ok('POST','/api/tagihan',{muridId:a.id,jenis:'pendaftaran',deskripsi:'Pendaftaran',jumlah:100000,diskon:20000,jatuhTempo:'2026-12-15'});
  await bayar(c,daftar.id,80000,'transfer','2026-12-08');
  const buku=await c.ok('POST','/api/tagihan',{muridId:b.id,jenis:'buku',deskripsi:'Buku',jumlah:50000,jatuhTempo:'2026-12-15'});
  const pb=await bayar(c,buku.id,50000,'tunai','2026-12-08');
  await c.ok('POST',`/api/pembayaran/${pb.id}/batal`,{alasan:'salah catat'});

  await c.ok('POST','/api/tim',{nama:'Kak T',email:`t-${Date.now()}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:50000});
  const tutor=(await c.ok('GET','/api/tim')).find((x:any)=>x.nama==='Kak T');
  const s=(await c.ok('POST','/api/sesi',{judul:'Les',tanggal:'2026-12-01',jamMulai:'10:00',muridIds:[b.id],tutorId:tutor.id})).id;
  await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:b.id,status:'hadir'});
  return {c,a,b,cc,d,mat,reg};
}

const A=await siapkan();
// Another centre with large figures that must not leak in.
await (async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const m=await murid(c,'Zaki');
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'lain',deskripsi:'X',jumlah:9_000_000,jatuhTempo:'2026-12-10'});
  await bayar(c,t.id,9_000_000,'tunai','2026-12-08');
})();

test('the month: invoices issued, money in by method and program, discounts', async()=>{
  const k=await A.c.ok('GET','/api/keuangan?periode=2026-12');
  assert.equal(k.periode,'2026-12');
  // Package 400k + SPP 2×300k + registration 80k net + book 50k (its payment was cancelled).
  assert.deepEqual(k.tagihan,{jumlah:5,netto:1130000,terbayar:880000,sisa:250000,persenTerbayar:78,diskon:20000,jumlahDiskon:1});
  assert.deepEqual(k.uangMasuk.perMetode,{tunai:400000,transfer:480000,online:0,lain:0});
  assert.equal(k.uangMasuk.total,880000);
  const urut=(xs:any[])=>[...xs].sort((x,y)=>x.jenis.localeCompare(y.jenis));
  assert.deepEqual(urut(k.uangMasuk.perJenis),urut([{jenis:'paket',jumlah:400000},{jenis:'spp',jumlah:400000},{jenis:'pendaftaran',jumlah:80000}]));
  assert.equal(k.uangMasuk.perJenis.at(-1).jenis,'pendaftaran');
  const prog=(nama:string|null,jenis:string)=>k.perProgram.find((p:any)=>p.nama===nama&&p.jenis===jenis);
  assert.deepEqual(prog('Reguler','spp'),{programId:A.reg.id,nama:'Reguler',jenis:'spp',jumlah:400000,jumlahMurid:2,persen:45.5});
  assert.deepEqual(prog('Matematika','paket'),{programId:A.mat.id,nama:'Matematika',jenis:'paket',jumlah:400000,jumlahMurid:1,persen:45.5});
  assert.deepEqual(prog(null,'pendaftaran'),{programId:null,nama:null,jenis:'pendaftaran',jumlah:80000,jumlahMurid:1,persen:9.1});
  assert.equal(k.perProgram.length,3);
  assert.equal(k.perProgram.reduce((s:number,p:any)=>s+p.jumlah,0),k.uangMasuk.total);
});

test('SPP for the month: paid, partly paid, not billed yet', async()=>{
  const {spp}=await A.c.ok('GET','/api/keuangan?periode=2026-12');
  assert.equal(spp.jumlahMurid,3);
  assert.deepEqual([spp.lunas,spp.sebagian,spp.belumBayar,spp.belumTerbit],[1,1,0,1]);
  assert.deepEqual([spp.nilai,spp.terkumpul,spp.sisa],[900000,400000,500000]);
  assert.deepEqual(spp.belumLunas.map((x:any)=>[x.muridNama,x.status,x.sisa,!!x.tagihanId]),[['Dodi','belum_terbit',300000,false],['Caca','sebagian',200000,true]]);
  // November: no enrollment had started, so nothing is due.
  assert.equal((await A.c.ok('GET','/api/keuangan?periode=2026-11')).spp.jumlahMurid,0);
});

test('tutor fees and what is left after fees; marking paid keeps the total', async()=>{
  let k=await A.c.ok('GET','/api/keuangan?periode=2026-12');
  assert.deepEqual(k.honor,{total:50000,dibayar:0,belum:50000,jumlahTutor:1});
  assert.equal(k.sisaSetelahHonor,830000);
  assert.deepEqual(k.tren.map((x:any)=>x.periode),['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']);
  assert.deepEqual(k.tren.at(-1),{periode:'2026-12',uangMasuk:880000,ditagih:1130000,honor:50000,sisaSetelahHonor:830000});
  assert.deepEqual(k.tren.at(-2),{periode:'2026-11',uangMasuk:200000,ditagih:200000,honor:0,sisaSetelahHonor:200000});
  assert.ok(k.tren.slice(0,4).every((x:any)=>x.uangMasuk===0&&x.ditagih===0&&x.honor===0));
  const n=await A.c.ok('GET','/api/keuangan?periode=2026-11');
  assert.deepEqual([n.uangMasuk.total,n.tagihan.jumlah,n.honor.total,n.sisaSetelahHonor],[200000,1,0,200000]);
  // Fees are paid once the month is over: then counted as paid at the frozen figure.
  clock.set('2027-01-05T03:00:00Z');
  const tutor=(await A.c.ok('GET','/api/tim')).find((x:any)=>x.nama==='Kak T');
  await A.c.ok('POST','/api/honor-bayar',{tutorId:tutor.id,periode:'2026-12'});
  k=await A.c.ok('GET','/api/keuangan?periode=2026-12');
  assert.deepEqual(k.honor,{total:50000,dibayar:50000,belum:0,jumlahTutor:1});
  clock.set(HARI_INI);
});

test('next 30 days: packages ending without a renewal, at today\'s price; next month\'s SPP', async()=>{
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'bimbel');
  const e=await murid(c,'Eka'),f=await murid(c,'Fajar'),g=await murid(c,'Gita'),h=await murid(c,'Hana');
  const kilat=await c.ok('POST','/api/program',{tipe:'paket',nama:'Kilat',jumlahPertemuan:2,masaBerlakuHari:90,harga:150000});
  const panjang=await c.ok('POST','/api/program',{tipe:'paket',nama:'Panjang',jumlahPertemuan:20,masaBerlakuHari:20,harga:500000});
  const reg=await c.ok('POST','/api/program',{tipe:'spp',nama:'Reguler',harga:250000});
  const pe=await c.ok('POST','/api/paket',{muridId:e.id,programId:kilat.id,buatTagihan:false});      // 2 sessions left
  const pf=await c.ok('POST','/api/paket',{muridId:f.id,programId:kilat.id,buatTagihan:false});
  await c.ok('POST',`/api/paket/${pf.id}/perpanjang`,{buatTagihan:false});                            // renewed: the old one drops out, the new one (2 left) counts
  const pg=await c.ok('POST','/api/paket',{muridId:g.id,programId:panjang.id,buatTagihan:false});    // expires in 20 days
  await c.ok('POST','/api/paket',{muridId:h.id,programId:panjang.id,mulai:'2026-12-20',buatTagihan:false}); // not started yet
  // Used up yesterday: the strongest renewal candidate.
  const i=await murid(c,'Indra'),j=await murid(c,'Joko'),ki=await murid(c,'Kiki');
  const pi=await c.ok('POST','/api/paket',{muridId:i.id,programId:kilat.id,buatTagihan:false});
  await c.ok('POST',`/api/paket/${pi.id}/koreksi`,{delta:-2,alasan:'sudah terpakai'});
  // Sold the same program again (not through "renew"): the old package has a successor.
  const pj=await c.ok('POST','/api/paket',{muridId:j.id,programId:kilat.id,mulai:'2026-12-01',buatTagihan:false});
  await c.ok('POST','/api/paket',{muridId:j.id,programId:kilat.id,mulai:'2026-12-20',buatTagihan:false});
  // Expired 10 days ago with sessions left, and expired 40 days ago: only the first counts.
  const pk=await c.ok('POST','/api/paket',{muridId:ki.id,programId:panjang.id,mulai:'2026-11-10',buatTagihan:false});
  await c.ok('POST','/api/paket',{muridId:ki.id,programId:panjang.id,mulai:'2026-10-01',buatTagihan:false});
  await c.ok('PATCH',`/api/program/${kilat.id}`,{harga:175000});
  await c.ok('POST','/api/paket',{muridId:e.id,programId:reg.id});
  await c.ok('POST','/api/paket',{muridId:g.id,programId:reg.id,mulai:'2027-01-15'});
  await c.ok('POST','/api/paket',{muridId:h.id,programId:reg.id,mulai:'2027-02-01'});                // starts after next month

  const {perkiraan}=await c.ok('GET','/api/keuangan');
  assert.equal(perkiraan.sampai,'2027-01-08');
  const paket=perkiraan.perpanjangan.paket;
  assert.equal(paket.length,5);
  assert.ok(paket.some((p:any)=>p.paketId===pi.id&&p.sisa===0),'a used-up package is a renewal candidate');
  assert.ok(!paket.some((p:any)=>p.paketId===pj.id),'a package sold again counts as renewed');
  assert.ok(paket.some((p:any)=>p.paketId===pk.id&&p.kedaluwarsa==='2026-11-29'));
  assert.ok(paket.some((p:any)=>p.paketId===pe.id&&p.harga===175000&&p.sisa===2));
  assert.ok(!paket.some((p:any)=>p.paketId===pf.id),'a renewed package is not a renewal opportunity');
  assert.ok(paket.some((p:any)=>p.muridNama==='Fajar'));
  assert.ok(paket.some((p:any)=>p.paketId===pg.id&&p.harga===500000&&p.kedaluwarsa==='2026-12-28'));
  assert.equal(perkiraan.perpanjangan.nilai,175000*3+500000*2);
  assert.deepEqual(perkiraan.sppBulanDepan,{periode:'2027-01',jumlahMurid:2,nilai:500000});

  // An inactive student is not expected to renew.
  await c.ok('PATCH',`/api/murid/${e.id}`,{aktif:false});
  const k=await c.ok('GET','/api/keuangan');
  assert.ok(!k.perkiraan.perpanjangan.paket.some((p:any)=>p.paketId===pe.id));
  assert.equal(k.perkiraan.sppBulanDepan.jumlahMurid,1);
});

test('defaults to this month; rejects a bad period; tutors get 403', async()=>{
  const k=await A.c.ok('GET','/api/keuangan');
  assert.equal(k.periode,'2026-12');
  assert.equal((await A.c.req('GET','/api/keuangan?periode=2026-13')).status,400);
  assert.equal((await A.c.req('GET','/api/keuangan?periode=2026-12&x=1')).status,400);
  const email=`tutor-k-${Date.now()}@contoh.id`;
  await A.c.ok('POST','/api/tim',{nama:'Tutor',email,sandi:'rahasia-123',peran:'tutor'});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.equal((await t.req('GET','/api/keuangan?periode=bukan')).status,403);
});

import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { kirimAntrean,jadwalkanSemua } from '../packages/modules/src/whatsapp.js';

const db=await freshDb();
const {app,clock,wa}=testApi(db);
await app.ready();
after(()=>db.end());

const HARI_INI='2026-12-09T03:00:00Z'; // Wednesday 10:00 WIB
let seq=0;
const nomorWa=()=>`0813${String(Date.now()%1e6).padStart(6,'0')}${String(++seq).padStart(1,'0')}`.slice(0,12);

async function murid(c:Client,nama:string) {
  return c.ok('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:nomorWa()}});
}
async function tagihan(c:Client,muridId:string,jumlah:number,jatuhTempo:string,opsi:{diskon?:number;waktu?:string;deskripsi?:string}={}) {
  if(opsi.waktu)clock.set(opsi.waktu);
  const t=await c.ok('POST','/api/tagihan',{muridId,jenis:'lain',deskripsi:opsi.deskripsi??'Iuran',jumlah,diskon:opsi.diskon??0,jatuhTempo});
  clock.set(HARI_INI);
  return t as {id:string;nomor:string};
}
const bayar=(c:Client,id:string,jumlah:number,dibayarPada?:string)=>c.ok('POST',`/api/tagihan/${id}/bayar`,{jumlah,metode:'transfer',...(dibayarPada?{dibayarPada}:{})});
async function sesi(c:Client,muridIds:string[],tanggal:string,judul='Les') {
  return (await c.ok('POST','/api/sesi',{judul,tanggal,jamMulai:'10:00',muridIds})).id as string;
}
const hadir=(c:Client,sesiId:string,muridId:string,status:string)=>c.ok('POST',`/api/sesi/${sesiId}/kehadiran`,{muridId,status});
async function tutorDari(c:Client) {
  const email=`tutor-rk-${Date.now()}-${++seq}@contoh.id`;
  await c.ok('POST','/api/tim',{nama:'Tutor',email,sandi:'rahasia-123',peran:'tutor'});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  return t;
}

/** One institute with data across months, used by the summary and payment tests. */
async function siapkanKeuangan() {
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'bimbel');
  const a=await murid(c,'Andi'),b=await murid(c,'Bela');
  // October: created 31 Oct 23:59 WIB (still October in the institute's time zone).
  const t1=await tagihan(c,a.id,100000,'2026-10-20',{waktu:'2026-10-31T16:59:00Z'});
  const t2=await tagihan(c,a.id,100000,'2026-11-20',{waktu:'2026-11-10T03:00:00Z'});
  const t3=await tagihan(c,a.id,70000,'2026-12-05');
  const t4=await tagihan(c,a.id,30000,'2026-12-09');
  // Created 1 Dec 00:30 WIB = 30 Nov 17:30 UTC: billing month = December.
  const t5=await tagihan(c,b.id,20000,'2026-12-20',{waktu:'2026-11-30T17:30:00Z'});
  const t6=await tagihan(c,b.id,999000,'2026-12-10');
  const t7=await tagihan(c,b.id,80000,'2026-12-01');
  const t8=await tagihan(c,b.id,25000,'2026-12-02');
  await c.ok('POST',`/api/tagihan/${t6.id}/batal`);
  await bayar(c,t1.id,40000,'2026-10-16');
  await bayar(c,t2.id,10000,'2026-11-25');
  const p7=await bayar(c,t7.id,80000,'2026-12-08');
  const p8=await bayar(c,t8.id,25000,'2026-12-02');
  await c.ok('POST',`/api/pembayaran/${p8.id}/batal`,{alasan:'salah catat'});
  await c.ok('POST',`/api/pembayaran/${p7.id}/bukti`,{dataUrl:PNG_KECIL});
  // Attendance: Wednesday 9 Dec = today; this week starts Monday 7 Dec; week 8 starts Monday 19 Oct.
  const s=async(tgl:string,x:Array<[string,string]>)=>{const id=await sesi(c,[a.id,b.id],tgl);for(const [m,st] of x)await hadir(c,id,m,st);};
  await s('2026-12-07',[[a.id,'hadir'],[b.id,'alpa']]);          // Monday: this week
  await s('2026-12-09',[[a.id,'izin']]);
  await s('2026-12-06',[[a.id,'hadir'],[b.id,'sakit']]);         // Sunday: last week
  await s('2026-12-05',[[a.id,'hadir']]);
  await s('2026-10-19',[[a.id,'hadir']]);                         // First Monday of the 8 weeks
  await s('2026-10-18',[[a.id,'hadir']]);                         // The previous Sunday: outside the 8 weeks, still counted in October
  return {c,a,b,ids:{t1,t2,t3,t4,t5,t6,t7,t8,p7,p8}};
}

const A=await siapkanKeuangan();
// Another institute with large figures: must not be counted anywhere.
const Z=await (async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const m=await murid(c,'Zaki');
  const t=await tagihan(c,m.id,5_000_000,'2026-11-01');
  await bayar(c,t.id,1_000_000,'2026-12-08');
  const s=await sesi(c,[m.id],'2026-12-07');await hadir(c,s,m.id,'hadir');
  return {c,m,t};
})();

test('summary: counts, receivables buckets, and months per the institute\'s time zone', async()=>{
  const r=await A.c.ok('GET','/api/ringkasan');
  assert.deepEqual(r.periode,['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']);
  const per=(xs:Array<{periode:string;jumlah:number}>)=>Object.fromEntries(xs.map(x=>[x.periode,x.jumlah]));
  // Money received by payment date; the cancelled payment (25.000) is excluded.
  assert.deepEqual(per(r.uangMasuk),{'2026-07':0,'2026-08':0,'2026-09':0,'2026-10':40000,'2026-11':10000,'2026-12':80000});
  // Billed = net of non-cancelled invoices by local issue month (cancelled t6 excluded; t5 issued 1 Dec 00:30 WIB).
  assert.deepEqual(per(r.tertagih),{'2026-07':0,'2026-08':0,'2026-09':0,'2026-10':100000,'2026-11':100000,'2026-12':70000+30000+20000+80000+25000});
  // Open balance: t1 60.000 (50 days), t2 90.000 (19 days), t3 70.000 (4 days) + t8 25.000 (7 days, payment cancelled), t4 30.000 (today) + t5 20.000.
  assert.deepEqual(r.umurPiutang,{belumJatuhTempo:50000,h1_7:95000,h8_30:90000,lebih30:60000});
  assert.deepEqual(Object.keys(r.umurPiutang),['belumJatuhTempo','h1_7','h8_30','lebih30']);
  assert.equal(r.muridBerlatih.length,6);
  assert.deepEqual(per(r.muridBerlatih),{'2026-07':0,'2026-08':0,'2026-09':0,'2026-10':1,'2026-11':0,'2026-12':1}); // only present status: Andi (Bela absent/sick)
});

test('summary: the months parameter is validated and shortens the series', async()=>{
  const satu=await A.c.ok('GET','/api/ringkasan?bulan=1');
  assert.deepEqual(satu.periode,['2026-12']);
  assert.equal(satu.uangMasuk[0].jumlah,80000);
  assert.equal((await A.c.ok('GET','/api/ringkasan?bulan=12')).periode.length,12);
  assert.equal((await A.c.ok('GET','/api/ringkasan?bulan=12')).periode[0],'2026-01');
  for(const q of ['bulan=0','bulan=13','bulan=abc','x=1'])assert.equal((await A.c.req('GET',`/api/ringkasan?${q}`)).status,400,q);
});

test('weekly attendance: Monday boundary, status grouping, percentage null when empty', async()=>{
  const {kehadiranMingguan:w}=await A.c.ok('GET','/api/ringkasan');
  assert.equal(w.length,8);
  assert.deepEqual(w.map((x:any)=>x.mingguMulai),['2026-10-19','2026-10-26','2026-11-02','2026-11-09','2026-11-16','2026-11-23','2026-11-30','2026-12-07']);
  assert.deepEqual(w[7],{mingguMulai:'2026-12-07',hadir:1,tidakHadir:1,izin:1,total:3,persen:33});
  // Sunday 6 Dec falls in last week, Monday 7 Dec falls in this week.
  assert.deepEqual(w[6],{mingguMulai:'2026-11-30',hadir:2,tidakHadir:0,izin:1,total:3,persen:67});
  assert.deepEqual(w[0],{mingguMulai:'2026-10-19',hadir:1,tidakHadir:0,izin:0,total:1,persen:100});
  for(const i of [1,2,3,4,5])assert.deepEqual(w[i],{mingguMulai:w[i].mingguMulai,hadir:0,tidakHadir:0,izin:0,total:0,persen:null});
});

test('the summary shifts with the injected clock, not the server clock', async()=>{
  clock.set('2026-12-06T10:00:00Z'); // Sunday 17:00 WIB: this week still starts 30 Nov
  try {
    const w=(await A.c.ok('GET','/api/ringkasan')).kehadiranMingguan;
    assert.equal(w[7].mingguMulai,'2026-11-30');
    assert.equal(w[6].mingguMulai,'2026-11-23');
    assert.equal(w[7].total,3,'Sunday 6 Dec belongs to the week ending that day');
    clock.set('2026-12-06T17:30:00Z'); // 7 Dec 00:30 WIB: already Monday in Jakarta
    assert.equal((await A.c.ok('GET','/api/ringkasan')).kehadiranMingguan[7].mingguMulai,'2026-12-07');
  } finally {clock.set(HARI_INI);}
});

test('summary: other institutes are not counted', async()=>{
  const teks=JSON.stringify(await A.c.ok('GET','/api/ringkasan'));
  assert.ok(!teks.includes('5000000')&&!teks.includes('1000000')&&!teks.includes('4000000'));
  const z=await Z.c.ok('GET','/api/ringkasan');
  assert.equal(z.umurPiutang.lebih30,4_000_000);
  assert.equal(z.uangMasuk.at(-1).jumlah,1_000_000);
  assert.equal(z.kehadiranMingguan[7].total,1);
});

test('payment list: default 31 days, range, cancelled still shown, proof, 366-day limit', async()=>{
  const bawaan=await A.c.ok('GET','/api/pembayaran');
  assert.deepEqual(bawaan.map((p:any)=>p.id),[A.ids.p7.id,A.ids.p8.id,bawaan[2].id]);
  assert.deepEqual(Object.keys(bawaan[0]).sort(),['adaBukti','deskripsi','dibatalkanPada','id','jumlah','kanal','metode','muridId','muridNama','nomor','tagihanId','tagihanNomor','tanggal','waliNama'].sort());
  assert.equal(bawaan[0].tanggal,'2026-12-08');assert.equal(bawaan[0].jumlah,80000);assert.equal(bawaan[0].adaBukti,true);assert.equal(bawaan[0].dibatalkanPada,null);
  assert.equal(bawaan[0].tagihanNomor,A.ids.t7.nomor);assert.equal(bawaan[0].muridNama,'Bela');assert.equal(bawaan[0].waliNama,'Wali Bela');assert.equal(bawaan[0].deskripsi,'Iuran');
  assert.equal(bawaan[1].id,A.ids.p8.id);assert.ok(bawaan[1].dibatalkanPada);assert.equal(bawaan[1].adaBukti,false);
  assert.equal(bawaan[2].tanggal,'2026-11-25');
  const luas=await A.c.ok('GET','/api/pembayaran?dari=2026-10-01&sampai=2026-12-09');
  assert.equal(luas.length,4);assert.equal(luas.at(-1).tanggal,'2026-10-16');
  assert.equal((await A.c.ok('GET','/api/pembayaran?dari=2026-12-08&sampai=2026-12-08')).length,1);
  assert.equal((await A.c.ok('GET','/api/pembayaran?dari=2025-12-10&sampai=2026-12-09')).length,4,'365 days allowed');
  assert.equal((await A.c.ok('GET','/api/pembayaran?dari=2025-12-09&sampai=2026-12-09')).length,4,'366 days allowed');
  for(const q of ['dari=2025-12-08&sampai=2026-12-09','dari=2026-12-09&sampai=2026-12-01','dari=2026-02-30','dari=bukan','x=1'])
    assert.equal((await A.c.req('GET',`/api/pembayaran?${q}`)).status,400,q);
  assert.equal((await A.c.req('GET','/api/pembayaran?dari=2025-12-08&sampai=2026-12-09')).body.error,'RENTANG_TERLALU_BESAR');
  // The old route /api/pembayaran/:id still works (receipt).
  assert.equal((await A.c.ok('GET',`/api/pembayaran/${A.ids.p7.id}`)).nomor,A.ids.p7.nomor);
  // Other institutes are not visible.
  assert.ok(!JSON.stringify(luas).includes(Z.m.id));
  assert.equal((await Z.c.ok('GET','/api/pembayaran')).length,1);
});

test('student activity: all fact kinds, newest first, no phone numbers', async()=>{
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'bimbel');
  const nomor=nomorWa();
  const m=await c.ok('POST','/api/murid',{nama:'Citra',wali:{nama:'Bu Citra',msisdn:nomor}});
  const prog=await c.ok('POST','/api/program',{tipe:'paket',nama:'IPA 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  const lama=await c.ok('POST','/api/paket',{muridId:m.id,programId:prog.id});
  await c.ok('POST',`/api/paket/${lama.id}/koreksi`,{delta:2,alasan:'bonus pendaftaran'});
  await c.ok('POST',`/api/paket/${lama.id}/beku`);
  await c.ok('POST',`/api/paket/${lama.id}/lanjut`);
  const baru=await c.ok('POST',`/api/paket/${lama.id}/perpanjang`,{});
  await c.ok('POST',`/api/paket/${lama.id}/batal`);
  const s=await sesi(c,[m.id],'2026-12-08','Latihan soal');await hadir(c,s,m.id,'hadir');
  const tagPaket=(await c.ok('GET',`/api/tagihan?muridId=${m.id}`))[0];
  const bp=await bayar(c,tagPaket.id,100000);
  await c.ok('POST',`/api/pembayaran/${bp.id}/batal`,{alasan:'salah nominal'});
  const lain=await tagihan(c,m.id,50000,'2026-12-20',{deskripsi:'Buku'});
  await c.ok('POST',`/api/tagihan/${lain.id}/batal`);
  const kir=await db.query<{id:string}>(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,objek_id,wali_id,tujuan,teks,status,kirim_setelah,batas_kirim,dibuat_pada,dikirim_pada)
    SELECT m.lembaga_id,'uji-aktivitas:'||$2,'tagihan_terbit',$2::uuid,m.wali_id,$3,'isi pesan rahasia','terkirim',$4,$4,$4,$4 FROM murid m WHERE m.id=$1 RETURNING id`,[m.id,tagPaket.id,nomor.replace(/^0/,'62'),new Date('2026-12-09T03:05:00Z')]);

  const akt=await c.ok('GET',`/api/murid/${m.id}/aktivitas`);
  const jenis=new Set(akt.map((x:any)=>x.jenis));
  for(const j of ['paket_dibeli','paket_diperpanjang','paket_dibekukan','paket_dilanjutkan','paket_dibatalkan','koreksi_kuota','kehadiran','tagihan_terbit','tagihan_batal','pembayaran','pembayaran_batal','pesan_wa'])
    assert.ok(jenis.has(j),`kind ${j} missing: ${[...jenis]}`);
  assert.equal(new Set(akt.map((x:any)=>x.id)).size,akt.length,'ids must be unique and stable');
  assert.deepEqual(akt.map((x:any)=>x.waktu),[...akt.map((x:any)=>x.waktu)].sort().reverse(),'newest first');
  for(const x of akt){
    assert.deepEqual(Object.keys(x).sort(),['detail','id','jenis','judul','ref','waktu']);
    assert.match(x.waktu,/^\d{4}-\d{2}-\d{2}T.*Z$/);
    assert.ok(['paket','sesi','tagihan','pembayaran','kiriman'].includes(x.ref.tipe));
  }
  assert.equal(akt.find((x:any)=>x.jenis==='paket_diperpanjang').ref.id,baru.id);
  assert.equal(akt.find((x:any)=>x.jenis==='pesan_wa').ref.id,kir.rows[0]!.id);
  assert.equal(akt.find((x:any)=>x.jenis==='koreksi_kuota').detail,'bonus pendaftaran');
  const teks=JSON.stringify(akt);
  assert.ok(!teks.includes(nomor)&&!teks.includes(nomor.replace(/^0/,'62'))&&!teks.includes('rahasia'),'no phone number or message body');
});

test('student activity: 404 for another institute\'s student or a bogus id', async()=>{
  assert.equal((await Z.c.req('GET',`/api/murid/${A.a.id}/aktivitas`)).status,404);
  assert.equal((await A.c.req('GET',`/api/murid/${Z.m.id}/aktivitas`)).status,404);
  assert.equal((await A.c.req('GET','/api/murid/bukan-uuid/aktivitas')).status,404);
  assert.equal((await A.c.ok('GET',`/api/murid/${A.a.id}/aktivitas`)).length>0,true);
});

// ---------- Remind ----------

async function lembagaWa() {
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'privat');
  const m=await murid(c,'Dewi');
  const buka1=await tagihan(c,m.id,100000,'2026-12-05',{deskripsi:'Modul 1'});
  const buka2=await tagihan(c,m.id,60000,'2026-12-12',{deskripsi:'Modul 2'});
  const lunas=await tagihan(c,m.id,30000,'2026-12-12');await bayar(c,lunas.id,30000);
  const batal=await tagihan(c,m.id,30000,'2026-12-12');await c.ok('POST',`/api/tagihan/${batal.id}/batal`);
  return {c,m,buka1,buka2,lunas,batal};
}
const ingat=(c:Client,ids:string[])=>c.ok('POST','/api/tagihan/ingatkan',{ids});

test('remind: WhatsApp not connected -> WA_TIDAK_AKTIF, nothing is queued', async()=>{
  const L=await lembagaWa();
  const r=await ingat(L.c,[L.buka1.id,L.buka2.id]);
  assert.equal(r.diantrekan,0);
  assert.deepEqual(r.dilewati.map((x:any)=>x.alasan),['WA_TIDAK_AKTIF','WA_TIDAK_AKTIF']);
  assert.equal((await L.c.ok('GET','/api/wa-kiriman')).length,0);
});

test('remind: skip reasons, idempotent, sent using the jatuh_tempo template, allowed again the next day', async()=>{
  const L=await lembagaWa();
  const Lain=await (async()=>{const c=await daftarLembaga(app,'privat');const m=await murid(c,'Eko');return {c,t:await tagihan(c,m.id,10000,'2026-12-01')};})();
  await L.c.ok('POST','/api/wa-sambung');await L.c.ok('GET','/api/wa');
  const acak='3f2b8c1e-5d4a-4b7e-9c0d-1a2b3c4d5e6f';
  const r=await ingat(L.c,[L.buka1.id,L.buka2.id,L.lunas.id,L.batal.id,Lain.t.id,acak,L.buka1.id]);
  assert.equal(r.diantrekan,2);
  const alasan=Object.fromEntries(r.dilewati.map((x:any)=>[x.id,x.alasan]));
  assert.deepEqual(alasan,{[L.lunas.id]:'SUDAH_LUNAS',[L.batal.id]:'BATAL',[Lain.t.id]:'TIDAK_DITEMUKAN',[acak]:'TIDAK_DITEMUKAN'});
  assert.equal(r.dilewati.length,4,'a duplicate id is counted once');
  // Other institutes get no message from this request.
  assert.equal((await Lain.c.ok('GET','/api/wa-kiriman')).length,0);

  const antre=await L.c.ok('GET','/api/wa-kiriman?status=antre');
  assert.equal(antre.length,2);assert.ok(antre.every((k:any)=>k.pemicu==='jatuh_tempo'));
  const rows=(await db.query<{kunci:string;batas_kirim:Date;teks:string}>(`SELECT kunci,batas_kirim,teks FROM kiriman_wa WHERE kunci LIKE 'ingat:%' AND objek_id=ANY($1::uuid[]) ORDER BY kunci`,[[L.buka1.id,L.buka2.id]])).rows;
  assert.deepEqual(rows.map(x=>x.kunci).sort(),[`ingat:${L.buka1.id}:2026-12-09`,`ingat:${L.buka2.id}:2026-12-09`].sort());
  assert.ok(rows.every(x=>x.batas_kirim.toISOString()==='2026-12-09T13:00:00.000Z'),'send deadline 20:00 WIB');
  assert.ok(rows.some(x=>x.teks.includes(L.buka1.nomor)&&x.teks.includes('Modul 1')&&x.teks.includes('Rp100.000')&&x.teks.includes('https://les.test/w/')));

  // Double click: does not duplicate.
  const lagi=await ingat(L.c,[L.buka1.id,L.buka2.id]);
  assert.equal(lagi.diantrekan,0);
  assert.deepEqual(lagi.dilewati.map((x:any)=>x.alasan),['SUDAH_DIINGATKAN_HARI_INI','SUDAH_DIINGATKAN_HARI_INI']);
  assert.equal((await L.c.ok('GET','/api/wa-kiriman?status=antre')).length,2);

  // The sender does not cancel the manual reminder as "not relevant"; its text comes from the jatuh_tempo template.
  const sebelum=wa.terkirim.length;
  for(let i=0;i<10;i++){
    const h=await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');
    if(h.terkirim+h.batal+h.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
  clock.set(HARI_INI);
  const kirim=wa.terkirim.slice(sebelum).filter(x=>x.teks.includes('mengingatkan tagihan'));
  assert.equal(kirim.length,2);
  assert.equal((await L.c.ok('GET','/api/wa-kiriman?status=terkirim')).length,2);
  assert.equal((await L.c.ok('GET','/api/wa-kiriman?status=batal')).length,0);

  // Already sent today: still skipped. Tomorrow: allowed again.
  assert.equal((await ingat(L.c,[L.buka1.id])).dilewati[0].alasan,'SUDAH_DIINGATKAN_HARI_INI');
  clock.set('2026-12-10T03:00:00Z');
  try {assert.equal((await ingat(L.c,[L.buka1.id])).diantrekan,1);} finally {clock.set(HARI_INI);}
});

test('remind: after 20:00 the deadline is tomorrow; payment before sending cancels; template off = WA_TIDAK_AKTIF', async()=>{
  const L=await lembagaWa();
  await L.c.ok('POST','/api/wa-sambung');await L.c.ok('GET','/api/wa');
  clock.set('2026-12-09T14:00:00Z'); // 21:00 WIB
  try {
    assert.equal((await ingat(L.c,[L.buka1.id])).diantrekan,1);
    const b=(await db.query<{batas_kirim:Date}>(`SELECT batas_kirim FROM kiriman_wa WHERE kunci=$1`,[`ingat:${L.buka1.id}:2026-12-09`])).rows[0]!;
    assert.equal(b.batas_kirim.toISOString(),'2026-12-10T13:00:00.000Z');
  } finally {clock.set(HARI_INI);}
  await bayar(L.c,L.buka1.id,100000);
  // Next morning (07:30 WIB, quiet hours over): the invoice is paid, so the message is cancelled, not sent.
  const sebelum=wa.terkirim.length;
  clock.set('2026-12-10T00:30:00Z');
  try {await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');} finally {clock.set(HARI_INI);}
  assert.equal(wa.terkirim.length,sebelum);
  const k=(await L.c.ok('GET','/api/wa-kiriman')).filter((x:any)=>x.pemicu==='jatuh_tempo');
  assert.deepEqual(k.map((x:any)=>[x.status,x.alasan]),[['batal','TIDAK_RELEVAN_LAGI']]);
  await L.c.ok('PUT','/api/wa-templat',{pemicu:'jatuh_tempo',aktif:false});
  const r=await ingat(L.c,[L.buka2.id]);
  assert.deepEqual(r,{diantrekan:0,dilewati:[{id:L.buka2.id,alasan:'WA_TIDAK_AKTIF'}]});
});

test('remind: a click at 21:00 then 00:30 (after midnight) does not duplicate', async()=>{
  const L=await lembagaWa();
  await L.c.ok('POST','/api/wa-sambung');await L.c.ok('GET','/api/wa');
  try {
    clock.set('2026-12-09T14:00:00Z'); // 21:00 WIB, queued until 07:00
    assert.equal((await ingat(L.c,[L.buka1.id])).diantrekan,1);
    clock.set('2026-12-09T17:30:00Z'); // 00:30 WIB on the 10th
    const r=await ingat(L.c,[L.buka1.id]);
    assert.equal(r.diantrekan,0);assert.equal(r.dilewati[0].alasan,'SUDAH_DIINGATKAN_HARI_INI');
  } finally {clock.set(HARI_INI);}
  assert.equal((await db.query(`SELECT 1 FROM kiriman_wa WHERE objek_id=$1 AND pemicu='jatuh_tempo'`,[L.buka1.id])).rowCount,1);
});

test('the scheduler does not create an automatic due-date reminder if a manual reminder is queued or sent today', async()=>{
  const L=await lembagaWa();
  const a=await tagihan(L.c,L.m.id,40000,'2026-12-12',{waktu:'2026-12-01T03:00:00Z',deskripsi:'A'});
  const b=await tagihan(L.c,L.m.id,40000,'2026-12-12',{waktu:'2026-12-01T03:00:00Z',deskripsi:'B'});
  await L.c.ok('POST','/api/wa-sambung');await L.c.ok('GET','/api/wa');
  assert.equal((await ingat(L.c,[a.id])).diantrekan,1);
  await jadwalkanSemua(db,clock.now(),'https://les.test');
  const auto=async(id:string)=>(await db.query(`SELECT 1 FROM kiriman_wa WHERE objek_id=$1 AND kunci LIKE 'jatuh\\_tempo:%'`,[id])).rowCount;
  assert.equal(await auto(a.id),0,'manual queued: automatic held back');
  assert.equal(await auto(b.id),1,'no manual: automatic still created (control)');
  // After the manual reminder is sent today, the automatic one is still not created.
  for(let i=0;i<10;i++){
    const h=await kirimAntrean(db,()=>wa,clock.now(),()=>0,'https://les.test');
    if(h.terkirim+h.batal+h.gagal===0)break;
    clock.set(new Date(clock.now().getTime()+21_000).toISOString());
  }
  try {
    assert.equal((await db.query(`SELECT 1 FROM kiriman_wa WHERE kunci=$1 AND status='terkirim'`,[`ingat:${a.id}:2026-12-09`])).rowCount,1);
    await jadwalkanSemua(db,clock.now(),'https://les.test');
    assert.equal(await auto(a.id),0);
  } finally {clock.set(HARI_INI);}
});

test('remind: ids validation and permissions', async()=>{
  const L=await lembagaWa();
  for(const body of [{},{ids:[]},{ids:['bukan-uuid']},{ids:Array.from({length:101},(_,i)=>`3f2b8c1e-5d4a-4b7e-9c0d-${String(i).padStart(12,'0')}`)},{ids:[L.buka1.id],x:1}])
    assert.equal((await L.c.req('POST','/api/tagihan/ingatkan',body)).status,400,JSON.stringify(body).slice(0,40));
  const seratus=Array.from({length:100},(_,i)=>`3f2b8c1e-5d4a-4b7e-9c0d-${String(i).padStart(12,'0')}`);
  const r=await ingat(L.c,seratus);
  assert.equal(r.dilewati.length,100);assert.ok(r.dilewati.every((x:any)=>x.alasan==='TIDAK_DITEMUKAN'));
});

// ---------- Notifications ----------

test('notifications: content, tone, link, order, and time limit', async()=>{
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'bimbel');
  const x=await murid(c,'Xena'),y=await murid(c,'Yudi'),z=await murid(c,'Zulaikha');
  const kecil=await c.ok('POST','/api/program',{tipe:'paket',nama:'Satu Kali',jumlahPertemuan:1,masaBerlakuHari:30,harga:0});
  const besar=await c.ok('POST','/api/program',{tipe:'paket',nama:'Delapan Kali',jumlahPertemuan:8,masaBerlakuHari:60,harga:0});
  const px=await c.ok('POST','/api/paket',{muridId:x.id,programId:kecil.id});
  const py=await c.ok('POST','/api/paket',{muridId:y.id,programId:besar.id});
  const pz=await c.ok('POST','/api/paket',{muridId:z.id,programId:besar.id});
  // Xena's package runs out today.
  const s=await sesi(c,[x.id],'2026-12-09');await hadir(c,s,x.id,'hadir');
  // Renewal requests: 2 days ago (included), 40 days ago (too old).
  await db.query('UPDATE paket_murid SET perpanjang_diminta_pada=$2 WHERE id=$1',[py.id,'2026-12-07T05:00:00Z']);
  await db.query('UPDATE paket_murid SET perpanjang_diminta_pada=$2 WHERE id=$1',[pz.id,'2026-10-25T05:00:00Z']);
  // Invoices: overdue since 6 Dec (included), due 20 Nov (more than 7 days), paid (no), not yet due (no).
  const telat=await tagihan(c,y.id,75000,'2026-12-05',{deskripsi:'Buku'});
  await tagihan(c,y.id,10000,'2026-11-20');
  const lunas=await tagihan(c,y.id,10000,'2026-12-06');await bayar(c,lunas.id,10000);
  await tagihan(c,y.id,10000,'2026-12-09');
  // WhatsApp disconnected.
  await c.ok('POST','/api/wa-sambung');
  await db.query(`UPDATE perangkat_wa SET status='terputus',terputus_sejak=$2 WHERE lembaga_id=(SELECT lembaga_id FROM murid WHERE id=$1)`,[x.id,'2026-12-08T10:00:00Z']);
  // Messages: 2 failed/uncertain within 7 days, 1 too old, 1 sent.
  const lid=(await db.query<{lembaga_id:string}>('SELECT lembaga_id FROM murid WHERE id=$1',[x.id])).rows[0]!.lembaga_id;
  const sisip=async(kunci:string,status:string,waktu:string)=>db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,tujuan,teks,status,kirim_setelah,batas_kirim,dibuat_pada) VALUES ($1,$2,'uji','628123456789','t',$3,$4,$4,$4)`,[lid,kunci,status,waktu]);
  await sisip('n1','gagal','2026-12-08T04:00:00Z');await sisip('n2','tidak_pasti','2026-12-07T04:00:00Z');
  await sisip('n3','gagal','2026-12-01T04:00:00Z');await sisip('n4','terkirim','2026-12-08T05:00:00Z');
  // Reports: two November drafts (included), one October and one approved (no).
  const lap=(m:string,per:string,st:string)=>db.query(`INSERT INTO laporan_bulanan(lembaga_id,murid_id,periode,status,data,evaluasi,sumber_evaluasi,disetujui_pada,diubah_pada) VALUES ($1,$2,$3,$4,'{}','x','templat',$5,'2026-12-02T01:00:00Z')`,
    [lid,m,per,st,st==='disetujui'?'2026-12-02T01:00:00Z':null]);
  await lap(x.id,'2026-11','draf');await lap(y.id,'2026-11','draf');await lap(z.id,'2026-11','disetujui');await lap(x.id,'2026-10','draf');

  const n=await c.ok('GET','/api/notifikasi');
  const per=(j:string)=>n.filter((i:any)=>i.jenis===j);
  assert.deepEqual(n.map((i:any)=>i.jenis).sort(),['kiriman_gagal','laporan_siap','minta_perpanjang','paket_habis','tagihan_terlambat','wa_terputus']);
  for(const i of n){
    assert.deepEqual(Object.keys(i).sort(),['detail','id','jenis','judul','ke','nada','waktu']);
    assert.ok(['info','warn','bad'].includes(i.nada));assert.match(i.waktu,/Z$/);
  }
  assert.equal(new Set(n.map((i:any)=>i.id)).size,n.length);
  assert.deepEqual(n.map((i:any)=>i.waktu),[...n.map((i:any)=>i.waktu)].sort().reverse(),'newest first');
  assert.equal(n[0].jenis,'paket_habis');assert.equal(n[0].ke,`/murid/${x.id}`);assert.equal(n[0].waktu,'2026-12-09T03:00:00.000Z');
  assert.equal(per('minta_perpanjang').length,1);assert.equal(per('minta_perpanjang')[0].ke,`/murid/${y.id}`);assert.match(per('minta_perpanjang')[0].judul,/Yudi/);
  assert.equal(per('wa_terputus')[0].ke,'/whatsapp');assert.equal(per('wa_terputus')[0].nada,'bad');assert.equal(per('wa_terputus')[0].waktu,'2026-12-08T10:00:00.000Z');
  assert.equal(per('kiriman_gagal').length,1);assert.match(per('kiriman_gagal')[0].judul,/^2 pesan/);assert.equal(per('kiriman_gagal')[0].nada,'warn');
  assert.equal(per('tagihan_terlambat').length,1);assert.equal(per('tagihan_terlambat')[0].ke,`/uang/tagihan/${telat.id}`);assert.match(per('tagihan_terlambat')[0].detail,/Rp75\.000/);
  assert.equal(per('laporan_siap').length,1);assert.match(per('laporan_siap')[0].judul,/^2 draf/);assert.equal(per('laporan_siap')[0].ke,'/laporan?periode=2026-11');
  assert.equal(per('paket_habis').length,1,'Yudi/Zulaikha packages still have sessions left');
  void px;

  // A renewal request that has been renewed disappears; after 8 days an exhausted package no longer shows.
  await c.ok('POST',`/api/paket/${py.id}/perpanjang`,{buatTagihan:false});
  assert.equal((await c.ok('GET','/api/notifikasi')).filter((i:any)=>i.jenis==='minta_perpanjang').length,0);
  clock.set('2026-12-17T03:00:00Z');
  try {
    const nanti=(await c.ok('GET','/api/notifikasi')).map((i:any)=>i.jenis);
    assert.ok(!nanti.includes('paket_habis')&&!nanti.includes('tagihan_terlambat')&&!nanti.includes('kiriman_gagal'));
  } finally {clock.set(HARI_INI);}
});

test('notifications: no leak from other institutes, an empty institute has none', async()=>{
  const kosong=await daftarLembaga(app,'privat');
  assert.deepEqual(await kosong.ok('GET','/api/notifikasi'),[]);
  const teks=JSON.stringify(await A.c.ok('GET','/api/notifikasi'));
  assert.ok(!teks.includes(Z.t.id)&&!teks.includes(Z.m.id));
});

// ---------- WhatsApp statistics ----------

test('wa-statistik: one row per day including zero, statuses mapped, other institutes excluded', async()=>{
  clock.set(HARI_INI);
  const c=await daftarLembaga(app,'privat');
  const lid=(await db.query<{lembaga_id:string}>(`SELECT k.lembaga_id FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id WHERE p.email=(SELECT email FROM pengguna ORDER BY dibuat_pada DESC LIMIT 1)`)).rows[0]!.lembaga_id;
  const sisip=(kunci:string,status:string,waktu:string)=>db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,tujuan,teks,status,kirim_setelah,batas_kirim,dibuat_pada) VALUES ($1,$2,'uji','628123456789','t',$3,$4,$4,$4)`,[lid,kunci,status,waktu]);
  await sisip('s1','terkirim','2026-12-09T01:00:00Z');await sisip('s2','terkirim','2026-12-09T02:00:00Z');await sisip('s3','gagal','2026-12-09T02:30:00Z');
  await sisip('s4','antre','2026-12-09T03:00:00Z');await sisip('s5','mengirim','2026-12-09T03:00:00Z');
  await sisip('s6','tidak_pasti','2026-12-07T05:00:00Z');await sisip('s7','batal','2026-12-07T06:00:00Z');
  // 23:30 WIB 4 Dec = 16:30 UTC 4 Dec; 00:10 WIB 5 Dec = 17:10 UTC 4 Dec (different local dates).
  await sisip('s8','terkirim','2026-12-04T16:30:00Z');await sisip('s9','terkirim','2026-12-04T17:10:00Z');
  await sisip('s10','terkirim','2026-11-01T01:00:00Z'); // outside the window
  const r=await c.ok('GET','/api/wa-statistik');
  assert.equal(r.length,14);
  assert.equal(r[0].tanggal,'2026-11-26');assert.equal(r[13].tanggal,'2026-12-09');
  assert.deepEqual(r[13],{tanggal:'2026-12-09',terkirim:2,gagal:1,antre:2,tidakPasti:0,batal:0});
  assert.deepEqual(r.find((x:any)=>x.tanggal==='2026-12-07'),{tanggal:'2026-12-07',terkirim:0,gagal:0,antre:0,tidakPasti:1,batal:1});
  assert.equal(r.find((x:any)=>x.tanggal==='2026-12-04').terkirim,1);
  assert.equal(r.find((x:any)=>x.tanggal==='2026-12-05').terkirim,1);
  assert.equal(r.find((x:any)=>x.tanggal==='2026-12-08').terkirim,0);
  assert.equal(r.reduce((a:number,x:any)=>a+x.terkirim+x.gagal+x.antre+x.tidakPasti+x.batal,0),9);
  assert.equal((await c.ok('GET','/api/wa-statistik?hari=1')).length,1);
  assert.equal((await c.ok('GET','/api/wa-statistik?hari=60')).length,60);
  for(const q of ['hari=0','hari=61','hari=x','y=1'])assert.equal((await c.req('GET',`/api/wa-statistik?${q}`)).status,400,q);
  assert.equal((await A.c.ok('GET','/api/wa-statistik')).reduce((a:number,x:any)=>a+x.terkirim+x.gagal+x.antre,0),0,'other institutes do not see this message');
});

// ---------- Permissions ----------

test('tutors are rejected (403) on all summary endpoints; no session 401', async()=>{
  const c=await daftarLembaga(app,'bimbel');
  const m=await murid(c,'Fina');
  const t=await tutorDari(c);
  const kasus:Array<[string,string,unknown?]>=[
    ['GET','/api/ringkasan'],['GET','/api/pembayaran'],['GET',`/api/murid/${m.id}/aktivitas`],
    ['POST','/api/tagihan/ingatkan',{ids:[m.id]}],['GET','/api/notifikasi'],['GET','/api/wa-statistik'],
  ];
  const anon=new Client(app);
  for(const [met,url,body] of kasus){
    assert.equal((await t.req(met,url,body)).status,403,`tutor ${met} ${url}`);
    assert.equal((await anon.req(met,url,body)).status,401,`anon ${met} ${url}`);
  }
});

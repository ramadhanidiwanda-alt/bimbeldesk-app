import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,ctxOf } from './helpers.js';
import { AppError } from '../packages/modules/src/errors.js';
import { withTransaction } from '../packages/database/src/client.js';
import * as kredit from '../packages/modules/src/kredit.js';
import { BATAS_PAKET } from '../packages/modules/src/hak.js';
import type { Ctx } from '../packages/modules/src/context.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

async function ctxBaru(extra:Partial<Ctx>={}):Promise<Ctx> {
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  return {...await ctxOf(db,c,clock.now),...extra};
}
const kode=async(p:Promise<unknown>)=>{try {await p;return 'OK';} catch(e){return e instanceof AppError?`${e.status} ${e.code}`:String(e);}};
const now=new Date('2026-12-09T03:00:00Z');

test('the balance is the sum of the ledger; top-ups and corrections add up', async()=>{
  const ctx=await ctxBaru();
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),0);
  const r=await kredit.catatOperator(db,'tambah_manual',{lembagaId:ctx.lembagaId,jumlah:100,catatan:'BCA transfer 9 Dec',oleh:'Ops'},now);
  assert.deepEqual({dicatat:r.dicatat,saldo:r.saldo},{dicatat:true,saldo:100});
  await kredit.catatOperator(db,'koreksi',{lembagaId:ctx.lembagaId,jumlah:-30,catatan:'double entry',oleh:'Ops'},now);
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),70);
  assert.equal(await kode(kredit.catatOperator(db,'koreksi',{lembagaId:ctx.lembagaId,jumlah:-71,catatan:'too much',oleh:'Ops'},now)),'409 SALDO_KURANG');
  assert.equal(await kode(kredit.catatOperator(db,'tambah_manual',{lembagaId:ctx.lembagaId,jumlah:-5,catatan:'negative top-up',oleh:'Ops'},now)),'400 INPUT_TIDAK_VALID');
  assert.throws(()=>kredit.operatorInput.parse({lembagaId:ctx.lembagaId,jumlah:5,catatan:'',oleh:'Ops'}));
  assert.throws(()=>kredit.operatorInput.parse({lembagaId:'bukan-uuid',jumlah:5,catatan:'abc',oleh:'Ops'}));
  assert.equal(await kode(kredit.catatOperator(db,'tambah_manual',{lembagaId:'00000000-0000-4000-8000-000000000000',jumlah:5,catatan:'nobody',oleh:'Ops'},now)),'404 TIDAK_DITEMUKAN');
  const riwayat=await kredit.riwayatUntukOperator(db,ctx.lembagaId);
  assert.deepEqual(riwayat.riwayat.map(b=>[b.jenis,b.jumlah]).sort(),[['koreksi',-30],['tambah_manual',100]]);
});

test('the ledger is append-only', async()=>{
  const ctx=await ctxBaru();
  await kredit.catatOperator(db,'tambah_manual',{lembagaId:ctx.lembagaId,jumlah:10,catatan:'transfer',oleh:'Ops'},now);
  await assert.rejects(db.query('UPDATE mutasi_kredit SET jumlah=1000 WHERE lembaga_id=$1',[ctx.lembagaId]),/FAKTA_APPEND_ONLY/);
  await assert.rejects(db.query('DELETE FROM mutasi_kredit WHERE lembaga_id=$1',[ctx.lembagaId]),/FAKTA_APPEND_ONLY/);
});

test('tambahKredit is idempotent on the reference and runs in the caller\'s transaction', async()=>{
  const ctx=await ctxBaru();
  const o={lembagaId:ctx.lembagaId,jumlah:50,jenis:'beli' as const,referensi:`order-${ctx.lembagaId}`,dicatatOleh:'midtrans',now};
  assert.equal(await withTransaction(db,tx=>kredit.tambahKredit(tx,o)),true);
  assert.equal(await withTransaction(db,tx=>kredit.tambahKredit(tx,o)),false);
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),50);
  // A rolled-back caller transaction leaves nothing behind.
  await assert.rejects(withTransaction(db,async tx=>{await kredit.tambahKredit(tx,{...o,referensi:'rollback-1'});throw new Error('stop');}));
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),50);
  assert.equal(await kode(withTransaction(db,tx=>kredit.tambahKredit(tx,{...o,referensi:null}))),'400 INPUT_TIDAK_VALID');
});

test('demo institutions can never receive credit', async()=>{
  const ctx=await ctxBaru();
  await db.query('UPDATE lembaga SET demo=true WHERE id=$1',[ctx.lembagaId]);
  assert.equal(await kode(kredit.catatOperator(db,'tambah_manual',{lembagaId:ctx.lembagaId,jumlah:10,catatan:'transfer',oleh:'Ops'},now)),'409 DEMO_TANPA_KREDIT');
  assert.equal(await kode(withTransaction(db,tx=>kredit.tambahKredit(tx,{lembagaId:ctx.lembagaId,jumlah:10,jenis:'beli',referensi:'demo-1',now}))),'409 DEMO_TANPA_KREDIT');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),0);
});

test('lookup by owner email finds the institution id', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const email=`cari-${Date.now()}@contoh.id`;
  const c=await daftarLembaga(app,'bimbel',email);
  const ctx=await ctxOf(db,c,clock.now);
  const r=await kredit.cariLembagaDariEmail(db,email.toUpperCase());
  assert.equal(r.length,1);
  assert.equal(r[0]!.lembagaId,ctx.lembagaId);
  assert.equal(r[0]!.peran,'owner');
  assert.deepEqual(await kredit.cariLembagaDariEmail(db,'tidak-ada@contoh.id'),[]);
});

// ---------- Billing on: tryout AI ----------
import * as ai from '../packages/modules/src/tryout-ai.js';
import { buatDrafLembaga,jalankanLaporan,naratorTemplat,type Narator } from '../packages/modules/src/laporan.js';

const ok:ai.PenulisSoal=async()=>'{"pembahasan":"ok"}';
const gagal:ai.PenulisSoal=async()=>null;
const soal=ai.pembahasanInput.parse({teks:'2+2?',opsi:['3','4'],kunci:1});
/** Free tryout uses on the free plan (the test institutions' plan). */
const GRATIS=BATAS_PAKET.gratis.aiGratisBulanan,HARIAN=BATAS_PAKET.gratis.aiHarian;
/**
 * Uses up this month's free allowance, recorded a day earlier: the free plan's daily cap is
 * smaller than its monthly allowance, so it can't be used up in one day.
 */
const pakaiGratis=async(ctx:Ctx)=>{
  const kemarin=new Date(ctx.now().getTime()-86_400_000);
  await db.query(`INSERT INTO pemakaian_ai(lembaga_id,jenis,berhasil,gratis,pada) SELECT $1,'pembahasan',true,true,$2 FROM generate_series(1,$3)`,
    [ctx.lembagaId,kemarin,ctx.demo?kredit.GRATIS_DEMO:GRATIS]);
};
const isi=(ctx:Ctx,jumlah:number)=>kredit.catatOperator(db,'tambah_manual',{lembagaId:ctx.lembagaId,jumlah,catatan:'transfer test',oleh:'Ops'},now);
const baris=async(ctx:Ctx)=>(await db.query('SELECT jenis,jumlah FROM mutasi_kredit WHERE lembaga_id=$1 ORDER BY id',[ctx.lembagaId])).rows.map(r=>`${r.jenis} ${r.jumlah}`);

test('billing on: the free allowance comes first, then credit, then 402 KREDIT_HABIS', async()=>{
  const ctx=await ctxBaru();
  await pakaiGratis(ctx);
  assert.deepEqual(await baris(ctx),[],'free uses write no ledger rows');
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'402 KREDIT_HABIS');
  const s=await ai.statusAi(ctx,ok,true);
  assert.deepEqual({bisa:s.bisa,gratis:s.gratis,saldo:s.saldo},{bisa:{buat:false,rapikan:false,pembahasan:false},gratis:{batas:GRATIS,terpakai:GRATIS,sisa:0},saldo:0});
  await isi(ctx,kredit.BIAYA.buat+kredit.BIAYA.pembahasan);
  assert.deepEqual((await ai.statusAi(ctx,ok,true)).bisa,{buat:true,rapikan:true,pembahasan:true});
  await ai.buatSoal(ctx,async()=>JSON.stringify({soal:[{teks:'x?',opsi:['a','b'],kunci:'A'}]}),ai.buatInput.parse({mapel:'M',topik:'t',jumlah:1,kesulitan:'mudah'}),true);
  await ai.buatPembahasan(ctx,ok,soal,true);
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),0);
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'402 KREDIT_HABIS');
  assert.deepEqual(await baris(ctx),['tambah_manual 6',`pemakaian -${kredit.BIAYA.buat}`,`pemakaian -${kredit.BIAYA.pembahasan}`]);
  // Tutors see whether they can go ahead, not the balance.
  assert.equal((await ai.statusAi({...ctx,peran:'tutor'},ok,true)).saldo,null);
});

test('billing on: the free allowance is per calendar month in the institution\'s time zone', async()=>{
  const ctx=await ctxBaru();
  clock.set('2026-12-31T16:00:00Z'); // 23:00 WIB, still December
  await pakaiGratis(ctx);
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'402 KREDIT_HABIS');
  clock.set('2026-12-31T17:00:00Z'); // 00:00 WIB, 1 January
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'OK');
  assert.equal((await kredit.keadaanKredit(db,ctx.lembagaId,ctx.zona,false,clock.now())).gratis.sisa,GRATIS-1);
});

test('billing on: a failed AI call costs neither credit nor a free use', async()=>{
  const ctx=await ctxBaru();
  assert.equal(await kode(ai.buatPembahasan(ctx,gagal,soal,true)),'502 AI_GAGAL');
  assert.equal((await kredit.keadaanKredit(db,ctx.lembagaId,ctx.zona,false,clock.now())).gratis.terpakai,0);
  await pakaiGratis(ctx);
  await isi(ctx,3);
  assert.equal(await kode(ai.buatPembahasan(ctx,async()=>{throw new Error('jaringan');},soal,true)),'502 AI_GAGAL');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),3);
  assert.deepEqual(await baris(ctx),['tambah_manual 3','pemakaian -1','pengembalian 1']);
});

test('billing on: parallel requests cannot overspend', async()=>{
  const ctx=await ctxBaru();
  await pakaiGratis(ctx);
  await isi(ctx,3*kredit.BIAYA.pembahasan);
  let dipanggil=0;
  const lambat:ai.PenulisSoal=async()=>{dipanggil++;await new Promise(r=>setTimeout(r,30));return '{"pembahasan":"ok"}';};
  const hasil=await Promise.allSettled(Array.from({length:8},()=>ai.buatPembahasan(ctx,lambat,soal,true)));
  assert.equal(hasil.filter(h=>h.status==='fulfilled').length,3);
  assert.equal(dipanggil,3);
  assert.ok(hasil.filter(h=>h.status==='rejected').every(h=>(h as PromiseRejectedResult).reason.code==='KREDIT_HABIS'));
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),0);
});

test('billing on: demo institutions get the small allowance only', async()=>{
  const ctx=await ctxBaru({demo:true});
  for(let i=0;i<kredit.GRATIS_DEMO;i++)await ai.buatPembahasan(ctx,ok,soal,true);
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'429 KUOTA_AI_HABIS');
  clock.set('2026-12-10T03:00:00Z'); // next day: the daily ceiling resets, the monthly allowance does not
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'402 KREDIT_HABIS');
  assert.equal((await kredit.infoKredit(ctx,true)).bisaIsiUlang,false);
});

test('billing on: the daily ceiling still applies to paid uses', async()=>{
  const ctx=await ctxBaru();
  await pakaiGratis(ctx);
  await isi(ctx,1000);
  for(let i=0;i<HARIAN;i++)await ai.buatPembahasan(ctx,ok,soal,true);
  assert.equal(await kode(ai.buatPembahasan(ctx,ok,soal,true)),'429 KUOTA_AI_HABIS');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),1000-HARIAN*kredit.BIAYA.pembahasan);
});

test('billing off: no credit rules; uses beyond the free allowance still work', async()=>{
  const ctx=await ctxBaru();
  for(let i=0;i<GRATIS+3;i++)await ai.buatPembahasan(ctx,ok,soal,false);
  assert.deepEqual(await baris(ctx),[]);
  const s=await ai.statusAi(ctx,ok,false);
  assert.equal(s.berbayar,false);
  assert.equal('saldo' in s,false);
});

// ---------- HTTP ----------
test('GET /api/kredit: managers only; flag reported; KREDIT_HABIS over HTTP', async()=>{
  const {app:appOn,clock:jam}=testApi(db,{berbayar:true,penulisSoal:ok});
  jam.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(appOn,'bimbel');
  const ctx=await ctxOf(db,c,jam.now);
  const info=await c.ok('GET','/api/kredit');
  assert.equal(info.berbayar,true);
  assert.deepEqual(info.gratis,{batas:GRATIS,terpakai:0,sisa:GRATIS});
  assert.deepEqual(info.biaya,kredit.BIAYA);
  assert.equal((await c.ok('GET','/api/saya')).berbayar,true);
  assert.equal(await kode(kredit.infoKredit({...ctx,peran:'tutor'},true)),'403 TIDAK_BERWENANG');
  await c.ok('POST','/api/ai-soal/pembahasan',{teks:'2+2?',opsi:['3','4'],kunci:1});
  await pakaiGratis(ctx);
  const r=await c.req('POST','/api/ai-soal/pembahasan',{teks:'2+2?',opsi:['3','4'],kunci:1});
  assert.equal(r.status,402);
  assert.equal(r.body.error,'KREDIT_HABIS');
  await isi(ctx,2);
  const sesudah=await c.ok('GET','/api/kredit');
  assert.equal(sesudah.saldo,2);
  assert.equal(sesudah.riwayat[0].jenis,'tambah_manual');
  assert.equal('dicatatOleh' in sesudah.riwayat[0],false);
  await appOn.close();

  const off=await daftarLembaga(app,'bimbel');
  assert.equal((await off.ok('GET','/api/saya')).berbayar,false);
  assert.equal((await off.ok('GET','/api/kredit')).berbayar,false);
});

// ---------- Billing on: the report paragraph ----------
const dataUji={murid:{nama:'Uji',jenjang:null},periode:'2026-12',kehadiran:{hadir:1,izin:0,sakit:0,alpa:0,total:1},sesi:[],nilai:{rataRata:null,awal:null,akhir:null},
  capaian:{paham:0,perlu_latihan:0,belum:0},perluDilatih:[],paket:null};
const naratorAi=(hitung:{n:number}):Narator=>async()=>{hitung.n++;return {teks:'Paragraf AI.',sumber:'ai'};};

test('report narrator: charged only when AI wrote the text; without allowance or credit the template, nothing recorded', async()=>{
  const ctx=await ctxBaru();
  const l={lembagaId:ctx.lembagaId,zona:ctx.zona,demo:false};
  const h={n:0};
  const {naratorBerkredit}=await import('../packages/modules/src/laporan.js');
  // Report paragraphs have no free allowance on any plan: credit only.
  // No allowance, no credit: template, AI never called, nothing recorded.
  const sebelum=(await db.query('SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0].n;
  const r1=await naratorBerkredit(db,l,clock.now,naratorAi(h))(dataUji,'id');
  assert.equal(r1.sumber,'templat');assert.equal(h.n,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0].n,sebelum);
  // With credit: AI text, charged once.
  await isi(ctx,2);
  const r2=await naratorBerkredit(db,l,clock.now,naratorAi(h))(dataUji,'id');
  assert.equal(r2.sumber,'ai');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),2-kredit.BIAYA.laporan);
  // The AI falls back to the template (gateway down): the credit comes back.
  const r3=await naratorBerkredit(db,l,clock.now,naratorTemplatPalsu)(dataUji,'id');
  assert.equal(r3.sumber,'templat');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),2-kredit.BIAYA.laporan);
  // Without AI configured nothing is reserved.
  assert.equal(naratorBerkredit(db,l,clock.now,naratorTemplat),naratorTemplat);
});
const naratorTemplatPalsu:Narator=async(d,b)=>naratorTemplat(d,b);

async function lembagaDenganSesi() {
  clock.set('2026-12-20T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const ctx=await ctxOf(db,c,clock.now);
  for(const nama of ['Raka','Sinta']){
    const m=await c.ok('POST','/api/murid',{nama,jenjang:'SD 5',wali:{nama:`Wali ${nama}`,msisdn:`0816${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`}});
    const s=(await c.ok('POST','/api/sesi',{judul:'Matematika',tanggal:'2026-12-02',jamMulai:'15:00',muridIds:[m.id]})).id;
    await c.ok('POST',`/api/sesi/${s}/kehadiran`,{muridId:m.id,status:'hadir'});
  }
  return ctx;
}
const pemakaianLaporan=async(ctx:Ctx)=>(await db.query(`SELECT count(*) FILTER (WHERE berhasil)::int AS ok,count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1 AND jenis='laporan'`,[ctx.lembagaId])).rows[0];

test('worker reports: billing off records nothing; billing on writes AI paragraphs within allowance and credit', async()=>{
  const h={n:0};
  const off=await lembagaDenganSesi();
  await buatDrafLembaga(db,off.lembagaId,'2026-12','2026-12-20',naratorAi(h),clock.now,{berbayar:false});
  assert.equal(h.n,2);
  assert.deepEqual(await pemakaianLaporan(off),{ok:0,n:0});

  // Billing on, through the worker entry point on 1 January (drafts for December).
  const on=await lembagaDenganSesi();
  // No free report paragraphs: credit for one, so one AI paragraph and the other falls back to the template silently.
  await isi(on,kredit.BIAYA.laporan);
  h.n=0;
  await jalankanLaporan(db,()=>new Date('2027-01-01T02:00:00Z'),naratorAi(h),true);
  assert.equal(h.n,1);
  // The one AI paragraph; the template fallback records nothing.
  assert.deepEqual(await pemakaianLaporan(on),{ok:1,n:1});
  const sumber=(await db.query('SELECT sumber_evaluasi AS s FROM laporan_bulanan WHERE lembaga_id=$1 ORDER BY s',[on.lembagaId])).rows.map(r=>r.s);
  assert.deepEqual(sumber,['ai','templat']);
  assert.deepEqual(await baris(on),[`tambah_manual ${kredit.BIAYA.laporan}`,`pemakaian -${kredit.BIAYA.laporan}`]);
  assert.equal(await kredit.gratisTerpakai(db,on.lembagaId,on.zona,new Date('2027-01-01T03:00:00Z')),0,'reports leave the tryout allowance alone');
});

test('report drafts made again do not pay twice for the same paragraph, nor for a hand-written one', async()=>{
  const h={n:0};
  const l=await lembagaDenganSesi();
  await isi(l,10);
  await buatDrafLembaga(db,l.lembagaId,'2026-12','2026-12-20',naratorAi(h),clock.now,{berbayar:true});
  assert.equal(h.n,2);
  // Same data: the AI is not asked again.
  await buatDrafLembaga(db,l.lembagaId,'2026-12','2026-12-20',naratorAi(h),clock.now,{berbayar:true});
  assert.equal(h.n,2);
  // A manager rewrote one paragraph: even with new data it is left alone and not paid for.
  await db.query(`UPDATE laporan_bulanan SET sumber_evaluasi='manual',evaluasi='Tulisan sendiri',data='{}'::jsonb WHERE lembaga_id=$1 AND murid_id=(SELECT murid_id FROM laporan_bulanan WHERE lembaga_id=$1 ORDER BY murid_id LIMIT 1)`,[l.lembagaId]);
  await buatDrafLembaga(db,l.lembagaId,'2026-12','2026-12-20',naratorAi(h),clock.now,{berbayar:true});
  assert.equal(h.n,2);
  assert.ok((await db.query(`SELECT 1 FROM laporan_bulanan WHERE lembaga_id=$1 AND evaluasi='Tulisan sendiri'`,[l.lembagaId])).rowCount);
});

test('a use left open by a process that died is refunded by the worker sweep', async()=>{
  const ctx=await ctxBaru();
  await pakaiGratis(ctx);
  await isi(ctx,10);
  const awal=new Date('2026-12-09T03:00:00Z');
  const r=(await kredit.cadangkan(db,{...kredit.pemakaiDari(ctx),now:awal},'buat',true))!;
  assert.equal(r.gratis,false);
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),10-kredit.BIAYA.buat);
  assert.equal(await kredit.kembalikanMenggantung(db,new Date(awal.getTime()+5*60_000)),0,'too recent to touch');
  assert.ok(await kredit.kembalikanMenggantung(db,new Date(awal.getTime()+16*60_000))>=1);
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),10);
  assert.equal(await kredit.kembalikanMenggantung(db,new Date(awal.getTime()+17*60_000)),0,'once only');
  assert.equal(await kredit.saldoKredit(db,ctx.lembagaId),10);
});

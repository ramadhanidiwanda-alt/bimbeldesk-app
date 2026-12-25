import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac,randomBytes,timingSafeEqual } from 'node:crypto';
import { execFileSync,spawn } from 'node:child_process';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { createSocket } from 'node:dgram';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_URL,freshDb,testApi,daftarLembaga,ctxOf,type Client } from './helpers.js';
import { Brankas } from '../packages/modules/src/rahasia.js';
import { alamatDns,alamatPublik,pengirimHttps,urlWebhook,type HasilHttps } from '../packages/modules/src/https-aman.js';
import { hapusPeristiwaLama,JEDA_ULANG,kirimWebhook,PERISTIWA,tandaTangan } from '../packages/modules/src/webhook.js';
import { jalankanPutaran,jalankanPutaranWebhook } from '../apps/worker/src/putaran.js';
import { jalankanLaporan,naratorTemplat } from '../packages/modules/src/laporan.js';

const db=await freshDb();
const brankas=new Brankas(randomBytes(32));
interface Kiriman { url:string;isi:any;mentah:string;header:Record<string,string> }
const terima:Kiriman[]=[];
let jawab:(k:Kiriman)=>HasilHttps=()=>({status:200});
const kirim=async(url:string,mentah:string,header:Record<string,string>)=>{const k={url,mentah,isi:JSON.parse(mentah),header};terima.push(k);return jawab(k);};
const {app,clock}=testApi(db,{brankas,kirimWebhook:kirim});
await app.ready();
after(()=>db.end());
const deps={db,brankas,kirim,now:clock.now};
const URL_CONTOH='https://hooks.bimbel-contoh.com/terima?token=abc';
const semua=[...PERISTIWA];
const hook=async(c:Client,peristiwa:string[]=semua,url=URL_CONTOH)=>await c.ok('POST','/api/webhook',{url,peristiwa}) as {id:string;rahasia:string};
const antre=async(id:string)=>(await db.query<{status:string;percobaan:number;kirim_setelah:Date;galat:string|null;jenis:string}>(
  'SELECT k.status,k.percobaan,k.kirim_setelah,k.galat,p.jenis FROM kiriman_webhook k JOIN peristiwa_webhook p ON p.id=k.peristiwa_id WHERE k.webhook_id=$1 ORDER BY k.dibuat_pada,p.jenis',[id])).rows;
const reset=async()=>{await db.query(`UPDATE kiriman_webhook SET status='batal' WHERE status='antre'`);terima.length=0;jawab=()=>({status:200});clock.set('2026-12-09T03:00:00Z');};
const muridBaru=async(c:Client,n=1)=>(await c.ok('POST','/api/murid',{nama:`Anak ${n}`,wali:{nama:'Ibu Rahasia',msisdn:`0812345${String(10000+n)}`}})) as {id:string;waliId:string};

test('every chosen fact makes one event in its own transaction, small and without personal data',async()=>{
  await reset();
  const c=await daftarLembaga(app),lain=await daftarLembaga(app);
  const {id}=await hook(c);const idLain=(await hook(lain)).id;
  const m=await muridBaru(c);
  await c.ok('POST','/api/impor-murid',{simpan:true,baris:[{nama:'Impor A',namaWali:'W',nomorWali:'081299990001'},{nama:'Impor B',namaWali:'W',nomorWali:'081299990002'}]});
  const p=await c.ok('POST','/api/program',{tipe:'paket',nama:'P',jumlahPertemuan:4,masaBerlakuHari:30,harga:100000});
  await c.ok('POST','/api/paket',{muridId:m.id,programId:p.id});
  const t=(await c.ok('GET','/api/tagihan'))[0];
  const b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1000,metode:'tunai'});
  await c.ok('POST',`/api/pembayaran/${b.id}/batal`,{alasan:'salah catat ALASAN'});
  await c.ok('POST',`/api/tagihan/${t.id}/diskon`,{diskon:500});
  const s=await c.ok('POST','/api/sesi',{judul:'S',tanggal:'2026-12-09',jamMulai:'09:00',muridIds:[m.id]});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'hadir'}); // unchanged: no event
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'sakit'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const lap=(await c.ok('GET','/api/laporan?periode=2026-12'))[0];
  await c.ok('POST','/api/laporan-setujui',{ids:[lap.id]});
  // Report cards: one event per new revision; publishing again without a change reports nothing.
  const kn=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/siswa`,{siswa:[{nama:'Siswa Rahasia',muridId:m.id},{nama:'Siswa Rahasia Dua'}]});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/mapel`,{nama:['IPA']});
  const [satu,dua]=(await c.ok('GET',`/api/kelas-nilai/${kn.id}`)).siswa;
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/terbit`,{siswaIds:[satu.id],izinkanBelumLengkap:true});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/terbit`,{izinkanBelumLengkap:true});
  // Withdrawn by hand once (twice is once), published again, then taken back by removing the student.
  await c.ok('POST',`/api/siswa-nilai/${satu.id}/tarik`);await c.ok('POST',`/api/siswa-nilai/${satu.id}/tarik`);
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/terbit`,{terbitUlang:[satu.id],izinkanBelumLengkap:true});
  await c.ok('DELETE',`/api/siswa-nilai/${dua.id}`);
  // A refused payment reports nothing.
  assert.equal((await c.req('POST',`/api/tagihan/${t.id}/bayar`,{jumlah:1,metode:'tunai'})).status,409);
  await kirimWebhook(deps,{perWebhook:100,perLembaga:100});
  const hitung=Object.fromEntries(PERISTIWA.map(j=>[j,terima.filter(k=>k.isi.type===j).length]));
  assert.deepEqual(hitung,{'student.created':3,'attendance.recorded':2,'invoice.created':2,'invoice.cancelled':1,'payment.recorded':1,'payment.cancelled':1,'report.approved':1,'report_card.published':3,'report_card.withdrawn':2});
  const kartu=terima.filter(k=>k.isi.type==='report_card.published').map(k=>k.isi.data);
  assert.deepEqual(kartu.map(k=>[k.roster_id,k.student_id,k.class_id,k.revision]).sort(),[[satu.id,m.id,kn.id,1],[satu.id,m.id,kn.id,2],[dua.id,null,kn.id,1]].sort());
  const versi=async(id:string)=>(await c.ok('GET',`/api/siswa-nilai/${id}/rapor`)) as Array<{id:string;revisi:number}>;
  const [dua2,satu1]=await versi(satu.id);
  assert.equal(kartu.find(k=>k.roster_id===satu.id&&k.revision===2)!.report_card_id,dua2!.id);
  const urut=(x:any[])=>x.sort((a,b)=>a.report_card_id<b.report_card_id?-1:1);
  assert.deepEqual(urut(terima.filter(k=>k.isi.type==='report_card.withdrawn').map(k=>k.isi.data)),urut([{report_card_id:satu1!.id,class_id:kn.id,roster_id:satu.id,student_id:m.id},
    {report_card_id:(await versi(dua.id))[0]!.id,class_id:kn.id,roster_id:dua.id,student_id:null}]),'ids only');
  assert.deepEqual(terima.find(k=>k.isi.data.previous_status)!.isi.data,{session_id:s.id,session_date:'2026-12-09',student_id:m.id,status:'sick',previous_status:'present'});
  const teks=terima.map(k=>k.mentah).join();
  for(const x of ['Ibu Rahasia','Anak 1','6281','ALASAN','Impor','Siswa Rahasia'])assert.ok(!teks.includes(x),`payload holds ${x}`);
  assert.deepEqual(await antre(idLain),[],'another institution hears nothing');
  assert.ok((await antre(id)).every(k=>k.status==='terkirim'));
  // Nobody asked for anything any more: nothing is written.
  await c.ok('DELETE',`/api/webhook/${id}`);
  await muridBaru(c,2);
  assert.equal((await db.query('SELECT 1 FROM kiriman_webhook WHERE lembaga_id=(SELECT lembaga_id FROM murid WHERE id=$1)',[m.id])).rowCount,0);
});

test('a report card published again for another student: the card of the earlier one is reported as withdrawn',async()=>{
  await reset();
  const c=await daftarLembaga(app);await hook(c,['report_card.published','report_card.withdrawn']);
  const a=await muridBaru(c,5),b=await muridBaru(c,6);
  const kn=await c.ok('POST','/api/kelas-nilai',{nama:'7B',tahunAjaran:'2026/2027',semester:1});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/siswa`,{siswa:[{nama:'Siswa',muridId:a.id}]});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/mapel`,{nama:['IPA']});
  const s=(await c.ok('GET',`/api/kelas-nilai/${kn.id}`)).siswa[0].id;
  const terbit=(isi:object={})=>c.ok('POST',`/api/kelas-nilai/${kn.id}/terbit`,{izinkanBelumLengkap:true,...isi}),taut=(muridId:string|null)=>c.ok('PATCH',`/api/siswa-nilai/${s}`,{muridId});
  await terbit();await taut(b.id);await terbit();
  // Withdrawn by hand first: that was reported already, so relinking and publishing reports it once.
  await c.ok('POST',`/api/siswa-nilai/${s}/tarik`);await taut(null);await terbit({terbitUlang:[s]});
  // Another grade sheet for the same student withdraws nothing.
  await c.ok('PATCH',`/api/siswa-nilai/${s}`,{nis:'77'});await terbit();
  await kirimWebhook(deps,{perWebhook:100,perLembaga:100});
  const kartu=((await c.ok('GET',`/api/siswa-nilai/${s}/rapor`)) as Array<{id:string}>).map(x=>x.id).reverse();
  assert.equal(kartu.length,4);
  const data=(id:string|undefined,student_id:string|null)=>({report_card_id:id,class_id:kn.id,roster_id:s,student_id});
  assert.deepEqual(terima.filter(k=>k.isi.type==='report_card.withdrawn').map(k=>k.isi.data).sort((x,y)=>kartu.indexOf(x.report_card_id as string)-kartu.indexOf(y.report_card_id as string)),[data(kartu[0],a.id),data(kartu[1],b.id)]);
  assert.equal(terima.filter(k=>k.isi.type==='report_card.published').length,4);
});

test('automatic approval of reports is reported too, and only chosen events are',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c,['report.approved']);
  const m=await muridBaru(c,3);
  const s=await c.ok('POST','/api/sesi',{judul:'S',tanggal:'2026-11-20',jamMulai:'09:00',muridIds:[m.id]});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-11'});
  const L=(await ctxOf(db,c,clock.now)).lembagaId;
  await db.query('UPDATE lembaga SET laporan_otomatis=true WHERE id=$1',[L]);
  await db.query(`UPDATE laporan_bulanan SET dibuat_pada='2026-12-01' WHERE lembaga_id=$1`,[L]);
  await jalankanLaporan(db,clock.now,naratorTemplat);
  await jalankanLaporan(db,clock.now,naratorTemplat);
  assert.deepEqual((await antre(id)).map(k=>k.jenis),['report.approved']);
  await db.query('UPDATE lembaga SET laporan_otomatis=false WHERE id=$1',[L]);
});

test('the signature is HMAC-SHA256 over time and body with the secret shown once',async()=>{
  await reset();
  const c=await daftarLembaga(app),h=await hook(c);
  assert.match(h.rahasia,/^whsec_[0-9a-f]{64}$/);
  await muridBaru(c);await kirimWebhook(deps);
  const cek=(k:Kiriman,rahasia:string)=>{
    const [,t,v]=/^t=(\d+),v1=([0-9a-f]{64})$/.exec(k.header['bimbeldesk-signature']!)!;
    assert.equal(Number(t),clock.now().getTime()/1000);
    return v===createHmac('sha256',rahasia).update(`${t}.${k.mentah}`).digest('hex');
  };
  assert.ok(cek(terima[0]!,h.rahasia));assert.ok(!cek(terima[0]!,'whsec_lain'));
  assert.equal(terima[0]!.header['bimbeldesk-event-id'],terima[0]!.isi.id);
  // Stored encrypted, bound to this row, and in no list, log or audit entry.
  const isiDb=JSON.stringify([(await db.query('SELECT encode(sandi,\'escape\') AS s,url FROM webhook WHERE id=$1',[h.id])).rows,(await db.query('SELECT data FROM audit_log')).rows,await c.ok('GET','/api/webhook')]);
  assert.ok(!isiDb.includes(h.rahasia.slice(6)));
  assert.ok(!JSON.stringify((await db.query('SELECT data FROM audit_log')).rows).includes('token=abc'),'the address may hold a token');
  const baru=(await c.ok('POST',`/api/webhook/${h.id}/rahasia`)).rahasia;
  await muridBaru(c,2);await kirimWebhook(deps);
  assert.ok(cek(terima[1]!,baru));assert.ok(!cek(terima[1]!,h.rahasia));
});

test('retries wait longer each time, keep the event id, and end; success clears the count',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  await muridBaru(c);
  jawab=()=>({status:500});
  for(const [i,jeda] of JEDA_ULANG.entries()){
    const mulai=clock.now().getTime();
    assert.equal((await kirimWebhook(deps)).gagal,1);
    const [k]=await antre(id);
    assert.deepEqual([k!.status,k!.percobaan,k!.galat,k!.kirim_setelah.getTime()-mulai],['antre',i+1,'STATUS_HTTP',jeda]);
    clock.current=new Date(mulai+jeda-1000);assert.equal((await kirimWebhook(deps)).gagal,0,'not before its time');
    clock.current=new Date(mulai+jeda);
  }
  await kirimWebhook(deps);
  assert.equal((await antre(id))[0]!.status,'gagal');
  assert.equal(terima.length,JEDA_ULANG.length+1);assert.equal(new Set(terima.map(k=>k.isi.id)).size,1);
  clock.current=new Date(clock.now().getTime()+30*86_400_000);assert.equal((await kirimWebhook(deps)).gagal,0);
  for(const [h,g] of [[{status:302},'PENGALIHAN'],[{galat:'WAKTU_HABIS'},'WAKTU_HABIS']] as [HasilHttps,string][]){
    jawab=()=>h;const u=await c.ok('POST',`/api/webhook/${id}/uji`);assert.equal(u.galat,g);assert.equal(u.status,'gagal');
  }
  jawab=()=>({status:204});
  await muridBaru(c,2);await kirimWebhook(deps);
  assert.equal((await c.ok('GET','/api/webhook')).webhook[0].gagalBeruntun,0);
});

test('two senders at once deliver once; a sender that died leaves the delivery to be tried again',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  for(let i=1;i<=9;i++)await muridBaru(c,i);
  await Promise.all([kirimWebhook(deps),kirimWebhook(deps),kirimWebhook(deps)]);
  assert.equal(terima.length,9);assert.equal(new Set(terima.map(k=>k.isi.id)).size,9);
  await muridBaru(c,20);
  const mati=kirimWebhook({...deps,kirim:()=>new Promise(()=>{})}); // never comes back
  void mati;
  while((await antre(id)).every(k=>k.percobaan>0&&k.status!=='antre'))await new Promise(r=>setTimeout(r,10));
  while(!(await antre(id)).some(k=>k.status==='antre'&&k.percobaan===1))await new Promise(r=>setTimeout(r,10));
  assert.equal((await kirimWebhook(deps)).terkirim,0,'still taken');
  clock.set('2026-12-09T03:02:01Z');
  assert.equal((await kirimWebhook(deps)).terkirim,1);
});

test('an endpoint that only fails for three days is paused with its queue; the owner switches it on again',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  jawab=()=>({galat:'TIDAK_TERSAMBUNG'});
  for(let hari=0;hari<=3;hari++){for(let i=0;i<3;i++)await muridBaru(c,hari*10+i+1);clock.current=new Date(Date.parse('2026-12-09T03:00:00Z')+hari*86_400_000+3000);await kirimWebhook(deps);}
  const w=(await c.ok('GET','/api/webhook')).webhook[0];
  assert.equal(w.status,'dijeda');
  assert.ok((await antre(id)).every(k=>k.status!=='antre'));
  assert.equal((await db.query(`SELECT 1 FROM audit_log WHERE aksi='webhook.dijeda' AND data->>'id'=$1`,[id])).rowCount,1);
  const n=(await antre(id)).length;await muridBaru(c,99);assert.equal((await antre(id)).length,n,'paused: nothing queued');
  jawab=()=>({status:200});
  assert.equal((await c.ok('POST',`/api/webhook/${id}/uji`)).status,'terkirim','the test works while paused');
  await c.ok('PATCH',`/api/webhook/${id}`,{aktif:true});
  assert.deepEqual((await c.ok('GET','/api/webhook')).webhook.map((x:any)=>[x.status,x.gagalBeruntun]),[['aktif',0]]);
  await muridBaru(c,100);assert.equal((await kirimWebhook(deps)).terkirim,1);
  await c.ok('PATCH',`/api/webhook/${id}`,{aktif:false});
  assert.equal((await c.ok('GET','/api/webhook')).webhook[0].status,'mati');
});

test('test and resend: sent at once, logged, same event id on resend; owner only; a new owner takes over by saving',async()=>{
  await reset();
  const c=await daftarLembaga(app),ctx=await ctxOf(db,c,clock.now),{id}=await hook(c);
  await c.ok('POST',`/api/webhook/${id}/uji`);
  assert.equal(terima[0]!.isi.type,'webhook.test');
  await muridBaru(c);await kirimWebhook(deps);
  const log=await c.ok('GET',`/api/webhook/${id}/kiriman`);
  assert.equal(log.length,2);
  const asli=log.find((k:any)=>k.jenis==='student.created');
  assert.equal((await c.ok('POST',`/api/kiriman-webhook/${asli.id}/ulang`)).status,'terkirim');
  assert.equal(terima.at(-1)!.isi.id,asli.peristiwaId);
  assert.equal((await kirimWebhook(deps)).terkirim,0,'the worker does not send it once more');
  assert.equal((await c.ok('GET',`/api/webhook/${id}/kiriman`)).filter((k:any)=>k.ulang).length,1);
  // The maker is no longer the owner: nothing leaves.
  await db.query(`UPDATE keanggotaan SET peran='admin' WHERE lembaga_id=$1 AND pengguna_id=$2`,[ctx.lembagaId,ctx.penggunaId]);
  for(const [m,u] of [['GET','/api/webhook'],['GET',`/api/webhook/${id}/kiriman`],['POST',`/api/webhook/${id}/uji`],['DELETE',`/api/webhook/${id}`]] as const)assert.equal((await c.req(m,u)).status,403,u);
  await muridBaru(c,2);
  assert.equal((await kirimWebhook(deps)).batal,1);
  assert.ok((await antre(id)).some(k=>k.galat==='PEMILIK_BERGANTI'));
  assert.equal(await hapusPeristiwaLama(db,new Date(clock.now().getTime()+31*86_400_000))>0,true);
  assert.deepEqual(await antre(id),[]);
});

test('the worker round delivers with a vault, and needs Pro when billing is on',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  const dasar={db,publicAppUrl:'https://les.test',gatewayUntuk:()=>null,now:clock.now,kirimWebhook:kirim};
  await muridBaru(c);
  await jalankanPutaranWebhook(dasar);assert.equal(terima.length,0);
  // The round with WhatsApp and email never touches a customer's endpoint, so it cannot be held up by one.
  await jalankanPutaran({...dasar,brankas});assert.equal(terima.length,0);
  await jalankanPutaranWebhook({...dasar,brankas});assert.equal(terima.length,1);
  await muridBaru(c,2);
  await jalankanPutaranWebhook({...dasar,brankas,berbayar:true});
  assert.equal(terima.length,1);assert.ok((await antre(id)).some(k=>k.galat==='PAKET_BERAKHIR'));
});

test('one institution with slow endpoints and a long queue does not hold up the others',async()=>{
  await reset();
  const ramai=await daftarLembaga(app),sepi=await daftarLembaga(app);
  for(let i=0;i<8;i++)await hook(ramai,['student.created'],`${URL_CONTOH}&n=${i}`);
  for(let i=1;i<=10;i++)await muridBaru(ramai,i); // 80 deliveries, all older than the other's single one
  clock.set('2026-12-09T03:00:01Z');
  await hook(sepi,['student.created'],'https://sepi.bimbel-contoh.com/x');await muridBaru(sepi);
  await kirimWebhook(deps);
  assert.ok(terima.some(k=>k.url.startsWith('https://sepi.')),'served in the first portion');
  assert.ok(terima.filter(k=>k.url.startsWith(URL_CONTOH)).length<=10,'a share, not the whole portion');
  assert.ok(new Set(terima.filter(k=>k.url.startsWith(URL_CONTOH)).map(k=>k.url)).size>=8,'and that share is spread over its endpoints');
  await jalankanPutaranWebhook({db,publicAppUrl:'https://les.test',gatewayUntuk:()=>null,now:clock.now,kirimWebhook:kirim,brankas});
  assert.equal(terima.length,81,'the round goes on until nothing is due');
});

test('institutions take turns: everybody\'s first delivery before anybody\'s second',async()=>{
  await reset();
  const ramai=await daftarLembaga(app),sepi=await daftarLembaga(app);
  await hook(ramai,['student.created']);
  for(let i=1;i<=3;i++)await muridBaru(ramai,i);
  clock.set('2026-12-09T03:00:01Z');
  await hook(sepi,['student.created'],'https://sepi.bimbel-contoh.com/x');await muridBaru(sepi);
  await kirimWebhook(deps,{batas:2});
  assert.deepEqual(terima.map(k=>new URL(k.url).hostname).sort(),['hooks.bimbel-contoh.com','sepi.bimbel-contoh.com']);
});

test('the worker process itself runs the webhook loop, and stops on SIGTERM',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  await muridBaru(c);
  await db.query("UPDATE kiriman_webhook SET kirim_setelah='2026-01-01'");
  // Another SECRETS_KEY: the loop takes the delivery and fails it before anything could leave this machine.
  const p=spawn(process.execPath,['--import','tsx','apps/worker/src/main.ts'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,DATABASE_URL:TEST_URL,SECRETS_KEY:randomBytes(32).toString('base64')},stdio:['ignore','ignore','pipe']});
  let galat='';p.stderr.on('data',d=>{galat+=String(d);});
  const keluar=new Promise<number|null>(r=>p.on('exit',r));
  try {
    for(let i=0;i<300&&(await antre(id))[0]!.status==='antre'&&p.exitCode===null;i++)await new Promise(r=>setTimeout(r,100));
    assert.deepEqual((await antre(id)).map(k=>[k.status,k.galat]),[['gagal','RAHASIA_TIDAK_TERBACA']],galat);
  } finally {p.kill('SIGTERM');}
  assert.equal(await keluar,0,galat);
});

test('a delivery we cannot even prepare fails visibly instead of coming back every two minutes',async()=>{
  await reset();
  const c=await daftarLembaga(app),{id}=await hook(c);
  await muridBaru(c);
  assert.equal((await kirimWebhook({...deps,brankas:new Brankas(randomBytes(32))})).gagal,1); // the secret belongs to an older SECRETS_KEY
  assert.deepEqual((await c.ok('GET',`/api/webhook/${id}/kiriman`)).map((k:any)=>[k.status,k.galat]),[['gagal','RAHASIA_TIDAK_TERBACA']]);
  assert.equal(terima.length,0);
  // Anything unexpected is a fault of ours: shown, tried again with the usual pauses, not held against the endpoint.
  await muridBaru(c,2);
  await kirimWebhook({...deps,kirim:async()=>{throw new Error('tak terduga');}});
  const k=(await antre(id)).find(k=>k.status==='antre')!;
  assert.equal(k.galat,'GALAT_DALAM');assert.equal(k.kirim_setelah.getTime()-clock.now().getTime(),JEDA_ULANG[0]);
  assert.equal((await c.ok('GET','/api/webhook')).webhook[0].gagalBeruntun,0);
});

test('a fact that fails to commit leaves no event behind',async()=>{
  await reset();
  const c=await daftarLembaga(app),ctx=await ctxOf(db,c,clock.now);await hook(c);
  const m=await muridBaru(c),bayarZ={jumlah:1000,metode:'tunai'};
  const t=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'B',jumlah:50000}),b=await c.ok('POST',`/api/tagihan/${t.id}/bayar`,bayarZ);
  const kosong=await c.ok('POST','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'C',jumlah:50000});
  const s=await c.ok('POST','/api/sesi',{judul:'S',tanggal:'2026-12-09',jamMulai:'09:00',muridIds:[m.id]}),s2=await c.ok('POST','/api/sesi',{judul:'S2',tanggal:'2026-12-09',jamMulai:'11:00',muridIds:[m.id]});
  await c.ok('POST',`/api/sesi/${s.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const lap=(await c.ok('GET','/api/laporan?periode=2026-12'))[0];
  const kn=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1});
  await c.ok('POST',`/api/kelas-nilai/${kn.id}/siswa`,{siswa:[{nama:'S'}]});await c.ok('POST',`/api/kelas-nilai/${kn.id}/mapel`,{nama:['IPA']});
  const n=async()=>(await db.query<{n:number}>('SELECT count(*)::int AS n FROM peristiwa_webhook WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0]!.n;
  const awal=await n();
  // Deferred, so it strikes at COMMIT: after the module wrote its event, wherever it did that.
  await db.query(`CREATE FUNCTION uji_batal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'uji'; END $$`);
  for(const [tabel,saat,url,isi] of [['murid','INSERT','/api/murid',{nama:'X',waliId:m.waliId}],['tagihan','INSERT','/api/tagihan',{muridId:m.id,jenis:'buku',deskripsi:'D',jumlah:1}],['pembayaran','INSERT',`/api/tagihan/${t.id}/bayar`,bayarZ],
    ['pembayaran','UPDATE',`/api/pembayaran/${b.id}/batal`,{alasan:'salah'}],['tagihan','UPDATE',`/api/tagihan/${kosong.id}/batal`,{alasan:'salah'}],['kehadiran','INSERT',`/api/sesi/${s2.id}/kehadiran`,{muridId:m.id,status:'hadir'}],
    ['laporan_bulanan','UPDATE','/api/laporan-setujui',{ids:[lap.id]}],['rapor','INSERT',`/api/kelas-nilai/${kn.id}/terbit`,{izinkanBelumLengkap:true}]] as const){
    await db.query(`CREATE CONSTRAINT TRIGGER uji_batal AFTER ${saat} ON ${tabel} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION uji_batal()`);
    try {const h=await c.req('POST',url,isi);assert.equal(h.status,500,`${url} ${JSON.stringify(h.body)}`);assert.equal(await n(),awal,url);}
    finally {await db.query(`DROP TRIGGER uji_batal ON ${tabel}`);}
    await c.ok('POST',url,isi);assert.equal(await n()>awal,true,`${url} does report it when it commits`);
    await db.query('DELETE FROM peristiwa_webhook WHERE id IN (SELECT id FROM peristiwa_webhook WHERE lembaga_id=$1 ORDER BY dibuat_pada DESC,id LIMIT $2)',[ctx.lembagaId,await n()-awal]);
  }
});

test('names are looked up without the thread pool, the wait can be cancelled, and the answers are still checked',async t=>{
  const jawaban=new Map<string,Buffer[]>([['dalam.bimbel-contoh.com',[Buffer.from([10,0,0,5])]],['luar.bimbel-contoh.com',[Buffer.from([8,8,8,8]),Buffer.from([8,8,4,4])]]]);
  const dns=createSocket('udp4');t.after(()=>dns.close());
  dns.on('message',(q,dari)=>{
    const bagian:string[]=[];let i=12;while(q[i]){bagian.push(q.toString('latin1',i+1,i+1+q[i]!));i+=q[i]!+1;}
    const nama=bagian.join('.').toLowerCase(),tipe=q.readUInt16BE(i+1);
    if(nama==='diam.bimbel-contoh.com')return;
    const a=tipe===1?jawaban.get(nama)??[]:[],kepala=Buffer.from(q.subarray(0,12));
    kepala.writeUInt16BE(jawaban.has(nama)?0x8180:0x8183,2);kepala.writeUInt16BE(1,4);kepala.writeUInt16BE(a.length,6);kepala.writeUInt32BE(0,8);
    dns.send(Buffer.concat([kepala,q.subarray(12,i+5),...a.map(ip=>Buffer.concat([Buffer.from([0xc0,12,0,1,0,1,0,0,0,60,0,4]),ip]))]),dari.port,dari.address);
  });
  await new Promise<void>(r=>dns.bind(0,'127.0.0.1',r));
  const server=[`127.0.0.1:${dns.address().port}`],cariAlamat=(h:string,s:AbortSignal)=>alamatDns(h,s,server);
  assert.deepEqual((await cariAlamat('luar.bimbel-contoh.com',new AbortController().signal)).sort(),['8.8.4.4','8.8.8.8']);
  assert.deepEqual(await pengirimHttps({cariAlamat})('https://dalam.bimbel-contoh.com/','{}',{}),{galat:'ALAMAT_DITOLAK'});
  assert.deepEqual(await pengirimHttps({cariAlamat})('https://tidakada.bimbel-contoh.com/','{}',{}),{galat:'DNS_GAGAL'});
  let sinyal:AbortSignal|undefined,selesai=false;
  const mulai=Date.now();
  assert.deepEqual(await pengirimHttps({batasMs:200,cariAlamat:(h,s)=>{sinyal=s;return cariAlamat(h,s).finally(()=>{selesai=true;});}})('https://diam.bimbel-contoh.com/','{}',{}),{galat:'WAKTU_HABIS'});
  await new Promise(r=>setTimeout(r,20));
  assert.ok(Date.now()-mulai<1000);assert.equal(sinyal!.aborted,true);assert.equal(selesai,true,'the query itself ended, it is not left running');
});

test('addresses that are not on the public internet are recognised, in every spelling',()=>{
  for(const ip of ['127.0.0.1','127.8.8.8','0.0.0.0','10.0.0.1','172.16.0.1','172.31.255.255','192.168.1.1','169.254.169.254','100.64.0.1','100.127.255.255','192.0.0.8','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.9',
    '224.0.0.1','239.255.255.255','240.0.0.1','255.255.255.255','::','::1','::ffff:127.0.0.1','::ffff:8.8.8.8','::ffff:7f00:1','64:ff9b::7f00:1','64:ff9b::808:808','64:ff9b:1::1','fe80::1','fe80::1%eth0','fc00::1','fd12:3456::1','ff02::1',
    'fec0::1','100::1','2001::1','2001:db8::1','2002:7f00:1::','2002:808:808::1','3fff::1','::127.0.0.1','bukan-ip',''])assert.equal(alamatPublik(ip),false,ip);
  for(const ip of ['8.8.8.8','1.1.1.1','172.15.0.1','172.32.0.1','100.63.0.1','100.128.0.1','2606:4700:4700::1111','2400:cb00::1','2001:4860:4860::8888'])assert.equal(alamatPublik(ip),true,ip);
  for(const u of ['http://a.contoh.com/','https://127.0.0.1/','https://2130706433/','https://0x7f.1/','https://127.1/','https://[::1]/','https://[::ffff:127.0.0.1]/','https://localhost/','https://localhost./','https://postgres/','https://db.internal/',
    'https://nas.local/','https://user:pw@a.contoh.com/','https://a.contoh.com:5432/','https://a.contoh.com:8443/','ftp://a.contoh.com/','file:///etc/passwd','https://169.254.169.254/latest/meta-data/','bukan url',''])assert.equal(urlWebhook(u),null,u);
  assert.equal(urlWebhook('https://a.contoh.com:443/x?y=1#z')!.href,'https://a.contoh.com/x?y=1');
});

test('the form refuses such an address, at most 10 endpoints, and needs the vault',async()=>{
  await reset();
  const c=await daftarLembaga(app);
  for(const url of ['http://a.contoh.com/','https://127.0.0.1/','https://localhost/x']){const h=await c.req('POST','/api/webhook',{url,peristiwa:semua});assert.equal(h.status,400);assert.match(JSON.stringify(h.body),/URL_WEBHOOK_TIDAK_VALID/);}
  assert.equal((await c.req('POST','/api/webhook',{url:URL_CONTOH,peristiwa:['webhook.test']})).status,400);
  for(let i=0;i<10;i++)await hook(c);
  assert.equal((await c.req('POST','/api/webhook',{url:URL_CONTOH,peristiwa:semua})).body.error,'BATAS_WEBHOOK');
  const x=testApi(db);await x.app.ready();
  const d=await daftarLembaga(x.app);
  assert.equal((await d.ok('GET','/api/webhook')).siap,false);
  assert.equal((await d.req('POST','/api/webhook',{url:URL_CONTOH,peristiwa:semua})).body.error,'BRANKAS_MATI');
});

test('the real sender: checked address only, certificate against the name, no redirect, limits on time and size',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'webhook-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','2','-subj','/CN=hooks.bimbel-contoh.com','-addext','subjectAltName=DNS:hooks.bimbel-contoh.com','-keyout',join(dir,'k.pem'),'-out',join(dir,'c.pem')],{stdio:'ignore'});
  const ca=readFileSync(join(dir,'c.pem'),'utf8'),lihat:Array<{url:string;host?:string;isi:string}>=[];
  let terkirim=0;
  const server=createServer({key:readFileSync(join(dir,'k.pem')),cert:ca},(req,res)=>{
    let isi='';req.on('data',d=>{isi+=d;});
    req.on('end',()=>{
      lihat.push({url:req.url!,host:req.headers.host,isi});
      if(req.url==='/alih')return res.writeHead(302,{location:'https://169.254.169.254/'}).end();
      if(req.url==='/diam')return;
      if(req.url==='/banjir'){res.writeHead(200);const tulis=()=>{while(res.write(Buffer.alloc(16_384))){terkirim+=16_384;}};res.on('drain',tulis);res.on('error',()=>{});tulis();return;}
      res.writeHead(200).end('ok');
    });
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=(server.address() as AddressInfo).port;
  let tanya=0;
  const lokal=(o:object={})=>pengirimHttps({port,ca,publik:ip=>ip==='127.0.0.1',cariAlamat:async()=>{tanya++;return ['127.0.0.1'];},batasMs:1500,...o});
  const B='https://hooks.bimbel-contoh.com';
  assert.deepEqual(await lokal()(`${B}/ok?x=1`,'{"a":1}',{'bimbeldesk-event':'x'}),{status:200});
  assert.deepEqual(lihat.at(-1),{url:'/ok?x=1',host:'hooks.bimbel-contoh.com',isi:'{"a":1}'});
  assert.equal(tanya,1,'the name is resolved once: the address that was checked is the one connected to');
  assert.deepEqual(await lokal()(`${B}/alih`,'{}',{}),{status:302});assert.equal(lihat.at(-1)!.url,'/alih');
  const mulai=Date.now();
  assert.deepEqual(await lokal({batasMs:300})(`${B}/diam`,'{}',{}),{galat:'WAKTU_HABIS'});assert.ok(Date.now()-mulai<1200);
  assert.deepEqual(await lokal({batasMs:300,cariAlamat:()=>new Promise(()=>{})})(`${B}/x`,'{}',{}),{galat:'WAKTU_HABIS'});
  assert.deepEqual(await lokal()(`${B}/banjir`,'{}',{}),{status:200});assert.ok(terkirim<5_000_000,`${terkirim} bytes`);
  assert.deepEqual(await lokal()('https://lain.bimbel-contoh.com/','{}',{}),{galat:'TLS_GAGAL'},'a certificate for another name');
  assert.deepEqual(await lokal({ca:undefined})(`${B}/ok`,'{}',{}),{galat:'TLS_GAGAL'});
  // With the real address check: a name that points inward is refused before any connection, also when only one of its addresses does.
  const n=lihat.length;
  for(const a of [['127.0.0.1'],['8.8.8.8','10.0.0.5'],['::ffff:127.0.0.1'],['::1']])
    assert.deepEqual(await pengirimHttps({port,ca,cariAlamat:async()=>a})(`${B}/ok`,'{}',{}),{galat:'ALAMAT_DITOLAK'});
  assert.deepEqual(await pengirimHttps({port,ca,cariAlamat:async()=>{throw new Error('ENOTFOUND');}})(`${B}/ok`,'{}',{}),{galat:'DNS_GAGAL'});
  assert.deepEqual(await pengirimHttps()('https://127.0.0.1/','{}',{}),{galat:'ALAMAT_DITOLAK'});
  assert.equal(lihat.length,n);
});

test('the signature check printed in the documentation accepts our signature and refuses anything else',()=>{
  const sumber=readFileSync(new URL('../apps/web/src/pages/docs/DokumenApi.tsx',import.meta.url),'utf8');
  const kode=new Function(`return ${/const TANDA_TANGAN = (`[\s\S]*?[^\\]`);\n/.exec(sumber)![1]}`)() as string;
  const fungsi=/function isFromBimbelDesk[\s\S]*?\n}\n/.exec(kode)![0];
  const cek=new Function('createHmac','timingSafeEqual',`${fungsi}return isFromBimbelDesk;`)(createHmac,timingSafeEqual) as (h:string|undefined,b:string,r:string)=>boolean;
  const isi='{"id":"1"}',kini=new Date(),h=(r:string,b:string,d:Date)=>tandaTangan(r,Math.floor(d.getTime()/1000),b);
  assert.equal(cek(h('whsec_a',isi,kini),isi,'whsec_a'),true);
  assert.equal(cek(h('whsec_a',isi,kini),isi+' ','whsec_a'),false);
  assert.equal(cek(h('whsec_a',isi,kini),isi,'whsec_b'),false);
  assert.equal(cek(h('whsec_a',isi,new Date(Date.now()-301_000)),isi,'whsec_a'),false);
  assert.equal(cek(undefined,isi,'whsec_a'),false);
});

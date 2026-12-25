import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client,ORIGIN } from './helpers.js';
import { kumpulkanCalon } from '../packages/modules/src/whatsapp.js';
import { keadaan,namaPendek,urutkanPeringkat } from '../packages/modules/src/tryout.js';

const db=await freshDb();
const {app,clock}=testApi(db);
after(()=>db.end());

let seq=0;
const nomor=()=>`0813${String(++seq).padStart(3,'0')}${String(Math.floor(Math.random()*1e4)).padStart(4,'0')}`;

/** Student client for the public routes: carries the device key header. */
class Siswa {
  kunci:string|undefined;
  constructor(private readonly token:string) {}
  async req(method:string,path='',body?:unknown) {
    const res=await app.inject({method:method as 'GET',url:`/api/publik/tryout/${this.token}${path}`,
      headers:{origin:ORIGIN,...(this.kunci?{'x-kunci-peserta':this.kunci}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},
      ...(body!==undefined?{payload:JSON.stringify(body)}:{})});
    let json:any=null;try{json=res.json();}catch{}
    return {status:res.statusCode,body:json};
  }
  async ok(method:string,path='',body?:unknown) {
    const r=await this.req(method,path,body);
    if(r.status>=400)throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
  async masuk(pesertaId:string) { this.kunci=(await this.ok('POST','/masuk',{pesertaId})).kunci; }
}

const SOAL=(n:number,awal=1)=>Array.from({length:n},(_,i)=>({teks:`${awal+i}+1?`,opsi:[String(awal+i),String(awal+i+1),'0','9'],kunci:1}));

async function siapkan(opsi:{murid?:number;bagian?:Array<{judul:string;durasiMenit:number}>;soal?:number[];extra?:Record<string,unknown>}={}) {
  clock.set('2026-12-09T03:00:00Z');
  const c=await daftarLembaga(app,'bimbel');
  const murid:any[]=[];
  for(let i=0;i<(opsi.murid??3);i++)murid.push(await c.ok('POST','/api/murid',{nama:`Siswa ${String.fromCharCode(65+i)}`,jenjang:'SMP',wali:{nama:`Wali ${i}`,msisdn:nomor()}}));
  const kelas=await c.ok('POST','/api/jadwal',{judul:'Kelas 9A',hari:3,jamMulai:'16:00',muridIds:murid.map(m=>m.id),berlakuMulai:'2026-12-01'});
  const {id}=await c.ok('POST','/api/tryout',{judul:'TO Matematika',mapel:'Matematika',jadwalIds:[kelas.id],acakSoal:false,
    ...(opsi.bagian?{bagian:opsi.bagian}:{}),...opsi.extra});
  let d=await c.ok('GET',`/api/tryout/${id}`);
  const jumlah=opsi.soal??[4];
  for(const [i,b] of d.bagian.entries())await c.ok('POST',`/api/tryout/${id}/soal`,{bagianId:b.id,soal:SOAL(jumlah[i]??2,i*10+1)});
  d=await c.ok('GET',`/api/tryout/${id}`);
  const token=d.tautan.split('/t/')[1];
  return {c,murid,kelas,id,d,token};
}

test('create from a class, participants, questions, open/close rules', async()=>{
  const {c,murid,id,d}=await siapkan();
  assert.equal(d.peserta.length,3);
  assert.deepEqual(d.peserta.map((p:any)=>p.muridId).sort(),murid.map(m=>m.id).sort());
  assert.equal(d.status,'draf');
  assert.equal(d.bagian.length,1);assert.equal(d.bagian[0].judul,'TO Matematika','default section takes the tryout title');assert.equal(d.bagian[0].durasiMenit,60);
  assert.equal(d.bagian[0].soal.length,4);
  assert.match(d.tautan,/^https:\/\/les\.test\/t\/[A-Za-z0-9_-]{22}$/);
  const list=await c.ok('GET','/api/tryout');
  assert.equal(list[0].jumlahSoal,4);assert.equal(list[0].jumlahPeserta,3);
  // Questions were also saved to the bank.
  assert.equal((await c.ok('GET','/api/bank-soal?mapel=Matematika')).length,4);
  // An empty section blocks opening.
  await c.ok('PATCH',`/api/tryout/${id}`,{bagian:[{id:d.bagian[0].id,judul:'Bagian 1',durasiMenit:30},{judul:'Bagian 2',durasiMenit:20}]});
  assert.equal((await c.req('POST',`/api/tryout/${id}/buka`)).body.error,'TRYOUT_KOSONG');
  const d2=await c.ok('GET',`/api/tryout/${id}`);
  // Removing a section that has questions is refused; an empty one may go.
  assert.equal((await c.req('PATCH',`/api/tryout/${id}`,{bagian:[{id:d2.bagian[1].id,judul:'B',durasiMenit:20}]})).body.error,'BAGIAN_ADA_SOAL');
  await c.ok('PATCH',`/api/tryout/${id}`,{bagian:[{id:d2.bagian[0].id,judul:'Bagian 1',durasiMenit:30}]});
  // No participants blocks opening.
  await c.ok('PATCH',`/api/tryout/${id}`,{muridIds:[]});
  assert.equal((await c.req('POST',`/api/tryout/${id}/buka`)).body.error,'TANPA_PESERTA');
  await c.ok('PATCH',`/api/tryout/${id}`,{muridIds:[murid[0].id,murid[1].id]});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).status,'dibuka');
  // Reorder, delete before anyone started.
  const s=(await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal;
  await c.ok('POST',`/api/tryout-soal/${s[1].id}/geser`,{arah:'naik'});
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal[0].id,s[1].id);
  await c.ok('DELETE',`/api/tryout-soal/${s[3].id}`);
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal.length,3);
  // Duplicate is a fresh draft with the same questions and participants.
  const dup=await c.ok('POST',`/api/tryout/${id}/duplikat`);
  const dd=await c.ok('GET',`/api/tryout/${dup.id}`);
  assert.equal(dd.status,'draf');assert.equal(dd.bagian[0].soal.length,3);assert.equal(dd.peserta.length,2);
  assert.notEqual(dd.tautan,(await c.ok('GET',`/api/tryout/${id}`)).tautan);
  await c.ok('DELETE',`/api/tryout/${dup.id}`);
  assert.equal((await c.req('GET',`/api/tryout/${dup.id}`)).status,404);
});

test('Excel import: all rows valid or nothing saved; key letter maps across gaps', async()=>{
  const {c,id,d}=await siapkan();
  const bagianId=d.bagian[0].id;
  const salah=await c.ok('POST',`/api/tryout/${id}/impor-soal`,{bagianId,simpan:true,baris:[
    {teks:'Ibu kota?',a:'Bandung',b:'',c:'Jakarta',d:'Medan',kunci:'c',pembahasan:'Jakarta.'},
    {teks:'',a:'1',b:'2',kunci:'A'},
    {teks:'X',a:'1',kunci:'A'},
    {teks:'Y',a:'1',b:'2',kunci:''},
    {teks:'Z',a:'1',b:'2',kunci:'D'},
    {teks:'W',a:'1',b:'2',kunci:'Q'},
  ]});
  assert.equal(salah.valid,false);assert.equal(salah.disimpan,0);
  assert.deepEqual(salah.baris[0],{baris:1,teks:'Ibu kota?',opsi:['Bandung','Jakarta','Medan'],kunci:1,salah:[]});
  assert.deepEqual(salah.baris.slice(1).map((b:any)=>b.salah),[['SOAL_KOSONG'],['OPSI_KURANG'],['KUNCI_KOSONG'],['KUNCI_TIDAK_SAH'],['KUNCI_TIDAK_SAH']]);
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal.length,4,'nothing saved');
  const ok=await c.ok('POST',`/api/tryout/${id}/impor-soal`,{bagianId,simpan:true,baris:[{teks:'Ibu kota?',a:'Bandung',b:'',c:'Jakarta',kunci:'C',pembahasan:'Jakarta.'},{teks:'5*5?',a:25,b:10,kunci:'a'}]});
  assert.equal(ok.disimpan,2);
  const soal=(await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal;
  assert.equal(soal.length,6);
  assert.deepEqual({opsi:soal[4].opsi,kunci:soal[4].kunci,pembahasan:soal[4].pembahasan},{opsi:['Bandung','Jakarta'],kunci:1,pembahasan:'Jakarta.'});
  assert.deepEqual(soal[5].opsi,['25','10']);
  // From the bank into a tryout.
  const b=await c.ok('POST','/api/bank-soal',{teks:'Bank?',opsi:['x','y','z'],kunci:2,topik:'Aljabar'});
  assert.equal((await c.req('POST','/api/bank-soal',{teks:'Bad',opsi:['x','y'],kunci:3})).status,400);
  await c.ok('POST',`/api/tryout/${id}/ambil-bank`,{bagianId,soalIds:[b.id]});
  const akhir=(await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal.at(-1);
  assert.equal(akhir.teks,'Bank?');assert.equal(akhir.asalSoalId,b.id);
  // Editing the bank does not change the tryout copy.
  await c.ok('PATCH',`/api/bank-soal/${b.id}`,{teks:'Bank diubah?'});
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).bagian[0].soal.at(-1).teks,'Bank?');
  assert.deepEqual((await c.ok('GET','/api/bank-soal-mapel')).topik,['Aljabar']);
  await c.ok('DELETE',`/api/bank-soal/${b.id}`);
  assert.ok(!(await c.ok('GET','/api/bank-soal')).some((x:any)=>x.id===b.id));
  assert.equal((await c.req('POST',`/api/tryout/${id}/ambil-bank`,{bagianId,soalIds:[b.id]})).status,404,'archived question cannot be taken');
});

test('student flow: device lock, reset, no keys sent, answers, finish, score with negative points', async()=>{
  const {c,id,d,token}=await siapkan({extra:{poinBenar:4,poinSalah:-1,tampilHasil:'langsung'}});
  const a=new Siswa(token);
  assert.equal((await a.ok('GET')).peserta.length,0,'names hidden while draft');
  assert.equal((await a.req('POST','/masuk',{pesertaId:d.peserta[0].id})).body.error,'TRYOUT_BELUM_DIBUKA');
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const info=await a.ok('GET');
  assert.equal(info.peserta.length,3);assert.equal(info.saya,null);assert.equal(info.jumlahSoal,4);assert.equal(info.bahasa,'id');
  assert.deepEqual(Object.keys(info.peserta[0]).sort(),['id','nama','terkunci']);
  const pa=info.peserta[0];
  await a.masuk(pa.id);
  assert.match(a.kunci!,/^[A-Za-z0-9_-]{43}$/);
  // Same device again: same key. Another device: refused.
  assert.equal((await a.ok('POST','/masuk',{pesertaId:pa.id})).kunci,a.kunci);
  const lain=new Siswa(token);
  assert.equal((await lain.req('POST','/masuk',{pesertaId:pa.id})).body.error,'NAMA_SUDAH_DIPAKAI');
  assert.equal((await lain.req('GET','/soal')).body.error,'PERLU_KUNCI');
  assert.equal((await a.ok('GET')).peserta[0].terkunci,true);
  // Teacher resets the lock: the other device can take the name, the old key is dead.
  await c.ok('POST',`/api/tryout-peserta/${pa.id}/reset`,{});
  await lain.masuk(pa.id);
  assert.equal((await a.req('POST','/mulai')).body.error,'PERLU_KUNCI');
  const s=lain;
  assert.equal((await s.req('GET','/soal')).body.error,'BELUM_MULAI');
  await s.ok('POST','/mulai');await s.ok('POST','/mulai');
  const saya=(await s.ok('GET')).saya;
  assert.equal(saya.status,'mengerjakan');assert.equal(saya.sisaDetik,3600);
  const q=await s.ok('GET','/soal');
  assert.equal(q.selesai,false);assert.equal(q.soal.length,4);assert.equal(q.bagian.sisaDetik,3600);
  assert.ok(!JSON.stringify(q).includes('kunci'),'key is never sent');
  assert.deepEqual(q.soal.map((x:any)=>x.nomor),[1,2,3,4]);
  // 2 right, 1 wrong, 1 empty (answered then cleared): 2*4 - 1 = 7 of 16.
  await s.ok('PUT','/jawaban',{soalId:q.soal[0].id,pilihan:1});
  await s.ok('PUT','/jawaban',{soalId:q.soal[1].id,pilihan:0});
  await s.ok('PUT','/jawaban',{soalId:q.soal[1].id,pilihan:1});
  await s.ok('PUT','/jawaban',{soalId:q.soal[2].id,pilihan:3});
  await s.ok('PUT','/jawaban',{soalId:q.soal[3].id,pilihan:2});
  await s.ok('PUT','/jawaban',{soalId:q.soal[3].id,pilihan:null});
  assert.equal((await s.req('PUT','/jawaban',{soalId:q.soal[0].id,pilihan:4})).status,400,'option out of range');
  assert.deepEqual((await s.ok('GET','/soal')).jawaban,{[q.soal[0].id]:1,[q.soal[1].id]:1,[q.soal[2].id]:3});
  assert.deepEqual(await s.ok('GET','/hasil'),{tampil:false,alasan:'belum_selesai'});
  // Adding questions or changing sections after a start is refused.
  assert.equal((await c.req('POST',`/api/tryout/${id}/soal`,{bagianId:d.bagian[0].id,soal:SOAL(1)})).body.error,'TRYOUT_SUDAH_DIKERJAKAN');
  assert.equal((await c.req('DELETE',`/api/tryout-soal/${q.soal[0].id}`)).body.error,'TRYOUT_SUDAH_DIKERJAKAN');
  assert.equal((await c.req('DELETE',`/api/tryout/${id}`)).body.error,'TRYOUT_SUDAH_DIKERJAKAN');
  clock.set('2026-12-09T03:10:00Z');
  assert.deepEqual(await s.ok('POST','/lanjut',{ke:0}),{selesai:true});
  assert.deepEqual(await s.ok('GET','/soal'),{selesai:true});
  assert.equal((await s.req('PUT','/jawaban',{soalId:q.soal[3].id,pilihan:1})).body.error,'WAKTU_HABIS');
  const h=await s.ok('GET','/hasil');
  assert.equal(h.tampil,true);assert.equal(h.sementara,true);
  assert.deepEqual({skor:h.skor,skorMaks:h.skorMaks,nilai:h.nilai,benar:h.benar,salah:h.salah,kosong:h.kosong,peringkat:h.peringkat,jumlahPeserta:h.jumlahPeserta},
    {skor:7,skorMaks:16,nilai:44,benar:2,salah:1,kosong:1,peringkat:1,jumlahPeserta:1});
  assert.equal(h.pembahasan.length,4);assert.equal(h.pembahasan[2].pilihan,3);assert.equal(h.pembahasan[2].kunci,1);
  // Key correction re-scores: question 3's key becomes option 3 -> 3 right, 0 wrong = 12.
  await c.ok('PATCH',`/api/tryout-soal/${q.soal[2].id}`,{kunci:3});
  assert.equal((await s.ok('GET','/hasil')).skor,12);
  assert.equal((await c.req('PATCH',`/api/tryout-soal/${q.soal[2].id}`,{kunci:4})).status,400);
  // Reset with retake wipes the attempt.
  await c.ok('POST',`/api/tryout-peserta/${pa.id}/reset`,{ulang:true});
  const dd=await c.ok('GET',`/api/tryout/${id}`);
  assert.deepEqual({status:dd.peserta.find((p:any)=>p.id===pa.id).status,terkunci:dd.peserta.find((p:any)=>p.id===pa.id).terkunci},{status:'belum',terkunci:false});
  assert.equal(dd.sudahDikerjakan,false);
});

test('sections: per-section timer, early next, timeout chains, grace period, closing finishes everyone', async()=>{
  const {c,id,d,token}=await siapkan({bagian:[{judul:'TPS',durasiMenit:10},{judul:'TPA',durasiMenit:5}],soal:[2,2]});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const [x,y,z]=[new Siswa(token),new Siswa(token),new Siswa(token)];
  await x.masuk(d.peserta[0].id);await y.masuk(d.peserta[1].id);await z.masuk(d.peserta[2].id);
  await x.ok('POST','/mulai');await y.ok('POST','/mulai');
  const q1=await x.ok('GET','/soal');
  assert.deepEqual({ke:q1.bagian.ke,jumlah:q1.bagian.jumlah,judul:q1.bagian.judul},{ke:0,jumlah:2,judul:'TPS'});
  assert.equal(q1.soal.length,2);
  // x moves on early; section 1 questions are then locked.
  clock.set('2026-12-09T03:04:00Z');
  assert.deepEqual(await x.ok('POST','/lanjut',{ke:0}),{selesai:false});
  const q2=await x.ok('GET','/soal');
  assert.equal(q2.bagian.ke,1);assert.equal(q2.bagian.sisaDetik,300);assert.deepEqual(q2.soal.map((s:any)=>s.nomor),[3,4]);
  assert.equal((await x.req('PUT','/jawaban',{soalId:q1.soal[0].id,pilihan:1})).body.error,'WAKTU_HABIS');
  // y: section 1 runs out at 03:10; a section-1 answer 10 s late is still accepted (grace), 30 s late is not.
  clock.set('2026-12-09T03:10:10Z');
  await y.ok('PUT','/jawaban',{soalId:q1.soal[0].id,pilihan:1});
  const qy=await y.ok('GET','/soal');
  assert.equal(qy.bagian.ke,1,'section 2 already started at the deadline');assert.equal(qy.bagian.sisaDetik,290);
  await y.ok('PUT','/jawaban',{soalId:qy.soal[0].id,pilihan:1});
  clock.set('2026-12-09T03:10:30Z');
  assert.equal((await y.req('PUT','/jawaban',{soalId:q1.soal[1].id,pilihan:1})).body.error,'WAKTU_HABIS');
  assert.equal((await x.req('PUT','/jawaban',{soalId:'00000000-0000-4000-8000-000000000000',pilihan:1})).status,404);
  // x's last section ends 03:09 -> finished by the clock.
  assert.deepEqual(await x.ok('GET','/soal'),{selesai:true});
  assert.equal((await x.ok('GET')).saya.status,'selesai');
  // Results hidden until closed (default mode).
  assert.deepEqual(await x.ok('GET','/hasil'),{tampil:false,alasan:'menunggu_ditutup'});
  const det=await c.ok('GET',`/api/tryout/${id}`);
  assert.deepEqual(det.peserta.map((p:any)=>p.status).sort(),['belum','mengerjakan','selesai']);
  assert.equal(det.peserta.find((p:any)=>p.status==='selesai').selesaiPada,'2026-12-09T03:09:00.000Z');
  // Closing: y is finished now, z never started; nobody can start or pick a name any more.
  clock.set('2026-12-09T03:12:00Z');
  await c.ok('POST',`/api/tryout/${id}/tutup`);
  assert.deepEqual(await y.ok('GET','/soal'),{selesai:true});
  assert.equal((await z.req('POST','/mulai')).body.error,'TRYOUT_SUDAH_DITUTUP');
  assert.equal((await new Siswa(token).ok('GET')).peserta.length,0);
  const hasil=await c.ok('GET',`/api/tryout/${id}/hasil`);
  assert.equal(hasil.jumlahSoal,4);assert.equal(hasil.skorMaks,4);
  assert.deepEqual(hasil.peringkat.map((p:any)=>[p.nama,p.peringkat,p.skor,p.durasiDetik]),[['Siswa B',1,2,720],['Siswa A',2,0,540]]);
  assert.deepEqual(hasil.belumSelesai.map((p:any)=>[p.nama,p.status]),[['Siswa C','belum']]);
  assert.equal(hasil.analisis.length,4);
  assert.deepEqual(hasil.analisis[0],{...hasil.analisis[0],nomor:1,bagian:'TPS',topik:null,jumlahJawab:1,persenBenar:50,pilihan:[0,1,0,0],kosong:1});
  const hx=await x.ok('GET','/hasil');
  assert.equal(hx.tampil,true);assert.equal(hx.sementara,false);assert.equal(hx.peringkat,2);assert.equal(hx.jumlahPeserta,2);
  // Reopening is allowed.
  await c.ok('POST',`/api/tryout/${id}/buka`);
  assert.equal((await c.ok('GET',`/api/tryout/${id}`)).status,'dibuka');
});

test('visibility: hidden results and no explanations', async()=>{
  const {c,id,token,d}=await siapkan({extra:{tampilHasil:'tidak'}});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const s=new Siswa(token);await s.masuk(d.peserta[0].id);await s.ok('POST','/mulai');await s.ok('POST','/lanjut',{ke:0});
  await c.ok('POST',`/api/tryout/${id}/tutup`);
  assert.deepEqual(await s.ok('GET','/hasil'),{tampil:false,alasan:'disembunyikan'});
  await c.ok('PATCH',`/api/tryout/${id}`,{tampilHasil:'setelah_ditutup',tampilPembahasan:false});
  const h=await s.ok('GET','/hasil');
  assert.equal(h.tampil,true);assert.equal(h.pembahasan,null);assert.equal(h.kosong,4);assert.equal(h.nilai,0);
});

test('ranking: equal scores share a rank, faster first', ()=>{
  const b=(nama:string,skor:number,durasiDetik:number)=>({pesertaId:nama,muridId:nama,nama,benar:0,salah:0,kosong:0,skor,nilai:0,durasiDetik,selesaiPada:new Date()});
  const r=urutkanPeringkat([b('A',5,100),b('B',8,300),b('C',8,200),b('D',3,10)]);
  assert.deepEqual(r.map(x=>[x.nama,x.peringkat]),[['C',1],['B',1],['A',3],['D',4]]);
  const k=keadaan({mulai_pada:new Date(0),selesai_pada:null,bagian_ke:0,bagian_mulai_pada:new Date(0)},[{durasi_menit:1},{durasi_menit:2}],new Date(150_000));
  assert.deepEqual(k,{status:'mengerjakan',ke:1,mulai:new Date(60_000),akhir:new Date(180_000)});
});

test('option shuffle keeps original indexes; question shuffle covers all', async()=>{
  const {c,id,token,d}=await siapkan({soal:[6],extra:{acakSoal:true,acakOpsi:true,tampilHasil:'langsung'}});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const s=new Siswa(token);await s.masuk(d.peserta[0].id);await s.ok('POST','/mulai');
  const q=await s.ok('GET','/soal');
  assert.deepEqual(q.soal.map((x:any)=>x.id).sort(),d.bagian[0].soal.map((x:any)=>x.id).sort());
  for(const x of q.soal)assert.deepEqual(x.opsi.map((o:any)=>o.i).sort(),[0,1,2,3]);
  // Answering the original key index is right whatever the display position.
  for(const x of q.soal)await s.ok('PUT','/jawaban',{soalId:x.id,pilihan:1});
  await s.ok('POST','/lanjut',{ke:0});
  assert.equal((await s.ok('GET','/hasil')).nilai,100);
  assert.deepEqual((await s.ok('GET','/soal')),{selesai:true});
});

test('tutor sees only own tryouts and only students of own classes', async()=>{
  clock.set('2026-12-09T03:00:00Z');
  const o=await daftarLembaga(app,'bimbel');
  const tag=Math.random().toString(36).slice(2,8);
  const tutor=await o.ok('POST','/api/tim',{nama:'Tutor',email:`tt-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:1});
  const m1=await o.ok('POST','/api/murid',{nama:'Murid Tutor',wali:{nama:'W1',msisdn:nomor()}});
  const m2=await o.ok('POST','/api/murid',{nama:'Murid Lain',wali:{nama:'W2',msisdn:nomor()}});
  const kt=await o.ok('POST','/api/jadwal',{judul:'Kelas Tutor',hari:1,jamMulai:'10:00',muridIds:[m1.id],tutorId:tutor.id,berlakuMulai:'2026-12-01'});
  const ko=await o.ok('POST','/api/jadwal',{judul:'Kelas Owner',hari:2,jamMulai:'10:00',muridIds:[m2.id],berlakuMulai:'2026-12-01'});
  const ownerTo=await o.ok('POST','/api/tryout',{judul:'Punya owner'});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email:`tt-${tag}@contoh.id`,sandi:'rahasia-123'});
  const p=await t.ok('GET','/api/tryout-pilihan');
  assert.deepEqual(p.kelas.map((k:any)=>k.judul),['Kelas Tutor']);assert.deepEqual(p.murid.map((m:any)=>m.nama),['Murid Tutor']);
  assert.equal((await t.req('POST','/api/tryout',{judul:'X',jadwalIds:[ko.id]})).status,404);
  assert.equal((await t.req('POST','/api/tryout',{judul:'X',muridIds:[m2.id]})).status,404);
  const own=await t.ok('POST','/api/tryout',{judul:'Punya tutor',jadwalIds:[kt.id]});
  assert.deepEqual((await t.ok('GET','/api/tryout')).map((x:any)=>x.judul),['Punya tutor']);
  assert.equal((await t.req('GET',`/api/tryout/${ownerTo.id}`)).status,404);
  assert.equal((await o.ok('GET','/api/tryout')).length,2,'owner sees all');
  // The bank is shared; sharing results with guardians is for managers.
  await t.ok('POST','/api/bank-soal',{teks:'Q',opsi:['a','b'],kunci:0});
  assert.equal((await o.ok('GET','/api/bank-soal')).length,1);
  const d=await t.ok('GET',`/api/tryout/${own.id}`);
  await t.ok('POST',`/api/tryout/${own.id}/soal`,{bagianId:d.bagian[0].id,soal:SOAL(1)});
  await t.ok('POST',`/api/tryout/${own.id}/buka`);await t.ok('POST',`/api/tryout/${own.id}/tutup`);
  assert.equal((await t.req('POST',`/api/tryout/${own.id}/bagikan-hasil`)).body.error,'TIDAK_BERWENANG');
});

test('share results: portal shows them and WhatsApp queues one message per guardian', async()=>{
  const {c,id,token,d,murid}=await siapkan({extra:{tampilHasil:'langsung'}});
  await c.ok('POST','/api/wa-sambung');await c.ok('GET','/api/wa');
  clock.set('2026-12-09T03:01:00Z');
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const s=new Siswa(token);await s.masuk(d.peserta[0].id);await s.ok('POST','/mulai');
  const q=await s.ok('GET','/soal');
  for(const x of q.soal)await s.ok('PUT','/jawaban',{soalId:x.id,pilihan:1});
  await s.ok('POST','/lanjut',{ke:0});
  assert.equal((await c.req('POST',`/api/tryout/${id}/bagikan-hasil`)).body.error,'TRYOUT_BELUM_DITUTUP');
  await c.ok('POST',`/api/tryout/${id}/tutup`);
  const m=murid.find(x=>x.id===d.peserta[0].muridId);
  const wali=await c.ok('GET',`/api/wali/${m.waliId}`);
  const portalToken=wali.tautanPortal.split('/w/')[1];
  const publik=new Client(app);
  const sebelum=await publik.ok('GET',`/api/publik/wali/${portalToken}`);
  assert.deepEqual(sebelum.murid[0].tryout,[],'not shared yet');
  await c.ok('POST',`/api/tryout/${id}/bagikan-hasil`);
  const p=await publik.ok('GET',`/api/publik/wali/${portalToken}`);
  assert.equal(p.murid[0].tryout.length,1);
  assert.deepEqual({judul:p.murid[0].tryout[0].judul,nilai:p.murid[0].tryout[0].nilai,peringkat:p.murid[0].tryout[0].peringkat,jumlahPeserta:p.murid[0].tryout[0].jumlahPeserta},
    {judul:'TO Matematika',nilai:100,peringkat:1,jumlahPeserta:1});
  const l=(await db.query(`SELECT l.id,l.nama,l.zona_waktu AS zona,l.kontak_msisdn AS kontak,l.demo,l.bahasa_wali AS "bahasaWali",p.terhubung_pertama_pada AS "terhubungPertama"
    FROM lembaga l JOIN perangkat_wa p ON p.lembaga_id=l.id WHERE l.id=(SELECT lembaga_id FROM tryout WHERE id=$1)`,[id])).rows[0];
  const calon=(await kumpulkanCalon(db,l,clock.now(),'https://les.test')).filter(x=>x.pemicu==='tryout');
  assert.equal(calon.length,1);
  assert.equal(calon[0]!.kunci,`tryout:${d.peserta[0].id}`);
  assert.match(calon[0]!.teks!,/hasil tryout TO Matematika untuk Siswa A: nilai 100, peringkat 1 dari 1 peserta\. Detail: https:\/\/les\.test\/w\//);
  // 37 hours later the event is too old to message.
  clock.set('2026-12-10T16:30:00Z');
  assert.equal((await kumpulkanCalon(db,l,clock.now(),'https://les.test')).filter(x=>x.pemicu==='tryout').length,0);
});

test('foreign ids in the body are rejected with 404', async()=>{
  const a=await siapkan();
  const b=await siapkan();
  const bank=await a.c.ok('POST','/api/bank-soal',{teks:'A?',opsi:['1','2'],kunci:0});
  const kasus:Array<[string,string,unknown]>=[
    ['POST','/api/tryout',{judul:'X',jadwalIds:[a.kelas.id]}],
    ['POST','/api/tryout',{judul:'X',muridIds:[a.murid[0].id]}],
    ['PATCH',`/api/tryout/${b.id}`,{muridIds:[a.murid[0].id]}],
    ['PATCH',`/api/tryout/${b.id}`,{bagian:[{id:a.d.bagian[0].id,judul:'X',durasiMenit:5}]}],
    ['POST',`/api/tryout/${b.id}/soal`,{bagianId:a.d.bagian[0].id,soal:SOAL(1)}],
    ['POST',`/api/tryout/${b.id}/impor-soal`,{bagianId:a.d.bagian[0].id,baris:[{teks:'X',a:'1',b:'2',kunci:'A'}]}],
    ['POST',`/api/tryout/${b.id}/ambil-bank`,{bagianId:b.d.bagian[0].id,soalIds:[bank.id]}],
  ];
  for(const [m,u,body] of kasus){
    const r=await b.c.req(m,u,body);
    assert.equal(r.status,404,`${m} ${u} ${JSON.stringify(body)} -> ${r.status} ${JSON.stringify(r.body)}`);
  }
  // A student of tryout A cannot use a participant id of tryout B.
  await a.c.ok('POST',`/api/tryout/${a.id}/buka`);
  assert.equal((await new Siswa(a.token).req('POST','/masuk',{pesertaId:b.d.peserta[0].id})).status,404);
  assert.equal((await new Siswa('x'.repeat(22)).req('GET')).status,404);
});

test('review fixes: stale /lanjut is a no-op, no score or key inside the answer grace, empty section blocks start, short names', async()=>{
  const {c,id,d,token}=await siapkan({bagian:[{judul:'S1',durasiMenit:10},{judul:'S2',durasiMenit:5}],soal:[2,2],extra:{tampilHasil:'langsung'}});
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const info=await new Siswa(token).ok('GET');
  assert.deepEqual(info.peserta.map((p:any)=>p.nama),['Siswa A','Siswa B','Siswa C'],'first name + initial only');
  const s=new Siswa(token);await s.masuk(d.peserta[0].id);await s.ok('POST','/mulai');
  // Section 1 ran out while the student was confirming "next section": section 2 must not be skipped.
  clock.set('2026-12-09T03:10:05Z');
  assert.deepEqual(await s.ok('POST','/lanjut',{ke:0}),{selesai:false});
  const q=await s.ok('GET','/soal');
  assert.equal(q.bagian.ke,1);assert.equal(q.bagian.sisaDetik,295);
  // Last deadline 03:15. Inside the 20 s grace an answer is still accepted, so no score or key yet.
  clock.set('2026-12-09T03:15:05Z');
  assert.deepEqual(await s.ok('GET','/hasil'),{tampil:false,alasan:'belum_selesai'});
  await s.ok('PUT','/jawaban',{soalId:q.soal[0].id,pilihan:1});
  assert.equal((await c.ok('GET',`/api/tryout/${id}/hasil`)).peringkat.length,0,'not ranked inside the grace either');
  clock.set('2026-12-09T03:15:30Z');
  assert.equal((await s.req('PUT','/jawaban',{soalId:q.soal[1].id,pilihan:1})).body.error,'WAKTU_HABIS');
  const h=await s.ok('GET','/hasil');
  assert.equal(h.tampil,true);assert.equal(h.benar,1);
  // A section emptied after opening (nobody else started yet would be the case in a fresh tryout).
  const x=await siapkan({bagian:[{judul:'S1',durasiMenit:10},{judul:'S2',durasiMenit:5}],soal:[1,1]});
  await x.c.ok('POST',`/api/tryout/${x.id}/buka`);
  await x.c.ok('DELETE',`/api/tryout-soal/${x.d.bagian[1].soal[0].id}`);
  const y=new Siswa(x.token);await y.masuk(x.d.peserta[0].id);
  assert.equal((await y.req('POST','/mulai')).body.error,'TRYOUT_KOSONG');
});

test('short names stay distinguishable', ()=>{
  assert.deepEqual(namaPendek(['Andi Saputra','Bunga','Andi Setiawan','Andi Saputra','Citra Dewi Lestari']),
    ['Andi Saputra (1)','Bunga','Andi Set.','Andi Saputra (2)','Citra L.']);
});

test('404s for stale ids on a valid tryout link do not count as token guessing', async()=>{
  const {c,id,d,token}=await siapkan();
  await c.ok('POST',`/api/tryout/${id}/buka`);
  const s=new Siswa(token);await s.masuk(d.peserta[0].id);await s.ok('POST','/mulai');
  for(let i=0;i<60;i++)assert.equal((await s.req('PUT','/jawaban',{soalId:'00000000-0000-4000-8000-000000000000',pilihan:1})).status,404);
  assert.equal((await s.req('GET')).status,200,'the school IP is not locked out');
});

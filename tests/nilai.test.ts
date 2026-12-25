import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { freshDb,testApi,daftarLembaga,Client } from './helpers.js';
import { bacaAngka,bacaDaftarNama,bacaTempel,hitungNilai,kunciNama,type SkemaHitung,type SelNilai } from '../packages/shared/src/nilai.js';
import { buatXlsx,namaKolom,Rumus } from '../packages/modules/src/xlsx.js';
import { buatDemo,hapusLembaga } from '../packages/modules/src/demo.js';

const db=await freshDb();
const {app,clock}=testApi(db);
const bayar=testApi(db,{berbayar:true});
await Promise.all([app.ready(),bayar.app.ready()]);
after(()=>db.end());

// ---------- The calculation ----------
const skema=(komponen:Array<[bobot:number,jumlah:number,dihitung?:boolean,maks?:number]>,lain:Partial<SkemaHitung>={}):SkemaHitung=>({kkm:75,ambang:{a:90,b:80,c:70},aturanRemedial:'maks_kkm',
  komponen:komponen.map(([bobot,n,dihitung=true,maks=100],i)=>({id:`k${i}`,nama:`K${i}`,bobot,dihitung,penilaian:Array.from({length:n},(_,j)=>({id:`${i}.${j}`,nama:`P${j}`,maks}))})),...lain});
const isi=(x:Record<string,number|[number,number]|null>)=>(id:string):SelNilai|undefined=>{
  const v=x[id];
  return v===undefined?undefined:Array.isArray(v)?{nilai:v[0],remedial:v[1]}:{nilai:v,remedial:null};
};
const lima=skema([[20,1],[20,1],[10,1],[20,1],[30,1]]);

test('the worked example: 80, 75, 90, 78, 84 at 20/20/10/20/30 is 80.8, so 81',()=>{
  const h=hitungNilai(lima,isi({'0.0':80,'1.0':75,'2.0':90,'3.0':78,'4.0':84}));
  assert.equal(h.mentah,80.8);assert.equal(h.akhir,81);assert.equal(h.predikat,'B');assert.equal(h.tuntas,true);assert.equal(h.lengkap,true);
  assert.deepEqual(h.komponen.map(k=>k.poin),[16,15,9,15.6,25.2]);
  assert.deepEqual(h.komponen[0]!.butir[0],{id:'0.0',nama:'P0',maks:100,nilai:80,remedial:null,dipakai:80});
});

test('exact halves round up, where binary floating point rounds down',()=>{
  // Every pair of weights and whole grades whose exact result ends in .5, against integer arithmetic.
  let setengah=0;
  for(let w=5;w<100;w+=5)for(let a=60;a<=100;a++)for(let b=60;b<=100;b+=3){
    const seratus=a*w+b*(100-w);
    const h=hitungNilai(skema([[w,1],[100-w,1]]),isi({'0.0':a,'1.0':b}));
    assert.equal(h.akhir,Math.floor((seratus+50)/100),`${a}*${w}+${b}*${100-w}`);
    if(seratus%100===50)setengah++;
  }
  assert.ok(setengah>100);
  // 1.005 style: decimals in the grade and in the weight.
  assert.equal(hitungNilai(skema([[33.33,1],[66.67,1]]),isi({'0.0':80.5,'1.0':80.5})).akhir,81);
  // Just below a half stays below, also in what is displayed.
  const h=hitungNilai(skema([[99.99,1],[0.01,1]]),isi({'0.0':80.5,'1.0':0}));
  assert.equal(h.akhir,80);assert.equal(h.mentah,80.49);
});

test('averages of thirds are not rounded before the weights are applied',()=>{
  const h=hitungNilai(skema([[50,3],[50,3]]),isi({'0.0':80,'0.1':80,'0.2':81,'1.0':80,'1.1':80,'1.2':82}));
  assert.equal(h.komponen[0]!.rata,80.33);assert.equal(h.komponen[1]!.rata,80.67);
  assert.equal(h.mentah,80.5);assert.equal(h.akhir,81);
});

test('empty is never zero: the result is incomplete, says how much is missing, and nothing is reweighted',()=>{
  const h=hitungNilai(lima,isi({'0.0':80,'1.0':75,'2.0':null,'3.0':78}));
  assert.equal(h.akhir,null);assert.equal(h.mentah,null);assert.equal(h.predikat,null);assert.equal(h.tuntas,null);
  assert.equal(h.alasan,'kosong');assert.equal(h.kosong,2);
  const nol=hitungNilai(lima,isi({'0.0':0,'1.0':0,'2.0':0,'3.0':0,'4.0':0}));
  assert.equal(nol.akhir,0);assert.equal(nol.predikat,'D');assert.equal(nol.lengkap,true);
  // One missing test out of three: the average shown is provisional and the component gives no points.
  const s=hitungNilai(skema([[100,3]]),isi({'0.0':80,'0.1':90}));
  assert.equal(s.komponen[0]!.rata,85);assert.equal(s.komponen[0]!.poin,null);assert.equal(s.akhir,null);assert.equal(s.kosong,1);
  // A counting component without any assessment is missing too.
  assert.equal(hitungNilai(skema([[50,1],[50,0]]),isi({'0.0':80})).kosong,1);
});

test('components that do not count never change or block the result',()=>{
  const s=skema([[0,2,false],[60,1],[40,1]]);
  const h=hitungNilai(s,isi({'0.0':10,'1.0':80,'2.0':90}));
  assert.equal(h.akhir,84);assert.equal(h.komponen[0]!.rata,10);assert.equal(h.komponen[0]!.poin,null);
});

test('weights that do not total exactly 100 give no final grade',()=>{
  for(const [a,b,total] of [[50,40,90],[60,50,110],[33.33,66.66,99.99]] as const){
    const h=hitungNilai(skema([[a,1],[b,1]]),isi({'0.0':80,'1.0':80}));
    assert.equal(h.akhir,null);assert.equal(h.alasan,'bobot');assert.equal(h.totalBobot,total);
  }
  assert.equal(hitungNilai(skema([[33.3,1],[33.3,1],[33.4,1]]),isi({'0.0':80,'1.0':80,'2.0':80})).akhir,80);
});

test('other maximums are scaled to 100; remedial keeps both numbers and never makes a grade worse',()=>{
  const satu=(v:number|[number,number],maks=100,aturan:'maks_kkm'|'penuh'='maks_kkm')=>hitungNilai(skema([[100,1,true,maks]],{aturanRemedial:aturan}),isi({'0.0':v}));
  assert.equal(satu(18,20).akhir,90);
  assert.equal(satu(1,3).mentah,33.33);
  const r=satu([50,95]);
  assert.equal(r.akhir,75);assert.equal(r.komponen[0]!.butir[0]!.nilai,50);assert.equal(r.komponen[0]!.butir[0]!.remedial,95);assert.equal(r.tuntas,true);
  assert.equal(satu([50,95],100,'penuh').akhir,95);
  assert.equal(satu([50,60]).akhir,60);
  assert.equal(satu([60,40]).akhir,60);
  assert.equal(satu([85,90]).akhir,85,'a grade above the passing grade is not pulled down to it');
  assert.equal(satu([10,18],20).akhir,75);
});

test('predicate boundaries',()=>{
  const p=(n:number)=>hitungNilai(skema([[100,1]]),isi({'0.0':n})).predikat;
  assert.deepEqual([100,90,89.5,89.49,80,79,70,69].map(p),['A','A','A','B','B','C','C','D']);
});

test('reading typed grades, pasted blocks and pasted names',()=>{
  assert.deepEqual(['80','80,5','80.25',' 7 ','','-','101','80.123','abc','-5','1e2','8 0'].map(s=>bacaAngka(s,100)),[80,80.5,80.25,7,null,null,undefined,undefined,undefined,undefined,undefined,undefined]);
  assert.deepEqual(bacaTempel('80\t90\r\n\t70\r\n'),[['80','90'],['','70']]);
  const nama=(teks:string)=>bacaDaftarNama(teks).nama;
  assert.deepEqual(nama('Nama\n1. Andi  Saputra\n2) Budi\n\n  Citra Dewi \n3 Dodi').map(x=>x.nama),['Andi Saputra','Budi','Citra Dewi','Dodi']);
  assert.deepEqual(nama('1\t10023\tAndi\t0098765432\n2\t10024\tBudi\t'),[{nama:'Andi',nis:'10023',nisn:'0098765432'},{nama:'Budi',nis:'10024',nisn:null}]);
  assert.deepEqual(nama('No\tNama Siswa\tNIS\n1\tAndi\t7001'),[{nama:'Andi',nis:'7001',nisn:null}]);
  // A heading written another way is still one; anything that only looks like a heading is asked about.
  assert.deepEqual(bacaDaftarNama('NAMA-SISWA\nAndi').nama.map(x=>x.nama),['Andi']);
  assert.deepEqual(bacaDaftarNama('\nNama\nAndi').nama.map(x=>x.nama),['Andi']);
  for(const awal of ['Nama Santri','Daftar siswa 7A','No\tPeserta\tNIS','Kelas 7A']){
    const h=bacaDaftarNama(`${awal}\n1\tAndi\t7001\n2\tBudi\t7002`);
    assert.equal(h.tanya,awal.split('\t').join(', '),awal);
    assert.deepEqual(bacaDaftarNama(`${awal}\n1\tAndi\t7001\n2\tBudi\t7002`,[true]).nama.map(x=>x.nama),['Andi','Budi'],awal);
    assert.equal(bacaDaftarNama(`${awal}\n1\tAndi\t7001\n2\tBudi\t7002`,[false]).nama.length,3,awal);
  }
  assert.equal(bacaDaftarNama('Angkatan 2026\n1. Andi\n2. Budi').tanya,'Angkatan 2026','the only row without a number');
  // A title above the real heading.
  assert.equal(bacaDaftarNama('SMP Contoh\nNo\tNama\n1\tAndi').tanya,'SMP Contoh');
  assert.deepEqual(bacaDaftarNama('SMP Contoh\nNo\tNama\n1\tAndi',[true]),{nama:[{nama:'Andi',nis:null,nisn:null}],judul:['SMP Contoh','No, Nama'],tanya:null});
  assert.equal(bacaDaftarNama('Andi Saputra\nBudi\nCitra').tanya,null);
  assert.equal(bacaDaftarNama('Siswanto\nBudi').tanya,null);
  assert.equal(kunciNama("  Siti  Nur'aini, S. "),kunciNama('siti nur aini s'));
});

// ---------- API ----------
type C=Awaited<ReturnType<typeof daftarLembaga>>;
async function kelasBaru(c:C,siswa=['Andi Saputra','Budi Santoso','Citra Dewi'],skema:string='tradisional') {
  const {id}=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1});
  if(siswa.length)await c.ok('POST',`/api/kelas-nilai/${id}/siswa`,{siswa:siswa.map(nama=>({nama}))});
  await c.ok('POST',`/api/kelas-nilai/${id}/mapel`,{nama:['Matematika'],kkm:75,skema});
  const k=await c.ok('GET',`/api/kelas-nilai/${id}`);
  return {id:id as string,k,m:k.mapel[0],p:k.mapel[0].komponen.flatMap((x:any)=>x.penilaian.map((y:any)=>y.id)) as string[],s:k.siswa.map((x:any)=>x.id) as string[]};
}
const simpan=(c:C,mapel:string,sel:unknown[],lain={})=>c.req('PUT',`/api/mapel-nilai/${mapel}/nilai`,{sel,...lain});

test('templates: weights total 100, and daily work does not count in the summative one',async()=>{
  const c=await daftarLembaga(app);
  for(const [nama,n,dihitung] of [['tradisional',5,5],['sumatif',4,2],['ujian',6,6]] as const){
    const {m}=await kelasBaru(c,[],nama);
    assert.equal(m.komponen.length,n);
    const h=m.komponen.filter((k:any)=>k.dihitung);
    assert.equal(h.length,dihitung);assert.equal(h.reduce((a:number,k:any)=>a+k.bobot,0),100);
    assert.ok(m.komponen.every((k:any)=>k.penilaian.length===1));
  }
});

test('roster: 32 names at once in order, edit, reorder, remove; it does not count as students',async()=>{
  const c=await daftarLembaga(bayar.app);
  const nama=Array.from({length:32},(_,i)=>`Siswa ${i+1}`);
  const {id,s}=await kelasBaru(c,nama);
  assert.deepEqual((await c.ok('GET',`/api/kelas-nilai/${id}`)).siswa.map((x:any)=>x.nama),nama);
  assert.equal((await c.ok('GET','/api/saya')).pemakaian.muridAktif,0);
  await c.ok('PATCH',`/api/siswa-nilai/${s[0]}`,{nama:'Zaki',nis:'101',nisn:''});
  await c.ok('PUT',`/api/kelas-nilai/${id}/urutan`,{siswaIds:[...s].reverse()});
  let k=await c.ok('GET',`/api/kelas-nilai/${id}`);
  assert.equal(k.siswa[31].nama,'Zaki');assert.equal(k.siswa[31].nis,'101');assert.equal(k.siswa[31].nisn,null);
  assert.equal((await c.req('PUT',`/api/kelas-nilai/${id}/urutan`,{siswaIds:s.slice(1)})).body.error,'DAFTAR_BERUBAH');
  await c.ok('DELETE',`/api/siswa-nilai/${s[1]}`);
  k=await c.ok('GET',`/api/kelas-nilai/${id}`);
  assert.equal(k.siswa.length,31);
  assert.equal((await c.req('POST',`/api/kelas-nilai/${id}/siswa`,{siswa:Array.from({length:70},()=>({nama:'X'}))})).body.error,'SISWA_TERLALU_BANYAK');
});

test('a student with grades leaves the roster but the facts stay; without grades the row is gone',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  await c.ok('DELETE',`/api/siswa-nilai/${s[0]}`);
  await c.ok('DELETE',`/api/siswa-nilai/${s[1]}`);
  const r=await db.query('SELECT id,keluar_pada FROM siswa_nilai WHERE id=ANY($1::uuid[])',[[s[0],s[1]]]);
  assert.equal(r.rowCount,1);assert.ok(r.rows[0].keluar_pada);
  const l=await c.ok('GET',`/api/mapel-nilai/${m.id}/lembar`);
  assert.equal(l.siswa.length,1);assert.deepEqual(l.sel,[]);
  assert.equal((await c.req('PATCH',`/api/siswa-nilai/${s[0]}`,{nama:'X'})).status,404);
  assert.equal((await c.req('DELETE',`/api/kelas-nilai/${id}`)).body.error,'KELAS_ADA_NILAI');
});

test('bulk save, history, clearing a cell, and invalid values',async()=>{
  const c=await daftarLembaga(app);
  const {m,p,s}=await kelasBaru(c);
  const sel=p.flatMap(penilaianId=>s.map((siswaId,i)=>({penilaianId,siswaId,nilai:70+i+0.5,versi:0})));
  const r=await simpan(c,m.id,sel);
  assert.equal(r.status,200);assert.equal(r.body.tersimpan.length,15);assert.deepEqual(r.body.bentrok,[]);
  await simpan(c,m.id,[{penilaianId:p[0],siswaId:s[0],nilai:60,remedial:80,versi:1}]);
  await simpan(c,m.id,[{penilaianId:p[0],siswaId:s[0],nilai:null,versi:2}]);
  const l=await c.ok('GET',`/api/mapel-nilai/${m.id}/lembar`);
  assert.deepEqual(l.sel.find((x:any)=>x.penilaianId===p[0]&&x.siswaId===s[0]),{penilaianId:p[0],siswaId:s[0],nilai:null,remedial:null,versi:3});
  const h=await c.ok('GET',`/api/mapel-nilai/${m.id}/riwayat`);
  assert.equal(h.length,17);
  assert.deepEqual([h[0].nilaiLama,h[0].nilaiBaru,h[0].remedialLama,h[0].remedialBaru,h[0].siswa],[60,null,80,null,'Andi Saputra']);
  assert.match(h[0].oleh,/^Owner/);assert.equal(new Date(h[0].pada).toISOString(),clock.now().toISOString());
  await assert.rejects(db.query('UPDATE riwayat_nilai SET nilai_baru=100'));
  await assert.rejects(db.query('DELETE FROM riwayat_nilai'));
  for(const x of [{nilai:1001},{nilai:-1},{nilai:80.123},{nilai:null,remedial:80},{nilai:'80'}]){
    const q=await simpan(c,m.id,[{penilaianId:p[1],siswaId:s[0],versi:1,...x}]);
    assert.equal(q.status,400,JSON.stringify(x));
  }
  const dobel={penilaianId:p[1],siswaId:s[0],nilai:1,versi:1};
  assert.equal((await simpan(c,m.id,[dobel,dobel])).status,400);
});

test('two people editing: a cell that changed since it was loaded is returned, the rest is saved; a retry is not a conflict',async()=>{
  const c=await daftarLembaga(app);
  const {m,p,s}=await kelasBaru(c);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  const r=await simpan(c,m.id,[{penilaianId:p[0],siswaId:s[0],nilai:70,versi:0},{penilaianId:p[0],siswaId:s[1],nilai:71,versi:0}]);
  assert.deepEqual(r.body.bentrok,[{penilaianId:p[0],siswaId:s[0],nilai:80,remedial:null,versi:1}]);
  assert.deepEqual(r.body.tersimpan,[{penilaianId:p[0],siswaId:s[1],versi:1}]);
  // The answer to the first save got lost and it is sent again.
  const ulang=await simpan(c,m.id,[{penilaianId:p[0],siswaId:s[1],nilai:71,versi:0}]);
  assert.deepEqual(ulang.body,{tersimpan:[{penilaianId:p[0],siswaId:s[1],versi:1}],bentrok:[],ditolak:[]});
  // Ten at the same moment with different values: exactly one wins.
  const balap=await Promise.all(Array.from({length:10},(_,i)=>simpan(c,m.id,[{penilaianId:p[1],siswaId:s[2],nilai:50+i,versi:0}])));
  assert.equal(balap.filter(x=>x.body.tersimpan.length===1).length,1);
  assert.equal(balap.filter(x=>x.body.bentrok.length===1).length,9);
  assert.equal((await db.query('SELECT 1 FROM riwayat_nilai WHERE penilaian_id=$1 AND siswa_id=$2',[p[1],s[2]])).rowCount,1);
});

test('a removed student or assessment in a batch: the rest is saved, the dead cells are returned, a stranger is still a 404',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c);
  const lain=await kelasBaru(c);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  await c.ok('DELETE',`/api/siswa-nilai/${s[0]}`); // has a grade: only leaves the roster
  await c.ok('DELETE',`/api/siswa-nilai/${s[1]}`); // has none: the row is gone
  await c.ok('DELETE',`/api/penilaian/${p[1]}`);
  const sel=[[p[0],s[0]],[p[0],s[1]],[p[1],s[2]],[p[2],s[2]]].map(([penilaianId,siswaId])=>({penilaianId,siswaId,nilai:70,versi:0}));
  const r=await simpan(c,m.id,sel);
  assert.equal(r.status,200);
  assert.deepEqual(r.body.tersimpan,[{penilaianId:p[2],siswaId:s[2],versi:1}]);
  assert.deepEqual(r.body.ditolak.map((x:any)=>[x.penilaianId,x.siswaId,x.alasan]),[[p[0],s[0],'hilang'],[p[0],s[1],'hilang'],[p[1],s[2],'hilang']]);
  const catatan={sikapPredikat:'A',sikapDeskripsi:null,sakit:1,izin:null,alpa:null,ekskul:[],catatan:null,versi:0};
  const q=await c.ok('PUT',`/api/kelas-nilai/${id}/catatan`,{catatan:[s[1],s[2]].map(siswaId=>({siswaId,...catatan}))});
  assert.deepEqual(q,{tersimpan:[{siswaId:s[2],versi:1}],bentrok:[],ditolak:[{siswaId:s[1],alasan:'hilang'}]});
  // Cells of another class, or of nobody, are not "removed".
  for(const x of [{penilaianId:lain.p[0],siswaId:s[2]},{penilaianId:p[2],siswaId:lain.s[0]},{penilaianId:p[2],siswaId:'00000000-0000-4000-8000-000000000000'}])
    assert.equal((await simpan(c,m.id,[{...x,nilai:70,versi:0}])).status,404);
});

test('components: weights, new and removed ones; one with grades needs a confirmation',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c);
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  const [a,...sisa]=m.komponen.map((k:any)=>({id:k.id,nama:k.nama,bobot:k.bobot,dihitung:k.dihitung}));
  const tanpaA=[...sisa,{nama:'Proyek',bobot:20,dihitung:true}];
  const r=await c.req('PUT',`/api/mapel-nilai/${m.id}/komponen`,{komponen:tanpaA});
  assert.equal(r.body.error,'KOMPONEN_ADA_NILAI');assert.deepEqual(r.body.detail.komponen,[a.nama]);
  assert.deepEqual(await c.ok('PUT',`/api/mapel-nilai/${m.id}/komponen`,{komponen:tanpaA,hapusBerisi:true}),{totalBobot:100});
  const k=(await c.ok('GET',`/api/kelas-nilai/${id}`)).mapel[0].komponen;
  assert.equal(k.length,5);assert.equal(k[4].nama,'Proyek');assert.equal(k[4].penilaian.length,1);
  assert.deepEqual((await c.ok('GET',`/api/mapel-nilai/${m.id}/lembar`)).sel,[]);
  assert.equal((await db.query('SELECT 1 FROM nilai WHERE penilaian_id=$1',[p[0]])).rowCount,1);
});

test('assessments: add, rename, maximum below a grade is refused, remove; subject removal',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,s}=await kelasBaru(c);
  const {id:pid}=await c.ok('POST',`/api/komponen-nilai/${m.komponen[1].id}/penilaian`,{nama:'UH 2',tanggal:'2026-09-01',maks:20});
  assert.deepEqual((await simpan(c,m.id,[{penilaianId:pid,siswaId:s[0],nilai:21,versi:0}])).body,{tersimpan:[],bentrok:[],ditolak:[{penilaianId:pid,siswaId:s[0],alasan:'maks'}]});
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:pid,siswaId:s[0],nilai:18,versi:0}]});
  assert.equal((await c.req('PATCH',`/api/penilaian/${pid}`,{maks:10})).body.error,'MAKS_DI_BAWAH_NILAI');
  await c.ok('PATCH',`/api/penilaian/${pid}`,{nama:'UH dua',tanggal:null});
  const x=(await c.ok('GET',`/api/kelas-nilai/${id}`)).mapel[0].komponen[1].penilaian[1];
  assert.deepEqual([x.nama,x.tanggal,x.maks],['UH dua',null,20]);
  await c.ok('DELETE',`/api/penilaian/${pid}`);
  assert.equal((await c.req('PATCH',`/api/penilaian/${pid}`,{nama:'X'})).status,404);
  await c.ok('DELETE',`/api/mapel-nilai/${m.id}`);
  assert.equal((await c.req('GET',`/api/mapel-nilai/${m.id}/lembar`)).status,404);
  assert.deepEqual((await c.ok('GET',`/api/kelas-nilai/${id}`)).mapel,[]);
});

test('next term: a class copied from another takes the roster and scheme but no grades',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c);
  await c.ok('PATCH',`/api/kelas-nilai/${id}`,{ambang:{a:95,b:85,c:75},waliKelas:'Bu Sari'});
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  const b=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:2,salinDari:id});
  const k=await c.ok('GET',`/api/kelas-nilai/${b.id}`);
  assert.deepEqual(k.siswa.map((x:any)=>x.nama),['Andi Saputra','Budi Santoso','Citra Dewi']);
  assert.deepEqual(k.mapel[0].komponen.map((x:any)=>x.bobot),[20,20,10,20,30]);
  assert.deepEqual(k.ambang,{a:95,b:85,c:75});assert.equal(k.waliKelas,'Bu Sari');
  assert.deepEqual((await c.ok('GET',`/api/mapel-nilai/${k.mapel[0].id}/lembar`)).sel,[]);
});

test('access: a tutor works only in assigned classes and cannot create, publish, assign or link',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c);
  const lain=await kelasBaru(c);
  const email=`t-${Date.now()}@contoh.id`;
  const t=await c.ok('POST','/api/tim',{nama:'Tutor',email,sandi:'rahasia-123',peran:'tutor',tarifSesi:0});
  const tutor=new Client(app);
  await tutor.ok('POST','/api/auth/masuk',{email,sandi:'rahasia-123'});
  assert.deepEqual(await tutor.ok('GET','/api/kelas-nilai'),[]);
  assert.equal((await tutor.req('GET',`/api/mapel-nilai/${m.id}/lembar`)).status,404);
  await c.ok('PUT',`/api/kelas-nilai/${id}/tutor`,{tutorIds:[t.id]});
  assert.deepEqual((await tutor.ok('GET','/api/kelas-nilai')).map((k:any)=>k.id),[id]);
  await tutor.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}]});
  for(const [metode,url,body,status] of [
    ['GET',`/api/kelas-nilai/${lain.id}`,undefined,404],
    ['PUT',`/api/mapel-nilai/${lain.m.id}/nilai`,{sel:[{penilaianId:lain.p[0],siswaId:lain.s[0],nilai:80,versi:0}]},404],
    ['PATCH',`/api/siswa-nilai/${lain.s[0]}`,{nama:'X'},404],
    ['GET',`/api/kelas-nilai/${lain.id}/ekspor`,undefined,404],
    ['POST','/api/kelas-nilai',{nama:'X',tahunAjaran:'2026/2027',semester:1},403],
    ['PATCH',`/api/kelas-nilai/${id}`,{nama:'X'},403],
    ['DELETE',`/api/kelas-nilai/${id}`,undefined,403],
    ['PUT',`/api/kelas-nilai/${id}/tutor`,{tutorIds:[]},403],
    ['POST',`/api/kelas-nilai/${id}/terbit`,{izinkanBelumLengkap:true},403],
    ['PATCH',`/api/siswa-nilai/${s[0]}`,{muridId:null},403],
    // The roster and everything that decides how a grade counts.
    ['PATCH',`/api/siswa-nilai/${s[0]}`,{nama:'X'},403],
    ['DELETE',`/api/siswa-nilai/${s[0]}`,undefined,403],
    ['POST',`/api/siswa-nilai/${s[0]}/tarik`,undefined,403],
    ['POST',`/api/kelas-nilai/${id}/siswa`,{siswa:[{nama:'X'}]},403],
    ['PUT',`/api/kelas-nilai/${id}/urutan`,{siswaIds:s},403],
    ['POST',`/api/kelas-nilai/${id}/mapel`,{nama:['X']},403],
    ['PATCH',`/api/mapel-nilai/${m.id}`,{kkm:10},403],
    ['DELETE',`/api/mapel-nilai/${m.id}`,undefined,403],
    ['PUT',`/api/mapel-nilai/${m.id}/komponen`,{komponen:[{nama:'X',bobot:100,dihitung:true}]},403],
    ['POST',`/api/komponen-nilai/${m.komponen[0].id}/penilaian`,{nama:'X'},403],
    ['PATCH',`/api/penilaian/${p[0]}`,{maks:10},403],
    ['DELETE',`/api/penilaian/${p[0]}`,undefined,403],
    // What is theirs.
    ['PUT',`/api/kelas-nilai/${id}/catatan`,{catatan:[{siswaId:s[0],sikapPredikat:'A',sikapDeskripsi:null,sakit:null,izin:null,alpa:null,ekskul:[],catatan:null,versi:0}]},200],
    ['PUT',`/api/siswa-nilai/${s[0]}/deskripsi`,{mapelId:m.id,teks:'Baik.'},200],
    ['GET',`/api/kelas-nilai/${id}/ekspor`,undefined,200],
  ] as const)assert.equal((await tutor.req(metode,url,body)).status,status,`${metode} ${url}`);
  await c.ok('PUT',`/api/kelas-nilai/${id}/tutor`,{tutorIds:[]});
  assert.equal((await tutor.req('GET',`/api/kelas-nilai/${id}`)).status,404);
});

test('plan: one active class on the free plan with billing on; archiving makes room; no limit otherwise',async()=>{
  const c=await daftarLembaga(bayar.app);
  const {id,m,p,s}=await kelasBaru(c);
  const baru={nama:'7B',tahunAjaran:'2026/2027',semester:1};
  const r=await c.req('POST','/api/kelas-nilai',baru);
  assert.equal(r.status,403);assert.deepEqual(r.body,{error:'BATAS_KELAS_NILAI',detail:{batas:1,paket:'gratis'}});
  await c.ok('PATCH',`/api/kelas-nilai/${id}`,{aktif:false});
  // Archived: readable, not writable.
  assert.equal((await simpan(c,m.id,[{penilaianId:p[0],siswaId:s[0],nilai:80,versi:0}])).body.error,'KELAS_DIARSIPKAN');
  await c.ok('GET',`/api/mapel-nilai/${m.id}/lembar`);
  const dua=await Promise.all([c.req('POST','/api/kelas-nilai',baru),c.req('POST','/api/kelas-nilai',baru)]);
  assert.deepEqual(dua.map(x=>x.status).sort(),[200,403]);
  assert.equal((await c.req('PATCH',`/api/kelas-nilai/${id}`,{aktif:true})).body.error,'BATAS_KELAS_NILAI');
  const bebas=await daftarLembaga(app);
  await kelasBaru(bebas);await kelasBaru(bebas);
});

test('input rules: school year, thresholds, archived and empty classes',async()=>{
  const c=await daftarLembaga(app);
  assert.equal((await c.req('POST','/api/kelas-nilai',{nama:'X',tahunAjaran:'2026/2028',semester:1})).status,400);
  assert.equal((await c.req('POST','/api/kelas-nilai',{nama:'X',tahunAjaran:'2026/2027',semester:3})).status,400);
  const {id}=await kelasBaru(c,[]);
  assert.equal((await c.req('PATCH',`/api/kelas-nilai/${id}`,{ambang:{a:80,b:80,c:70}})).status,400);
  await c.ok('DELETE',`/api/kelas-nilai/${id}`);
  assert.equal((await c.req('GET',`/api/kelas-nilai/${id}`)).status,404);
});

test('tryout results come in through the murid link, only into empty cells',async()=>{
  const c=await daftarLembaga(app);
  const murid:string[]=[];
  for(const [i,nama] of ['Andi','Budi','Citra'].entries())murid.push((await c.ok('POST','/api/murid',{nama,wali:{nama:`Wali ${nama}`,msisdn:`08127770000${i}`}})).id);
  const to=await c.ok('POST','/api/tryout',{judul:'Tryout 1',muridIds:murid});
  const bagian=(await c.ok('GET',`/api/tryout/${to.id}`)).bagian[0].id;
  await c.ok('POST',`/api/tryout/${to.id}/soal`,{bagianId:bagian,soal:[{teks:'2+2?',opsi:['3','4'],kunci:1},{teks:'1+1?',opsi:['2','4'],kunci:0}]});
  const {id}=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1});
  await c.ok('POST',`/api/kelas-nilai/${id}/siswa`,{siswa:[{nama:'Andi',muridId:murid[0]},{nama:'Budi',muridId:murid[1]},{nama:'Dodi'}]});
  assert.equal((await c.req('POST',`/api/kelas-nilai/${id}/siswa`,{siswa:[{nama:'Lagi',muridId:murid[0]}]})).body.error,'MURID_SUDAH_DI_KELAS');
  await c.ok('POST',`/api/kelas-nilai/${id}/mapel`,{nama:['Matematika']});
  const k=await c.ok('GET',`/api/kelas-nilai/${id}`);
  const komponen=k.mapel[0].komponen[1].id;
  assert.equal((await c.req('POST',`/api/komponen-nilai/${komponen}/tryout`,{tryoutId:to.id})).body.error,'TRYOUT_BELUM_ADA_HASIL');
  // Finished attempts, through the student routes.
  await c.ok('POST',`/api/tryout/${to.id}/buka`);
  const token=(await db.query<{token:string}>('SELECT token FROM tryout WHERE id=$1',[to.id])).rows[0]!.token;
  const soal=(await db.query<{id:string;kunci:number}>('SELECT id,kunci FROM tryout_soal WHERE tryout_id=$1 ORDER BY urutan',[to.id])).rows;
  const {masukPeserta,mulaiPeserta,jawabPeserta,lanjutPeserta}=await import('../packages/modules/src/tryout.js');
  const kerjakan=async(m:string,benar:number)=>{
    const p=(await db.query<{id:string}>('SELECT id FROM tryout_peserta WHERE tryout_id=$1 AND murid_id=$2',[to.id,m])).rows[0]!.id;
    const {kunci}=await masukPeserta(db,token,undefined,{pesertaId:p});
    await mulaiPeserta(db,token,kunci,clock.now());
    for(const [i,q] of soal.entries())await jawabPeserta(db,token,kunci,{soalId:q.id,pilihan:i<benar?q.kunci:1-q.kunci},clock.now());
    await lanjutPeserta(db,token,kunci,{ke:0},clock.now());
  };
  await kerjakan(murid[0]!,1);
  const r=await c.ok('POST',`/api/komponen-nilai/${komponen}/tryout`,{tryoutId:to.id});
  assert.equal(r.terisi,1);assert.deepEqual(r.tanpaHasil,['Budi','Dodi']);
  assert.equal((await c.req('POST',`/api/komponen-nilai/${komponen}/tryout`,{tryoutId:to.id})).body.error,'TRYOUT_SUDAH_DIAMBIL');
  await simpan(c,k.mapel[0].id,[{penilaianId:r.penilaianId,siswaId:k.siswa[0].id,nilai:65,versi:1}]);
  await kerjakan(murid[1]!,2);
  assert.equal((await c.ok('POST',`/api/penilaian/${r.penilaianId}/tryout`)).terisi,1);
  const l=await c.ok('GET',`/api/mapel-nilai/${k.mapel[0].id}/lembar`);
  assert.deepEqual(l.sel.map((x:any)=>x.nilai).sort(),[100,65]);
  assert.equal((await c.req('POST',`/api/penilaian/${k.mapel[0].komponen[0].penilaian[0].id}/tryout`)).body.error,'BUKAN_DARI_TRYOUT');
  assert.equal((await c.ok('GET',`/api/mapel-nilai/${k.mapel[0].id}/riwayat`)).at(-1).sumber,'tryout');
});

// ---------- Excel ----------
/** The XML files in a zip written by xlsx.ts. */
function bongkar(b:Buffer):Record<string,string> {
  const out:Record<string,string>={};
  for(let i=0;b.readUInt32LE(i)===0x04034b50;){
    const n=b.readUInt16LE(i+26),p=b.readUInt32LE(i+18);
    out[b.toString('utf8',i+30,i+30+n)]=inflateRawSync(b.subarray(i+30+n,i+30+n+p)).toString('utf8');
    i+=30+n+p;
  }
  return out;
}

test('formula cells carry a cached result; text a user typed stays text',()=>{
  const x=bongkar(buatXlsx([{nama:'A',kolom:['=1+1'],baris:[['=HYPERLINK("http://x")'],[new Rumus('IF(A1="","",A2&"<")',5)],[new Rumus('A1','')]]}]))['xl/worksheets/sheet1.xml']!;
  assert.equal((x.match(/<f>/g)??[]).length,2);
  assert.match(x,/<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK/);
  assert.match(x,/<c r="A3"><f>IF\(A1=&quot;&quot;,&quot;&quot;,A2&amp;&quot;&lt;&quot;\)<\/f><v>5<\/v><\/c>/);
  assert.match(x,/<c r="A4" t="str"><f>A1<\/f><v><\/v><\/c>/);
  assert.deepEqual([0,25,26,51,52,701,702].map(namaKolom),['A','Z','AA','AZ','BA','ZZ','AAA']);
});

test('export: live formulas over the typed grades, names never inside a formula',async()=>{
  const c=await daftarLembaga(app);
  const {id,m,p,s}=await kelasBaru(c,['=cmd|calc','Budi']);
  await c.ok('PATCH',`/api/mapel-nilai/${m.id}`,{nama:'=SUM(A1)'});
  const n=[80,75,90,78,84];
  await c.ok('PUT',`/api/mapel-nilai/${m.id}/nilai`,{sel:p.map((penilaianId,i)=>({penilaianId,siswaId:s[0],nilai:n[i],remedial:i===1?90:null,versi:0}))});
  const res=await app.inject({method:'GET',url:`/api/kelas-nilai/${id}/ekspor`,headers:{cookie:c.cookie}});
  assert.equal(res.statusCode,200);assert.match(String(res.headers['content-disposition']),/filename="nilai-7a-2026-2027-1-2026-12-09\.xlsx"/);
  const x=bongkar(res.rawPayload)['xl/worksheets/sheet1.xml']!;
  const rumus=[...x.matchAll(/<f>(.*?)<\/f>/g)].map(r=>r[1]!);
  assert.ok(rumus.length>=2*8);
  assert.ok(rumus.every(r=>!/cmd|SUM\(A1\)/.test(r)));
  // The final grade of the first student: rounded, cached for viewers that do not calculate.
  assert.match(x,/<f>IF\(OR\(COUNT\([^<]*ROUND\(ROUND\([^<]*<\/f><v>81<\/v>/);
  // The second one has no grades: empty, not zero.
  assert.match(x,/t="str"><f>IF\(OR\(COUNT\([^<]*<\/f><v><\/v>/);
});

// ---------- Sign-up and demo ----------
test('sign-up as a school teacher sets the flag; others keep it off; a branch follows',async()=>{
  const c=new Client(app);
  await c.ok('POST','/api/auth/daftar',{nama:'Guru',email:`guru-${Date.now()}@contoh.id`,sandi:'rahasia-123',namaLembaga:'Kelas Bu Sari',mode:'privat',guruSekolah:true});
  const s=await c.ok('GET','/api/saya');
  assert.equal(s.guruSekolah,true);assert.equal(s.mode,'privat');
  assert.equal((await (await daftarLembaga(app)).ok('GET','/api/saya')).guruSekolah,false);
  const cabang=await c.ok('POST','/api/cabang',{nama:'Kelas kedua'});
  assert.equal((await db.query('SELECT guru_sekolah AS g FROM lembaga WHERE id=$1',[cabang.id])).rows[0].g,true);
  const b=new Client(app);
  await b.ok('POST','/api/auth/daftar',{nama:'X',email:`x-${Date.now()}@contoh.id`,sandi:'rahasia-123',namaLembaga:'Bimbel',mode:'bimbel',guruSekolah:true});
  assert.equal((await b.ok('GET','/api/saya')).guruSekolah,false,'only together with mode privat');
});

test('the demo has a filled gradebook, and deleting the demo removes all of it',async()=>{
  const {lembagaId}=await buatDemo(db,clock.now(),'id');
  const n=async(t:string)=>(await db.query<{n:number}>(`SELECT count(*)::int AS n FROM ${t} WHERE lembaga_id=$1`,[lembagaId])).rows[0]!.n;
  assert.equal(await n('kelas_nilai'),1);assert.ok(await n('siswa_nilai')>=10);assert.ok(await n('nilai')>50);assert.ok(await n('rapor')>=10);
  await hapusLembaga(db,lembagaId);
  for(const t of ['kelas_nilai','siswa_nilai','mapel_nilai','komponen_nilai','penilaian','nilai','riwayat_nilai','catatan_rapor','deskripsi_rapor','rapor','rapor_ditarik'])assert.equal(await n(t),0,t);
});

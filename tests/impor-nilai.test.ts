import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync,zipSync } from 'fflate';
import readXlsxFile from 'read-excel-file/node';
import { bacaCsv,lembarUntuk,tulisPersen } from '../apps/web/src/pages/nilai/berkasImpor.js';
import { namaLembar } from '../packages/shared/src/lembar.js';
import { buatXlsx } from '../packages/modules/src/xlsx.js';
import { bacaLembarFile,bacaNilaiFile,pratinjauImpor,teksSel } from '../apps/web/src/pages/nilai/bacaImpor.js';

const siswa=[{id:'a',nama:'Aditya Pranata',nis:'7001'},{id:'b',nama:"Bella Nur'aini",nis:'7002'},{id:'c',nama:'Citra Lestari',nis:'7003'}];
const penilaian=[{id:'h1',nama:'Harian 1',komponen:{nama:'Nilai harian'}},{id:'h2',nama:'Harian 2',komponen:{nama:'Nilai harian'}},{id:'u1',nama:'UH 1',komponen:{nama:'Ujian harian'}}];
const maks=new Map([['h1',100],['h2',100],['u1',20]]);
const kosong=()=>({nilai:null,remedial:null});

test("a teacher's own sheet: names in another order and spelling, headings above, numbers and text",()=>{
  const data=[['Daftar nilai 7A'],['No','NAMA SISWA','NIS','Harian 1','UH 1'],['1','citra  lestari','7003','80','15,5'],['2','BELLA NURAINI','7002','90','25'],['3','Bella Nur aini','','70',''],['4','Orang Lain','','60','10']];
  const h=bacaLembarFile(data,siswa,penilaian)!;
  assert.deepEqual(h.baris,[{i:4,siswaId:'b'},{i:2,siswaId:'c'}]);
  assert.deepEqual(h.tidakDikenal,['BELLA NURAINI','Orang Lain']);
  assert.deepEqual(h.tidakAda,['Aditya Pranata']);
  assert.deepEqual(h.kolom.map(k=>[k.judul,k.tebakan]),[['Harian 1','h1:n'],['UH 1','u1:n']]);
  const p=pratinjauImpor(data,h.baris,new Map(h.kolom.map(k=>[k.j,k.tebakan])),maks,(id,s)=>id==='h1'&&s==='c'?{nilai:80,remedial:null}:kosong());
  assert.deepEqual(p.map(b=>[b.siswaId,b.penilaianId,b.teks,b.keadaan]),[['b','h1','70','isi'],['c','h1','80','sama'],['c','u1','15,5','isi']]);
});

test('our own export: averages and the final grade are not offered as an assessment by themselves',()=>{
  const data=[['No','Nama','NIS','Nilai harian: Harian 1','Nilai harian: Harian 1: Remedial','Nilai harian: Harian 1: Dipakai (0-100)','Nilai harian: Rata-rata','Nilai akhir'],['','Nilai maksimal','','100','100'],['','Bobot (%)','','','','','20'],['','Batas tuntas','75'],
    ['1','Aditya Pranata','7001','60','80','75','75','81'],['2',"Bella Nur'aini",'7002','88','','88','88','82']];
  const h=bacaLembarFile(data,siswa,penilaian)!;
  assert.deepEqual(h.kolom.map(k=>k.tebakan),['h1:n','h1:r','','','']);
  const p=pratinjauImpor(data,h.baris,new Map(h.kolom.map(k=>[k.j,k.tebakan])),maks,kosong);
  assert.deepEqual(p.map(b=>[b.siswaId,b.kolom,b.teks,b.keadaan]),[['a','n','60','isi'],['b','n','88','isi'],['a','r','80','isi']]);
});

test('two students with the same name are told apart by NIS, or skipped',()=>{
  const kembar=[...siswa,{id:'d',nama:'Citra Lestari',nis:'7009'}];
  const h=bacaLembarFile([['Nama','NIS','Harian 1'],['Citra Lestari','7009','80'],['Citra Lestari','','70']],kembar,penilaian)!;
  assert.deepEqual(h.baris,[{i:1,siswaId:'d'}]);
  assert.deepEqual(h.ganda,['Citra Lestari']);
});

test('a remedial without a first grade and a grade above the maximum are refused; a sheet without names is not read',()=>{
  const data=[['Nama','Harian 1','UH 1'],['Aditya Pranata','80','21']];
  const h=bacaLembarFile(data,siswa,penilaian)!;
  assert.deepEqual(pratinjauImpor(data,h.baris,new Map([[1,'h1:r'],[2,'u1:n']]),maks,kosong).map(b=>b.keadaan),['salah','salah']);
  assert.equal(bacaLembarFile([['a','b'],['1','2']],siswa,penilaian),null);
  assert.equal(teksSel(83.33333333),'83.33');
  assert.equal(teksSel(null),'');
});

test('a remedial column goes to the assessment of its own component, or nowhere when the heading is not clear',()=>{
  const dua=[{id:'a1',nama:'1',komponen:{nama:'Harian'}},{id:'b1',nama:'1',komponen:{nama:'UH'}},{id:'c1',nama:'Proyek',komponen:{nama:'PR'}}];
  const tebak=(...judul:string[])=>bacaLembarFile([['Nama',...judul],['Aditya Pranata',...judul.map(()=>'80')]],siswa,dua)!.kolom.map(k=>k.tebakan);
  assert.deepEqual(tebak('UH: 1','UH: 1: Remedial','Harian: 1: Remedial'),['b1:n','b1:r','a1:r']);
  assert.deepEqual(tebak('1 remedial','Proyek: Remedial'),['','c1:r']);
  assert.deepEqual(tebak('Proyek','PR: Proyek'),['',''],'two columns for one assessment: the teacher chooses');
});

test('sheets are matched as the export names them; no unique match means no match',()=>{
  const panjang=['Pendidikan Agama Islam dan Budi Pekerti Lanjutan','Pendidikan Pancasila dan Kewarganegaraan','IPA/Fisika','History'];
  const dipakai=new Set<string>(),lembar=panjang.map(n=>namaLembar(n,dipakai));
  assert.ok(lembar.every(n=>n.length<=31&&n.toLowerCase()!=='history'));
  panjang.forEach((n,i)=>assert.equal(lembarUntuk(lembar,n,panjang),i,n));
  assert.equal(lembarUntuk(['Sheet1','matematika '],'Matematika',['Matematika']),1);
  assert.equal(lembarUntuk(['Sheet1','Sheet2'],'Matematika',['Matematika']),null);
  // Two subjects that Excel's limit cuts to the same name: the export numbers them, but after a change of the class nobody can tell which is which.
  const kembar=['Bahasa dan Sastra Indonesia Peminatan A','Bahasa dan Sastra Indonesia Peminatan B'],pakai=new Set<string>();
  assert.equal(lembarUntuk(kembar.map(n=>namaLembar(n,pakai)),kembar[0]!,kembar),null);
  assert.deepEqual(["'Kelas'",'History','a[b]:c','  '].map(n=>namaLembar(n,new Set())),['Kelas','History 1','a b  c','Sheet']);
});

test('CSV: quoted separators, quotes and line breaks; semicolons, commas and a sep= line',()=>{
  assert.deepEqual(bacaCsv('\uFEFF"Nama; lengkap";Harian 1\r\n"Pranata; Aditya ""Adi""";80,5\r\n'),[['Nama; lengkap','Harian 1'],['Pranata; Aditya "Adi"','80,5']]);
  assert.deepEqual(bacaCsv('Nama,"Harian\n1"\n"Lestari, Citra",88\nBudi,'),[['Nama','Harian\n1'],['Lestari, Citra','88'],['Budi','']]);
  assert.deepEqual(bacaCsv('sep=;\nNama;Nilai\nA;1'),[['Nama','Nilai'],['A','1']]);
  assert.deepEqual(bacaCsv('Nama\tNilai\nTinggi 5" x;y\t7'),[['Nama','Nilai'],['Tinggi 5" x;y','7']]);
});

test('percent cells of a workbook are read as percent of the maximum',async()=>{
  assert.deepEqual([bacaNilaiFile('85%',100),bacaNilaiFile('85%',20),bacaNilaiFile('87,5 %',100),bacaNilaiFile('120%',100),bacaNilaiFile('85',100)],[85,17,87.5,undefined,85]);
  const u=unzipSync(new Uint8Array(buatXlsx([{nama:'A',kolom:['Nama','Harian 1','UH 1'],baris:[['Aditya Pranata',0.85,0.5],['Citra Lestari',0.07,1]]}])));
  const teks=(n:string)=>new TextDecoder().decode(u[n]),tulis=(n:string,s:string)=>{u[n]=new TextEncoder().encode(s);};
  assert.equal(tulisPersen(u),null,'nothing to do without percent formats');
  // Styles 2 and 3: the built-in 0% and a custom format.
  tulis('xl/styles.xml',teks('xl/styles.xml').replace('</cellXfs>','<xf numFmtId="9"/><xf numFmtId="170"/></cellXfs>').replace('<fonts','<numFmts count="1"><numFmt numFmtId="170" formatCode="0.0%"/></numFmts><fonts'));
  tulis('xl/worksheets/sheet1.xml',teks('xl/worksheets/sheet1.xml').replace('r="B2"','r="B2" s="2"').replace('r="B3"','r="B3" s="3"'));
  const [s]=await readXlsxFile(Buffer.from(zipSync(tulisPersen(u)!)));
  const data=s!.data.map(b=>b.map(teksSel));
  assert.deepEqual(data,[['Nama','Harian 1','UH 1'],['Aditya Pranata','85%','0.5'],['Citra Lestari','7%','1']]);
  const h=bacaLembarFile(data,siswa,penilaian)!;
  assert.deepEqual(h.kolom.map(k=>k.tebakan),['h1:n','u1:n']);
  assert.deepEqual(pratinjauImpor(data,h.baris,new Map([[1,'h1:n']]),maks,kosong).map(b=>b.teks),['85','7']);
});

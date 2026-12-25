import assert from 'node:assert/strict';
import test from 'node:test';
import { susunTempel,type KolomTempel } from '../apps/web/src/pages/nilai/tempel.js';

const n=(penilaian:string,komponen='Nilai harian'):KolomTempel=>({penilaian,komponen,kolom:'n'}),r=(penilaian:string,komponen='Nilai harian'):KolomTempel=>({penilaian,komponen,kolom:'r'});
const kolom=[n('Harian 1'),n('Harian 2'),n('PR 1','PR')];
/** What lands where, as [row, column, text]. */
const isi=(teks:string,k=kolom,baris=0,c=0,siswa=10)=>susunTempel(teks,baris,c,k,siswa).sel.map(s=>[s.baris,s.kolom,s.teks]);

test('a first row that is a mark and not a heading stays with the first student',()=>{
  for(const awal of ['-','izin','S','s','x','A','I','alpa','susulan','sakit','','*','75','85.333'])
    assert.deepEqual(isi(`${awal}\n80\n90`),[[0,0,awal],[1,0,'80'],[2,0,'90']],JSON.stringify(awal));
  assert.deepEqual(isi('-\t70\n80\t75'),[[0,0,'-'],[0,1,'70'],[1,0,'80'],[1,1,'75']]);
});

test('the name of the column, of its component, or a word for "grade" is a heading, and is reported',()=>{
  for(const judul of ['Harian 1','HARIAN  1','Harian1','harian-1','Nilai harian: Harian 1','Nilai harian','Nilai','Score']){
    const h=susunTempel(`${judul}\n80\n90`,0,0,kolom,10);
    assert.deepEqual(h.sel.map(s=>s.teks),['80','90'],judul);assert.equal(h.judul,judul);
  }
  assert.equal(susunTempel('Harian 1\tHarian 2\tPR\n80\t75\t90',0,0,kolom,10).judul,'Harian 1, Harian 2, PR');
  assert.equal(susunTempel('Harian 1\t80',0,0,kolom,10).judul,null,'a single row is never dropped');
});

test('an assessment called "1", "X" or "PR": a number and a single letter are never its heading',()=>{
  assert.equal(susunTempel('1\n80',0,0,[n('1')],10).judul,null);
  assert.equal(susunTempel('X\n80',0,0,[n('X')],10).judul,null);
  assert.equal(susunTempel('PR\n80',0,0,[n('PR','PR')],10).judul,'PR');
});

test('a block that starts in a grade column steps over the remedial columns',()=>{
  const k=[n('Harian 1'),r('Harian 1'),n('Harian 2'),r('Harian 2'),n('PR 1','PR')];
  assert.deepEqual(isi('80\t75\t90\n60\t65\t70',k),[[0,0,'80'],[0,2,'75'],[0,4,'90'],[1,0,'60'],[1,2,'65'],[1,4,'70']]);
  assert.deepEqual(isi('Harian 1\tHarian 2\n80\t75',k),[[0,0,'80'],[0,2,'75']]);
  // The heading says that the second column is the remedial.
  assert.deepEqual(isi('Harian 1\tRemedial\n60\t75',k),[[0,0,'60'],[0,1,'75']]);
  // Started in a remedial column: exactly where it was put.
  assert.deepEqual(isi('75\t80',k,0,1),[[0,1,'75'],[0,2,'80']]);
  assert.deepEqual(isi('75\n80',k,0,1),[[0,1,'75'],[1,1,'80']]);
});

test('cells outside the table are counted, empty ones are not',()=>{
  const h=susunTempel('80\t75\t90\t60\n70\t\t\t\n50',9,0,kolom,10);
  assert.equal(h.sel.length,3);assert.equal(h.lewat,3);
});

/** The question for this paste, with what the first two students would get in each case. */
const tanya=(teks:string,k=kolom,baris=0,c=0,siswa=10,jawaban:boolean[]=[])=>{
  const h=susunTempel(teks,baris,c,k,siswa,jawaban);
  if(!h.tanya)return null;
  assert.deepEqual([h.sel,h.judul],[[],null],'nothing to write before the answer');
  const dua=(x:{sel:{baris:number;teks:string}[]})=>[baris,baris+1].map(b=>x.sel.filter(s=>s.baris===b).map(s=>s.teks).join('|'));
  return [h.tanya.teks,dua(h.tanya.judul),dua(h.tanya.bukan)];
};

test('a first row that is no known heading and no known mark is asked about, never guessed',()=>{
  const uh=[n('UH 1','Ulangan'),n('UH 2','Ulangan')];
  assert.equal(susunTempel('UH1\n80\n90',0,0,uh,10).judul,'UH1','the same name written without the space');
  for(const teks of ['Ulangan 1','Nilai UH 1','Tugas','Ulangan Harian 1','UH 1 (100)','UH 2','12/7','Budi','8o'])
    assert.deepEqual(tanya(`${teks}\n80\n90`,uh),[teks,['80','90'],[teks,'80']],teks);
  const ya=susunTempel('Tugas\n80\n90',0,0,uh,10,[true]),bukan=susunTempel('Tugas\n80\n90',0,0,uh,10,[false]);
  assert.deepEqual([ya.tanya,ya.judul,ya.sel.map(s=>[s.baris,s.teks])],[null,'Tugas',[[0,'80'],[1,'90']]]);
  assert.deepEqual([bukan.tanya,bukan.judul,bukan.sel.map(s=>[s.baris,s.teks])],[null,null,[[0,'Tugas'],[1,'80'],[2,'90']]]);
  assert.ok(tanya('Tugas\n-\n-',uh),'marks below empty cells, so their place matters too');
  assert.equal(tanya('foo\nbar',uh),null,'the first row is like all the others');
  assert.equal(tanya('Susulan\n80',[n('Susulan')])?.[0],'Susulan','a mark that is also the name of the column');
});

test('the number of rows is a second hint: when it disagrees with the text, the teacher decides',()=>{
  const uji=(teks:string,siswa:number,baris=0)=>{const h=susunTempel(teks,baris,0,kolom,siswa);return h.tanya?'ask':h.judul??'row';};
  assert.deepEqual([uji('-\n80\n90',3),uji('-\n80\n90',2),uji('70\n80\n90',3),uji('70\n80\n90',2)],['row','ask','row','ask']);
  assert.deepEqual([uji('Harian 1\n80\n90',2),uji('Harian 1\n80\n90',3)],['Harian 1','ask']);
  assert.equal(uji('70\n80\n\n',3),'row','empty lines at the end say nothing');
  assert.equal(tanya('Tugas\n80\n90',kolom,0,0,2)?.[0],'Tugas','a matching count alone does not decide');
  // From the third of four students: two are left.
  assert.deepEqual([uji('80\n90',4,2),uji('Harian 1\n80\n90',4,2),uji('-\n80\n90',4,2)],['row','Harian 1','ask']);
  assert.deepEqual(tanya('Tugas\n80\n90',kolom,2,0,4),['Tugas',['80','90'],['Tugas','80']]);
  // Columns headed 1, 2, 3 look like grades.
  assert.deepEqual(tanya('1\t2\t3\n80\t75\t90\n60\t65\t70',kolom,0,0,2),['1, 2, 3',['80|75|90','60|65|70'],['1|2|3','80|75|90']]);
});

test('several columns: headings mixed with marks are asked about, and a heading that names the remedial keeps its column',()=>{
  assert.deepEqual(tanya('Harian 1\t-\n80\t75'),['Harian 1, -',['80|75',''],['Harian 1|-','80|75']]);
  assert.deepEqual(tanya('Harian 1\tTugas\n80\t75')?.[0],'Harian 1, Tugas');
  assert.equal(susunTempel('Harian 1\t\n80\t75',0,0,kolom,10).judul,'Harian 1','an empty heading says nothing');
  assert.equal(tanya('80\tizin\n60\t75'),null);
  const k=[n('Harian 1'),r('Harian 1'),n('Harian 2')];
  assert.deepEqual(susunTempel('Tugas\tRemedial\n60\t75',0,0,k,10,[true]).sel.map(s=>[s.baris,s.kolom,s.teks]),[[0,0,'60'],[0,1,'75']]);
  assert.deepEqual(susunTempel('Tugas\tPR\n60\t75',0,0,k,10,[true]).sel.map(s=>[s.baris,s.kolom,s.teks]),[[0,0,'60'],[0,2,'75']]);
});

test('two heading rows, and empty rows above a heading',()=>{
  assert.deepEqual(susunTempel('Nilai harian\t\nHarian 1\tHarian 2\n80\t75',0,0,kolom,10).judul,'Nilai harian, Harian 1, Harian 2');
  assert.equal(tanya('Nilai\nSeptember\n80')?.[0],'September');
  assert.deepEqual(isi('\nHarian 1\n80\n90'),[[0,0,'80'],[1,0,'90']]);
  assert.deepEqual(tanya('\nTugas\n80\n90'),['Tugas',['80','90'],['','Tugas']]);
});

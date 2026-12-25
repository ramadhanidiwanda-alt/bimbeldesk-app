import assert from 'node:assert/strict';
import test from 'node:test';
import { hitungNilai } from '../packages/shared/src/nilai.js';
import { lembarNilai } from '../packages/modules/src/nilai-ekspor.js';
import { kunciSel,skemaHitung,type KelasRow,type MapelBaca,type Sel,type SiswaBaca } from '../packages/modules/src/nilai.js';
import { Rumus,type Lembar } from '../packages/modules/src/xlsx.js';

/*
 * The exported workbook calculates by itself, so its formulas are a second implementation of the grade
 * calculator. Here they are evaluated from the typed grades only (never from the stored results) and
 * must agree with hitungNilai. The evaluator knows just what the export uses, with Excel's rules: an
 * empty cell equals "", COUNT counts numbers only, text in a sum is an error, and IF is lazy.
 */
type Nilai=number|string|boolean|null;
function hitungLembar(l:Lembar,ubah:Record<string,Nilai>={}):(ref:string)=>Nilai {
  const simpan=new Map<string,Nilai>();
  const sel=(ref:string):Nilai=>{
    if(simpan.has(ref))return simpan.get(ref)!;
    const [,k,r]=/^([A-Z]+)(\d+)$/.exec(ref)!;
    const j=[...k!].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
    const v=ref in ubah?ubah[ref]!:r==='1'?l.kolom[j]:l.baris[Number(r)-2]?.[j];
    const h=v instanceof Rumus?rumus(v.rumus):v===undefined||v===''?null:v;
    simpan.set(ref,h);
    return h;
  };
  const rumus=(teks:string):Nilai=>{
    const t=teks.match(/"[^"]*"|<>|<=|>=|[<>=+*/(),-]|\$?[A-Z]+\$?\d+|[A-Z]+|\d+(?:\.\d+)?/g)!;
    assert.equal(t.join(''),teks,'the evaluator does not know a part of this formula');
    let i=0;
    const ambil=(x?:string)=>{const v=t[i++];if(x!==undefined)assert.equal(v,x,`${teks} at ${i}`);return v!;};
    const angka=(v:Nilai):number=>{if(v===null)return 0;assert.equal(typeof v,'number',`#VALUE! in ${teks}`);return v as number;};
    type Kerja=()=>Nilai;
    const banding=():Kerja=>{
      let a=jumlah();
      while(['=','<>','<','<=','>','>='].includes(t[i]!)){
        const op=ambil(),x=a,y=jumlah();
        a=()=>{let p=x(),q=y();if(p===null)p=typeof q==='string'?'':0;if(q===null)q=typeof p==='string'?'':0;
          if(op==='=')return p===q;if(op==='<>')return p!==q;
          const m=angka(p),n=angka(q);return op==='<'?m<n:op==='<='?m<=n:op==='>'?m>n:m>=n;};
      }
      return a;
    };
    const jumlah=():Kerja=>{let a=kali();while(t[i]==='+'||t[i]==='-'){const op=ambil(),x=a,y=kali();a=()=>op==='+'?angka(x())+angka(y()):angka(x())-angka(y());}return a;};
    const kali=():Kerja=>{let a=satu();while(t[i]==='*'||t[i]==='/'){const op=ambil(),x=a,y=satu();a=()=>op==='*'?angka(x())*angka(y()):angka(x())/angka(y());}return a;};
    const satu=():Kerja=>{
      const v=ambil();
      if(v==='('){const a=banding();ambil(')');return a;}
      if(v.startsWith('"'))return ()=>v.slice(1,-1);
      if(/^\d/.test(v))return ()=>Number(v);
      if(/\d$/.test(v))return ()=>sel(v.replaceAll('$',''));
      ambil('(');
      const arg:Kerja[]=[banding()];
      while(t[i]===','){ambil();arg.push(banding());}
      ambil(')');
      const n=()=>arg.map(a=>angka(a()));
      switch(v){
        case 'IF':return ()=>arg[0]!()?arg[1]!():arg[2]!();
        case 'OR':return ()=>arg.some(a=>a()===true);
        case 'COUNT':return ()=>arg.filter(a=>typeof a()==='number').length;
        case 'MIN':return ()=>Math.min(...n());
        case 'MAX':return ()=>Math.max(...n());
        // Half away from zero on the binary number, without Excel's extra help.
        case 'ROUND':return ()=>{const [x,d]=n() as [number,number];return Math.floor(x*10**d+0.5)/10**d;};
        default:throw new Error(`unknown function ${v}`);
      }
    };
    const a=banding();
    assert.equal(i,t.length,teks);
    return a();
  };
  return sel;
}

/** A small repeatable random generator. */
const acak=(benih:number)=>()=>{benih=(benih*1664525+1013904223)>>>0;return benih/2**32;};
const siswa=(n:number)=>Array.from({length:n},(_,i)=>({id:`s${i}`,nama:`=Siswa ${i}`,nis:null})) as unknown as SiswaBaca[];
const huruf=(n:number)=>{let s='';for(let k=n+1;k>0;k=Math.floor((k-1)/26))s=String.fromCharCode(65+((k-1)%26))+s;return s;};
const dekat=(a:Nilai,b:number|null,ket:string)=>{if(b===null)assert.equal(a,'',ket);else{assert.equal(typeof a,'number',`${ket}: ${String(a)}`);assert.ok(Math.abs((a as number)-b)<=0.005+1e-9,`${ket}: ${String(a)} and ${b}`);}};

function periksa(kelas:KelasRow,m:MapelBaca,murid:SiswaBaca[],data:Map<string,Sel>,ket:string):number {
  const l=lembarNilai(kelas,m,murid,data,'en'),sel=hitungLembar(l);
  let lengkap=0;
  murid.forEach((s,i)=>{
    const h=hitungNilai(skemaHitung(kelas,m),p=>data.get(kunciSel(p,s.id))),r=i+5,di=(judul:string)=>sel(`${huruf(l.kolom.indexOf(judul))}${r}`);
    for(const k of h.komponen){
      if(k.jumlah)dekat(di(`${k.nama}: Average`),k.terisi===k.jumlah?k.rata:null,`${ket}, ${k.nama}, row ${r}`);
      for(const p of k.butir)if(l.kolom.includes(`${k.nama}: ${p.nama}: Used (0-100)`))dekat(di(`${k.nama}: ${p.nama}: Used (0-100)`),p.dipakai,`${ket}, ${p.nama}, row ${r}`);
    }
    if(!l.kolom.includes('Final grade')){assert.equal(h.akhir,null);return;}
    assert.equal(di('Final grade'),h.akhir??'',`${ket}, final grade, row ${r}`);
    assert.equal(di('Predicate'),h.predikat??'',`${ket}, predicate, row ${r}`);
    // What a viewer without calculation shows is the same.
    assert.equal((l.baris[r-2]![l.kolom.indexOf('Final grade')] as Rumus).hasil,h.akhir??'');
    if(h.akhir!==null)lengkap++;
  });
  return lengkap;
}

test('the formulas of the export give the same grades as the calculator',()=>{
  const r=acak(20261225),pilih=<T,>(a:readonly T[])=>a[Math.floor(r()*a.length)]!;
  let lengkap=0,kosong=0;
  for(let n=0;n<300;n++){
    const jumlah=1+Math.floor(r()*5),bobot=pilih([[100],[40,60],[33.33,33.33,33.34],[20,20,10,50],[12.5,12.5,25,30,20]].filter(b=>b.length===jumlah).concat([Array.from({length:jumlah},()=>Math.floor(r()*40))]));
    const komponen=bobot.map((b,i)=>({id:`k${i}`,nama:`K${i}`,bobot:b,dihitung:true,penilaian:Array.from({length:r()<0.04?0:1+Math.floor(r()*4)},(_,j)=>({id:`p${i}-${j}`,nama:`P${j}`,maks:pilih([100,100,100,20,50,37.5,7]),tryoutId:null,tanggal:null}))}));
    if(r()<0.4)komponen.push({id:'x',nama:'Practice',bobot:10,dihitung:false,penilaian:[{id:'px',nama:'P0',maks:10,tryoutId:null,tanggal:null}]});
    const m={id:'m',nama:'Mathematics',kkm:pilih([70,75,72.5]),komponen} as unknown as MapelBaca;
    const kelas={ambang:pilih([{a:90,b:80,c:70},{a:85,b:75,c:60.5}]),aturanRemedial:pilih(['maks_kkm','penuh'])} as unknown as KelasRow;
    const murid=siswa(6),data=new Map<string,Sel>(),lubang=pilih([0,0,0.05,0.3]),ulang=pilih([0,0.3]);
    for(const s of murid)for(const p of komponen.flatMap(k=>k.penilaian)){
      if(r()<lubang)continue;
      const acakNilai=()=>Math.round(r()*p.maks*pilih([1,2,100]))/pilih([1,2,100]),batas=(x:number)=>Math.round(Math.min(p.maks,x)*100)/100;
      data.set(kunciSel(p.id,s.id),{penilaianId:p.id,siswaId:s.id,nilai:batas(acakNilai()),remedial:r()<ulang?batas(acakNilai()):null,versi:1} as Sel);
    }
    const x=periksa(kelas,m,murid,data,`case ${n}`);
    lengkap+=x;kosong+=murid.length-x;
  }
  assert.ok(lengkap>300&&kosong>300,`both kinds were tested: ${lengkap} complete, ${kosong} not`);
});

test('exactly half rounds up, and a grade changed in Excel moves the final grade',()=>{
  const p=(id:string)=>({id,nama:id,maks:100,tryoutId:null,tanggal:null});
  const m={id:'m',nama:'M',kkm:75,komponen:[{id:'a',nama:'A',bobot:35,dihitung:true,penilaian:[p('a1')]},{id:'b',nama:'B',bobot:65,dihitung:true,penilaian:[p('b1')]}]} as unknown as MapelBaca;
  const kelas={ambang:{a:90,b:80,c:70},aturanRemedial:'maks_kkm'} as unknown as KelasRow,murid=siswa(101),data=new Map<string,Sel>();
  murid.forEach((s,i)=>{data.set(kunciSel('a1',s.id),{penilaianId:'a1',siswaId:s.id,nilai:i,remedial:null,versi:1} as Sel);data.set(kunciSel('b1',s.id),{penilaianId:'b1',siswaId:s.id,nilai:100-i/2,remedial:null,versi:1} as Sel);});
  assert.equal(periksa(kelas,m,murid,data,'halves'),101);
  const l=lembarNilai(kelas,m,murid,data,'en');
  assert.deepEqual(l.kolom.slice(3),['A: a1','A: Average','B: b1','B: Average','Final grade','Predicate']);
  assert.deepEqual([hitungLembar(l,{D5:100,F5:80})('H5'),hitungLembar(l,{D5:100,F5:80})('I5'),hitungLembar(l,{D5:null})('H5'),hitungLembar(l,{E3:30})('H5')],[87,'B','','']);
});

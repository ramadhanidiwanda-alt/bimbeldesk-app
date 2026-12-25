import assert from 'node:assert/strict';
import test from 'node:test';
import { gabungBidang,Penyimpan,type Jawaban,type Kiriman } from '../apps/web/src/pages/nilai/penyimpan.js';

type N=number|null;
/** A server with versions, like PUT /api/mapel-nilai/:id/nilai. */
function server() {
  const isi=new Map<string,{nilai:N;versi:number}>();
  const s={isi,putus:0,tolak:false,panggilan:0,tahan:null as Promise<void>|null,sumber:[] as string[],hilang:new Set<string>(),
    kirim:async(sel:Kiriman<N>[],sumber:string):Promise<Jawaban<N>>=>{
      s.panggilan++;s.sumber.push(sumber);
      if(s.tahan)await s.tahan;
      if(s.putus-->0)throw new Error('offline');
      if(s.tolak)throw new Error('refused');
      const j:Jawaban<N>={tersimpan:[],bentrok:[],ditolak:[]};
      if(s.hilang.has('*'))throw new Error('gone');
      for(const x of sel){
        if(s.hilang.has(x.kunci)){j.ditolak!.push({kunci:x.kunci,alasan:'hilang'});continue;}
        const a=isi.get(x.kunci)??{nilai:null,versi:0};
        if(a.versi!==x.versi)j.bentrok.push({kunci:x.kunci,...a});
        else{isi.set(x.kunci,{nilai:x.nilai,versi:a.versi+1});j.tersimpan.push({kunci:x.kunci,versi:a.versi+1});}
      }
      return j;
    }};
  return s;
}
const buat=(s:ReturnType<typeof server>,jeda=()=>1)=>new Penyimpan<N>({kosong:null,sama:(a,b)=>a===b,kirim:s.kirim,percuma:e=>(e as Error).message==='refused',hilang:e=>(e as Error).message==='gone',maks:2,jeda});
/** Holds the next answers back until `lepas` is called. */
const tahan=(s:ReturnType<typeof server>)=>{let lepas=()=>{};s.tahan=new Promise(r=>{lepas=()=>{s.tahan=null;r();};});return ()=>lepas();};
const tunggu=async(f:()=>boolean)=>{for(let i=0;i<200&&!f();i++)await new Promise(r=>setTimeout(r,2));assert.ok(f());};

test('typed cells are sent in batches and end up saved',async()=>{
  const s=server(),p=buat(s);
  p.ubah([['a',80],['b',75],['c',90]],{tunda:0});
  assert.equal(p.status,'menunggu');
  await p.siram();
  assert.equal(p.status,'tersimpan');
  assert.equal(s.panggilan,2);
  assert.deepEqual([...s.isi].map(([k,v])=>[k,v.nilai]),[['a',80],['b',75],['c',90]]);
});

test('typing a value back to what is stored sends nothing',async()=>{
  const s=server(),p=buat(s);
  p.muat([['a',{nilai:80,versi:1}]]);
  p.ubah([['a',81]]);p.ubah([['a',80]]);
  assert.equal(p.status,'tersimpan');
  await p.siram();
  assert.equal(s.panggilan,0);
});

test('a lost connection is retried by itself and nothing is lost',async()=>{
  const s=server(),p=buat(s);
  s.putus=2;
  p.ubah([['a',80]],{tunda:0});
  await p.siram();
  assert.equal(p.status,'gagal');
  assert.equal(p.baca('a'),80);
  await tunggu(()=>p.status==='tersimpan');
  assert.equal(s.isi.get('a')!.nilai,80);
});

test('a refusal is not retried by itself, and the value stays',async()=>{
  const s=server(),p=buat(s);
  s.tolak=true;
  p.ubah([['a',80]],{tunda:0});
  await p.siram();
  await new Promise(r=>setTimeout(r,20));
  assert.equal(p.status,'tetap');
  assert.equal(s.panggilan,1);
  assert.equal(p.baca('a'),80);
  s.tolak=false;
  await p.siram();
  assert.equal(p.status,'tersimpan');
});

test('a cell typed again while it is being saved is sent once more with the new version',async()=>{
  const s=server(),p=buat(s);
  let lepas=()=>{};
  s.tahan=new Promise(r=>{lepas=r;});
  p.ubah([['a',8]],{tunda:0});
  const jalan=p.siram();
  p.ubah([['a',80]],{tunda:1000});
  lepas();s.tahan=null;
  await jalan;await p.siram();
  assert.deepEqual(s.isi.get('a'),{nilai:80,versi:2});
  assert.equal(p.bentrok().length,0);
  assert.equal(p.status,'tersimpan');
});

test('clearing a cell while its first value is being saved also reaches the server',async()=>{
  const s=server(),p=buat(s);
  let lepas=()=>{};
  s.tahan=new Promise(r=>{lepas=r;});
  p.ubah([['a',80]],{tunda:0});
  const jalan=p.siram();
  p.ubah([['a',null]]);
  lepas();s.tahan=null;
  await jalan;await p.siram();
  assert.equal(s.isi.get('a')!.nilai,null);
  assert.equal(p.baca('a'),null);
});

test('a conflict shows their value and keeps ours until someone chooses',async()=>{
  const s=server(),p=buat(s);
  p.muat([['a',{nilai:70,versi:1}],['b',{nilai:60,versi:1}]]);
  s.isi.set('a',{nilai:75,versi:2});s.isi.set('b',{nilai:65,versi:2});
  p.ubah([['a',80],['b',85]],{tunda:0});
  await p.siram();
  assert.equal(p.baca('a'),75);
  assert.deepEqual(p.bentrok(),[{kunci:'a',milikku:80,mereka:75},{kunci:'b',milikku:85,mereka:65}]);
  assert.equal(p.status,'tersimpan');
  p.putuskan('b',false);
  p.putuskan('a',true);
  await p.siram();
  assert.deepEqual(s.isi.get('a'),{nilai:80,versi:3});
  assert.deepEqual(s.isi.get('b'),{nilai:65,versi:2});
  assert.equal(p.bentrok().length,0);
});

test('reloading keeps what is not saved yet, and an import is sent as an import',async()=>{
  const s=server(),p=buat(s);
  p.ubah([['a',80]]);p.ubah([['b',70]],{sumber:'impor'});
  p.muat([['a',{nilai:null,versi:0}],['c',{nilai:55,versi:4}]]);
  assert.equal(p.baca('a'),80);
  assert.equal(p.baca('c'),55);
  await p.siram();
  assert.deepEqual(s.sumber,['ketik','impor']);
  assert.ok(p.bersih());
});

test('two people, path 1: a cell typed again while a conflict is on its way is not saved over theirs',async()=>{
  const s=server(),p=buat(s);
  p.muat([['a',{nilai:70,versi:1}]]);
  s.isi.set('a',{nilai:75,versi:2});
  const lepas=tahan(s);
  p.ubah([['a',8]],{tunda:0});
  const jalan=p.siram();
  p.ubah([['a',80]],{tunda:1000});
  lepas();
  await jalan;await p.siram();
  assert.deepEqual(s.isi.get('a'),{nilai:75,versi:2},'theirs is still there');
  assert.deepEqual(p.bentrok(),[{kunci:'a',milikku:80,mereka:75}],'with the newest value typed, not the first');
});

test('two people, path 2: a reload while an edit is unsent does not make it look up to date',async()=>{
  const s=server(),p=buat(s);
  p.muat([['a',{nilai:70,versi:1}]]);
  p.ubah([['a',80]],{tunda:1000});
  s.isi.set('a',{nilai:75,versi:2});
  p.muat([['a',{nilai:75,versi:2}]]);
  assert.equal(p.baca('a'),80);
  await p.siram();
  assert.deepEqual(s.isi.get('a'),{nilai:75,versi:2});
  assert.deepEqual(p.bentrok(),[{kunci:'a',milikku:80,mereka:75}]);
  p.putuskan('a',true);
  await p.siram();
  assert.deepEqual(s.isi.get('a'),{nilai:80,versi:3},'chosen: now it may go');
});

test('an edit that began before their change (typing on, Escape, undo) is measured from where it began',async()=>{
  const s=server(),p=buat(s);
  p.muat([['a',{nilai:70,versi:1}]]);
  const awal=p.dasar('a');
  s.isi.set('a',{nilai:75,versi:2});
  p.muat([['a',{nilai:75,versi:2}]]);
  p.ubah([['a',70,awal]],{tunda:0});
  await p.siram();
  assert.equal(s.isi.get('a')!.nilai,75);assert.equal(p.bentrok().length,1);
  // After only our own saves there is nothing to protect: undo goes straight through.
  p.putuskan('a',false);
  const kini=p.dasar('a');
  p.ubah([['a',80]],{tunda:0});await p.siram();
  p.ubah([['a',85]],{tunda:0});await p.siram();
  p.ubah([['a',75,kini]],{tunda:0});await p.siram();
  assert.equal(s.isi.get('a')!.nilai,75);assert.equal(p.bentrok().length,0);
});

test('a deleted assessment or removed student: the rest is saved, and the typed value is listed',async()=>{
  const s=server(),p=buat(s);
  s.hilang.add('b');
  p.ubah([['a',80],['b',75],['c',90]],{tunda:0});
  await p.siram();
  assert.deepEqual([...s.isi.keys()],['a','c']);
  assert.deepEqual(p.ditolak(),[{kunci:'b',nilai:75,alasan:'hilang'}]);
  assert.equal(p.status,'tersimpan');assert.equal(p.tuntas(),false);
  p.ubah([['a',81]],{tunda:0});
  await p.siram();
  assert.equal(s.isi.get('a')!.nilai,81,'later saves are not held up');
  p.mengerti();
  assert.equal(p.tuntas(),true);
});

test('the whole subject is gone: everything unsent is listed instead of being sent for ever',async()=>{
  const s=server(),p=buat(s);
  s.hilang.add('*');
  p.ubah([['a',80],['b',75],['c',90]],{tunda:0});
  await p.siram();
  assert.deepEqual(p.ditolak().map(d=>d.nilai),[80,75,90]);
  assert.ok(p.bersih());
});

test('text that is not a grade counts as unsaved until it is corrected',()=>{
  const p=buat(server());
  p.muat([['a',{nilai:80,versi:1}]]);
  p.aturSalah(new Map([['a:n','8o']]));
  assert.equal(p.belum(),1);assert.equal(p.tuntas(),false);assert.ok(p.bersih(),'there is nothing to send');
  p.muat([['a',{nilai:80,versi:1}]]);
  assert.equal(p.salah.get('a:n'),'8o','a reload does not hide it');
  p.aturSalah(new Map());
  assert.equal(p.tuntas(),true);
});

test('rows: different fields changed by two people are merged, the same field is a conflict that keeps our text',async()=>{
  type B={x:string;y:string};
  const isi={nilai:{x:'',y:''} as B,versi:0};
  const p=new Penyimpan<B>({kosong:{x:'',y:''},sama:(a,b)=>a.x===b.x&&a.y===b.y,percuma:()=>false,tahanMilikku:true,
    gabung:(d,m,t)=>gabungBidang(d,m,t,(a,b)=>a===b),
    kirim:async sel=>{const s=sel[0]!;if(s.versi!==isi.versi)return {tersimpan:[],bentrok:[{kunci:s.kunci,...isi}]};isi.nilai=s.nilai;isi.versi++;return {tersimpan:[{kunci:s.kunci,versi:isi.versi}],bentrok:[]};}});
  p.muat([['a',{nilai:{x:'',y:''},versi:0}]]);
  isi.nilai={x:'theirs',y:''};isi.versi=1;
  p.ubah([['a',{x:'',y:'mine'}]],{tunda:0});
  await p.siram();
  assert.deepEqual(isi.nilai,{x:'theirs',y:'mine'});assert.equal(p.bentrok().length,0);
  isi.nilai={x:'theirs again',y:'mine'};isi.versi=3;
  p.ubah([['a',{x:'my long text',y:'mine'}]],{tunda:0});
  await p.siram();
  assert.equal(p.bentrok()[0]!.milikku.x,'my long text');
  // Typing in another field meanwhile does not throw the kept text away.
  p.ubah([['a',{...p.baca('a'),y:'z'}]],{tunda:0});
  await p.siram();
  assert.equal(p.bentrok()[0]!.milikku.x,'my long text');
});

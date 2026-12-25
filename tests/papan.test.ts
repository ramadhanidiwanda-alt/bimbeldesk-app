import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb,testApi,daftarLembaga,Client,ORIGIN } from './helpers.js';
import { PNG_KECIL } from './seed.js';
import { MAKS_TITIK_GARIS } from '../packages/modules/src/papan.js';

const db=await freshDb();
const {app}=testApi(db);
after(async()=>{await app.close();await db.end();});

const garis=(halaman:number,id:string,dari:number,titik:number[],selesai=false)=>({jenis:'garis',halaman,id,alat:'pena',warna:'merah',tebal:4,dari,titik,selesai});
const kirim=(c:Client,id:string,aksi:unknown[],klien='tab-satu')=>c.req('POST',`/api/papan/${id}/aksi`,{klien,aksi});
const tokenDari=(tautan:string)=>tautan.split('/p/')[1]!;
const publik=async(token:string,path='')=>{
  const r=await app.inject({method:'GET',url:`/api/publik/papan/${token}${path}`});
  let body:any=null;try{body=r.json();}catch{}
  return {status:r.statusCode,body,headers:r.headers};
};

async function tryoutDenganSoal(c:Client,soal:Array<{teks:string;opsi:string[];kunci:number}>) {
  const to=await c.ok('POST','/api/tryout',{judul:'Tryout pecahan'});
  const d=await c.ok('GET',`/api/tryout/${to.id}`);
  await c.ok('POST',`/api/tryout/${to.id}/soal`,{bagianId:d.bagian[0].id,soal});
  return {id:to.id,soal:(await c.ok('GET',`/api/tryout/${to.id}`)).bagian[0].soal as Array<{id:string;teks:string}>};
}

test('a board made from a tryout copies its questions; a blank board needs a title', async()=>{
  const c=await daftarLembaga(app);
  const to=await tryoutDenganSoal(c,[{teks:'1/2 + 1/4 = ?',opsi:['3/4','2/6'],kunci:0},{teks:'2 x 3 = ?',opsi:['5','6','7'],kunci:1},{teks:'9 - 4 = ?',opsi:['5','4'],kunci:0}]);
  const p=await c.ok('POST','/api/papan',{tryoutId:to.id});
  const d=await c.ok('GET',`/api/papan/${p.id}`);
  assert.equal(d.judul,'Tryout pecahan');
  assert.deepEqual(d.halaman,[{jenis:'soal',nomor:1,teks:'1/2 + 1/4 = ?',opsi:['3/4','2/6']},{jenis:'soal',nomor:2,teks:'2 x 3 = ?',opsi:['5','6','7']},{jenis:'soal',nomor:3,teks:'9 - 4 = ?',opsi:['5','4']}]);
  assert.deepEqual(d.garis,[[],[],[]]);
  assert.equal(d.aktif,0);
  assert.match(d.tautan,/^https:\/\/les\.test\/p\/[A-Za-z0-9_-]{22}$/);
  assert.ok(!JSON.stringify(d).includes('kunci'),'no answer key on the board');

  // Some questions only, keeping their numbers in the tryout.
  const s=await c.ok('POST','/api/papan',{tryoutId:to.id,soalIds:[to.soal[2]!.id,to.soal[1]!.id],judul:'Bahas no 2 dan 3'});
  const ds=await c.ok('GET',`/api/papan/${s.id}`);
  assert.equal(ds.judul,'Bahas no 2 dan 3');
  assert.deepEqual(ds.halaman.map((h:any)=>h.nomor),[2,3]);

  // Editing the tryout later does not change the board.
  await c.ok('PATCH',`/api/tryout-soal/${to.soal[0]!.id}`,{teks:'Diubah'});
  assert.equal((await c.ok('GET',`/api/papan/${p.id}`)).halaman[0].teks,'1/2 + 1/4 = ?');

  const kosong=await c.req('POST','/api/papan',{});
  assert.equal(kosong.status,400);
  const b=await c.ok('POST','/api/papan',{judul:'Papan kosong'});
  assert.deepEqual((await c.ok('GET',`/api/papan/${b.id}`)).halaman,[{jenis:'kosong'}]);
  assert.equal((await c.req('POST','/api/papan',{soalIds:[to.soal[0]!.id],judul:'x'})).status,400);

  const tanpaSoal=await c.ok('POST','/api/tryout',{judul:'Kosong'});
  assert.equal((await c.req('POST','/api/papan',{tryoutId:tanpaSoal.id})).body.error,'TRYOUT_TANPA_SOAL');
  // A question id that is not in this tryout.
  const lain=await tryoutDenganSoal(c,[{teks:'x',opsi:['a','b'],kunci:0}]);
  assert.equal((await c.req('POST','/api/papan',{tryoutId:to.id,soalIds:[lain.soal[0]!.id]})).status,404);

  const daftar=await c.ok('GET','/api/papan');
  assert.deepEqual(daftar.map((x:any)=>x.judul).sort(),['Bahas no 2 dan 3','Papan kosong','Tryout pecahan']);
  assert.equal(daftar.find((x:any)=>x.id===p.id).jumlahHalaman,3);
});

test('strokes arrive in pieces; retries add only the new tail; erase, clear, pages', async()=>{
  const c=await daftarLembaga(app);
  const p=await c.ok('POST','/api/papan',{judul:'Latihan'});
  await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[garis(0,'garisA',0,[10,20,0.5,11.04,21,0.6])]});
  // The same piece again (a retried request) plus one more point: only the new point is added.
  await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[garis(0,'garisA',3,[11,21,0.6,12,22,0.7],true)]});
  // After the stroke is finished nothing more is added, and a piece that would leave a gap is dropped.
  await kirim(c,p.id,[garis(0,'garisA',12,[99,99,1])]);
  await kirim(c,p.id,[garis(0,'garisB',6,[1,1,1])]);
  let d=await c.ok('GET',`/api/papan/${p.id}`);
  assert.deepEqual(d.garis[0],[{id:'garisA',alat:'pena',warna:'merah',tebal:4,titik:[10,20,0.5,11,21,0.6,12,22,0.7],selesai:true}]);

  // Points outside the page are pulled back to its edge.
  await kirim(c,p.id,[garis(0,'garisC',0,[-500,99999,7],true)]);
  d=await c.ok('GET',`/api/papan/${p.id}`);
  assert.deepEqual(d.garis[0][1].titik,[-50,1464,1]);

  await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[{jenis:'hapus',halaman:0,id:'garisA'},{jenis:'tambah',ke:1},{jenis:'tambah',ke:1},garis(1,'garisD',0,[5,5,0.5],true)]});
  d=await c.ok('GET',`/api/papan/${p.id}`);
  assert.deepEqual(d.garis[0].map((g:any)=>g.id),['garisC']);
  assert.equal(d.halaman.length,2);
  assert.equal(d.aktif,1);
  await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[{jenis:'bersihkan',halaman:0},{jenis:'pindah',halaman:0}]});
  d=await c.ok('GET',`/api/papan/${p.id}`);
  assert.deepEqual(d.garis,[[],[{id:'garisD',alat:'pena',warna:'merah',tebal:4,titik:[5,5,0.5],selesai:true}]]);
  assert.equal(d.aktif,0);

  // A page that does not exist; a stroke longer than allowed; a broken piece.
  assert.equal((await kirim(c,p.id,[{jenis:'pindah',halaman:5}])).body.error,'HALAMAN_TIDAK_ADA');
  assert.equal((await kirim(c,p.id,[garis(0,'garisE',0,[1,2])])).status,400);
  const panjang=Array.from({length:300},(_,i)=>[i,i,0.5]).flat();
  let dari=0;
  let hasil:any;
  for(let i=0;i<=MAKS_TITIK_GARIS/300;i++){hasil=await kirim(c,p.id,[garis(0,'panjang',dari,panjang)]);if(hasil.status!==200)break;dari+=panjang.length;}
  assert.equal(hasil.body.error,'PAPAN_PENUH_CORETAN');
});

test('strokes survive a restart: the board is written to the database', async()=>{
  const lokal=testApi(db);
  const c=await daftarLembaga(lokal.app);
  const p=await c.ok('POST','/api/papan',{judul:'Simpan'});
  await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[garis(0,'garisA',0,[1,2,0.5],true),{jenis:'tambah',ke:1}]});
  await lokal.app.close();
  const row=(await db.query('SELECT coretan,halaman,halaman_aktif FROM papan WHERE id=$1',[p.id])).rows[0];
  assert.equal(row.coretan[0][0].id,'garisA');
  assert.equal(row.halaman.length,2);
  assert.equal(row.halaman_aktif,1);
  // A fresh process reads it back.
  const kedua=testApi(db);
  const c2=new Client(kedua.app);c2.cookie=c.cookie;
  const d=await c2.ok('GET',`/api/papan/${p.id}`);
  assert.equal(d.garis[0][0].id,'garisA');
  assert.equal(d.aktif,1);
  await kedua.app.close();
});

test('a tutor reaches only their own boards; owners reach all; other institutions get 404', async()=>{
  const o=await daftarLembaga(app);
  const tag=Math.random().toString(36).slice(2,8);
  await o.ok('POST','/api/tim',{nama:'Tutor',email:`papan-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:1});
  const t=new Client(app);
  await t.ok('POST','/api/auth/masuk',{email:`papan-${tag}@contoh.id`,sandi:'rahasia-123'});
  const milikOwner=await o.ok('POST','/api/papan',{judul:'Owner'});
  const milikTutor=await t.ok('POST','/api/papan',{judul:'Tutor'});
  assert.deepEqual((await t.ok('GET','/api/papan')).map((x:any)=>x.judul),['Tutor']);
  assert.equal((await t.req('GET',`/api/papan/${milikOwner.id}`)).status,404);
  assert.equal((await kirim(t,milikOwner.id,[{jenis:'tambah',ke:1}])).status,404);
  assert.equal((await o.req('GET',`/api/papan/${milikTutor.id}`)).status,200);
  // The owner's tryout is not the tutor's to put on a board.
  const to=await tryoutDenganSoal(o,[{teks:'x',opsi:['a','b'],kunci:0}]);
  assert.equal((await t.req('POST','/api/papan',{tryoutId:to.id})).status,404);
  const lain=await daftarLembaga(app);
  assert.equal((await lain.req('POST','/api/papan',{tryoutId:to.id})).status,404);
  assert.equal((await lain.req('DELETE',`/api/papan/${milikOwner.id}`)).status,404);
});

test('students open the board by its link, see no answer keys, and only its own images', async()=>{
  const c=await daftarLembaga(app);
  const g=(await c.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL})).id;
  const lepas=(await c.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL})).id;
  const to=await tryoutDenganSoal(c,[{teks:`Lihat gambar [gambar:${g}]`,opsi:['a','b'],kunci:1}]);
  const p=await c.ok('POST','/api/papan',{tryoutId:to.id});
  const token=tokenDari((await c.ok('GET',`/api/papan/${p.id}`)).tautan);
  const r=await publik(token);
  assert.equal(r.status,200);
  assert.equal(r.headers['cache-control'],'no-store');
  assert.deepEqual(Object.keys(r.body).sort(),['aktif','garis','halaman','judul','lebar','tinggi']);
  assert.ok(!JSON.stringify(r.body).includes('kunci'));
  assert.equal((await publik(token,`/gambar?id=${g}`)).status,200);
  assert.equal((await publik(token,`/gambar?id=${lepas}`)).status,404);
  assert.equal((await publik('A'.repeat(22))).status,404);
  assert.equal((await publik('pendek')).status,404);
  // Students cannot draw: there is no public route that changes a board.
  const tulis=await app.inject({method:'POST',url:`/api/publik/papan/${token}`,headers:{origin:ORIGIN,'content-type':'application/json'},payload:'{}'});
  assert.equal(tulis.statusCode,404);
  // Deleting the board ends the link.
  await c.ok('DELETE',`/api/papan/${p.id}`);
  assert.equal((await publik(token)).status,404);
});

/** Reads Server-Sent Events from a real socket until `cukup` says stop. */
async function bacaAlir(url:string,headers:Record<string,string>,cukup:(ev:Array<{jenis:string;data:any}>)=>boolean,saat?:()=>Promise<void>) {
  const ac=new AbortController();
  const res=await fetch(url,{headers:{accept:'text/event-stream',...headers},signal:ac.signal});
  assert.equal(res.status,200);
  assert.match(res.headers.get('content-type')??'',/text\/event-stream/);
  const ev:Array<{jenis:string;data:any}>=[];
  const baca=res.body!.getReader();
  let sisa='';
  let mulai=false;
  const batas=setTimeout(()=>ac.abort(),5000);
  try {
    for(;;){
      const {value,done}=await baca.read();
      if(done)break;
      sisa+=Buffer.from(value).toString('utf8');
      let i;
      while((i=sisa.indexOf('\n\n'))>=0){
        const blok=sisa.slice(0,i);sisa=sisa.slice(i+2);
        const jenis=/^event: (.*)$/m.exec(blok)?.[1];const data=/^data: (.*)$/m.exec(blok)?.[1];
        if(jenis&&data)ev.push({jenis,data:JSON.parse(data)});
      }
      if(!mulai&&ev.length&&saat){mulai=true;await saat();}
      if(cukup(ev))break;
    }
  } finally {clearTimeout(batas);ac.abort();}
  return ev;
}

test('live: students receive the whole board first, then each change as it happens', async()=>{
  const lokal=testApi(db);
  const alamat=await lokal.app.listen({port:0,host:'127.0.0.1'});
  try {
    const c=await daftarLembaga(lokal.app);
    const p=await c.ok('POST','/api/papan',{judul:'Live'});
    await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[garis(0,'awalSatu',0,[1,1,0.5],true)]});
    const token=tokenDari((await c.ok('GET',`/api/papan/${p.id}`)).tautan);
    const ev=await bacaAlir(`${alamat}/api/publik/papan/${token}`,{},e=>e.some(x=>x.jenis==='aksi'&&x.data.aksi.some((a:any)=>a.jenis==='pindah')),async()=>{
      await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[garis(0,'baruSatu',0,[2,2,0.5,3,3,0.5])]});
      await c.ok('POST',`/api/papan/${p.id}/aksi`,{klien:'tab-satu',aksi:[{jenis:'tambah',ke:1},{jenis:'pindah',halaman:0}]});
    });
    assert.equal(ev[0]!.jenis,'awal');
    assert.deepEqual(ev[0]!.data.garis[0].map((g:any)=>g.id),['awalSatu']);
    const aksi=ev.filter(x=>x.jenis==='aksi');
    assert.equal(aksi[0]!.data.klien,'tab-satu');
    assert.deepEqual(aksi[0]!.data.aksi[0],{...garis(0,'baruSatu',0,[2,2,0.5,3,3,0.5])});
    assert.deepEqual(aksi[1]!.data.aksi.map((a:any)=>a.jenis),['tambah','pindah']);
    assert.ok(ev.some(x=>x.jenis==='penonton'&&x.data.jumlah===1));

    // Staff follow with their session; without the event-stream header the route answers JSON once.
    const staf=await bacaAlir(`${alamat}/api/papan/${p.id}/alir`,{cookie:c.cookie},e=>e.length>0);
    assert.equal(staf[0]!.jenis,'awal');
    assert.equal((await c.ok('GET',`/api/papan/${p.id}/alir`)).judul,'Live');
    const asing=await fetch(`${alamat}/api/papan/${p.id}/alir`,{headers:{accept:'text/event-stream',cookie:(await daftarLembaga(lokal.app)).cookie}});
    assert.equal(asing.status,404);
  } finally {await lokal.app.close();}
});

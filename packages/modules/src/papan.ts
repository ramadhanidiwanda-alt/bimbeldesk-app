import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Db,Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import type { Ctx } from './context.js';
import { tokenDalam } from './gambar-soal.js';

/*
 * Whiteboards (papan). A tutor writes over blank pages or tryout questions with a pen, finger or
 * mouse; students follow live from a link (/p/<token>) without an account.
 *
 * Live state lives in memory, one Ruang (room) per board, inside PusatPapan. Every change the tutor
 * sends is applied to the room, pushed to everyone listening (Server-Sent Events), and the row in
 * `papan` is written a moment later (SIMPAN_MS), so a restart keeps what was drawn. One API process
 * serves all boards; running two would need a shared bus, which this design does not have.
 *
 * Coordinates are page units: a page is LEBAR x TINGGI (A4 proportions) on every screen, so a stroke
 * lands on the same word of the question for the tutor and every student.
 *
 * Access mirrors tryouts: owner and admin see every board of the institution, a tutor only their own.
 */
export const LEBAR=1000;
export const TINGGI=1414;
export const MAKS_HALAMAN=200;
export const MAKS_GARIS_HALAMAN=3000;
/** Points (x,y,pressure triples) per stroke, and per board in total: bounds memory and the first download. */
export const MAKS_TITIK_GARIS=5000;
export const MAKS_TITIK_PAPAN=200_000;
export const MAKS_PENDENGAR=300;
/** Streams one address may hold open on one board: a class behind one school IP still fits, one person cannot fill the room. */
export const MAKS_PENDENGAR_PER_IP=40;
const SIMPAN_MS=1500;
/** Large boards are written less often: each save rewrites the whole board. */
const SIMPAN_BESAR_MS=6000;
const TITIK_BESAR=50_000;
const LUPAKAN_MS=10*60_000;
/** A listener this far behind (bytes not yet sent) is dropped; its browser reconnects and gets a fresh copy. */
const BATAS_ANTRE=1024*1024;

export const tokenPapan=()=>randomBytes(16).toString('base64url');
export const tokenPapanPattern=/^[A-Za-z0-9_-]{22,64}$/;
export const tautanPapan=(base:string,token:string)=>`${base.replace(/\/$/,'')}/p/${token}`;

export const WARNA=['hitam','merah','biru','hijau','oranye'] as const;
export type Halaman={jenis:'kosong'}|{jenis:'soal';nomor:number;teks:string;opsi:string[]};
export interface Garis {
  id:string;
  alat:'pena'|'stabilo';
  warna:typeof WARNA[number];
  tebal:number;
  /** Flat [x,y,p, x,y,p, ...]: x and y in page units (one decimal), p = pen pressure 0..1. */
  titik:number[];
  selesai:boolean;
}

// ---------- Validation ----------
const judulZ=z.string().trim().min(1).max(120);
export const buatPapanInput=z.object({
  judul:judulZ.optional(),
  tryoutId:z.uuid().optional(),
  /** Only these questions of the tryout, in the tryout's order. Absent = all. */
  soalIds:z.array(z.uuid()).min(1).max(MAKS_HALAMAN).optional(),
}).strict().refine(v=>!v.soalIds||v.tryoutId,{message:'PERLU_TRYOUT',path:['soalIds']});
export const ubahPapanInput=z.object({judul:judulZ}).strict();

const halamanZ=z.number().int().min(0).max(MAKS_HALAMAN-1);
const idGarisZ=z.string().regex(/^[A-Za-z0-9_-]{6,40}$/);
const aksiZ=z.discriminatedUnion('jenis',[
  z.object({jenis:z.literal('garis'),halaman:halamanZ,id:idGarisZ,alat:z.enum(['pena','stabilo']),warna:z.enum(WARNA),
    tebal:z.number().int().min(1).max(40),dari:z.number().int().min(0).max(MAKS_TITIK_GARIS*3),
    titik:z.array(z.number().finite()).max(900).refine(t=>t.length%3===0,{message:'TITIK_TIDAK_SAH'}),selesai:z.boolean()}).strict(),
  z.object({jenis:z.literal('hapus'),halaman:halamanZ,id:idGarisZ}).strict(),
  z.object({jenis:z.literal('bersihkan'),halaman:halamanZ}).strict(),
  z.object({jenis:z.literal('pindah'),halaman:halamanZ}).strict(),
  // `ke` = the index the new page gets: a retried request adds no second page.
  z.object({jenis:z.literal('tambah'),ke:z.number().int().min(1).max(MAKS_HALAMAN-1)}).strict(),
]);
export type Aksi=z.infer<typeof aksiZ>;
export const aksiInput=z.object({
  /** Random id of the sending tab, echoed in the broadcast so that tab skips its own changes. */
  klien:z.string().regex(/^[A-Za-z0-9_-]{6,40}$/),
  aksi:z.array(aksiZ).min(1).max(100),
}).strict();

// ---------- Rows ----------
interface PapanRow {
  id:string; lembaga_id:string; judul:string; token:string; tryout_id:string|null; halaman:Halaman[]; coretan:Garis[][];
  halaman_aktif:number; dibuat_oleh:string|null; dibuat_pada:Date; diubah_pada:Date;
}
const KOLOM_DAFTAR='id,judul,tryout_id,jsonb_array_length(halaman)::int AS jumlah_halaman,dibuat_pada,diubah_pada';

/** A tutor only reaches boards they created; owner/admin reach all. Throws 404 otherwise. */
async function idPapan(ctx:Ctx,id:string):Promise<string> {
  const r=await ctx.db.query<{id:string}>('SELECT id FROM papan WHERE lembaga_id=$1 AND id=$2 AND ($3::uuid IS NULL OR dibuat_oleh=$3)',
    [ctx.lembagaId,id,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!r.rows[0])throw notFound();
  return r.rows[0].id;
}

export async function daftarPapan(ctx:Ctx) {
  const r=await ctx.db.query<{id:string;judul:string;tryout_id:string|null;jumlah_halaman:number;dibuat_pada:Date;diubah_pada:Date}>(
    `SELECT ${KOLOM_DAFTAR} FROM papan WHERE lembaga_id=$1 AND ($2::uuid IS NULL OR dibuat_oleh=$2) ORDER BY diubah_pada DESC LIMIT 200`,
    [ctx.lembagaId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  return r.rows.map(p=>({id:p.id,judul:p.judul,tryoutId:p.tryout_id,jumlahHalaman:p.jumlah_halaman,dibuatPada:p.dibuat_pada,diubahPada:p.diubah_pada}));
}

/** Pages for a new board: blank, or one page per question of a tryout the caller may open. */
async function halamanDariTryout(ctx:Ctx,tryoutId:string,soalIds:string[]|undefined):Promise<{judul:string;halaman:Halaman[]}> {
  const t=await ctx.db.query<{judul:string}>('SELECT judul FROM tryout WHERE lembaga_id=$1 AND id=$2 AND ($3::uuid IS NULL OR dibuat_oleh=$3)',
    [ctx.lembagaId,tryoutId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!t.rows[0])throw notFound();
  const soal=(await ctx.db.query<{id:string;teks:string;opsi:string[]}>(`SELECT q.id,q.teks,q.opsi FROM tryout_soal q JOIN tryout_bagian b ON b.id=q.bagian_id
    WHERE q.lembaga_id=$1 AND q.tryout_id=$2 ORDER BY b.urutan,q.urutan`,[ctx.lembagaId,tryoutId])).rows;
  // Numbers are the question's place in the whole tryout, as the tutor knows it.
  const bernomor=soal.map((q,i)=>({...q,nomor:i+1}));
  let pilih=bernomor;
  if(soalIds){
    const ingin=new Set(soalIds);
    pilih=bernomor.filter(q=>ingin.has(q.id));
    if(pilih.length!==ingin.size)throw notFound();
  }
  if(!pilih.length)throw new AppError(409,'TRYOUT_TANPA_SOAL');
  return {judul:t.rows[0].judul,halaman:pilih.map(q=>({jenis:'soal' as const,nomor:q.nomor,teks:q.teks,opsi:q.opsi}))};
}

async function tokenBaru(db:Queryable):Promise<string> {
  for(;;){const t=tokenPapan();if(!(await db.query('SELECT 1 FROM papan WHERE token=$1',[t])).rowCount)return t;}
}

export async function buatPapan(ctx:Ctx,input:z.infer<typeof buatPapanInput>) {
  const dari=input.tryoutId?await halamanDariTryout(ctx,input.tryoutId,input.soalIds):null;
  const halaman:Halaman[]=dari?.halaman??[{jenis:'kosong'}];
  const judul=input.judul??dari?.judul??null;
  if(!judul)throw new AppError(400,'INPUT_TIDAK_VALID',{fields:[{path:'judul',message:'WAJIB_DIISI'}]});
  const now=ctx.now();
  const r=await ctx.db.query<{id:string}>(`INSERT INTO papan(lembaga_id,judul,token,tryout_id,halaman,coretan,dibuat_oleh,dibuat_pada,diubah_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id`,
    [ctx.lembagaId,judul,await tokenBaru(ctx.db),input.tryoutId??null,JSON.stringify(halaman),JSON.stringify(halaman.map(()=>[])),ctx.penggunaId,now]);
  return {id:r.rows[0]!.id};
}

// ---------- Live rooms ----------
export interface Pendengar {
  kirim(teks:string):void;
  /** Bytes queued and not yet sent; a slow listener is dropped. */
  antre():number;
  putus():void;
  /** Opened with the student link (counted as watching); staff streams are not counted. */
  murid:boolean;
  /** Client address, for the per-address cap. */
  ip:string;
  /** Bytes of the first message (the whole board); the slow-listener limit comes on top of it. */
  awal?:number;
}

export interface Ruang {
  id:string; lembagaId:string; token:string; judul:string;
  halaman:Halaman[]; garis:Garis[][]; aktif:number; jumlahTitik:number;
  pendengar:Set<Pendengar>;
  simpan:NodeJS.Timeout|null; lupakan:NodeJS.Timeout|null;
  /** Bumped on every change, so a save that started earlier doesn't hide a newer change. */
  versi:number; tersimpan:number;
  /** A save is running: the next one waits for it, so saves never finish out of order. */
  menulis:boolean;
}

const pembulat=(n:number,d:number)=>Math.round(n*d)/d;
const jepit=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));

/** The board as the browser draws it. Students get the same, minus nothing: a board has no answer keys. */
function keadaanRuang(r:Ruang) {
  return {judul:r.judul,halaman:r.halaman,garis:r.garis,aktif:r.aktif,lebar:LEBAR,tinggi:TINGGI};
}
const pesan=(jenis:string,data:unknown)=>`event: ${jenis}\ndata: ${JSON.stringify(data)}\n\n`;

export class PusatPapan {
  private readonly ruang=new Map<string,Promise<Ruang>>();
  constructor(private readonly db:Db,private readonly now:()=>Date) {}

  private async muat(lembagaId:string,id:string):Promise<Ruang> {
    let p=this.ruang.get(id);
    if(!p){
      p=(async()=>{
        const r=await this.db.query<PapanRow>('SELECT * FROM papan WHERE lembaga_id=$1 AND id=$2',[lembagaId,id]);
        const row=r.rows[0];
        if(!row)throw notFound();
        const garis=row.halaman.map((_,i)=>row.coretan[i]??[]);
        return {id:row.id,lembagaId:row.lembaga_id,token:row.token,judul:row.judul,halaman:row.halaman,garis,
          aktif:Math.min(row.halaman_aktif,row.halaman.length-1),jumlahTitik:garis.flat().reduce((n,g)=>n+g.titik.length/3,0),
          pendengar:new Set(),simpan:null,lupakan:null,versi:0,tersimpan:0,menulis:false};
      })();
      this.ruang.set(id,p);
      p.catch(()=>this.ruang.delete(id));
    }
    const r=await p;
    this.jadwalkanLupa(r);
    return r;
  }

  /** The live board for staff (checks the institution and, for tutors, ownership). */
  async untukStaf(ctx:Ctx,id:string,publicAppUrl:string) {
    const r=await this.muat(ctx.lembagaId,await idPapan(ctx,id));
    return {id:r.id,...keadaanRuang(r),tautan:tautanPapan(publicAppUrl,r.token),penonton:this.jumlahMurid(r)};
  }

  /** The room behind a student link, or 404. */
  async dariToken(token:string):Promise<Ruang> {
    if(!tokenPapanPattern.test(token))throw notFound();
    const r=await this.db.query<{id:string;lembaga_id:string}>('SELECT id,lembaga_id FROM papan WHERE token=$1',[token]);
    if(!r.rows[0])throw notFound();
    return this.muat(r.rows[0].lembaga_id,r.rows[0].id);
  }
  async untukMurid(token:string) {
    const r=await this.dariToken(token);
    return keadaanRuang(r);
  }

  async ruangStaf(ctx:Ctx,id:string):Promise<Ruang> { return this.muat(ctx.lembagaId,await idPapan(ctx,id)); }

  /** True when the room takes no more listeners (checked before a stream is opened). */
  penuh(r:Ruang,ip:string) {
    if(r.pendengar.size>=MAKS_PENDENGAR)return true;
    let n=0;for(const p of r.pendengar)if(p.ip===ip)n++;
    return n>=MAKS_PENDENGAR_PER_IP;
  }

  /** Adds a live listener; sends the whole board first. Returns a function that removes it. */
  dengarkan(r:Ruang,p:Pendengar):()=>void {
    if(this.penuh(r,p.ip))throw new AppError(429,'PAPAN_PENUH');
    r.pendengar.add(p);
    if(r.lupakan){clearTimeout(r.lupakan);r.lupakan=null;}
    const awal=`retry: 3000\n\n${pesan('awal',keadaanRuang(r))}`;
    p.awal=Buffer.byteLength(awal);
    p.kirim(awal);
    this.siarkan(r,'penonton',{jumlah:this.jumlahMurid(r)});
    return ()=>{
      if(!r.pendengar.delete(p))return;
      this.siarkan(r,'penonton',{jumlah:this.jumlahMurid(r)});
      this.jadwalkanLupa(r);
    };
  }

  private jumlahMurid(r:Ruang) { let n=0;for(const p of r.pendengar)if(p.murid)n++;return n; }

  private siarkan(r:Ruang,jenis:string,data:unknown) {
    const teks=pesan(jenis,data);
    for(const p of [...r.pendengar]){
      // putus() runs the listener's own cleanup, which removes it and updates the count.
      if(p.antre()>BATAS_ANTRE+(p.awal??0)){p.putus();continue;}
      p.kirim(teks);
    }
  }

  /**
   * Applies the tutor's changes in order and broadcasts the ones that changed something.
   * A stroke arrives in pieces: `dari` is the index (in numbers, not points) where the piece starts.
   * A piece that overlaps what the server already has (a retried request) only adds the new tail;
   * one that would leave a gap is dropped.
   */
  terapkan(r:Ruang,klien:string,aksi:Aksi[]) {
    const berlaku:unknown[]=[];
    try { for(const a of aksi){
      const h=a.jenis==='tambah'?-1:a.halaman;
      if(h>=r.halaman.length)throw new AppError(400,'HALAMAN_TIDAK_ADA');
      if(a.jenis==='garis'){
        const daftar=r.garis[h]!;
        let g=daftar.find(x=>x.id===a.id);
        if(!g){
          if(a.dari!==0)continue;
          if(daftar.length>=MAKS_GARIS_HALAMAN)throw new AppError(409,'PAPAN_PENUH_CORETAN');
          g={id:a.id,alat:a.alat,warna:a.warna,tebal:a.tebal,titik:[],selesai:false};
          daftar.push(g);
        }
        if(g.selesai)continue;
        const lewati=g.titik.length-a.dari;
        if(lewati<0||lewati%3!==0)continue;
        const baru:number[]=[];
        for(let i=lewati;i<a.titik.length;i+=3){
          baru.push(pembulat(jepit(a.titik[i]!,-50,LEBAR+50),10),pembulat(jepit(a.titik[i+1]!,-50,TINGGI+50),10),pembulat(jepit(a.titik[i+2]!,0,1),100));
        }
        const n=baru.length/3;
        if(g.titik.length/3+n>MAKS_TITIK_GARIS||r.jumlahTitik+n>MAKS_TITIK_PAPAN)throw new AppError(409,'PAPAN_PENUH_CORETAN');
        g.titik.push(...baru);
        r.jumlahTitik+=n;
        if(a.selesai)g.selesai=true;
        if(baru.length||a.selesai)berlaku.push({...a,dari:g.titik.length-baru.length,titik:baru});
      } else if(a.jenis==='hapus'){
        const daftar=r.garis[h]!;
        const i=daftar.findIndex(x=>x.id===a.id);
        if(i<0)continue;
        r.jumlahTitik-=daftar[i]!.titik.length/3;
        daftar.splice(i,1);
        berlaku.push(a);
      } else if(a.jenis==='bersihkan'){
        if(!r.garis[h]!.length)continue;
        r.jumlahTitik-=r.garis[h]!.reduce((n,g)=>n+g.titik.length/3,0);
        r.garis[h]=[];
        berlaku.push(a);
      } else if(a.jenis==='pindah'){
        if(r.aktif===h)continue;
        r.aktif=h;
        berlaku.push(a);
      } else {
        if(r.halaman.length!==a.ke)continue;
        if(r.halaman.length>=MAKS_HALAMAN)throw new AppError(409,'PAPAN_PENUH_HALAMAN');
        r.halaman.push({jenis:'kosong'});
        r.garis.push([]);
        r.aktif=r.halaman.length-1;
        berlaku.push(a);
      }
    } } finally {
      // Changes applied before a refused one stay, so everyone must still see them.
      if(berlaku.length){
        this.siarkan(r,'aksi',{klien,aksi:berlaku});
        this.tandaiBerubah(r);
      }
    }
    return {halaman:r.halaman.length,aktif:r.aktif};
  }

  async ubahJudul(ctx:Ctx,id:string,judul:string) {
    const r=await this.ruangStaf(ctx,id);
    r.judul=judul;
    await this.db.query('UPDATE papan SET judul=$3,diubah_pada=$4 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,r.id,judul,this.now()]);
    this.siarkan(r,'judul',{judul});
    return {judul};
  }

  async hapus(ctx:Ctx,id:string) {
    const pid=await idPapan(ctx,id);
    await this.db.query('DELETE FROM papan WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,pid]);
    const p=this.ruang.get(pid);
    this.ruang.delete(pid);
    const r=await p?.catch(()=>null);
    if(r){
      if(r.simpan)clearTimeout(r.simpan);
      if(r.lupakan)clearTimeout(r.lupakan);
      r.simpan=r.lupakan=null;
      this.siarkan(r,'tutup',{});
      for(const l of r.pendengar)l.putus();
      r.pendengar.clear();
    }
    return {ok:true};
  }

  private tandaiBerubah(r:Ruang) {
    r.versi++;
    if(r.simpan)return;
    r.simpan=setTimeout(()=>{r.simpan=null;void this.tulis(r);},r.jumlahTitik>TITIK_BESAR?SIMPAN_BESAR_MS:SIMPAN_MS);
    r.simpan.unref();
  }

  private async tulis(r:Ruang) {
    if(r.menulis){
      // Another save is running: come back after it instead of racing it.
      if(!r.simpan){r.simpan=setTimeout(()=>{r.simpan=null;void this.tulis(r);},SIMPAN_MS);r.simpan.unref();}
      return;
    }
    const versi=r.versi;
    if(versi===r.tersimpan)return;
    r.menulis=true;
    try {
      await this.db.query('UPDATE papan SET halaman=$3,coretan=$4,halaman_aktif=$5,diubah_pada=$6 WHERE lembaga_id=$1 AND id=$2',
        [r.lembagaId,r.id,JSON.stringify(r.halaman),JSON.stringify(r.garis),r.aktif,this.now()]);
      r.tersimpan=Math.max(r.tersimpan,versi);
    } catch(e) {
      console.error('papan: gagal menyimpan',r.id,e);
      // Try again later rather than lose the strokes.
      if(!r.simpan){r.simpan=setTimeout(()=>{r.simpan=null;void this.tulis(r);},SIMPAN_MS*4);r.simpan.unref();}
    } finally {r.menulis=false;}
    this.jadwalkanLupa(r);
  }

  /** Drops an idle room from memory once nobody listens and everything is saved. */
  private jadwalkanLupa(r:Ruang) {
    if(r.lupakan)clearTimeout(r.lupakan);
    r.lupakan=null;
    if(r.pendengar.size)return;
    r.lupakan=setTimeout(()=>{
      r.lupakan=null;
      if(r.pendengar.size||r.simpan||r.versi!==r.tersimpan)return;
      this.ruang.delete(r.id);
    },LUPAKAN_MS);
    r.lupakan.unref();
  }

  /** Writes every unsaved board and closes all listeners (API shutdown). */
  async tutup() {
    const semua=await Promise.all([...this.ruang.values()].map(p=>p.catch(()=>null)));
    for(const r of semua){
      if(!r)continue;
      if(r.simpan){clearTimeout(r.simpan);r.simpan=null;}
      if(r.lupakan){clearTimeout(r.lupakan);r.lupakan=null;}
      for(const l of r.pendengar)l.putus();
      r.pendengar.clear();
    }
    // Twice: a request that was already running when shutdown began may have changed a board after
    // the first save took its copy. Saves of one board never overlap (see tulis).
    for(let putaran=0;putaran<2;putaran++){
      await Promise.all(semua.map(async r=>{
        if(!r)return;
        while(r.menulis)await new Promise(ok=>setTimeout(ok,20));
        if(r.simpan){clearTimeout(r.simpan);r.simpan=null;}
        await this.tulis(r);
      }));
    }
    for(const r of semua){
      if(r?.lupakan){clearTimeout(r.lupakan);r.lupakan=null;}
      if(r?.simpan){clearTimeout(r.simpan);r.simpan=null;}
    }
    this.ruang.clear();
  }
}

/**
 * An image for a student, opened with the board link: only images the board's own pages refer to,
 * and only of the board's institution.
 */
export async function gambarPapan(db:Db,pusat:PusatPapan,token:string,id:string):Promise<{mime:string;isi:Buffer}> {
  const r=await pusat.dariToken(token);
  const ids=new Set(tokenDalam(r.halaman.flatMap(h=>h.jenis==='soal'?[h.teks,...h.opsi]:[])));
  if(!ids.has(id.toLowerCase()))throw notFound();
  const g=await db.query<{mime:string;isi:Buffer}>('SELECT mime,isi FROM gambar_soal WHERE lembaga_id=$1 AND id=$2',[r.lembagaId,id.toLowerCase()]);
  if(!g.rows[0])throw notFound();
  return g.rows[0];
}

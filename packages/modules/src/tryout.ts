import { randomBytes,randomInt } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { hashToken } from './auth.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import type { Bahasa } from './bahasa.js';
import { periksaGambarSoal } from './gambar-soal.js';
import { cekBanjirCalon,simpanCalon } from './calon-murid.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';

/*
 * Tryouts: multiple-choice tests taken from a shared class link (/t/<token>).
 * A student picks their name; the browser then holds a random key (only its
 * sha256 is stored), so one name works on one device until a teacher resets it.
 *
 * Time is enforced on the server, per section: when a section's time is up the
 * next one starts at that deadline, and after the last section the attempt is
 * finished. Nothing runs on a timer: the state is derived from (bagian_ke,
 * bagian_mulai_pada) on every read and write. Stored state is only advanced for
 * deadlines older than the answer grace period, so an answer sent just before
 * the deadline that arrives a little late is still accepted.
 *
 * Scores are never stored: they are computed from the answers, so correcting a
 * key re-scores everyone.
 */
export const tokenTryout=()=>randomBytes(16).toString('base64url');
export const tokenTryoutPattern=/^[A-Za-z0-9_-]{22,64}$/;
const kunciPattern=/^[A-Za-z0-9_-]{43}$/;
/** An answer may arrive this long after its section's deadline (network delay). */
export const TENGGANG_MS=20_000;

// ---------- Validation ----------
const opsiZ=z.array(z.string().trim().min(1).max(1000)).min(2).max(5);
const kunciZ=z.number().int().min(0).max(4);
const kosongJadiNull=(max:number)=>z.string().trim().max(max).nullish().transform(v=>v||null);
const soalDasar={teks:z.string().trim().min(1).max(4000),opsi:opsiZ,kunci:kunciZ,pembahasan:kosongJadiNull(4000),topik:kosongJadiNull(120)};
const kunciSah=(s:{opsi:string[];kunci:number})=>s.kunci<s.opsi.length;
export const soalInput=z.object(soalDasar).strict().refine(kunciSah,{message:'KUNCI_TIDAK_SAH',path:['kunci']});
export const ubahSoalInput=z.object({...soalDasar}).partial().strict();

const bagianZ=z.object({id:z.uuid().optional(),judul:z.string().trim().min(1).max(80),durasiMenit:z.number().int().min(1).max(300)}).strict();
const pengaturan={
  judul:z.string().trim().min(1).max(120),
  mapel:kosongJadiNull(80),
  petunjuk:kosongJadiNull(1000),
  bagian:z.array(bagianZ).min(1).max(10),
  jadwalIds:z.array(z.uuid()).max(50),
  muridIds:z.array(z.uuid()).max(500),
  acakSoal:z.boolean(),
  acakOpsi:z.boolean(),
  tampilHasil:z.enum(['langsung','setelah_ditutup','tidak']),
  tampilPembahasan:z.boolean(),
  poinBenar:z.number().int().min(1).max(100),
  poinSalah:z.number().int().min(-100).max(0),
  poinKosong:z.number().int().min(-100).max(0),
  /** Anyone with the link may register and take it; each taker becomes a prospective student. */
  terbukaUmum:z.boolean(),
};
export const tryoutInput=z.object(pengaturan).partial().required({judul:true}).strict();
export const ubahTryoutInput=z.object(pengaturan).partial().strict();

export const tambahSoalInput=z.object({
  bagianId:z.uuid(),
  soal:z.array(soalInput).min(1).max(100),
  sumber:z.enum(['manual','excel','ai']).default('manual'),
  simpanKeBank:z.boolean().default(true),
  mapel:kosongJadiNull(80),
}).strict();

const sel=z.union([z.string(),z.number()]).nullish().transform(v=>v===null||v===undefined?'':String(v).trim());
export const imporSoalInput=z.object({
  bagianId:z.uuid(),
  simpan:z.boolean().default(false),
  baris:z.array(z.object({teks:sel,a:sel,b:sel,c:sel,d:sel,e:sel,kunci:sel,pembahasan:sel,topik:sel}).strip()).min(1).max(200),
}).strict();
export const ambilBankInput=z.object({bagianId:z.uuid(),soalIds:z.array(z.uuid()).min(1).max(200)}).strict();
export const geserInput=z.object({arah:z.enum(['naik','turun'])}).strict();
export const resetInput=z.object({ulang:z.boolean().default(false)}).strict();

export const bankInput=z.object({...soalDasar,mapel:kosongJadiNull(80),jenjang:kosongJadiNull(40),sumber:z.enum(['manual','excel','ai']).default('manual')}).strict()
  .refine(kunciSah,{message:'KUNCI_TIDAK_SAH',path:['kunci']});
export const ubahBankInput=z.object({...soalDasar,mapel:kosongJadiNull(80),jenjang:kosongJadiNull(40)}).partial().strict();
export const bankQuery=z.object({mapel:z.string().max(80).optional(),topik:z.string().max(120).optional(),q:z.string().max(200).optional()}).strict();

// ---------- Rows ----------
interface TryoutRow {
  id:string; lembaga_id:string; judul:string; mapel:string|null; petunjuk:string|null; status:'draf'|'dibuka'|'ditutup'; token:string;
  acak_soal:boolean; acak_opsi:boolean; tampil_hasil:'langsung'|'setelah_ditutup'|'tidak'; tampil_pembahasan:boolean;
  poin_benar:number; poin_salah:number; poin_kosong:number; dibuka_pada:Date|null; ditutup_pada:Date|null; hasil_dibagikan_pada:Date|null;
  dibuat_oleh:string|null; dibuat_pada:Date; terbuka_umum:boolean;
}
interface BagianRow { id:string; urutan:number; judul:string; durasi_menit:number; }
interface SoalRow { id:string; bagian_id:string; urutan:number; teks:string; opsi:string[]; kunci:number; pembahasan:string|null; topik:string|null; asal_soal_id:string|null; }
interface PesertaRow {
  id:string; murid_id:string|null; calon_murid_id:string|null; nama:string; jenjang:string|null; kunci_hash:string|null; mulai_pada:Date|null; bagian_ke:number;
  bagian_mulai_pada:Date|null; selesai_pada:Date|null; urutan:{soal:string[];opsi:Record<string,number[]>}|null;
}
const KOLOM_PESERTA=`p.id,p.murid_id,p.calon_murid_id,COALESCE(m.nama,c.nama_anak) AS nama,COALESCE(m.jenjang,c.jenjang) AS jenjang,p.kunci_hash,p.mulai_pada,p.bagian_ke,p.bagian_mulai_pada,p.selesai_pada,p.urutan`;
/** A participant is a student, or a prospective student who registered for a public tryout. */
const JOIN_ORANG=`LEFT JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id
  LEFT JOIN calon_murid c ON c.lembaga_id=p.lembaga_id AND c.id=p.calon_murid_id`;

/** A tutor only sees tryouts they created; owner/admin see all. */
async function bacaTryout(ctx:Ctx,db:Queryable,id:string,kunci=false):Promise<TryoutRow> {
  const r=await db.query<TryoutRow>(`SELECT * FROM tryout WHERE lembaga_id=$1 AND id=$2 AND ($3::uuid IS NULL OR dibuat_oleh=$3)${kunci?' FOR UPDATE':''}`,
    [ctx.lembagaId,id,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}
async function bacaBagian(db:Queryable,lembagaId:string,tryoutId:string):Promise<BagianRow[]> {
  return (await db.query<BagianRow>('SELECT id,urutan,judul,durasi_menit FROM tryout_bagian WHERE lembaga_id=$1 AND tryout_id=$2 ORDER BY urutan',[lembagaId,tryoutId])).rows;
}
async function bacaSoal(db:Queryable,lembagaId:string,tryoutId:string):Promise<SoalRow[]> {
  return (await db.query<SoalRow>(`SELECT q.id,q.bagian_id,q.urutan,q.teks,q.opsi,q.kunci,q.pembahasan,q.topik,q.asal_soal_id
    FROM tryout_soal q JOIN tryout_bagian b ON b.id=q.bagian_id WHERE q.lembaga_id=$1 AND q.tryout_id=$2 ORDER BY b.urutan,q.urutan`,[lembagaId,tryoutId])).rows;
}
async function bacaPeserta(db:Queryable,lembagaId:string,tryoutId:string):Promise<PesertaRow[]> {
  return (await db.query<PesertaRow>(`SELECT ${KOLOM_PESERTA} FROM tryout_peserta p ${JOIN_ORANG}
    WHERE p.lembaga_id=$1 AND p.tryout_id=$2 ORDER BY COALESCE(m.nama,c.nama_anak)`,[lembagaId,tryoutId])).rows;
}
async function sudahDikerjakan(db:Queryable,lembagaId:string,tryoutId:string):Promise<boolean> {
  return !!(await db.query('SELECT 1 FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2 AND mulai_pada IS NOT NULL LIMIT 1',[lembagaId,tryoutId])).rowCount;
}
async function wajibBelumDikerjakan(db:Queryable,lembagaId:string,tryoutId:string) {
  if(await sudahDikerjakan(db,lembagaId,tryoutId))throw new AppError(409,'TRYOUT_SUDAH_DIKERJAKAN');
}

// ---------- Timeline ----------
type Keadaan=
  | {status:'belum'}
  | {status:'mengerjakan';ke:number;mulai:Date;akhir:Date}
  | {status:'selesai';selesaiPada:Date;ke:number;mulai:Date|null};

/** The attempt's state at instant `at`, derived from the stored section pointer. Pure. */
export function keadaan(p:Pick<PesertaRow,'mulai_pada'|'selesai_pada'|'bagian_ke'|'bagian_mulai_pada'>,bagian:Pick<BagianRow,'durasi_menit'>[],at:Date):Keadaan {
  if(!p.mulai_pada)return {status:'belum'};
  if(p.selesai_pada)return {status:'selesai',selesaiPada:p.selesai_pada,ke:p.bagian_ke,mulai:p.bagian_mulai_pada};
  let ke=p.bagian_ke,mulai=(p.bagian_mulai_pada??p.mulai_pada).getTime();
  for(;;){
    const b=bagian[ke];
    if(!b)return {status:'selesai',selesaiPada:new Date(mulai),ke,mulai:new Date(mulai)};
    const akhir=mulai+b.durasi_menit*60_000;
    if(at.getTime()<akhir)return {status:'mengerjakan',ke,mulai:new Date(mulai),akhir:new Date(akhir)};
    ke++;mulai=akhir;
  }
}

/** Writes the state at `at` if the stored pointer is behind it. */
async function simpanKeadaan(db:Queryable,lembagaId:string,p:PesertaRow,k:Keadaan) {
  if(k.status==='belum')return;
  if(k.status==='selesai'){
    if(p.selesai_pada)return;
    await db.query('UPDATE tryout_peserta SET bagian_ke=$3,bagian_mulai_pada=COALESCE($4,bagian_mulai_pada),selesai_pada=$5 WHERE lembaga_id=$1 AND id=$2 AND selesai_pada IS NULL AND bagian_ke<=$3',
      [lembagaId,p.id,k.ke,k.mulai,k.selesaiPada]);
    p.selesai_pada=k.selesaiPada;p.bagian_ke=k.ke;
    return;
  }
  if(k.ke===p.bagian_ke)return;
  // A stale state computed before a concurrent /lanjut must never move the pointer back.
  await db.query('UPDATE tryout_peserta SET bagian_ke=$3,bagian_mulai_pada=$4 WHERE lembaga_id=$1 AND id=$2 AND selesai_pada IS NULL AND bagian_ke<$3',[lembagaId,p.id,k.ke,k.mulai]);
  p.bagian_ke=k.ke;p.bagian_mulai_pada=k.mulai;
}

/** Persists deadlines that are older than the grace period; returns the state at `now` for display. */
async function segarkan(db:Queryable,lembagaId:string,p:PesertaRow,bagian:BagianRow[],now:Date):Promise<Keadaan> {
  await simpanKeadaan(db,lembagaId,p,keadaan(p,bagian,new Date(now.getTime()-TENGGANG_MS)));
  return keadaan(p,bagian,now);
}

// ---------- Scoring ----------
interface Skor { pesertaId:string; muridId:string|null; nama:string; benar:number; salah:number; kosong:number; skor:number; nilai:number; }
export interface Peringkat extends Skor { peringkat:number; durasiDetik:number; selesaiPada:Date; }

async function hitungSkor(db:Queryable,t:TryoutRow,jumlahSoal:number):Promise<Map<string,Skor>> {
  const r=await db.query<{id:string;murid_id:string|null;nama:string;benar:number;salah:number}>(`SELECT p.id,p.murid_id,COALESCE(m.nama,c.nama_anak) AS nama,
      count(*) FILTER (WHERE j.pilihan IS NOT NULL AND j.pilihan=q.kunci)::int AS benar,
      count(*) FILTER (WHERE j.pilihan IS NOT NULL AND j.pilihan<>q.kunci)::int AS salah
    FROM tryout_peserta p ${JOIN_ORANG}
    LEFT JOIN tryout_jawaban j ON j.peserta_id=p.id LEFT JOIN tryout_soal q ON q.id=j.soal_id
    WHERE p.lembaga_id=$1 AND p.tryout_id=$2 GROUP BY p.id,m.nama,c.nama_anak`,[t.lembaga_id,t.id]);
  const maks=jumlahSoal*t.poin_benar;
  return new Map(r.rows.map(x=>{
    const kosong=Math.max(0,jumlahSoal-x.benar-x.salah);
    const skor=x.benar*t.poin_benar+x.salah*t.poin_salah+kosong*t.poin_kosong;
    return [x.id,{pesertaId:x.id,muridId:x.murid_id,nama:x.nama,benar:x.benar,salah:x.salah,kosong,skor,nilai:maks?Math.round(100*Math.max(skor,0)/maks):0}];
  }));
}

/** Ranking of finished participants: score desc, then time taken asc; equal scores share a rank. */
export function urutkanPeringkat(baris:Array<Skor&{durasiDetik:number;selesaiPada:Date}>):Peringkat[] {
  const urut=[...baris].sort((a,b)=>b.skor-a.skor||a.durasiDetik-b.durasiDetik||a.nama.localeCompare(b.nama));
  return urut.map(x=>({...x,peringkat:1+urut.filter(y=>y.skor>x.skor).length}));
}

interface HasilInternal { jumlahSoal:number; skorMaks:number; peringkat:Peringkat[]; peserta:PesertaRow[]; keadaan:Map<string,Keadaan>; soal:SoalRow[]; bagian:BagianRow[]; }
/** Results of one tryout at `now`, applying elapsed deadlines first. */
async function hasilInternal(db:Queryable,t:TryoutRow,now:Date):Promise<HasilInternal> {
  const [bagian,soal,peserta]=await Promise.all([bacaBagian(db,t.lembaga_id,t.id),bacaSoal(db,t.lembaga_id,t.id),bacaPeserta(db,t.lembaga_id,t.id)]);
  const st=new Map<string,Keadaan>();
  for(const p of peserta)st.set(p.id,await segarkan(db,t.lembaga_id,p,bagian,now));
  const skor=await hitungSkor(db,t,soal.length);
  const selesai=peserta.flatMap(p=>{
    const k=st.get(p.id)!,s=skor.get(p.id);
    // Only attempts whose finish is persisted: answers are still accepted for TENGGANG_MS after
    // the last deadline, so a score shown earlier could still change (and would reveal keys).
    if(k.status!=='selesai'||!p.selesai_pada||!s||!p.mulai_pada)return [];
    return [{...s,selesaiPada:k.selesaiPada,durasiDetik:Math.max(0,Math.round((k.selesaiPada.getTime()-p.mulai_pada.getTime())/1000))}];
  });
  return {jumlahSoal:soal.length,skorMaks:soal.length*t.poin_benar,peringkat:urutkanPeringkat(selesai),peserta,keadaan:st,soal,bagian};
}

// ---------- Participants ----------
/** Students for the given classes and students; every id must belong to the institution (and, for a tutor, to their classes). */
async function pesertaDariInput(ctx:Ctx,db:Queryable,jadwalIds:string[],muridIds:string[]):Promise<string[]> {
  const tutor=ctx.peran==='tutor'?ctx.penggunaId:null;
  const hasil=new Set<string>();
  const jIds=[...new Set(jadwalIds)];
  if(jIds.length){
    const j=await db.query<{id:string}>('SELECT id FROM jadwal WHERE lembaga_id=$1 AND id=ANY($2::uuid[]) AND ($3::uuid IS NULL OR tutor_id=$3)',[ctx.lembagaId,jIds,tutor]);
    if(j.rowCount!==jIds.length)throw notFound();
    const m=await db.query<{murid_id:string}>(`SELECT jm.murid_id FROM jadwal_murid jm JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif
      WHERE jm.lembaga_id=$1 AND jm.jadwal_id=ANY($2::uuid[])`,[ctx.lembagaId,jIds]);
    for(const x of m.rows)hasil.add(x.murid_id);
  }
  const mIds=[...new Set(muridIds)];
  if(mIds.length){
    const m=await db.query<{id:string}>(`SELECT m.id FROM murid m WHERE m.lembaga_id=$1 AND m.id=ANY($2::uuid[])
      AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id
        WHERE jm.lembaga_id=m.lembaga_id AND jm.murid_id=m.id AND j.tutor_id=$3))`,[ctx.lembagaId,mIds,tutor]);
    if(m.rowCount!==mIds.length)throw notFound();
    for(const x of m.rows)hasil.add(x.id);
  }
  return [...hasil];
}

export async function pilihanPeserta(ctx:Ctx) {
  const tutor=ctx.peran==='tutor'?ctx.penggunaId:null;
  const kelas=await ctx.db.query(`SELECT j.id,j.judul,COALESCE(array_agg(jm.murid_id ORDER BY m.nama) FILTER (WHERE m.id IS NOT NULL),'{}') AS "muridIds"
    FROM jadwal j LEFT JOIN jadwal_murid jm ON jm.lembaga_id=j.lembaga_id AND jm.jadwal_id=j.id
    LEFT JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif
    WHERE j.lembaga_id=$1 AND j.aktif AND ($2::uuid IS NULL OR j.tutor_id=$2) GROUP BY j.id ORDER BY j.judul`,[ctx.lembagaId,tutor]);
  const murid=await ctx.db.query(`SELECT m.id,m.nama,m.jenjang FROM murid m WHERE m.lembaga_id=$1 AND m.aktif
    AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id
      WHERE jm.lembaga_id=m.lembaga_id AND jm.murid_id=m.id AND j.tutor_id=$2)) ORDER BY m.nama`,[ctx.lembagaId,tutor]);
  return {kelas:kelas.rows,murid:murid.rows};
}

// ---------- Tryout CRUD ----------
export async function daftarTryout(ctx:Ctx) {
  const r=await ctx.db.query(`SELECT t.id,t.judul,t.mapel,t.status,t.dibuat_pada AS "dibuatPada",t.dibuka_pada AS "dibukaPada",t.ditutup_pada AS "ditutupPada",
      t.hasil_dibagikan_pada AS "hasilDibagikanPada",
      (SELECT count(*)::int FROM tryout_soal q WHERE q.lembaga_id=t.lembaga_id AND q.tryout_id=t.id) AS "jumlahSoal",
      (SELECT count(*)::int FROM tryout_peserta p WHERE p.lembaga_id=t.lembaga_id AND p.tryout_id=t.id) AS "jumlahPeserta",
      (SELECT count(*)::int FROM tryout_peserta p WHERE p.lembaga_id=t.lembaga_id AND p.tryout_id=t.id AND p.selesai_pada IS NOT NULL) AS selesai
    FROM tryout t WHERE t.lembaga_id=$1 AND ($2::uuid IS NULL OR t.dibuat_oleh=$2) ORDER BY t.dibuat_pada DESC,t.id`,[ctx.lembagaId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  return r.rows;
}

async function tokenBaru(db:Queryable):Promise<string> {
  for(;;){const t=tokenTryout();if(!(await db.query('SELECT 1 FROM tryout WHERE token=$1',[t])).rowCount)return t;}
}

export async function buatTryout(ctx:Ctx,input:z.infer<typeof tryoutInput>) {
  return withTransaction(ctx.db,async tx=>{
    const murid=await pesertaDariInput(ctx,tx,input.jadwalIds??[],input.muridIds??[]);
    const r=await tx.query<{id:string}>(`INSERT INTO tryout(lembaga_id,judul,mapel,petunjuk,token,acak_soal,acak_opsi,tampil_hasil,tampil_pembahasan,poin_benar,poin_salah,poin_kosong,dibuat_oleh,dibuat_pada)
      VALUES ($1,$2,$3,$4,$5,COALESCE($6,true),COALESCE($7,false),COALESCE($8,'setelah_ditutup'),COALESCE($9,true),COALESCE($10,1),COALESCE($11,0),COALESCE($12,0),$13,$14) RETURNING id`,
      [ctx.lembagaId,input.judul,input.mapel??null,input.petunjuk??null,await tokenBaru(tx),input.acakSoal??null,input.acakOpsi??null,input.tampilHasil??null,
        input.tampilPembahasan??null,input.poinBenar??null,input.poinSalah??null,input.poinKosong??null,ctx.penggunaId,ctx.now()]);
    const id=r.rows[0]!.id;
    // No UI copy on the server: a default single section takes the tryout's own title.
    const bagian=input.bagian??[{judul:input.judul.slice(0,80),durasiMenit:60}];
    for(const [i,b] of bagian.entries())await tx.query('INSERT INTO tryout_bagian(lembaga_id,tryout_id,urutan,judul,durasi_menit) VALUES ($1,$2,$3,$4,$5)',[ctx.lembagaId,id,i,b.judul,b.durasiMenit]);
    for(const m of murid)await tx.query('INSERT INTO tryout_peserta(lembaga_id,tryout_id,murid_id) VALUES ($1,$2,$3)',[ctx.lembagaId,id,m]);
    return {id};
  });
}

const statusPeserta=(k:Keadaan)=>k.status;

export async function detailTryout(ctx:Ctx,id:string,publicAppUrl:string) {
  const t=await bacaTryout(ctx,ctx.db,id);
  const [bagian,soal,peserta]=await Promise.all([bacaBagian(ctx.db,ctx.lembagaId,id),bacaSoal(ctx.db,ctx.lembagaId,id),bacaPeserta(ctx.db,ctx.lembagaId,id)]);
  const now=ctx.now();
  const st=new Map<string,Keadaan>();
  for(const p of peserta)st.set(p.id,await segarkan(ctx.db,ctx.lembagaId,p,bagian,now));
  return {id:t.id,judul:t.judul,mapel:t.mapel,petunjuk:t.petunjuk,status:t.status,tautan:tautanTryout(publicAppUrl,t.token),
    acakSoal:t.acak_soal,acakOpsi:t.acak_opsi,tampilHasil:t.tampil_hasil,tampilPembahasan:t.tampil_pembahasan,
    poinBenar:t.poin_benar,poinSalah:t.poin_salah,poinKosong:t.poin_kosong,dibukaPada:t.dibuka_pada,ditutupPada:t.ditutup_pada,hasilDibagikanPada:t.hasil_dibagikan_pada,
    terbukaUmum:t.terbuka_umum,sudahDikerjakan:peserta.some(p=>p.mulai_pada),
    bagian:bagian.map(b=>({id:b.id,urutan:b.urutan,judul:b.judul,durasiMenit:b.durasi_menit,
      soal:soal.filter(q=>q.bagian_id===b.id).map(q=>({id:q.id,urutan:q.urutan,teks:q.teks,opsi:q.opsi,kunci:q.kunci,pembahasan:q.pembahasan,topik:q.topik,asalSoalId:q.asal_soal_id}))})),
    peserta:peserta.map(p=>{const k=st.get(p.id)!;return {id:p.id,muridId:p.murid_id,calonMuridId:p.calon_murid_id,nama:p.nama,jenjang:p.jenjang,status:statusPeserta(k),terkunci:!!p.kunci_hash,
      mulaiPada:p.mulai_pada,selesaiPada:k.status==='selesai'?k.selesaiPada:null};}),
  };
}

export const tautanTryout=(base:string,token:string)=>`${base.replace(/\/$/,'')}/t/${token}`;

export async function ubahTryout(ctx:Ctx,id:string,input:z.infer<typeof ubahTryoutInput>) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    const kolom:Array<[string,unknown]>=[];
    const map:Record<string,string>={judul:'judul',mapel:'mapel',petunjuk:'petunjuk',acakSoal:'acak_soal',acakOpsi:'acak_opsi',tampilHasil:'tampil_hasil',
      tampilPembahasan:'tampil_pembahasan',poinBenar:'poin_benar',poinSalah:'poin_salah',poinKosong:'poin_kosong',terbukaUmum:'terbuka_umum'};
    // A public tryout collects prospects' contact details, which only the owner and admins may see.
    if(input.terbukaUmum!==undefined)wajibPengelola(ctx);
    for(const [k,c] of Object.entries(map))if((input as Record<string,unknown>)[k]!==undefined)kolom.push([c,(input as Record<string,unknown>)[k]]);
    if(kolom.length)await tx.query(`UPDATE tryout SET ${kolom.map(([c],i)=>`${c}=$${i+3}`).join(',')} WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,t.id,...kolom.map(([,v])=>v)]);
    if(input.bagian){
      await wajibBelumDikerjakan(tx,ctx.lembagaId,t.id);
      const lama=await bacaBagian(tx,ctx.lembagaId,t.id);
      const ids=new Set(input.bagian.flatMap(b=>b.id?[b.id]:[]));
      for(const b of input.bagian)if(b.id&&!lama.some(l=>l.id===b.id))throw notFound();
      for(const l of lama)if(!ids.has(l.id)){
        if((await tx.query('SELECT 1 FROM tryout_soal WHERE lembaga_id=$1 AND bagian_id=$2 LIMIT 1',[ctx.lembagaId,l.id])).rowCount)throw new AppError(409,'BAGIAN_ADA_SOAL');
        await tx.query('DELETE FROM tryout_bagian WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,l.id]);
      }
      for(const [i,b] of input.bagian.entries()){
        if(b.id)await tx.query('UPDATE tryout_bagian SET urutan=$3,judul=$4,durasi_menit=$5 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,b.id,i,b.judul,b.durasiMenit]);
        else await tx.query('INSERT INTO tryout_bagian(lembaga_id,tryout_id,urutan,judul,durasi_menit) VALUES ($1,$2,$3,$4,$5)',[ctx.lembagaId,t.id,i,b.judul,b.durasiMenit]);
      }
    }
    if(input.jadwalIds!==undefined||input.muridIds!==undefined){
      const target=new Set(await pesertaDariInput(ctx,tx,input.jadwalIds??[],input.muridIds??[]));
      // Prospects who registered through the public link are not part of the class list: never touched here.
      const ada=(await tx.query<{id:string;murid_id:string;mulai_pada:Date|null}>('SELECT id,murid_id,mulai_pada FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2 AND murid_id IS NOT NULL',[ctx.lembagaId,t.id])).rows;
      const buang=ada.filter(p=>!target.has(p.murid_id));
      if(buang.some(p=>p.mulai_pada))throw new AppError(409,'TRYOUT_SUDAH_DIKERJAKAN');
      if(buang.length)await tx.query('DELETE FROM tryout_peserta WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[ctx.lembagaId,buang.map(p=>p.id)]);
      const sudah=new Set(ada.map(p=>p.murid_id));
      for(const m of target)if(!sudah.has(m))await tx.query('INSERT INTO tryout_peserta(lembaga_id,tryout_id,murid_id) VALUES ($1,$2,$3)',[ctx.lembagaId,t.id,m]);
    }
    return {ok:true};
  });
}

export async function hapusTryout(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    await wajibBelumDikerjakan(tx,ctx.lembagaId,t.id);
    await tx.query('DELETE FROM tryout WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,t.id]);
    return {ok:true};
  });
}

export async function bukaTryout(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    const kosong=await tx.query(`SELECT 1 FROM tryout_bagian b WHERE b.lembaga_id=$1 AND b.tryout_id=$2
      AND NOT EXISTS (SELECT 1 FROM tryout_soal q WHERE q.bagian_id=b.id) LIMIT 1`,[ctx.lembagaId,t.id]);
    if(kosong.rowCount)throw new AppError(409,'TRYOUT_KOSONG');
    if(!t.terbuka_umum&&!(await tx.query('SELECT 1 FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2 LIMIT 1',[ctx.lembagaId,t.id])).rowCount)throw new AppError(409,'TANPA_PESERTA');
    await tx.query(`UPDATE tryout SET status='dibuka',dibuka_pada=COALESCE(dibuka_pada,$3),ditutup_pada=NULL WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,t.id,ctx.now()]);
    return {ok:true};
  });
}

/** Closing finishes everyone still working (at their own deadline if it already passed). */
export async function tutupTryout(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    const now=ctx.now();
    const bagian=await bacaBagian(tx,ctx.lembagaId,t.id);
    for(const p of await bacaPeserta(tx,ctx.lembagaId,t.id)){
      const k=keadaan(p,bagian,now);
      if(k.status==='mengerjakan')await simpanKeadaan(tx,ctx.lembagaId,p,{status:'selesai',selesaiPada:now,ke:k.ke,mulai:k.mulai});
      else if(k.status==='selesai')await simpanKeadaan(tx,ctx.lembagaId,p,k);
    }
    await tx.query(`UPDATE tryout SET status='ditutup',ditutup_pada=$3 WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,t.id,now]);
    return {ok:true};
  });
}

export async function duplikatTryout(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id);
    const r=await tx.query<{id:string}>(`INSERT INTO tryout(lembaga_id,judul,mapel,petunjuk,token,acak_soal,acak_opsi,tampil_hasil,tampil_pembahasan,poin_benar,poin_salah,poin_kosong,dibuat_oleh,dibuat_pada)
      SELECT lembaga_id,left(judul||$4,120),mapel,petunjuk,$3,acak_soal,acak_opsi,tampil_hasil,tampil_pembahasan,poin_benar,poin_salah,poin_kosong,$5,$6 FROM tryout WHERE lembaga_id=$1 AND id=$2 RETURNING id`,
      [ctx.lembagaId,t.id,await tokenBaru(tx),' (2)',ctx.penggunaId,ctx.now()]);
    const baru=r.rows[0]!.id;
    for(const b of await bacaBagian(tx,ctx.lembagaId,t.id)){
      const nb=await tx.query<{id:string}>('INSERT INTO tryout_bagian(lembaga_id,tryout_id,urutan,judul,durasi_menit) VALUES ($1,$2,$3,$4,$5) RETURNING id',[ctx.lembagaId,baru,b.urutan,b.judul,b.durasi_menit]);
      await tx.query(`INSERT INTO tryout_soal(lembaga_id,tryout_id,bagian_id,urutan,asal_soal_id,teks,opsi,kunci,pembahasan,topik)
        SELECT lembaga_id,$3,$4,urutan,asal_soal_id,teks,opsi,kunci,pembahasan,topik FROM tryout_soal WHERE lembaga_id=$1 AND bagian_id=$2`,[ctx.lembagaId,b.id,baru,nb.rows[0]!.id]);
    }
    await tx.query(`INSERT INTO tryout_peserta(lembaga_id,tryout_id,murid_id) SELECT p.lembaga_id,$3,p.murid_id FROM tryout_peserta p
      JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id AND m.aktif WHERE p.lembaga_id=$1 AND p.tryout_id=$2`,[ctx.lembagaId,t.id,baru]);
    return {id:baru};
  });
}

export async function putarTautan(ctx:Ctx,id:string,publicAppUrl:string) {
  const t=await bacaTryout(ctx,ctx.db,id);
  const token=await tokenBaru(ctx.db);
  await ctx.db.query('UPDATE tryout SET token=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,t.id,token]);
  return {tautan:tautanTryout(publicAppUrl,token)};
}

export async function bagikanHasil(ctx:Ctx,id:string) {
  const t=await bacaTryout(ctx,ctx.db,id);
  wajibPengelola(ctx);
  if(t.status!=='ditutup')throw new AppError(409,'TRYOUT_BELUM_DITUTUP');
  await ctx.db.query('UPDATE tryout SET hasil_dibagikan_pada=COALESCE(hasil_dibagikan_pada,$3) WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,t.id,ctx.now()]);
  return {ok:true};
}

// ---------- Questions in a tryout ----------
async function bagianMilik(db:Queryable,lembagaId:string,tryoutId:string,bagianId:string) {
  if(!(await db.query('SELECT 1 FROM tryout_bagian WHERE lembaga_id=$1 AND tryout_id=$2 AND id=$3',[lembagaId,tryoutId,bagianId])).rowCount)throw notFound();
}

type SoalBaru={teks:string;opsi:string[];kunci:number;pembahasan:string|null;topik:string|null;asalSoalId?:string|null};
async function sisipkanSoal(ctx:Ctx,db:Queryable,t:TryoutRow,bagianId:string,soal:SoalBaru[],bank:{sumber:'manual'|'excel'|'ai';mapel:string|null}|null) {
  const r=await db.query<{n:number}>('SELECT COALESCE(max(urutan)+1,0)::int AS n FROM tryout_soal WHERE lembaga_id=$1 AND bagian_id=$2',[ctx.lembagaId,bagianId]);
  let urutan=r.rows[0]!.n;
  for(const s of soal)await periksaGambarSoal(ctx,db,s);
  for(const s of soal){
    let asal=s.asalSoalId??null;
    if(bank)asal=(await db.query<{id:string}>(`INSERT INTO bank_soal(lembaga_id,mapel,topik,teks,opsi,kunci,pembahasan,sumber,dibuat_oleh,dibuat_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,[ctx.lembagaId,bank.mapel,s.topik,s.teks,JSON.stringify(s.opsi),s.kunci,s.pembahasan,bank.sumber,ctx.penggunaId,ctx.now()])).rows[0]!.id;
    await db.query(`INSERT INTO tryout_soal(lembaga_id,tryout_id,bagian_id,urutan,asal_soal_id,teks,opsi,kunci,pembahasan,topik) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [ctx.lembagaId,t.id,bagianId,urutan++,asal,s.teks,JSON.stringify(s.opsi),s.kunci,s.pembahasan,s.topik]);
  }
  return soal.length;
}

export async function tambahSoal(ctx:Ctx,id:string,input:z.infer<typeof tambahSoalInput>) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    await bagianMilik(tx,ctx.lembagaId,t.id,input.bagianId);
    await wajibBelumDikerjakan(tx,ctx.lembagaId,t.id);
    const n=await sisipkanSoal(ctx,tx,t,input.bagianId,input.soal,input.simpanKeBank?{sumber:input.sumber,mapel:input.mapel??t.mapel}:null);
    return {ditambah:n};
  });
}

const HURUF='ABCDE';
/** Excel rows: options = non-empty columns a..e in order; the key letter refers to the column before gaps are closed. */
export function periksaBarisSoal(b:z.infer<typeof imporSoalInput>['baris'][number],i:number) {
  const salah:string[]=[];
  const kolom=[b.a,b.b,b.c,b.d,b.e];
  const opsi=kolom.filter(x=>x!=='');
  if(!b.teks)salah.push('SOAL_KOSONG');
  if(opsi.length<2)salah.push('OPSI_KURANG');
  let kunci:number|null=null;
  const huruf=b.kunci.toUpperCase();
  if(!huruf)salah.push('KUNCI_KOSONG');
  else {
    const k=huruf.length===1?HURUF.indexOf(huruf):-1;
    if(k<0||kolom[k]==='')salah.push('KUNCI_TIDAK_SAH');
    else kunci=kolom.slice(0,k).filter(x=>x!=='').length;
  }
  if(b.teks.length>4000||opsi.some(o=>o.length>1000)||b.pembahasan.length>4000||b.topik.length>120)salah.push('TERLALU_PANJANG');
  return {baris:i+1,teks:b.teks,opsi,kunci,pembahasan:b.pembahasan||null,topik:b.topik||null,salah};
}

export async function imporSoal(ctx:Ctx,id:string,input:z.infer<typeof imporSoalInput>) {
  const t=await bacaTryout(ctx,ctx.db,id);
  await bagianMilik(ctx.db,ctx.lembagaId,t.id,input.bagianId);
  const hasil=input.baris.map(periksaBarisSoal);
  const valid=hasil.every(h=>h.salah.length===0);
  const keluar=()=>hasil.map(({pembahasan:_p,topik:_t,...h})=>h);
  if(!input.simpan||!valid)return {valid,disimpan:0,baris:keluar()};
  await withTransaction(ctx.db,async tx=>{
    await bacaTryout(ctx,tx,id,true);
    await wajibBelumDikerjakan(tx,ctx.lembagaId,t.id);
    await sisipkanSoal(ctx,tx,t,input.bagianId,hasil.map(h=>({teks:h.teks,opsi:h.opsi,kunci:h.kunci!,pembahasan:h.pembahasan,topik:h.topik})),{sumber:'excel',mapel:t.mapel});
  });
  return {valid,disimpan:hasil.length,baris:keluar()};
}

export async function ambilDariBank(ctx:Ctx,id:string,input:z.infer<typeof ambilBankInput>) {
  return withTransaction(ctx.db,async tx=>{
    const t=await bacaTryout(ctx,tx,id,true);
    await bagianMilik(tx,ctx.lembagaId,t.id,input.bagianId);
    const ids=[...new Set(input.soalIds)];
    const r=await tx.query<{id:string;teks:string;opsi:string[];kunci:number;pembahasan:string|null;topik:string|null}>(
      `SELECT id,teks,opsi,kunci,pembahasan,topik FROM bank_soal WHERE lembaga_id=$1 AND id=ANY($2::uuid[]) AND diarsipkan_pada IS NULL`,[ctx.lembagaId,ids]);
    if(r.rowCount!==ids.length)throw notFound();
    await wajibBelumDikerjakan(tx,ctx.lembagaId,t.id);
    const urut=ids.map(i=>r.rows.find(x=>x.id===i)!);
    return {ditambah:await sisipkanSoal(ctx,tx,t,input.bagianId,urut.map(s=>({...s,asalSoalId:s.id})),null)};
  });
}

async function bacaSoalTryout(ctx:Ctx,db:Queryable,soalId:string,kunci=false) {
  const r=await db.query<SoalRow&{tryout_id:string}>(`SELECT q.* FROM tryout_soal q JOIN tryout t ON t.lembaga_id=q.lembaga_id AND t.id=q.tryout_id
    WHERE q.lembaga_id=$1 AND q.id=$2 AND ($3::uuid IS NULL OR t.dibuat_oleh=$3)${kunci?' FOR UPDATE OF q':''}`,[ctx.lembagaId,soalId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** Allowed after the tryout started: fixing a typo or a wrong key re-scores everyone. */
export async function ubahSoal(ctx:Ctx,soalId:string,input:z.infer<typeof ubahSoalInput>) {
  const q=await bacaSoalTryout(ctx,ctx.db,soalId);
  const opsi=input.opsi??q.opsi,kunci=input.kunci??q.kunci;
  if(kunci>=opsi.length)throw new AppError(400,'INPUT_TIDAK_VALID',{fields:[{path:'kunci',message:'KUNCI_TIDAK_SAH'}]});
  await periksaGambarSoal(ctx,ctx.db,{teks:input.teks??q.teks,opsi,pembahasan:input.pembahasan!==undefined?input.pembahasan:q.pembahasan});
  await ctx.db.query('UPDATE tryout_soal SET teks=$3,opsi=$4,kunci=$5,pembahasan=$6,topik=$7 WHERE lembaga_id=$1 AND id=$2',
    [ctx.lembagaId,q.id,input.teks??q.teks,JSON.stringify(opsi),kunci,input.pembahasan!==undefined?input.pembahasan:q.pembahasan,input.topik!==undefined?input.topik:q.topik]);
  return {ok:true};
}

export async function hapusSoal(ctx:Ctx,soalId:string) {
  return withTransaction(ctx.db,async tx=>{
    const q=await bacaSoalTryout(ctx,tx,soalId,true);
    await wajibBelumDikerjakan(tx,ctx.lembagaId,q.tryout_id);
    await tx.query('DELETE FROM tryout_soal WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,q.id]);
    return {ok:true};
  });
}

export async function geserSoal(ctx:Ctx,soalId:string,input:z.infer<typeof geserInput>) {
  return withTransaction(ctx.db,async tx=>{
    const q=await bacaSoalTryout(ctx,tx,soalId,true);
    await wajibBelumDikerjakan(tx,ctx.lembagaId,q.tryout_id);
    const naik=input.arah==='naik';
    const r=await tx.query<{id:string;urutan:number}>(`SELECT id,urutan FROM tryout_soal WHERE lembaga_id=$1 AND bagian_id=$2 AND urutan${naik?'<':'>'}$3
      ORDER BY urutan ${naik?'DESC':'ASC'} LIMIT 1`,[ctx.lembagaId,q.bagian_id,q.urutan]);
    const lain=r.rows[0];
    if(!lain)return {ok:true};
    await tx.query('UPDATE tryout_soal SET urutan=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,q.id,lain.urutan]);
    await tx.query('UPDATE tryout_soal SET urutan=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,lain.id,q.urutan]);
    return {ok:true};
  });
}

export async function resetPeserta(ctx:Ctx,pesertaId:string,input:z.infer<typeof resetInput>) {
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{id:string}>(`SELECT p.id FROM tryout_peserta p JOIN tryout t ON t.lembaga_id=p.lembaga_id AND t.id=p.tryout_id
      WHERE p.lembaga_id=$1 AND p.id=$2 AND ($3::uuid IS NULL OR t.dibuat_oleh=$3) FOR UPDATE OF p`,[ctx.lembagaId,pesertaId,ctx.peran==='tutor'?ctx.penggunaId:null]);
    if(!r.rows[0])throw notFound();
    if(input.ulang){
      await tx.query('DELETE FROM tryout_jawaban WHERE lembaga_id=$1 AND peserta_id=$2',[ctx.lembagaId,pesertaId]);
      await tx.query(`UPDATE tryout_peserta SET kunci_hash=NULL,mulai_pada=NULL,bagian_ke=0,bagian_mulai_pada=NULL,selesai_pada=NULL,urutan=NULL WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,pesertaId]);
    } else await tx.query('UPDATE tryout_peserta SET kunci_hash=NULL WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,pesertaId]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tryout.reset_peserta',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({pesertaId,ulang:input.ulang})]);
    return {ok:true};
  });
}

// ---------- Results (staff) ----------
export async function hasilTryout(ctx:Ctx,id:string) {
  const t=await bacaTryout(ctx,ctx.db,id);
  const h=await hasilInternal(ctx.db,t,ctx.now());
  const selesaiIds=h.peringkat.map(p=>p.pesertaId);
  const jaw=selesaiIds.length?(await ctx.db.query<{soal_id:string;pilihan:number|null;n:number}>(`SELECT soal_id,pilihan,count(*)::int AS n FROM tryout_jawaban
    WHERE lembaga_id=$1 AND peserta_id=ANY($2::uuid[]) GROUP BY soal_id,pilihan`,[ctx.lembagaId,selesaiIds])).rows:[];
  const judulBagian=new Map(h.bagian.map(b=>[b.id,b.judul]));
  return {jumlahSoal:h.jumlahSoal,skorMaks:h.skorMaks,
    peringkat:h.peringkat.map(p=>({pesertaId:p.pesertaId,muridId:p.muridId,nama:p.nama,peringkat:p.peringkat,skor:p.skor,nilai:p.nilai,benar:p.benar,salah:p.salah,kosong:p.kosong,
      durasiDetik:p.durasiDetik,selesaiPada:p.selesaiPada})),
    belumSelesai:h.peserta.filter(p=>h.keadaan.get(p.id)!.status!=='selesai').map(p=>({pesertaId:p.id,nama:p.nama,status:h.keadaan.get(p.id)!.status})),
    analisis:h.soal.map((q,i)=>{
      const baris=jaw.filter(j=>j.soal_id===q.id);
      const pilihan=q.opsi.map((_,k)=>baris.filter(j=>j.pilihan===k).reduce((s,j)=>s+j.n,0));
      const jumlahJawab=pilihan.reduce((a,b)=>a+b,0);
      const benar=pilihan[q.kunci]??0;
      return {soalId:q.id,nomor:i+1,bagian:judulBagian.get(q.bagian_id)??'',topik:q.topik,teks:q.teks,kunci:q.kunci,opsi:q.opsi,jumlahJawab,
        persenBenar:selesaiIds.length?Math.round(100*benar/selesaiIds.length):0,pilihan,kosong:selesaiIds.length-jumlahJawab};
    }),
  };
}

/** Shared results of finished tryouts for these students (parent portal). */
export async function tryoutUntukMurid(db:Queryable,lembagaId:string,muridIds:string[],now:Date) {
  if(!muridIds.length)return [];
  const r=await db.query<TryoutRow>(`SELECT t.* FROM tryout t WHERE t.lembaga_id=$1 AND t.hasil_dibagikan_pada IS NOT NULL
    AND EXISTS (SELECT 1 FROM tryout_peserta p WHERE p.lembaga_id=t.lembaga_id AND p.tryout_id=t.id AND p.murid_id=ANY($2::uuid[]) AND p.selesai_pada IS NOT NULL)
    ORDER BY t.ditutup_pada DESC NULLS LAST LIMIT 20`,[lembagaId,muridIds]);
  const out:Array<{muridId:string;id:string;judul:string;selesaiPada:Date;nilai:number;skor:number;skorMaks:number;peringkat:number;jumlahPeserta:number}>=[];
  for(const t of r.rows){
    const h=await hasilInternal(db,t,now);
    for(const p of h.peringkat)if(p.muridId&&muridIds.includes(p.muridId))
      out.push({muridId:p.muridId,id:t.id,judul:t.judul,selesaiPada:p.selesaiPada,nilai:p.nilai,skor:p.skor,skorMaks:h.skorMaks,peringkat:p.peringkat,jumlahPeserta:h.peringkat.length});
  }
  return out;
}

/** Finished participants of tryouts whose results were shared since `sejak` (WhatsApp scheduler). */
export async function hasilDibagikanSejak(db:Queryable,lembagaId:string,sejak:Date,now:Date) {
  const r=await db.query<TryoutRow>('SELECT * FROM tryout WHERE lembaga_id=$1 AND hasil_dibagikan_pada>=$2',[lembagaId,sejak]);
  const out:Array<{tryoutId:string;judul:string;pesertaId:string;muridId:string;nilai:number;peringkat:number;jumlahPeserta:number}>=[];
  for(const t of r.rows){
    const h=await hasilInternal(db,t,now);
    // Prospects from a public tryout have no guardian on file: they are messaged by hand, never by the scheduler.
    for(const p of h.peringkat)if(p.muridId)out.push({tryoutId:t.id,judul:t.judul,pesertaId:p.pesertaId,muridId:p.muridId,nilai:p.nilai,peringkat:p.peringkat,jumlahPeserta:h.peringkat.length});
  }
  return out;
}

// ---------- Question bank ----------
/** The bank page filters in the browser; above this many questions the page says only the newest are shown. */
export const BATAS_BANK=2000;
const KOLOM_BANK=`id,mapel,topik,jenjang,teks,opsi,kunci,pembahasan,sumber,dibuat_pada AS "dibuatPada"`;
export async function daftarBank(ctx:Ctx,q:z.infer<typeof bankQuery>) {
  const cari=q.q?.trim()?`%${q.q.trim().replace(/[\\%_]/g,m=>`\\${m}`)}%`:null;
  const r=await ctx.db.query(`SELECT ${KOLOM_BANK} FROM bank_soal WHERE lembaga_id=$1 AND diarsipkan_pada IS NULL
    AND ($2::text IS NULL OR mapel=$2) AND ($3::text IS NULL OR topik=$3) AND ($4::text IS NULL OR teks ILIKE $4 OR topik ILIKE $4)
    ORDER BY dibuat_pada DESC,id LIMIT ${BATAS_BANK}`,[ctx.lembagaId,q.mapel||null,q.topik||null,cari]);
  return r.rows;
}
export async function mapelBank(ctx:Ctx) {
  const r=await ctx.db.query<{mapel:string[]|null;topik:string[]|null}>(`SELECT array_agg(DISTINCT mapel ORDER BY mapel) FILTER (WHERE mapel IS NOT NULL) AS mapel,
    array_agg(DISTINCT topik ORDER BY topik) FILTER (WHERE topik IS NOT NULL) AS topik FROM bank_soal WHERE lembaga_id=$1 AND diarsipkan_pada IS NULL`,[ctx.lembagaId]);
  return {mapel:r.rows[0]?.mapel??[],topik:r.rows[0]?.topik??[]};
}
export async function buatBank(ctx:Ctx,input:z.infer<typeof bankInput>) {
  await periksaGambarSoal(ctx,ctx.db,input);
  const r=await ctx.db.query<{id:string}>(`INSERT INTO bank_soal(lembaga_id,mapel,topik,jenjang,teks,opsi,kunci,pembahasan,sumber,dibuat_oleh,dibuat_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[ctx.lembagaId,input.mapel,input.topik,input.jenjang,input.teks,JSON.stringify(input.opsi),input.kunci,input.pembahasan,input.sumber,ctx.penggunaId,ctx.now()]);
  return {id:r.rows[0]!.id};
}
async function bacaBank(ctx:Ctx,id:string) {
  const r=await ctx.db.query<{id:string;teks:string;opsi:string[];kunci:number;pembahasan:string|null;topik:string|null;mapel:string|null;jenjang:string|null}>(
    'SELECT * FROM bank_soal WHERE lembaga_id=$1 AND id=$2 AND diarsipkan_pada IS NULL',[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}
export async function ubahBank(ctx:Ctx,id:string,input:z.infer<typeof ubahBankInput>) {
  const b=await bacaBank(ctx,id);
  const opsi=input.opsi??b.opsi,kunci=input.kunci??b.kunci;
  if(kunci>=opsi.length)throw new AppError(400,'INPUT_TIDAK_VALID',{fields:[{path:'kunci',message:'KUNCI_TIDAK_SAH'}]});
  const pilih=<T,>(v:T|undefined,lama:T)=>v!==undefined?v:lama;
  await periksaGambarSoal(ctx,ctx.db,{teks:pilih(input.teks,b.teks),opsi,pembahasan:pilih(input.pembahasan,b.pembahasan)});
  await ctx.db.query('UPDATE bank_soal SET teks=$3,opsi=$4,kunci=$5,pembahasan=$6,topik=$7,mapel=$8,jenjang=$9 WHERE lembaga_id=$1 AND id=$2',
    [ctx.lembagaId,b.id,pilih(input.teks,b.teks),JSON.stringify(opsi),kunci,pilih(input.pembahasan,b.pembahasan),pilih(input.topik,b.topik),pilih(input.mapel,b.mapel),pilih(input.jenjang,b.jenjang)]);
  return {ok:true};
}
export async function arsipkanBank(ctx:Ctx,id:string) {
  const b=await bacaBank(ctx,id);
  await ctx.db.query('UPDATE bank_soal SET diarsipkan_pada=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,b.id,ctx.now()]);
  return {ok:true};
}

// ---------- Public: students ----------
interface TryoutPublik extends TryoutRow { lembaga_nama:string; bahasa:Bahasa; }
/**
 * Marks a 404 caused by an unknown link token, so only token guessing counts toward the strict
 * per-IP limit; other 404s on a valid link (a stale question id) must not lock out a school's shared IP.
 */
export const TOKEN_SALAH=Symbol('tokenSalah');
const tokenTidakDikenal=()=>Object.assign(notFound(),{[TOKEN_SALAH]:true});
async function tryoutDariToken(db:Queryable,token:string,kunciBaris=false):Promise<TryoutPublik> {
  if(!tokenTryoutPattern.test(token))throw tokenTidakDikenal();
  const r=await db.query<TryoutPublik>(`SELECT t.*,l.nama AS lembaga_nama,l.bahasa_wali AS bahasa FROM tryout t JOIN lembaga l ON l.id=t.lembaga_id WHERE t.token=$1${kunciBaris?' FOR SHARE OF t':''}`,[token]);
  if(!r.rows[0])throw tokenTidakDikenal();
  return r.rows[0];
}
async function pesertaDariKunci(db:Queryable,t:TryoutRow,kunci:string|undefined,kunciBaris=false):Promise<PesertaRow|null> {
  if(!kunci||!kunciPattern.test(kunci))return null;
  const r=await db.query<PesertaRow>(`SELECT ${KOLOM_PESERTA} FROM tryout_peserta p ${JOIN_ORANG}
    WHERE p.lembaga_id=$1 AND p.tryout_id=$2 AND p.kunci_hash=$3${kunciBaris?' FOR UPDATE OF p':''}`,[t.lembaga_id,t.id,hashToken(kunci)]);
  return r.rows[0]??null;
}
async function wajibPeserta(db:Queryable,t:TryoutRow,kunci:string|undefined,kunciBaris=false):Promise<PesertaRow> {
  const p=await pesertaDariKunci(db,t,kunci,kunciBaris);
  if(!p)throw new AppError(401,'PERLU_KUNCI');
  return p;
}
const sisaDetik=(k:Keadaan,now:Date)=>k.status==='mengerjakan'?Math.max(0,Math.ceil((k.akhir.getTime()-now.getTime())/1000)):null;

export async function tryoutPublik(db:Db,token:string,kunci:string|undefined,now:Date) {
  const t=await tryoutDariToken(db,token);
  const bagian=await bacaBagian(db,t.lembaga_id,t.id);
  const jumlah=await db.query<{bagian_id:string;n:number}>('SELECT bagian_id,count(*)::int AS n FROM tryout_soal WHERE lembaga_id=$1 AND tryout_id=$2 GROUP BY bagian_id',[t.lembaga_id,t.id]);
  const n=(id:string)=>jumlah.rows.find(x=>x.bagian_id===id)?.n??0;
  // Children's names are personal data (UU PDP) and the link is shared in groups: only a short
  // form ("Andi S."), and only while the tryout is open.
  // A public tryout lists nobody: its takers are strangers to each other and register with a form instead.
  const daftar=t.status==='dibuka'&&!t.terbuka_umum?(await db.query<{id:string;nama:string;terkunci:boolean}>(`SELECT p.id,m.nama,p.kunci_hash IS NOT NULL AS terkunci
    FROM tryout_peserta p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id WHERE p.lembaga_id=$1 AND p.tryout_id=$2 ORDER BY m.nama`,[t.lembaga_id,t.id])).rows:[];
  const pendek=namaPendek(daftar.map(x=>x.nama));
  const peserta=daftar.map((x,i)=>({id:x.id,nama:pendek[i]!,terkunci:x.terkunci}));
  const p=await pesertaDariKunci(db,t,kunci);
  let saya=null;
  if(p){
    const k=await segarkan(db,t.lembaga_id,p,bagian,now);
    saya={pesertaId:p.id,nama:p.nama,status:k.status,bagianKe:k.status==='belum'?0:k.ke,sisaDetik:sisaDetik(k,now)};
  }
  return {judul:t.judul,mapel:t.mapel,petunjuk:t.petunjuk,lembaga:{nama:t.lembaga_nama},status:t.status,bahasa:t.bahasa,terbukaUmum:t.terbuka_umum,
    bagian:bagian.map(b=>({judul:b.judul,durasiMenit:b.durasi_menit,jumlahSoal:n(b.id)})),jumlahSoal:jumlah.rows.reduce((s,x)=>s+x.n,0),peserta,saya};
}

/**
 * Short, still-distinguishable names: first name plus the initial of the last name ("Andi S.").
 * Names that collide get longer last-name prefixes, then the full name, then a number.
 */
export function namaPendek(nama:string[]):string[] {
  const kata=nama.map(n=>n.trim().split(/\s+/).filter(Boolean));
  const bentuk=(k:string[],tingkat:number)=>{
    if(k.length<2)return k[0]??'';
    const akhir=k[k.length-1]!;
    if(tingkat>=2||akhir.length<=tingkat+1)return tingkat>=2?k.join(' '):`${k[0]} ${akhir}`;
    return `${k[0]} ${akhir.slice(0,tingkat===0?1:3)}.`;
  };
  const tingkat=nama.map(()=>0);
  for(let putaran=0;putaran<3;putaran++){
    const label=kata.map((k,i)=>bentuk(k,tingkat[i]!));
    let berubah=false;
    label.forEach((l,i)=>{if(tingkat[i]!<2&&label.filter(x=>x.toLowerCase()===l.toLowerCase()).length>1){tingkat[i]!++;berubah=true;}});
    if(!berubah)break;
  }
  const label=kata.map((k,i)=>bentuk(k,tingkat[i]!));
  return label.map((l,i)=>{
    const sama=label.filter(x=>x.toLowerCase()===l.toLowerCase()).length;
    return sama>1?`${l} (${label.slice(0,i+1).filter(x=>x.toLowerCase()===l.toLowerCase()).length})`:l;
  });
}

function wajibDibuka(t:TryoutRow) {
  if(t.status==='draf')throw new AppError(409,'TRYOUT_BELUM_DIBUKA');
  if(t.status==='ditutup')throw new AppError(409,'TRYOUT_SUDAH_DITUTUP');
}

export const masukInput=z.object({pesertaId:z.uuid()}).strict();
/** Binds a name to this device. The same key gets the same binding back; another device gets 409. */
export async function masukPeserta(db:Db,token:string,kunci:string|undefined,input:z.infer<typeof masukInput>) {
  const t=await tryoutDariToken(db,token);
  wajibDibuka(t);
  const r=await db.query<{kunci_hash:string|null}>('SELECT kunci_hash FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2 AND id=$3',[t.lembaga_id,t.id,input.pesertaId]);
  const p=r.rows[0];
  if(!p)throw notFound();
  if(p.kunci_hash){
    if(kunci&&kunciPattern.test(kunci)&&hashToken(kunci)===p.kunci_hash)return {kunci};
    throw new AppError(409,'NAMA_SUDAH_DIPAKAI');
  }
  const baru=randomBytes(32).toString('base64url');
  const u=await db.query('UPDATE tryout_peserta SET kunci_hash=$4 WHERE lembaga_id=$1 AND tryout_id=$2 AND id=$3 AND kunci_hash IS NULL',[t.lembaga_id,t.id,input.pesertaId,hashToken(baru)]);
  if(!u.rowCount)throw new AppError(409,'NAMA_SUDAH_DIPAKAI');
  return {kunci:baru};
}

function acak<T>(xs:T[]):T[] {
  const a=[...xs];
  for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j]!,a[i]!];}
  return a;
}

export async function mulaiPeserta(db:Db,token:string,kunci:string|undefined,now:Date) {
  return withTransaction(db,async tx=>{
    // FOR SHARE: a concurrent close (FOR UPDATE) waits, so nobody starts in a closed tryout.
    const t=await tryoutDariToken(tx,token,true);
    const p=await wajibPeserta(tx,t,kunci,true);
    if(p.mulai_pada)return {ok:true};
    wajibDibuka(t);
    const bagian=await bacaBagian(tx,t.lembaga_id,t.id);
    const soal=await bacaSoal(tx,t.lembaga_id,t.id);
    // Questions can still change while nobody has started: re-check that no section is empty.
    if(bagian.some(b=>!soal.some(q=>q.bagian_id===b.id)))throw new AppError(409,'TRYOUT_KOSONG');
    const urut=bagian.flatMap(b=>{const ids=soal.filter(q=>q.bagian_id===b.id).map(q=>q.id);return t.acak_soal?acak(ids):ids;});
    const opsi:Record<string,number[]>={};
    if(t.acak_opsi)for(const q of soal)opsi[q.id]=acak(q.opsi.map((_,i)=>i));
    await tx.query(`UPDATE tryout_peserta SET mulai_pada=$3,bagian_ke=0,bagian_mulai_pada=$3,urutan=$4 WHERE lembaga_id=$1 AND id=$2`,
      [t.lembaga_id,p.id,now,JSON.stringify({soal:urut,opsi})]);
    return {ok:true};
  });
}

/** The student's question order: stored order, with any question missing from it appended. */
function urutanSoal(p:PesertaRow,soal:SoalRow[]):SoalRow[] {
  const byId=new Map(soal.map(q=>[q.id,q]));
  const urut=(p.urutan?.soal??[]).flatMap(id=>byId.get(id)?[byId.get(id)!]:[]);
  const ada=new Set(urut.map(q=>q.id));
  return [...urut,...soal.filter(q=>!ada.has(q.id))];
}
function urutanOpsi(p:PesertaRow,q:SoalRow):number[] {
  const perm=p.urutan?.opsi?.[q.id];
  return perm&&perm.length===q.opsi.length?perm:q.opsi.map((_,i)=>i);
}

export async function soalPeserta(db:Db,token:string,kunci:string|undefined,now:Date) {
  const t=await tryoutDariToken(db,token);
  const p=await wajibPeserta(db,t,kunci);
  if(!p.mulai_pada)throw new AppError(409,'BELUM_MULAI');
  const bagian=await bacaBagian(db,t.lembaga_id,t.id);
  const k=await segarkan(db,t.lembaga_id,p,bagian,now);
  if(k.status!=='mengerjakan')return {selesai:true};
  const b=bagian[k.ke]!;
  const soal=urutanSoal(p,await bacaSoal(db,t.lembaga_id,t.id));
  const jaw=await db.query<{soal_id:string;pilihan:number|null}>('SELECT soal_id,pilihan FROM tryout_jawaban WHERE lembaga_id=$1 AND peserta_id=$2',[t.lembaga_id,p.id]);
  const jawaban:Record<string,number>={};
  for(const j of jaw.rows)if(j.pilihan!==null)jawaban[j.soal_id]=j.pilihan;
  return {selesai:false,
    bagian:{ke:k.ke,jumlah:bagian.length,judul:b.judul,sisaDetik:sisaDetik(k,now)},
    soal:soal.map((q,i)=>({q,nomor:i+1})).filter(x=>x.q.bagian_id===b.id).map(({q,nomor})=>({id:q.id,nomor,teks:q.teks,opsi:urutanOpsi(p,q).map(i=>({i,teks:q.opsi[i]!}))})),
    jawaban:Object.fromEntries(Object.entries(jawaban).filter(([id])=>soal.some(q=>q.id===id&&q.bagian_id===b.id)))};
}

export const jawabInput=z.object({soalId:z.uuid(),pilihan:z.number().int().min(0).max(4).nullable()}).strict();
/**
 * Accepted when the question is in the section that is current now, or in the one that was
 * current TENGGANG_MS ago (an answer clicked just before the deadline that arrives late).
 */
export async function jawabPeserta(db:Db,token:string,kunci:string|undefined,input:z.infer<typeof jawabInput>,now:Date) {
  return withTransaction(db,async tx=>{
    const t=await tryoutDariToken(tx,token);
    const p=await wajibPeserta(tx,t,kunci,true);
    if(!p.mulai_pada)throw new AppError(409,'BELUM_MULAI');
    const q=(await tx.query<{bagian_id:string;opsi:string[]}>('SELECT bagian_id,opsi FROM tryout_soal WHERE lembaga_id=$1 AND tryout_id=$2 AND id=$3',[t.lembaga_id,t.id,input.soalId])).rows[0];
    if(!q)throw notFound();
    if(input.pilihan!==null&&input.pilihan>=q.opsi.length)throw new AppError(400,'INPUT_TIDAK_VALID');
    const bagian=await bacaBagian(tx,t.lembaga_id,t.id);
    const idx=bagian.findIndex(b=>b.id===q.bagian_id);
    const lalu=keadaan(p,bagian,new Date(now.getTime()-TENGGANG_MS)),kini=keadaan(p,bagian,now);
    const diKini=kini.status==='mengerjakan'&&kini.ke===idx,diLalu=lalu.status==='mengerjakan'&&lalu.ke===idx;
    if(!diKini&&!diLalu){
      const ke=kini.status==='mengerjakan'?kini.ke:Infinity;
      throw new AppError(409,idx<ke?'WAKTU_HABIS':'SOAL_BUKAN_BAGIAN_INI');
    }
    await simpanKeadaan(tx,t.lembaga_id,p,diKini?kini:lalu);
    await tx.query(`INSERT INTO tryout_jawaban(lembaga_id,tryout_id,peserta_id,soal_id,pilihan,dijawab_pada) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (peserta_id,soal_id) DO UPDATE SET pilihan=EXCLUDED.pilihan,dijawab_pada=EXCLUDED.dijawab_pada`,[t.lembaga_id,t.id,p.id,input.soalId,input.pilihan,now]);
    return {ok:true};
  });
}

export const lanjutInput=z.object({ke:z.number().int().min(0).max(19)}).strict();
/**
 * Ends section `ke` early: the next one starts now, or the attempt finishes. If `ke` is no
 * longer the current section (its time ran out while the student was confirming), nothing
 * happens: ending the section the student never saw would skip it entirely.
 */
export async function lanjutPeserta(db:Db,token:string,kunci:string|undefined,input:z.infer<typeof lanjutInput>,now:Date) {
  return withTransaction(db,async tx=>{
    const t=await tryoutDariToken(tx,token);
    const p=await wajibPeserta(tx,t,kunci,true);
    if(!p.mulai_pada)throw new AppError(409,'BELUM_MULAI');
    const bagian=await bacaBagian(tx,t.lembaga_id,t.id);
    const k=keadaan(p,bagian,now);
    if(k.status!=='mengerjakan'){if(k.status==='selesai')await simpanKeadaan(tx,t.lembaga_id,p,k);return {selesai:true};}
    if(k.ke!==input.ke){await simpanKeadaan(tx,t.lembaga_id,p,k);return {selesai:false};}
    if(k.ke+1>=bagian.length){
      await simpanKeadaan(tx,t.lembaga_id,p,{status:'selesai',selesaiPada:now,ke:k.ke,mulai:k.mulai});
      return {selesai:true};
    }
    await tx.query('UPDATE tryout_peserta SET bagian_ke=$3,bagian_mulai_pada=$4 WHERE lembaga_id=$1 AND id=$2',[t.lembaga_id,p.id,k.ke+1,now]);
    return {selesai:false};
  });
}

export async function hasilPeserta(db:Db,token:string,kunci:string|undefined,now:Date) {
  const t=await tryoutDariToken(db,token);
  const p=await wajibPeserta(db,t,kunci);
  const bagian=await bacaBagian(db,t.lembaga_id,t.id);
  const k=await segarkan(db,t.lembaga_id,p,bagian,now);
  // Answers are accepted until TENGGANG_MS after the last deadline: no score or key before that.
  if(k.status!=='selesai'||!p.selesai_pada)return {tampil:false,alasan:'belum_selesai'};
  if(t.tampil_hasil==='tidak')return {tampil:false,alasan:'disembunyikan'};
  if(t.tampil_hasil==='setelah_ditutup'&&t.status!=='ditutup')return {tampil:false,alasan:'menunggu_ditutup'};
  const h=await hasilInternal(db,t,now);
  const saya=h.peringkat.find(x=>x.pesertaId===p.id);
  if(!saya)return {tampil:false,alasan:'belum_selesai'};
  let pembahasan=null;
  if(t.tampil_pembahasan){
    const jaw=await db.query<{soal_id:string;pilihan:number|null}>('SELECT soal_id,pilihan FROM tryout_jawaban WHERE lembaga_id=$1 AND peserta_id=$2',[t.lembaga_id,p.id]);
    const pilih=new Map(jaw.rows.map(j=>[j.soal_id,j.pilihan]));
    pembahasan=urutanSoal(p,h.soal).map((q,i)=>({nomor:i+1,teks:q.teks,opsi:q.opsi,kunci:q.kunci,pilihan:pilih.get(q.id)??null,pembahasan:q.pembahasan}));
  }
  return {tampil:true,sementara:t.status!=='ditutup',skor:saya.skor,skorMaks:h.skorMaks,nilai:saya.nilai,benar:saya.benar,salah:saya.salah,kosong:saya.kosong,
    peringkat:saya.peringkat,jumlahPeserta:h.peringkat.length,pembahasan};
}

// ---------- Public tryouts: anyone with the link ----------
export const daftarUmumInput=z.object({
  nama:z.string().trim().min(1).max(120),
  jenjang:z.string().trim().min(1).max(40),
  msisdn:z.string().trim().max(30),
  namaWali:z.string().trim().max(120).nullish().transform(v=>v||null),
}).strict();

/**
 * Registers a visitor for a public tryout: they become a prospective student (source 'tryout') and
 * get a participant row bound to this browser, exactly as a student who picked their name.
 * The same child and number registering again from another device is refused once they started.
 */
export async function daftarPesertaUmum(db:Db,token:string,kunci:string|undefined,input:z.infer<typeof daftarUmumInput>,now:Date) {
  const msisdn=normalizeMsisdn(input.msisdn);
  if(!msisdn)throw new AppError(400,'NOMOR_TIDAK_VALID');
  return withTransaction(db,async tx=>{
    const t=await tryoutDariToken(tx,token,true);
    if(!t.terbuka_umum)throw new AppError(409,'TRYOUT_BUKAN_UMUM');
    wajibDibuka(t);
    // Already registered on this device: nothing to do.
    const sendiri=await pesertaDariKunci(tx,t,kunci);
    if(sendiri)return {kunci:kunci!};
    await cekBanjirCalon(tx,t.lembaga_id,now);
    const calonId=await simpanCalon(tx,t.lembaga_id,{namaAnak:input.nama,jenjang:input.jenjang,namaWali:input.namaWali,msisdn,programId:null,catatan:null},'tryout',now,t.id);
    const baru=randomBytes(32).toString('base64url');
    const ada=(await tx.query<{id:string;mulai_pada:Date|null}>('SELECT id,mulai_pada FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2 AND calon_murid_id=$3 FOR UPDATE',
      [t.lembaga_id,t.id,calonId])).rows[0];
    if(ada){
      if(ada.mulai_pada)throw new AppError(409,'NAMA_SUDAH_DIPAKAI');
      await tx.query('UPDATE tryout_peserta SET kunci_hash=$3 WHERE lembaga_id=$1 AND id=$2',[t.lembaga_id,ada.id,hashToken(baru)]);
    } else await tx.query('INSERT INTO tryout_peserta(lembaga_id,tryout_id,calon_murid_id,kunci_hash) VALUES ($1,$2,$3,$4)',[t.lembaga_id,t.id,calonId,hashToken(baru)]);
    return {kunci:baru};
  });
}


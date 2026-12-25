import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { bacaTagihan,type StatusTagihan } from './tagihan.js';
import { hariIniLembaga } from './paket.js';

/*
 * Lists for the public API that can grow without end (students, attendance, invoices, payments): read page by
 * page in the database, newest first. The app's own lists load everything at once, which an API client that
 * copies the whole institution cannot do to us. These are plain reads: every rule (status, balance) still
 * comes from the module that owns it.
 *
 * `setelah` is the id of the last row the client has. Its position is looked up inside the institution, so an
 * id of another institution is not a position but an error.
 */
export interface Halaman { setelah?:string; batas:number; }
export interface HasilHalaman<T> { baris:T[]; lanjut:boolean; }

async function halaman<T extends {id:string}>(ctx:Ctx,q:{pilih:string;dari:string;urut:[string,string];syarat:string;nilai:unknown[]},h:Halaman):Promise<HasilHalaman<T>> {
  wajibPengelola(ctx);
  const [waktu,id]=q.urut,n=q.nilai.length+1;
  if(h.setelah&&!(await ctx.db.query(`SELECT 1 ${q.dari} WHERE ${id.split('.')[0]}.lembaga_id=$1 AND ${id}=$2`,[ctx.lembagaId,h.setelah])).rowCount)throw new AppError(400,'KURSOR_TIDAK_VALID');
  const r=await ctx.db.query<T>(`SELECT ${q.pilih} ${q.dari} WHERE ${id.split('.')[0]}.lembaga_id=$1 ${q.syarat}
      ${h.setelah?`AND (${waktu},${id})<(SELECT ${waktu},${id} ${q.dari} WHERE ${id.split('.')[0]}.lembaga_id=$1 AND ${id}=$${n+2})`:''}
    ORDER BY ${waktu} DESC,${id} DESC LIMIT $${n+1}`,[ctx.lembagaId,...q.nilai,h.batas+1,...(h.setelah?[h.setelah]:[])]);
  return {baris:r.rows.slice(0,h.batas),lanjut:r.rows.length>h.batas};
}

export interface MuridApi { id:string;nama:string;jenjang:string|null;sekolah:string|null;tanggalLahir:string|null;aktif:boolean;waliId:string;waliNama:string;dibuatPada:Date;diubahPada:Date }
const PILIH_MURID=`m.id,m.nama,m.jenjang,m.sekolah,m.tanggal_lahir AS "tanggalLahir",m.aktif,m.wali_id AS "waliId",w.nama AS "waliNama",m.dibuat_pada AS "dibuatPada",m.diubah_pada AS "diubahPada"`;
const DARI_MURID='FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id';
export const halamanMurid=(ctx:Ctx,f:{aktif?:boolean;waliId?:string;cari?:string;diubahSejak?:Date},h:Halaman)=>halaman<MuridApi>(ctx,{pilih:PILIH_MURID,dari:DARI_MURID,urut:['m.dibuat_pada','m.id'],
  syarat:`AND ($2::boolean IS NULL OR m.aktif=$2) AND ($3::uuid IS NULL OR m.wali_id=$3) AND ($4::text IS NULL OR m.nama ILIKE $4) AND ($5::timestamptz IS NULL OR m.diubah_pada>=$5)`,
  nilai:[f.aktif??null,f.waliId??null,f.cari?`%${f.cari.replace(/[\\%_]/g,x=>`\\${x}`)}%`:null,f.diubahSejak??null]},h);
export async function muridApi(ctx:Ctx,id:string):Promise<MuridApi> {
  wajibPengelola(ctx);
  const r=await ctx.db.query<MuridApi>(`SELECT ${PILIH_MURID} ${DARI_MURID} WHERE m.lembaga_id=$1 AND m.id=$2`,[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** The parent-page token is deliberately not selected. */
export interface WaliApi { id:string;nama:string;msisdn:string;hubungan:string|null;muridIds:string[];dibuatPada:Date;diubahPada:Date }
const PILIH_WALI=`w.id,w.nama,w.msisdn,w.hubungan,w.dibuat_pada AS "dibuatPada",w.diubah_pada AS "diubahPada",
  ARRAY(SELECT m.id::text FROM murid m WHERE m.lembaga_id=w.lembaga_id AND m.wali_id=w.id ORDER BY m.dibuat_pada,m.id) AS "muridIds"`;
export const halamanWali=(ctx:Ctx,f:{msisdn?:string;diubahSejak?:Date},h:Halaman)=>halaman<WaliApi>(ctx,{pilih:PILIH_WALI,dari:'FROM wali w',urut:['w.dibuat_pada','w.id'],
  syarat:'AND ($2::text IS NULL OR w.msisdn=$2) AND ($3::timestamptz IS NULL OR w.diubah_pada>=$3)',nilai:[f.msisdn??null,f.diubahSejak??null]},h);
export async function waliApi(ctx:Ctx,id:string):Promise<WaliApi> {
  wajibPengelola(ctx);
  const r=await ctx.db.query<WaliApi>(`SELECT ${PILIH_WALI} FROM wali w WHERE w.lembaga_id=$1 AND w.id=$2`,[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

export interface KehadiranApi { id:string;sesiId:string;judul:string;tanggal:string;muridId:string;muridNama:string;status:string;paketId:string|null;dicatatPada:Date;
  adaCatatan:boolean;materi:string|null;capaian:string|null;nilai:number|null;pr:string|null;catatan:string|null;catatanPada:Date|null }
export const halamanKehadiran=(ctx:Ctx,f:{dari?:string;sampai?:string;muridId?:string;status?:string;diubahSejak?:Date},h:Halaman)=>halaman<KehadiranApi>(ctx,{
  pilih:`k.id,k.sesi_id AS "sesiId",s.judul,s.tanggal,k.murid_id AS "muridId",m.nama AS "muridNama",k.status,k.paket_id AS "paketId",k.dicatat_pada AS "dicatatPada",
    c.sesi_id IS NOT NULL AS "adaCatatan",c.materi,c.capaian,c.nilai,c.pr,c.catatan,c.diubah_pada AS "catatanPada"`,
  dari:`FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id JOIN murid m ON m.lembaga_id=k.lembaga_id AND m.id=k.murid_id
    LEFT JOIN catatan_sesi c ON c.lembaga_id=k.lembaga_id AND c.sesi_id=k.sesi_id AND c.murid_id=k.murid_id`,urut:['s.tanggal','k.id'],
  syarat:`AND ($2::date IS NULL OR s.tanggal>=$2) AND ($3::date IS NULL OR s.tanggal<=$3) AND ($4::uuid IS NULL OR k.murid_id=$4) AND ($5::text IS NULL OR k.status=$5)
    AND ($6::timestamptz IS NULL OR GREATEST(k.dicatat_pada,c.diubah_pada)>=$6)`,
  nilai:[f.dari??null,f.sampai??null,f.muridId??null,f.status??null,f.diubahSejak??null]},h);

export interface PembayaranApi { id:string;nomor:string;tagihanId:string;tagihanNomor:string;muridId:string;muridNama:string;jumlah:number;metode:string;dibayarPada:string;dibuatPada:Date;dibatalkanPada:Date|null }
const PILIH_PEMBAYARAN=`b.id,b.nomor,b.tagihan_id AS "tagihanId",t.nomor AS "tagihanNomor",t.murid_id AS "muridId",m.nama AS "muridNama",b.jumlah,b.metode,b.dibayar_pada AS "dibayarPada",
  b.dibuat_pada AS "dibuatPada",b.dibatalkan_pada AS "dibatalkanPada"`;
const DARI_PEMBAYARAN='FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id';
export const halamanPembayaran=(ctx:Ctx,f:{dari?:string;sampai?:string;tagihanId?:string;muridId?:string;batal?:boolean;diubahSejak?:Date},h:Halaman)=>halaman<PembayaranApi>(ctx,{
  pilih:PILIH_PEMBAYARAN,dari:DARI_PEMBAYARAN,urut:['b.dibuat_pada','b.id'],
  syarat:`AND ($2::date IS NULL OR b.dibayar_pada>=$2) AND ($3::date IS NULL OR b.dibayar_pada<=$3) AND ($4::uuid IS NULL OR b.tagihan_id=$4) AND ($5::uuid IS NULL OR t.murid_id=$5)
    AND ($6::boolean IS NULL OR (b.dibatalkan_pada IS NOT NULL)=$6) AND ($7::timestamptz IS NULL OR GREATEST(b.dibuat_pada,b.dibatalkan_pada)>=$7)`,
  nilai:[f.dari??null,f.sampai??null,f.tagihanId??null,f.muridId??null,f.batal??null,f.diubahSejak??null]},h);
export async function pembayaranApi(ctx:Ctx,id:string):Promise<PembayaranApi> {
  wajibPengelola(ctx);
  const r=await ctx.db.query<PembayaranApi>(`SELECT ${PILIH_PEMBAYARAN} ${DARI_PEMBAYARAN} WHERE b.lembaga_id=$1 AND b.id=$2`,[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/**
 * Invoices. Their status is derived by tagihan.ts, so a status filter cannot be SQL: rows are read in
 * portions, completed by bacaTagihan, and filtered until the page is full.
 */
export async function halamanTagihan(ctx:Ctx,f:{status?:(s:StatusTagihan)=>boolean;batal?:boolean;muridId?:string;waliId?:string;tempoDari?:string;tempoSampai?:string;dibuatSejak?:Date},h:Halaman) {
  type Baris=Awaited<ReturnType<typeof bacaTagihan>>[number];
  const cocok:Baris[]=[],hariIni=hariIniLembaga(ctx);
  let setelah=h.setelah;
  for(;;){
    const p=await halaman<{id:string}>(ctx,{pilih:'t.id',dari:'FROM tagihan t',urut:['t.dibuat_pada','t.id'],
      syarat:`AND ($2::boolean IS NULL OR (t.dibatalkan_pada IS NOT NULL)=$2) AND ($3::uuid IS NULL OR t.murid_id=$3) AND ($4::uuid IS NULL OR t.wali_id=$4)
        AND ($5::date IS NULL OR t.jatuh_tempo>=$5) AND ($6::date IS NULL OR t.jatuh_tempo<=$6) AND ($7::timestamptz IS NULL OR t.dibuat_pada>=$7)`,
      nilai:[f.batal??null,f.muridId??null,f.waliId??null,f.tempoDari??null,f.tempoSampai??null,f.dibuatSejak??null]},{setelah,batas:f.status?500:h.batas});
    const isi=new Map(p.baris.length?(await bacaTagihan(ctx.db,ctx.lembagaId,hariIni,{ids:p.baris.map(b=>b.id)})).map(t=>[t.id,t]):[]);
    for(const b of p.baris){const t=isi.get(b.id);if(t&&(!f.status||f.status(t.status)))cocok.push(t);}
    if(!f.status)return {baris:cocok,lanjut:p.lanjut};
    if(cocok.length>h.batas||!p.lanjut)return {baris:cocok.slice(0,h.batas),lanjut:cocok.length>h.batas};
    setelah=p.baris.at(-1)!.id;
  }
}

/** Who teaches here: id and name only. Email, phone, role and rate belong to team management, which the API leaves out. */
/** Also who has left (`aktif`), so a page that ended with that person can still be continued. */
export const pengajarApi=async(ctx:Ctx)=>{
  wajibPengelola(ctx);
  return (await ctx.db.query<{id:string;nama:string;aktif:boolean}>('SELECT p.id,p.nama,k.aktif FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id WHERE k.lembaga_id=$1 ORDER BY p.nama,p.id',[ctx.lembagaId])).rows;
};

export const lembagaApi=async(ctx:Ctx)=>(await ctx.db.query<{id:string;nama:string;kota:string|null;mode:'privat'|'bimbel';zona:string}>(
  'SELECT id,nama,kota,mode,zona_waktu AS zona FROM lembaga WHERE id=$1',[ctx.lembagaId])).rows[0]!;

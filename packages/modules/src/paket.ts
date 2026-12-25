import { z } from 'zod';
import { tanggalZ } from './validasi.js';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { tanggalLokal,tambahHari,selisihHari,tanggalPattern } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { diskonZ,type DiskonMasuk } from './diskon.js';

/*
 * Digital package card. The remaining sessions are NOT stored; always SUM(mutasi_kuota.delta).
 * Effective expiry = expiry + frozen days. Status is derived from
 * both and today's date (institution zone). See decision 0003.
 */
export type StatusPaket='aktif'|'belum_mulai'|'dibekukan'|'habis'|'kedaluwarsa'|'batal';

export interface RingkasPaket {
  id:string; muridId:string; programId:string; tipe:'paket'|'spp'; nama:string;
  totalPertemuan:number|null; sisa:number|null; harga:number; mulai:string;
  kedaluwarsa:string|null; kedaluwarsaEfektif:string|null; dibekukanSejak:string|null;
  status:StatusPaket; perpanjangDimintaPada:string|null; perpanjanganDari:string|null;
}

const SELECT_PAKET=`
  SELECT p.id,p.murid_id AS "muridId",p.program_id AS "programId",p.tipe,p.nama,p.total_pertemuan AS "totalPertemuan",p.harga,
    p.mulai,p.kedaluwarsa,p.dibatalkan_pada AS "dibatalkanPada",p.perpanjang_diminta_pada AS "perpanjangDimintaPada",
    p.perpanjangan_dari AS "perpanjanganDari",
    (SELECT COALESCE(SUM(delta),0)::int FROM mutasi_kuota q WHERE q.paket_id=p.id) AS sisa,
    (SELECT COALESCE(SUM(selesai-mulai),0)::int FROM paket_beku b WHERE b.paket_id=p.id AND b.selesai IS NOT NULL) AS "hariBekuTutup",
    (SELECT mulai FROM paket_beku b WHERE b.paket_id=p.id AND b.selesai IS NULL) AS "bekuSejak"
  FROM paket_murid p`;

interface BarisPaket {
  id:string;muridId:string;programId:string;tipe:'paket'|'spp';nama:string;totalPertemuan:number|null;harga:number;
  mulai:string;kedaluwarsa:string|null;dibatalkanPada:Date|null;perpanjangDimintaPada:Date|null;perpanjanganDari:string|null;
  sisa:number;hariBekuTutup:number;bekuSejak:string|null;
}

export function ringkas(row:BarisPaket,hariIni:string):RingkasPaket {
  const hariBeku=row.hariBekuTutup+(row.bekuSejak?Math.max(0,selisihHari(row.bekuSejak,hariIni)):0);
  const efektif=row.kedaluwarsa?tambahHari(row.kedaluwarsa,hariBeku):null;
  let status:StatusPaket;
  if(row.dibatalkanPada)status='batal';
  else if(row.tipe==='spp')status=hariIni<row.mulai?'belum_mulai':'aktif';
  else if(row.bekuSejak)status='dibekukan';
  else if(row.sisa<=0)status='habis';
  else if(efektif&&hariIni>efektif)status='kedaluwarsa';
  else if(hariIni<row.mulai)status='belum_mulai';
  else status='aktif';
  return {id:row.id,muridId:row.muridId,programId:row.programId,tipe:row.tipe,nama:row.nama,totalPertemuan:row.totalPertemuan,
    sisa:row.tipe==='paket'?row.sisa:null,harga:row.harga,mulai:row.mulai,kedaluwarsa:row.kedaluwarsa,kedaluwarsaEfektif:efektif,
    dibekukanSejak:row.bekuSejak,status,perpanjangDimintaPada:row.perpanjangDimintaPada?.toISOString()??null,perpanjanganDari:row.perpanjanganDari};
}

export async function bacaPaket(db:Queryable,lembagaId:string,hariIni:string,filter:{paketId?:string;muridId?:string|null}={}):Promise<RingkasPaket[]> {
  const r=await db.query<BarisPaket>(`${SELECT_PAKET} WHERE p.lembaga_id=$1 AND ($2::uuid IS NULL OR p.id=$2) AND ($3::uuid IS NULL OR p.murid_id=$3)
    ORDER BY p.mulai DESC,p.dibuat_pada DESC,p.id`,[lembagaId,filter.paketId??null,filter.muridId??null]);
  return r.rows.map(row=>ringkas(row,hariIni));
}

export const hariIniLembaga=(ctx:Ctx)=>tanggalLokal(ctx.now(),ctx.zona);

export async function daftarPaketMurid(ctx:Ctx,muridId:string|null) {
  return bacaPaket(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{muridId});
}

export async function detailPaket(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const [paket]=await bacaPaket(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{paketId:id});
  if(!paket)throw notFound();
  const mutasi=await ctx.db.query(`SELECT q.id,q.jenis,q.delta,q.alasan,q.dibuat_pada AS "pada",k.status AS "statusKehadiran",s.tanggal
    FROM mutasi_kuota q LEFT JOIN kehadiran k ON k.lembaga_id=q.lembaga_id AND k.id=q.kehadiran_id
    LEFT JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id
    WHERE q.lembaga_id=$1 AND q.paket_id=$2 ORDER BY q.id`,[ctx.lembagaId,id]);
  const beku=await ctx.db.query('SELECT mulai,selesai FROM paket_beku WHERE lembaga_id=$1 AND paket_id=$2 ORDER BY mulai',[ctx.lembagaId,id]);
  return {...paket,mutasi:mutasi.rows,beku:beku.rows};
}

export const beliPaketInput=z.object({
  muridId:z.uuid(),
  programId:z.uuid(),
  mulai:tanggalZ.optional(),
  /** Issue an invoice for the package price (default yes). */
  buatTagihan:z.boolean().default(true),
  /** Optional discount on the package invoice (sibling, promo, scholarship). */
  diskon:diskonZ.optional(),
}).strict();

export type PenerbitTagihan=(ctx:Ctx,tx:Queryable,paket:{id:string;muridId:string;nama:string;harga:number;tipe:'paket'|'spp';mulai:string;diskon?:DiskonMasuk})=>Promise<{id:string;nomor:string}>;
let penerbitTagihan:PenerbitTagihan|null=null;
/** Installed by the invoice module, so the package doesn't depend back on it. */
export function pasangPenerbitTagihan(fn:PenerbitTagihan){penerbitTagihan=fn;}

export async function beliPaket(ctx:Ctx,input:z.infer<typeof beliPaketInput>,opsi:{perpanjanganDari?:string}={}) {
  wajibPengelola(ctx);
  const mulai=input.mulai??hariIniLembaga(ctx);
  return withTransaction(ctx.db,async tx=>{
    const prog=await tx.query<{tipe:'paket'|'spp';nama:string;jumlah_pertemuan:number|null;masa_berlaku_hari:number|null;harga:number;aktif:boolean}>(
      'SELECT tipe,nama,jumlah_pertemuan,masa_berlaku_hari,harga,aktif FROM program WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,input.programId]);
    const p=prog.rows[0];
    if(!p)throw notFound();
    if(!p.aktif)throw new AppError(400,'PROGRAM_NONAKTIF');
    const murid=await tx.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND id=$2 AND aktif',[ctx.lembagaId,input.muridId]);
    if(!murid.rowCount)throw notFound();
    if(p.tipe==='spp'){
      // Friendly check; the unique index paket_murid_satu_spp closes the race.
      const ada=await tx.query('SELECT 1 FROM paket_murid WHERE lembaga_id=$1 AND murid_id=$2 AND program_id=$3 AND dibatalkan_pada IS NULL',[ctx.lembagaId,input.muridId,input.programId]);
      if(ada.rowCount)throw new AppError(409,'SPP_SUDAH_TERDAFTAR');
    }
    // Validity of N days including the start day.
    const kedaluwarsa=p.tipe==='paket'?tambahHari(mulai,p.masa_berlaku_hari!-1):null;
    const r=await tx.query<{id:string}>(`INSERT INTO paket_murid(lembaga_id,murid_id,program_id,tipe,nama,total_pertemuan,harga,mulai,kedaluwarsa,perpanjangan_dari,dibuat_oleh)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [ctx.lembagaId,input.muridId,input.programId,p.tipe,p.nama,p.jumlah_pertemuan,p.harga,mulai,kedaluwarsa,opsi.perpanjanganDari??null,ctx.penggunaId]);
    const id=r.rows[0]!.id;
    if(p.tipe==='paket')await tx.query(`INSERT INTO mutasi_kuota(lembaga_id,paket_id,jenis,delta,dibuat_oleh,dibuat_pada) VALUES ($1,$2,'beli',$3,$4,$5)`,[ctx.lembagaId,id,p.jumlah_pertemuan,ctx.penggunaId,ctx.now()]);
    // SPP is billed monthly by "Terbitkan SPP", not at enrollment.
    let tagihan:{id:string;nomor:string}|null=null;
    if(input.buatTagihan&&p.tipe==='paket'&&p.harga>0){
      // An invoice that silently isn't issued is worse than a hard failure.
      if(!penerbitTagihan)throw new Error('PENERBIT_TAGIHAN_BELUM_DIPASANG');
      tagihan=await penerbitTagihan(ctx,tx,{id,muridId:input.muridId,nama:p.nama,harga:p.harga,tipe:p.tipe,mulai,diskon:input.diskon});
    }
    return {id,tagihanId:tagihan?.id??null,nomorTagihan:tagihan?.nomor??null};
  });
}

/** A new package from the same program, starting today (or tomorrow after the old package expires, if it's still active). */
export const perpanjangInput=z.object({
  buatTagihan:z.boolean().default(true),
  diskon:diskonZ.optional(),
  /** Also send the renewal invoice to the guardian on WhatsApp (queued, or a wa.me link to open). */
  kirimWa:z.boolean().default(false),
}).strict();

export async function perpanjangPaket(ctx:Ctx,id:string,buatTagihan=true,diskon?:DiskonMasuk) {
  wajibPengelola(ctx);
  const [lama]=await bacaPaket(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{paketId:id});
  if(!lama)throw notFound();
  if(lama.tipe!=='paket')throw new AppError(400,'BUKAN_PAKET_PERTEMUAN');
  if(lama.status==='batal')throw new AppError(409,'PAKET_DIBATALKAN');
  // The unique index paket_murid_satu_perpanjangan rejects a double click (409 SUDAH_ADA).
  const baru=await beliPaket(ctx,{muridId:lama.muridId,programId:lama.programId,mulai:hariIniLembaga(ctx),buatTagihan,diskon},{perpanjanganDari:id});
  await ctx.db.query('UPDATE paket_murid SET perpanjang_diminta_pada=NULL WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
  return baru;
}

export const koreksiInput=z.object({
  delta:z.number().int().min(-100).max(100).refine(v=>v!==0),
  alasan:z.string().trim().min(3).max(300),
}).strict();

export async function koreksiKuota(ctx:Ctx,id:string,input:z.infer<typeof koreksiInput>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`INSERT INTO mutasi_kuota(lembaga_id,paket_id,jenis,delta,alasan,dibuat_oleh,dibuat_pada)
    SELECT $1,id,'koreksi',$3,$4,$5,$6 FROM paket_murid WHERE lembaga_id=$1 AND id=$2 AND tipe='paket' AND dibatalkan_pada IS NULL RETURNING id`,
    [ctx.lembagaId,id,input.delta,input.alasan,ctx.penggunaId,ctx.now()]);
  if(!r.rowCount)throw notFound();
  return detailPaket(ctx,id);
}

export async function bekukanPaket(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  const [p]=await bacaPaket(ctx.db,ctx.lembagaId,hariIni,{paketId:id});
  if(!p)throw notFound();
  if(p.tipe!=='paket'||p.status==='batal')throw new AppError(400,'PAKET_TIDAK_BISA_DIBEKUKAN');
  if(p.dibekukanSejak)throw new AppError(409,'PAKET_SUDAH_DIBEKUKAN');
  try {await ctx.db.query('INSERT INTO paket_beku(lembaga_id,paket_id,mulai) VALUES ($1,$2,$3)',[ctx.lembagaId,id,hariIni]);}
  catch(error){if((error as {code?:string}).code==='23505')throw new AppError(409,'PAKET_SUDAH_DIBEKUKAN');throw error;}
  return detailPaket(ctx,id);
}

export async function lanjutkanPaket(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('UPDATE paket_beku SET selesai=GREATEST($3::date,mulai) WHERE lembaga_id=$1 AND paket_id=$2 AND selesai IS NULL RETURNING paket_id',
    [ctx.lembagaId,id,hariIniLembaga(ctx)]);
  if(!r.rowCount){
    if(!(await bacaPaket(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{paketId:id})).length)throw notFound();
    throw new AppError(409,'PAKET_TIDAK_DIBEKUKAN');
  }
  return detailPaket(ctx,id);
}

/** Cancel = stops being used; mutations and attendance remain recorded. */
export async function batalkanPaket(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('UPDATE paket_murid SET dibatalkan_pada=now() WHERE lembaga_id=$1 AND id=$2 AND dibatalkan_pada IS NULL RETURNING id',[ctx.lembagaId,id]);
  if(!r.rowCount)throw notFound();
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'paket.dibatalkan',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({paketId:id})]);
  return {ok:true};
}

/**
 * The package deducted for an attendance: the student's session package that
 * is valid on the SESSION DATE, not frozen on that date, and still
 * has remaining sessions; the one expiring soonest is used first. None =
 * attendance recorded without a package (warned), never negative.
 */
export async function pilihPaketUntukSesi(db:Queryable,lembagaId:string,muridId:string,tanggal:string,hariIni:string):Promise<string|null> {
  const semua=await bacaPaket(db,lembagaId,hariIni,{muridId});
  const beku=await db.query<{paket_id:string;mulai:string;selesai:string|null}>(
    `SELECT b.paket_id,b.mulai,b.selesai FROM paket_beku b JOIN paket_murid p ON p.lembaga_id=b.lembaga_id AND p.id=b.paket_id
     WHERE b.lembaga_id=$1 AND p.murid_id=$2`,[lembagaId,muridId]);
  // Freeze interval [start, end): the "resume" day may already be used.
  const bekuPada=(paketId:string)=>beku.rows.some(b=>b.paket_id===paketId&&tanggal>=b.mulai&&(b.selesai===null||tanggal<b.selesai));
  const cocok=semua.filter(p=>p.tipe==='paket'&&p.status!=='batal'&&(p.sisa??0)>0&&p.mulai<=tanggal
      &&(!p.kedaluwarsaEfektif||tanggal<=p.kedaluwarsaEfektif)&&!bekuPada(p.id))
    .sort((a,b)=>(a.kedaluwarsaEfektif??'').localeCompare(b.kedaluwarsaEfektif??''));
  return cocok[0]?.id??null;
}

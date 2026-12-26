import { z } from 'zod';
import { tanggalZ } from './validasi.js';
import { withTransaction,type Queryable,type Tx } from '../../database/src/client.js';
import { periodePattern,rentangPeriode,selisihHari,tanggalPattern,periodeDari,namaPeriode } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { bahasaWaliLembaga } from './bahasa.js';
import type { OpsiUnggah } from './gambar-soal.js';
import { wajibMuatBerkas } from './hak.js';
import { hariIniLembaga,pasangPenerbitTagihan } from './paket.js';
import { catatPeristiwa } from './webhook.js';
import { jenisTagihan,metodeBayar } from './kosakata-api.js';
import { JENIS_DISKON,diskonZ,hitungDiskon,type JenisDiskon } from './diskon.js';

/*
 * Invoices & manual payments. Status is derived:
 *   batal        dibatalkan_pada is set
 *   lunas        dibayar >= netto  (netto = jumlah − diskon)
 *   sebagian     0 < dibayar < netto
 *   belum_bayar  dibayar = 0
 * No money passes through the app (decision 0001): cash and transfers are recorded by hand, and an
 * online payment goes straight to the institution's own gateway account (decision 0009).
 */
export type StatusTagihan='belum_bayar'|'sebagian'|'lunas'|'batal';

async function nomorBerikut(db:Queryable,lembagaId:string,jenis:'INV'|'KW',periode:string):Promise<string> {
  const r=await db.query<{terakhir:number}>(`INSERT INTO penomoran(lembaga_id,jenis,periode,terakhir) VALUES ($1,$2,$3,1)
    ON CONFLICT (lembaga_id,jenis,periode) DO UPDATE SET terakhir=penomoran.terakhir+1 RETURNING terakhir`,[lembagaId,jenis,periode]);
  return `${jenis}-${periode.replace('-','')}-${String(r.rows[0]!.terakhir).padStart(4,'0')}`;
}

const SELECT_TAGIHAN=`SELECT t.id,t.nomor,t.murid_id AS "muridId",m.nama AS "muridNama",t.wali_id AS "waliId",w.nama AS "waliNama",w.msisdn AS "waliMsisdn",
    t.jenis,t.paket_id AS "paketId",t.periode,t.deskripsi,t.jumlah,t.diskon,t.catatan_diskon AS "catatanDiskon",t.jenis_diskon AS "jenisDiskon",
    t.pengganti_dari AS "penggantiDari",t.jatuh_tempo AS "jatuhTempo",
    (SELECT COALESCE(json_agg(json_build_object('ke',c.ke,'jatuhTempo',c.jatuh_tempo,'jumlah',c.jumlah) ORDER BY c.ke),'[]'::json)
       FROM cicilan c WHERE c.lembaga_id=t.lembaga_id AND c.tagihan_id=t.id AND c.dibatalkan_pada IS NULL) AS "rencanaCicilan",
    t.dibatalkan_pada AS "dibatalkanPada",t.dibuat_pada AS "dibuatPada",
    (SELECT COALESCE(SUM(jumlah),0)::bigint FROM pembayaran b WHERE b.tagihan_id=t.id AND b.dibatalkan_pada IS NULL) AS dibayar
  FROM tagihan t JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id`;

export interface RencanaCicilan {ke:number;jatuhTempo:string;jumlah:number}
interface BarisTagihan {id:string;nomor:string;jumlah:number;diskon:number;dibayar:number;jatuhTempo:string;dibatalkanPada:Date|null;dibuatPada:Date;
  muridId:string;muridNama:string;waliId:string;waliNama:string;waliMsisdn:string;deskripsi:string;jenis:string;paketId:string|null;periode:string|null;
  catatanDiskon:string|null;jenisDiskon:JenisDiskon|null;penggantiDari:string|null;rencanaCicilan:RencanaCicilan[]}

export function statusTagihan(t:Pick<BarisTagihan,'jumlah'|'diskon'|'dibayar'|'dibatalkanPada'>):StatusTagihan {
  if(t.dibatalkanPada)return 'batal';
  const netto=t.jumlah-t.diskon;
  if(t.dibayar>=netto)return 'lunas';
  return t.dibayar>0?'sebagian':'belum_bayar';
}

export type StatusCicilan='lunas'|'sebagian'|'belum_bayar';
/**
 * Instalments are paid in order: valid payments are allocated to the first instalment until
 * it is covered, then the next. Derived, never stored (decision 0003), so cancelling a payment
 * moves the allocation back by itself.
 */
export function bagiCicilan(rencana:RencanaCicilan[],dibayar:number,hariIni:string) {
  let sisaBayar=Math.max(0,Number(dibayar));
  return rencana.map(c=>{
    const jumlah=Number(c.jumlah);
    const terbayar=Math.min(jumlah,sisaBayar);
    sisaBayar-=terbayar;
    const status:StatusCicilan=terbayar>=jumlah?'lunas':terbayar>0?'sebagian':'belum_bayar';
    return {ke:c.ke,jatuhTempo:c.jatuhTempo,jumlah,terbayar,sisa:jumlah-terbayar,status,
      terlambatHari:status==='lunas'?0:Math.max(0,selisihHari(c.jatuhTempo,hariIni))};
  });
}

function lengkapi(t:BarisTagihan,hariIni:string) {
  const netto=t.jumlah-t.diskon;
  const status=statusTagihan(t);
  const terbuka=status==='belum_bayar'||status==='sebagian';
  const cicilan=status==='batal'?[]:bagiCicilan(t.rencanaCicilan??[],t.dibayar,hariIni);
  // With an instalment plan, "late" follows the first instalment not yet covered, not the invoice's own date.
  const berikut=terbuka?cicilan.find(c=>c.status!=='lunas')??null:null;
  const {rencanaCicilan:_r,...rest}=t;
  return {...rest,netto,sisa:status==='batal'?0:Math.max(0,netto-t.dibayar),status,cicilan,cicilanBerikut:berikut,
    terlambatHari:terbuka?Math.max(0,selisihHari(berikut?berikut.jatuhTempo:t.jatuhTempo,hariIni)):0};
}

export async function bacaTagihan(db:Queryable,lembagaId:string,hariIni:string,filter:{id?:string;ids?:string[];muridId?:string;waliId?:string}={}) {
  const r=await db.query<BarisTagihan>(`${SELECT_TAGIHAN} WHERE t.lembaga_id=$1 AND ($2::uuid IS NULL OR t.id=$2) AND ($3::uuid IS NULL OR t.murid_id=$3)
    AND ($4::uuid IS NULL OR t.wali_id=$4) AND ($5::uuid[] IS NULL OR t.id=ANY($5)) ORDER BY t.jatuh_tempo DESC,t.nomor DESC`,[lembagaId,filter.id??null,filter.muridId??null,filter.waliId??null,filter.ids??null]);
  return r.rows.map(t=>lengkapi(t,hariIni));
}

export const daftarTagihanQuery=z.object({
  status:z.enum(['belum_bayar','sebagian','lunas','batal','terbuka']).optional(),
  muridId:z.uuid().optional(),
}).strict();

export async function daftarTagihan(ctx:Ctx,q:z.infer<typeof daftarTagihanQuery>) {
  wajibPengelola(ctx);
  const semua=await bacaTagihan(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{muridId:q.muridId});
  if(!q.status)return semua;
  return semua.filter(t=>q.status==='terbuka'?(t.status==='belum_bayar'||t.status==='sebagian'):t.status===q.status);
}

export async function detailTagihan(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const [t]=await bacaTagihan(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),{id});
  if(!t)throw notFound();
  const bayar=await ctx.db.query(`SELECT id,nomor,jumlah,metode,kanal,dibayar_pada AS "dibayarPada",catatan,dibatalkan_pada AS "dibatalkanPada",alasan_batal AS "alasanBatal"
    FROM pembayaran WHERE lembaga_id=$1 AND tagihan_id=$2 ORDER BY dibuat_pada`,[ctx.lembagaId,id]);
  // An online attempt still under way, so staff do not record the same money by hand.
  const online=await ctx.db.query(`SELECT jumlah,status,dibuat_pada AS "dibuatPada",kedaluwarsa_pada AS "kedaluwarsaPada" FROM pembayaran_online
    WHERE lembaga_id=$1 AND tagihan_id=$2 AND status IN ('menunggu','tertahan') AND snap_token IS NOT NULL AND (status='tertahan' OR kedaluwarsa_pada>$3)
    ORDER BY dibuat_pada DESC LIMIT 1`,[ctx.lembagaId,id,ctx.now()]);
  return {...t,pembayaran:bayar.rows,onlineBerjalan:online.rows[0]??null};
}

export const tagihanInput=z.object({
  muridId:z.uuid(),
  jenis:z.enum(['pendaftaran','buku','lain']),
  deskripsi:z.string().trim().min(1).max(200),
  jumlah:z.number().int().min(0).max(1_000_000_000),
  diskon:z.number().int().min(0).default(0),
  /** Alternative to a fixed discount: percent 1–100, rounded to the nearest rupiah. */
  diskonPersen:z.number().min(0).max(100).optional(),
  catatanDiskon:z.string().trim().max(120).optional(),
  /** Why the discount is given: sibling, promo, scholarship or other. Ignored without a discount. */
  jenisDiskon:z.enum(JENIS_DISKON).optional(),
  jatuhTempo:tanggalZ.optional(),
}).strict()
  .refine(v=>!(v.diskonPersen!==undefined&&v.diskon>0),{message:'DISKON_GANDA',path:['diskonPersen']})
  .transform(v=>({...v,...hitungDiskon(v.jumlah,v)}))
  .refine(v=>v.diskon<=v.jumlah,{message:'DISKON_MELEBIHI_JUMLAH',path:['diskon']});

async function sisipTagihan(ctx:Ctx,tx:Queryable,t:{muridId:string;jenis:string;paketId?:string|null;periode?:string|null;deskripsi:string;jumlah:number;diskon?:number;
  catatanDiskon?:string|null;jenisDiskon?:JenisDiskon|null;penggantiDari?:string|null;jatuhTempo:string}) {
  const w=await tx.query<{wali_id:string}>('SELECT wali_id FROM murid WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,t.muridId]);
  if(!w.rows[0])throw notFound();
  const diskon=t.diskon??0;
  if(diskon>t.jumlah)throw new AppError(400,'DISKON_MELEBIHI_JUMLAH');
  const nomor=await nomorBerikut(tx,ctx.lembagaId,'INV',periodeDari(hariIniLembaga(ctx)));
  const r=await tx.query<{id:string}>(`INSERT INTO tagihan(lembaga_id,nomor,murid_id,wali_id,jenis,paket_id,periode,deskripsi,jumlah,diskon,catatan_diskon,jenis_diskon,pengganti_dari,
      jatuh_tempo,dibuat_oleh,dibuat_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [ctx.lembagaId,nomor,t.muridId,w.rows[0].wali_id,t.jenis,t.paketId??null,t.periode??null,t.deskripsi,t.jumlah,diskon,diskon>0?t.catatanDiskon||null:null,
      diskon>0?t.jenisDiskon??null:null,t.penggantiDari??null,t.jatuhTempo,ctx.penggunaId,ctx.now()]);
  await catatPeristiwa(tx,ctx.lembagaId,'invoice.created',{invoice_id:r.rows[0]!.id,number:nomor,student_id:t.muridId,guardian_id:w.rows[0].wali_id,type:jenisTagihan(t.jenis),
    net_amount:t.jumlah-diskon,due_date:t.jatuhTempo,replaces_invoice_id:t.penggantiDari??null},ctx.now());
  return {id:r.rows[0]!.id,nomor};
}

export async function buatTagihan(ctx:Ctx,input:z.output<typeof tagihanInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    if(!(await tx.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND id=$2 AND aktif',[ctx.lembagaId,input.muridId])).rowCount)throw notFound();
    const {diskonPersen:_abaikan,...rest}=input;
    return sisipTagihan(ctx,tx,{...rest,jatuhTempo:input.jatuhTempo??hariIniLembaga(ctx)});
  });
}

// Called when a package is bought (in the same transaction). Due date = the package
// start date, or today if the start has already passed.
pasangPenerbitTagihan(async(ctx,tx,paket)=>{
  const hariIni=hariIniLembaga(ctx);
  // The description is printed on the guardian's invoice: written in the institution's guardian language.
  const bahasa=await bahasaWaliLembaga(tx,ctx.lembagaId);
  const d=hitungDiskon(paket.harga,paket.diskon??{});
  if(d.diskon>paket.harga)throw new AppError(400,'DISKON_MELEBIHI_JUMLAH');
  return sisipTagihan(ctx,tx,{muridId:paket.muridId,jenis:'paket',paketId:paket.id,deskripsi:`${bahasa==='en'?'Package':'Paket'} ${paket.nama}`,jumlah:paket.harga,
    ...d,jatuhTempo:paket.mulai>hariIni?paket.mulai:hariIni});
});

export const terbitkanSppInput=z.object({
  periode:z.string().regex(periodePattern),
  tanggalJatuhTempo:z.number().int().min(1).max(28).default(10),
}).strict();

/** This month's SPP invoice for every active SPP enrollment. Safe to run again. */
export async function terbitkanSpp(ctx:Ctx,input:z.infer<typeof terbitkanSppInput>) {
  wajibPengelola(ctx);
  const [awal,akhir]=rentangPeriode(input.periode);
  return withTransaction(ctx.db,async tx=>{
    const daftar=await tx.query<{id:string;murid_id:string;nama:string;harga:number}>(`SELECT p.id,p.murid_id,p.nama,p.harga FROM paket_murid p
      JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id AND m.aktif
      WHERE p.lembaga_id=$1 AND p.tipe='spp' AND p.dibatalkan_pada IS NULL AND p.mulai<=$2 AND p.harga>0
        AND NOT EXISTS (SELECT 1 FROM tagihan t WHERE t.paket_id=p.id AND t.periode=$3 AND t.jenis='spp' AND t.dibatalkan_pada IS NULL)
      FOR UPDATE OF p`,[ctx.lembagaId,akhir,input.periode]);
    const tempo=`${input.periode}-${String(input.tanggalJatuhTempo).padStart(2,'0')}`;
    const dibuat:string[]=[];
    const bahasa=await bahasaWaliLembaga(tx,ctx.lembagaId);
    for(const p of daftar.rows){
      const t=await sisipTagihan(ctx,tx,{muridId:p.murid_id,jenis:'spp',paketId:p.id,periode:input.periode,deskripsi:`${p.nama} ${bahasa==='en'?namaPeriode(input.periode,'en'):input.periode}`,
        jumlah:p.harga,jatuhTempo:tempo<awal?awal:tempo});
      dibuat.push(t.id);
    }
    return {dibuat:dibuat.length};
  });
}

export const bayarInput=z.object({
  jumlah:z.number().int().min(1).max(1_000_000_000),
  metode:z.enum(['tunai','transfer','lain']),
  dibayarPada:tanggalZ.optional(),
  catatan:z.string().trim().max(200).optional(),
}).strict();

export async function catatPembayaran(ctx:Ctx,tagihanId:string,input:z.infer<typeof bayarInput>) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  if(input.dibayarPada&&input.dibayarPada>hariIni)throw new AppError(400,'TANGGAL_BAYAR_DI_MASA_DEPAN');
  return withTransaction(ctx.db,tx=>rekamPembayaran(tx,{lembagaId:ctx.lembagaId,tagihanId,jumlah:input.jumlah,metode:input.metode,
    dibayarPada:input.dibayarPada??hariIni,hariIni,catatan:input.catatan||null,dicatatOleh:ctx.penggunaId,now:ctx.now()}));
}

export interface PembayaranBaru {
  lembagaId:string;tagihanId:string;jumlah:number;
  metode:'tunai'|'transfer'|'lain'|'online';
  /** Online only: how the parent paid (qris, va_bca...). */
  kanal?:string|null;
  dibayarPada:string;
  /** Today in the institution's zone: the receipt number belongs to this month. */
  hariIni:string;
  catatan?:string|null;
  /** Null when no person recorded it (an online payment). */
  dicatatOleh:string|null;
  now:Date;
}

/**
 * The one place a payment is written, for payments typed in by staff and for online ones
 * (gateway-lembaga.ts). Runs in the caller's transaction. Throws 409 TAGIHAN_DIBATALKAN,
 * 409 TAGIHAN_SUDAH_LUNAS or 400 MELEBIHI_SISA_TAGIHAN when the money does not fit the invoice.
 */
export async function rekamPembayaran(tx:Tx,p:PembayaranBaru):Promise<{id:string;nomor:string}> {
  // Lock the invoice: two simultaneous recordings must not cause an overpayment.
  const t=await tx.query<{murid_id:string;jumlah:number;diskon:number;dibatalkan_pada:Date|null}>('SELECT murid_id,jumlah,diskon,dibatalkan_pada FROM tagihan WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',
    [p.lembagaId,p.tagihanId]);
  const row=t.rows[0];
  if(!row)throw notFound();
  if(row.dibatalkan_pada)throw new AppError(409,'TAGIHAN_DIBATALKAN');
  const sudah=(await tx.query<{s:number}>('SELECT COALESCE(SUM(jumlah),0)::bigint AS s FROM pembayaran WHERE tagihan_id=$1 AND dibatalkan_pada IS NULL',[p.tagihanId])).rows[0]!.s;
  const sisa=row.jumlah-row.diskon-sudah;
  if(sisa<=0)throw new AppError(409,'TAGIHAN_SUDAH_LUNAS');
  if(p.jumlah>sisa)throw new AppError(400,'MELEBIHI_SISA_TAGIHAN',{sisa});
  const nomor=await nomorBerikut(tx,p.lembagaId,'KW',periodeDari(p.hariIni));
  const r=await tx.query<{id:string}>(`INSERT INTO pembayaran(lembaga_id,tagihan_id,nomor,jumlah,metode,kanal,dibayar_pada,catatan,dicatat_oleh,dibuat_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [p.lembagaId,p.tagihanId,nomor,p.jumlah,p.metode,p.kanal??null,p.dibayarPada,p.catatan??null,p.dicatatOleh,p.now]);
  await catatPeristiwa(tx,p.lembagaId,'payment.recorded',{payment_id:r.rows[0]!.id,number:nomor,invoice_id:p.tagihanId,student_id:row.murid_id,amount:p.jumlah,
    method:metodeBayar(p.metode),paid_on:p.dibayarPada,invoice_balance:sisa-p.jumlah},p.now);
  return {id:r.rows[0]!.id,nomor};
}

export const batalInput=z.object({alasan:z.string().trim().min(3).max(200)}).strict();

export async function batalkanPembayaran(ctx:Ctx,id:string,input:z.infer<typeof batalInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    // An online payment is money Midtrans says arrived, not a typing mistake: it can only be cancelled
    // after Midtrans reported (part of) it returned. Refunds happen in the institution's dashboard.
    const o=await tx.query<{kembali:boolean}>(`SELECT EXISTS (SELECT 1 FROM pembayaran_online o JOIN tinjau_online x ON x.pembayaran_online_id=o.id
        WHERE o.pembayaran_id=b.id AND x.alasan IN ('DANA_KEMBALI','DANA_KEMBALI_SEBAGIAN','BERBALIK')) AS kembali
      FROM pembayaran b WHERE b.lembaga_id=$1 AND b.id=$2 AND b.metode='online' AND b.dibatalkan_pada IS NULL`,[ctx.lembagaId,id]);
    if(o.rows[0]&&!o.rows[0].kembali)throw new AppError(409,'PEMBAYARAN_ONLINE_TIDAK_BISA_BATAL');
    const r=await tx.query<{tagihan_id:string;jumlah:number}>('UPDATE pembayaran SET dibatalkan_pada=now(),alasan_batal=$3 WHERE lembaga_id=$1 AND id=$2 AND dibatalkan_pada IS NULL RETURNING tagihan_id,jumlah',
      [ctx.lembagaId,id,input.alasan]);
    if(!r.rowCount)throw notFound();
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'pembayaran.dibatalkan',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id,alasan:input.alasan})]);
    await catatPeristiwa(tx,ctx.lembagaId,'payment.cancelled',{payment_id:id,invoice_id:r.rows[0]!.tagihan_id,amount:r.rows[0]!.jumlah},ctx.now());
    return {ok:true};
  });
}

/** An invoice with a valid payment can't be cancelled; cancel the payment first. */
export async function batalkanTagihan(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const t=await tx.query('SELECT 1 FROM tagihan WHERE lembaga_id=$1 AND id=$2 AND dibatalkan_pada IS NULL FOR UPDATE',[ctx.lembagaId,id]);
    if(!t.rowCount)throw notFound();
    if((await tx.query('SELECT 1 FROM pembayaran WHERE tagihan_id=$1 AND dibatalkan_pada IS NULL',[id])).rowCount)throw new AppError(409,'TAGIHAN_SUDAH_ADA_PEMBAYARAN');
    await tx.query('UPDATE tagihan SET dibatalkan_pada=now() WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tagihan.dibatalkan',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id})]);
    await catatPeristiwa(tx,ctx.lembagaId,'invoice.cancelled',{invoice_id:id,replaced_by_invoice_id:null},ctx.now());
    return {ok:true};
  });
}

export const beriDiskonInput=diskonZ;

/**
 * A discount on an invoice that was already issued (e.g. the sibling discount was forgotten).
 * The invoice is a fact and is never edited (decision 0003): it is cancelled and a replacement
 * is issued with the same student, description, amount and due date plus the discount, pointing
 * back at it (pengganti_dari). Only while nothing has been paid on it; with a payment, cancel the
 * payment first, as for cancelling an invoice. An instalment plan on the old invoice ends with it.
 */
export async function beriDiskon(ctx:Ctx,id:string,input:z.infer<typeof beriDiskonInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{murid_id:string;jenis:string;paket_id:string|null;periode:string|null;deskripsi:string;jumlah:number;jatuh_tempo:string}>(
      `SELECT murid_id,jenis,paket_id,periode,deskripsi,jumlah,jatuh_tempo FROM tagihan WHERE lembaga_id=$1 AND id=$2 AND dibatalkan_pada IS NULL FOR UPDATE`,[ctx.lembagaId,id]);
    const t=r.rows[0];
    if(!t)throw notFound();
    if((await tx.query('SELECT 1 FROM pembayaran WHERE tagihan_id=$1 AND dibatalkan_pada IS NULL',[id])).rowCount)throw new AppError(409,'TAGIHAN_SUDAH_ADA_PEMBAYARAN');
    const jumlah=Number(t.jumlah);
    const d=hitungDiskon(jumlah,input);
    if(d.diskon<=0)throw new AppError(400,'DISKON_KOSONG');
    if(d.diskon>jumlah)throw new AppError(400,'DISKON_MELEBIHI_JUMLAH');
    // Cancel first: one valid invoice per package (and per SPP month) is a unique index.
    await tx.query('UPDATE tagihan SET dibatalkan_pada=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,ctx.now()]);
    await tx.query('UPDATE cicilan SET dibatalkan_pada=$3 WHERE lembaga_id=$1 AND tagihan_id=$2 AND dibatalkan_pada IS NULL',[ctx.lembagaId,id,ctx.now()]);
    const baru=await sisipTagihan(ctx,tx,{muridId:t.murid_id,jenis:t.jenis,paketId:t.paket_id,periode:t.periode,deskripsi:t.deskripsi,jumlah,...d,
      penggantiDari:id,jatuhTempo:t.jatuh_tempo});
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tagihan.diganti_diskon',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({lama:id,baru:baru.id,diskon:d.diskon,jenisDiskon:d.jenisDiskon??null})]);
    await catatPeristiwa(tx,ctx.lembagaId,'invoice.cancelled',{invoice_id:id,replaced_by_invoice_id:baru.id},ctx.now());
    return baru;
  });
}

// ---------- Instalment plan (cicilan) ----------

export const cicilanInput=z.object({
  angsuran:z.array(z.object({jatuhTempo:tanggalZ,jumlah:z.number().int().min(1).max(1_000_000_000)}).strict()).min(2).max(12),
}).strict();

/**
 * Agree an instalment plan for an open invoice: 2 to 12 instalments with rising due dates whose
 * amounts add up to the invoice's net amount. Payments already made count towards the first
 * instalments. Setting a new plan cancels the old one (its rows stay, with dibatalkan_pada).
 */
export async function aturCicilan(ctx:Ctx,id:string,input:z.infer<typeof cicilanInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<{jumlah:number;diskon:number}>('SELECT jumlah,diskon FROM tagihan WHERE lembaga_id=$1 AND id=$2 AND dibatalkan_pada IS NULL FOR UPDATE',[ctx.lembagaId,id]);
    const t=r.rows[0];
    if(!t)throw notFound();
    const netto=Number(t.jumlah)-Number(t.diskon);
    const dibayar=Number((await tx.query<{s:number}>('SELECT COALESCE(SUM(jumlah),0)::bigint AS s FROM pembayaran WHERE tagihan_id=$1 AND dibatalkan_pada IS NULL',[id])).rows[0]!.s);
    if(dibayar>=netto)throw new AppError(409,'TAGIHAN_SUDAH_LUNAS');
    const total=input.angsuran.reduce((s,a)=>s+a.jumlah,0);
    if(total!==netto)throw new AppError(400,'CICILAN_TIDAK_SAMA_DENGAN_TAGIHAN',{netto,total});
    for(let i=1;i<input.angsuran.length;i++)if(input.angsuran[i]!.jatuhTempo<=input.angsuran[i-1]!.jatuhTempo)throw new AppError(400,'CICILAN_TANGGAL_TIDAK_URUT');
    await tx.query('UPDATE cicilan SET dibatalkan_pada=$3 WHERE lembaga_id=$1 AND tagihan_id=$2 AND dibatalkan_pada IS NULL',[ctx.lembagaId,id,ctx.now()]);
    for(const [i,a] of input.angsuran.entries())
      await tx.query('INSERT INTO cicilan(lembaga_id,tagihan_id,ke,jatuh_tempo,jumlah,dibuat_oleh,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [ctx.lembagaId,id,i+1,a.jatuhTempo,a.jumlah,ctx.penggunaId,ctx.now()]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tagihan.cicilan_diatur',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({id,angsuran:input.angsuran})]);
    return {ok:true};
  });
}

/** Ends the instalment plan: the invoice goes back to its own due date. */
export async function hapusCicilan(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query('UPDATE cicilan SET dibatalkan_pada=$3 WHERE lembaga_id=$1 AND tagihan_id=$2 AND dibatalkan_pada IS NULL RETURNING id',[ctx.lembagaId,id,ctx.now()]);
  if(!r.rowCount)throw notFound();
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'tagihan.cicilan_dihapus',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({id})]);
  return {ok:true};
}

/** Receipt data for one payment. Used by the dashboard and the parent portal (with lembagaId from the token). */
export async function dataKuitansi(db:Queryable,lembagaId:string,pembayaranId:string,waliId?:string) {
  const r=await db.query(`SELECT b.id,b.nomor,b.jumlah,b.metode,b.kanal,b.dibayar_pada AS "dibayarPada",b.dibatalkan_pada AS "dibatalkanPada",
      EXISTS (SELECT 1 FROM bukti_pembayaran x WHERE x.pembayaran_id=b.id) AS "adaBukti",
      t.nomor AS "nomorTagihan",t.deskripsi,t.jumlah AS "jumlahTagihan",t.diskon,t.catatan_diskon AS "catatanDiskon",t.jenis_diskon AS "jenisDiskon",
      m.nama AS "muridNama",w.nama AS "waliNama",
      -- The instalment plan that was in force when this payment was recorded, so the receipt never changes later.
      (SELECT COALESCE(json_agg(json_build_object('ke',c.ke,'jatuhTempo',c.jatuh_tempo,'jumlah',c.jumlah) ORDER BY c.ke),'[]'::json) FROM cicilan c
         WHERE c.lembaga_id=t.lembaga_id AND c.tagihan_id=t.id AND c.dibuat_pada<=b.dibuat_pada AND (c.dibatalkan_pada IS NULL OR c.dibatalkan_pada>b.dibuat_pada)) AS "rencanaCicilan",
      l.nama AS "lembagaNama",l.kota AS "lembagaKota",
      -- Balance AT the time of this payment: an old receipt reopened must not change its contents.
      -- Exact order: time, then the sequential receipt number (random ids aren't sequential).
      (SELECT COALESCE(SUM(x.jumlah),0)::bigint FROM pembayaran x WHERE x.tagihan_id=t.id AND x.dibatalkan_pada IS NULL
         AND (x.dibuat_pada,x.nomor)<=(b.dibuat_pada,b.nomor)) AS "totalDibayar"
    FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id
    JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
    JOIN lembaga l ON l.id=b.lembaga_id
    WHERE b.lembaga_id=$1 AND b.id=$2 AND ($3::uuid IS NULL OR t.wali_id=$3)`,[lembagaId,pembayaranId,waliId??null]);
  const k=r.rows[0];
  if(!k)throw notFound();
  const {rencanaCicilan,...rest}=k;
  return {...rest,sisaTagihan:Math.max(0,k.jumlahTagihan-k.diskon-k.totalDibayar),
    cicilan:bagiCicilan(rencanaCicilan as RencanaCicilan[],k.totalDibayar,k.dibayarPada)};
}

export async function kuitansi(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  return dataKuitansi(ctx.db,ctx.lembagaId,id);
}

/** Receivables recap: open invoices per guardian, sorted from the longest overdue. */
export async function piutang(ctx:Ctx) {
  wajibPengelola(ctx);
  const terbuka=(await bacaTagihan(ctx.db,ctx.lembagaId,hariIniLembaga(ctx))).filter(t=>t.status==='belum_bayar'||t.status==='sebagian');
  const total=terbuka.reduce((s,t)=>s+t.sisa,0);
  const terlambat=terbuka.filter(t=>t.terlambatHari>0);
  return {total,jumlahTagihan:terbuka.length,totalTerlambat:terlambat.reduce((s,t)=>s+t.sisa,0),
    tagihan:terbuka.sort((a,b)=>b.terlambatHari-a.terlambatHari||a.jatuhTempo.localeCompare(b.jatuhTempo))};
}

/*
 * Transfer proof photo. Uploaded as a data URL (from the phone camera/gallery),
 * the file signature is checked (not just the MIME label), 2 MB maximum.
 */
// The string limit is slightly above a base64-encoded 2 MB (≈2.8 million characters) so the size is judged
// from the decoded content (BUKTI_TERLALU_BESAR), not from the text length.
export const buktiInput=z.object({dataUrl:z.string().max(3_100_000)}).strict();
const BATAS_BUKTI=2*1024*1024;

function cekGambar(buf:Buffer):'image/jpeg'|'image/png'|'image/webp'|null {
  if(buf.length>=3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)return 'image/jpeg';
  if(buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
  if(buf.length>=12&&buf.subarray(0,4).toString('ascii')==='RIFF'&&buf.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
  return null;
}

export async function unggahBukti(ctx:Ctx,pembayaranId:string,input:z.infer<typeof buktiInput>,opsi:OpsiUnggah={}) {
  wajibPengelola(ctx);
  const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(input.dataUrl);
  if(!m)throw new AppError(400,'BUKTI_BUKAN_GAMBAR');
  const isi=Buffer.from(m[2]!,'base64');
  if(isi.length===0||isi.length>BATAS_BUKTI)throw new AppError(400,'BUKTI_TERLALU_BESAR');
  const mime=cekGambar(isi);
  if(!mime)throw new AppError(400,'BUKTI_BUKAN_GAMBAR');
  return withTransaction(ctx.db,async tx=>{
    const ada=await tx.query<{batal:boolean}>('SELECT dibatalkan_pada IS NOT NULL AS batal FROM pembayaran WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,pembayaranId]);
    if(!ada.rows[0])throw notFound();
    if(ada.rows[0].batal)throw new AppError(409,'PEMBAYARAN_DIBATALKAN');
    const n=(await tx.query<{n:number}>('SELECT count(*)::int AS n FROM bukti_pembayaran WHERE pembayaran_id=$1',[pembayaranId])).rows[0]!.n;
    if(n>=5)throw new AppError(409,'BATAS_GANTI_BUKTI');
    if(opsi.berbayar)await wajibMuatBerkas(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()},isi.length);
    await tx.query('INSERT INTO bukti_pembayaran(pembayaran_id,lembaga_id,mime,isi,diunggah_oleh,diunggah_pada) VALUES ($1,$2,$3,$4,$5,$6)',
      [pembayaranId,ctx.lembagaId,mime,isi,ctx.penggunaId,ctx.now()]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'pembayaran.bukti_diunggah',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({pembayaranId,ke:n+1,ukuran:isi.length,mime})]);
    return {ok:true,versi:n+1};
  });
}

export async function ambilBukti(ctx:Ctx,pembayaranId:string):Promise<{mime:string;isi:Buffer}> {
  wajibPengelola(ctx);
  const r=await ctx.db.query<{mime:string;isi:Buffer}>('SELECT mime,isi FROM bukti_pembayaran WHERE lembaga_id=$1 AND pembayaran_id=$2 ORDER BY id DESC LIMIT 1',[ctx.lembagaId,pembayaranId]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

import { z } from 'zod';
import { periodePattern,rentangPeriode,tanggalLokal } from '../../shared/src/time.js';
import { AppError } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';

/*
 * Tutor honorarium = countable sessions × rate per session. A countable session: a non-
 * cancelled session in that period with at least one student present, alpa, or
 * sudden izin (the tutor came). When marked paid, the figure is frozen in pembayaran_honor.
 */
export const honorQuery=z.object({periode:z.string().regex(periodePattern).optional()}).strict();

/** Someone with a countable session, or already paid for the month. */
export const adaHonor=(x:any):boolean=>x.sesi>0||!!x.pembayaranId;
/** `semua`: also members without a fee this month, for the API's paging. */
export async function rekapHonor(ctx:Ctx,q:z.infer<typeof honorQuery>,semua=false) {
  const periode=q.periode??tanggalLokal(ctx.now(),ctx.zona).slice(0,7);
  const [awal,akhir]=rentangPeriode(periode);
  const r=await ctx.db.query(`SELECT p.id AS "tutorId",p.nama,k.peran,k.tarif_sesi AS tarif,
      (SELECT count(*)::int FROM sesi s WHERE s.lembaga_id=k.lembaga_id AND s.tutor_id=p.id AND s.tanggal BETWEEN $2 AND $3 AND s.dibatalkan_pada IS NULL
         AND EXISTS (SELECT 1 FROM kehadiran h WHERE h.sesi_id=s.id AND h.status IN ('hadir','alpa','izin_mendadak'))) AS sesi,
      b.jumlah_sesi AS "dibayarSesi",b.jumlah AS "dibayarJumlah",b.dibayar_pada AS "dibayarPada",b.id AS "pembayaranId"
    FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id
    LEFT JOIN pembayaran_honor b ON b.lembaga_id=k.lembaga_id AND b.tutor_id=p.id AND b.periode=$4
    WHERE k.lembaga_id=$1 AND ($5::uuid IS NULL OR p.id=$5) ORDER BY p.nama,p.id`,
    [ctx.lembagaId,awal,akhir,periode,ctx.peran==='tutor'?ctx.penggunaId:null]);
  return r.rows.filter(x=>semua||adaHonor(x)).map((x:any)=>({...x,jumlah:x.sesi*x.tarif,
    sesiList:undefined}));
}

export const bayarHonorInput=z.object({tutorId:z.uuid(),periode:z.string().regex(periodePattern)}).strict();

export async function bayarHonor(ctx:Ctx,input:z.infer<typeof bayarHonorInput>) {
  wajibPengelola(ctx);
  // Frozen once per month, so only months that have ended.
  if(input.periode>=tanggalLokal(ctx.now(),ctx.zona).slice(0,7))throw new AppError(400,'PERIODE_BELUM_SELESAI');
  const rekap=(await rekapHonor(ctx,{periode:input.periode})).find((x:any)=>x.tutorId===input.tutorId);
  if(!rekap){
    const ada=await ctx.db.query('SELECT 1 FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2',[ctx.lembagaId,input.tutorId]);
    throw ada.rowCount?new AppError(400,'TIDAK_ADA_SESI'):new AppError(404,'TIDAK_DITEMUKAN');
  }
  if(rekap.pembayaranId)throw new AppError(409,'HONOR_SUDAH_DIBAYAR');
  if(rekap.sesi*rekap.tarif<=0)throw new AppError(400,'HONOR_NOL');
  try {
    const r=await ctx.db.query<{id:string}>(`INSERT INTO pembayaran_honor(lembaga_id,tutor_id,periode,jumlah_sesi,tarif,jumlah,dibayar_pada,dicatat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [ctx.lembagaId,input.tutorId,input.periode,rekap.sesi,rekap.tarif,rekap.sesi*rekap.tarif,tanggalLokal(ctx.now(),ctx.zona),ctx.penggunaId]);
    return {id:r.rows[0]!.id};
  } catch(error){if((error as {code?:string}).code==='23505')throw new AppError(409,'HONOR_SUDAH_DIBAYAR');throw error;}
}

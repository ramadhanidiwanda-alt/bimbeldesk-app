import { z,ZodError } from 'zod';
import { AppError } from '../../../../packages/modules/src/errors.js';

/*
 * The one error shape of /api/v1: {"error":{"code","message","details"?,"request_id"}}. Codes are part of the
 * contract; messages are for people and may change. An internal code that is not in KODE comes out as the
 * general code of its status: it is never passed through raw.
 */
export const Galat=z.object({error:z.object({
  code:z.string().describe('Stable; decide on this'),message:z.string().describe('For people; may change'),
  details:z.record(z.string(),z.unknown()).optional(),request_id:z.string().describe('Quote this when you ask for help')})}).meta({id:'Error'});

const UMUM:Record<number,[string,string]>={
  400:['invalid_request','The request is not valid.'],401:['invalid_key','The key is not valid.'],403:['forbidden','This is not allowed.'],404:['not_found','Nothing with this id in this institution.'],
  405:['method_not_allowed','This method is not available here.'],409:['conflict','The current state of the data does not allow this.'],413:['body_too_large','The body is larger than 1 MB.'],
  415:['unsupported_media_type','Send JSON with Content-Type: application/json.'],422:['unprocessable','The request cannot be processed.'],429:['rate_limited','Too many requests. Wait for Retry-After seconds.'],
  500:['internal_error','Something went wrong on our side.'],503:['unavailable','Not available right now.'],
};

/** Internal code -> public code and message. */
export const KODE:Record<string,[string,string]>={
  TIDAK_DITEMUKAN:UMUM[404]!,
  KURSOR_TIDAK_VALID:['invalid_cursor','The cursor is not from this list. Start again without it.'],
  BATAS_MURID:['student_limit_reached','The plan does not allow more active students.'],
  NOMOR_WALI_SUDAH_ADA:['phone_already_used','Another guardian already has this phone number.'],
  PROGRAM_NONAKTIF:['program_inactive','The program is switched off.'],
  SPP_SUDAH_TERDAFTAR:['already_enrolled','The student is already enrolled in this monthly program.'],
  BUKAN_PAKET_PERTEMUAN:['not_a_session_package','Only session packages can be renewed.'],
  PEMBAYARAN_ONLINE_TIDAK_BISA_BATAL:['online_payment_not_cancellable','A payment that came in online can only be cancelled after the payment company reported a refund.'],
  PAKET_DIBATALKAN:['package_cancelled','The package is cancelled.'],
  PAKET_TIDAK_BISA_DIBEKUKAN:['package_cannot_be_paused','Only a session package that is not cancelled can be paused.'],
  PAKET_SUDAH_DIBEKUKAN:['package_already_paused','The package is already paused.'],
  PAKET_TIDAK_DIBEKUKAN:['package_not_paused','The package is not paused.'],
  DISKON_MELEBIHI_JUMLAH:['discount_exceeds_amount','The discount is larger than the amount.'],
  KELAS_PENUH:['class_full','The class has no free seat.'],JADWAL_PENUH:['class_full','The class has no free seat.'],
  JADWAL_NONAKTIF:['class_inactive','The class is switched off or has ended.'],
  TANGGAL_DI_LUAR_JANGKAUAN:['date_out_of_range','Ask for at most 31 days, ending at most 30 days from today.'],
  SESI_SUDAH_BERISI_ABSEN:['session_has_attendance','A session with attendance cannot be cancelled.'],
  SESI_DIBATALKAN:['session_cancelled','The session is cancelled.'],
  SESI_BELUM_TERJADI:['session_in_future','Attendance can be recorded from the day of the session.'],
  TANGGAL_BAYAR_DI_MASA_DEPAN:['paid_date_in_future','paid_on is after today.'],
  TAGIHAN_DIBATALKAN:['invoice_cancelled','The invoice is cancelled.'],
  TAGIHAN_SUDAH_LUNAS:['invoice_already_paid','The invoice is already paid in full.'],
  MELEBIHI_SISA_TAGIHAN:['amount_exceeds_balance','The amount is larger than what is left to pay.'],
  TAGIHAN_SUDAH_ADA_PEMBAYARAN:['invoice_has_payments','Cancel the payments of this invoice first.'],
  PERIODE_BELUM_SELESAI:['period_not_finished','The month has not ended yet.'],
  TIDAK_ADA_SESI:['no_sessions','This tutor has no countable session in the month.'],
  HONOR_SUDAH_DIBAYAR:['tutor_fee_already_paid','This month is already marked paid.'],
  HONOR_NOL:['tutor_fee_is_zero','There is nothing to pay: the rate or the number of sessions is zero.'],
  LAPORAN_SUDAH_DISETUJUI:['report_already_approved','An approved report can no longer be changed.'],
  KELAS_DIARSIPKAN:['grade_class_archived','The class is archived. Its grades can be read but not changed.'],
  NILAI_DI_ATAS_MAKS:['score_above_maximum','A score is above the maximum of the assessment. Nothing was saved.'],
  SUDAH_ADA:['already_exists','This was already done.'],
};
/** Details that may leave, under their public names. */
const DETAIL:Record<string,string>={sisa:'balance',kapasitas:'capacity',batas:'limit',maks:'maximum',siswaId:'roster_id'};
const PESAN:Record<string,string>={REMEDIAL_TANPA_NILAI:'Needs a score as well',NOMOR_TIDAK_VALID:'Not a valid Indonesian mobile number',DISKON_MELEBIHI_JUMLAH:'Larger than the amount',TANGGAL_TIDAK_SAH:'Not a valid date',DISKON_GANDA:'Send either a fixed discount or a percentage',
  RENTANG_TANGGAL_TERBALIK:'Must not be before starts_on',WALI_WAJIB_SATU:'Send either guardian_id or guardian'};

/** Errors of the API's own layer (key, scope, limits), already in public words. */
export class GalatV1 extends Error {
  constructor(public readonly status:number,public readonly code:string,message:string,public readonly details?:Record<string,unknown>) {super(message);this.name='GalatV1';}
}

export interface IsiGalat { status:number; code:string; message:string; details?:Record<string,unknown>; }
const umum=(status:number):IsiGalat=>{const s=UMUM[status]?status:status>=500?500:400;const [code,message]=UMUM[s]!;return {status,code,message};};

export function bacaGalat(e:unknown):IsiGalat {
  if(e instanceof GalatV1)return {status:e.status,code:e.code,message:e.message,details:e.details};
  if(e instanceof ZodError){
    const k=KODE[e.issues[0]?.message??''];
    return {...umum(400),details:{fields:e.issues.map(i=>({path:i.path.join('.'),message:PESAN[i.message]??(/^[A-Z0-9_]+$/.test(i.message)?'Not valid':i.message)}))},...(k?{code:k[0],message:k[1]}:{})};
  }
  if(e instanceof AppError){
    const k=KODE[e.code];
    if(!k)return umum(e.status);
    const details=Object.fromEntries(Object.entries(e.detail??{}).flatMap(([n,v])=>DETAIL[n]&&(typeof v==='number'||n==='siswaId')?[[DETAIL[n],v]]:[]));
    return {status:e.status,code:k[0],message:k[1],...(Object.keys(details).length?{details}:{})};
  }
  const pg=(e as {code?:unknown}|null)?.code;
  if(pg==='23505'){const [code,message]=KODE.SUDAH_ADA!;return {status:409,code,message};}
  if(typeof pg==='string'&&['23514','23503','22007','22008','22P02','22003'].includes(pg))return umum(400);
  if(pg==='55P03')return {status:409,code:'idempotency_in_progress',message:'The first request with this Idempotency-Key is still running. Try again shortly.'};
  if(typeof pg==='string'&&/^FST_ERR_CTP_(INVALID_JSON_BODY|EMPTY_JSON_BODY|INVALID_CONTENT_LENGTH)$/.test(pg))return {status:400,code:'invalid_json',message:'The body is not valid JSON.'};
  const s=(e as {statusCode?:unknown}|null)?.statusCode;
  return umum(typeof s==='number'&&s>=400&&s<600?s:500);
}

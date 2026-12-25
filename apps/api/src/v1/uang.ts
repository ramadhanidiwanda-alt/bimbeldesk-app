import { z } from 'zod';
import * as tagihan from '../../../../packages/modules/src/tagihan.js';
import { adaHonor,bayarHonor,bayarHonorInput,rekapHonor } from '../../../../packages/modules/src/honor.js';
import { keuangan } from '../../../../packages/modules/src/keuangan.js';
import { hariIniLembaga } from '../../../../packages/modules/src/paket.js';
import { ALASAN_DISKON,alasanDiskon,dariJenisTagihan,dariMetodeBayar,JENIS_TAGIHAN,jenisTagihan,METODE_BAYAR,METODE_CATAT,metodeBayar,STATUS_TAGIHAN,statusTagihanApi } from '../../../../packages/modules/src/kosakata-api.js';
import { halamanPembayaran,halamanTagihan,pembayaranApi,type PembayaranApi } from '../../../../packages/modules/src/daftar-api.js';
import { batasHalaman,daftar,halamanKe,Id,iso,isoAtauNull,keMasukan,Orang,Periode,potong,queryDaftar,Rupiah,rute,Sejak,skema,Tanggal,Waktu,urutTetap } from './kerangka.js';
import { Diskon,keDiskon } from './program.js';

/** Invoices, payments, tutor fees, finance summary. Never here: transfer proofs, the staff's note on a payment, the reason of a cancellation. */
const Invoice=skema('Invoice',{id:Id,number:z.string(),student:Orang,guardian:Orang,type:z.enum(JENIS_TAGIHAN),package_id:Id.nullable(),period:Periode.nullable().describe('The month of a monthly fee'),description:z.string(),
  amount:Rupiah,discount:Rupiah,discount_reason:z.enum(ALASAN_DISKON).nullable(),discount_note:z.string().nullable(),net_amount:Rupiah.describe('amount minus discount'),paid_amount:Rupiah,balance:Rupiah.describe('Left to pay'),
  status:z.enum(STATUS_TAGIHAN),due_date:Tanggal,days_overdue:z.number().int(),replaces_invoice_id:Id.nullable(),
  installments:z.array(z.object({number:z.number().int(),due_date:Tanggal,amount:Rupiah,balance:Rupiah})),created_at:Waktu,cancelled_at:Waktu.nullable()},'Amounts are whole rupiah.');
const keInvoice=(t:Awaited<ReturnType<typeof tagihan.bacaTagihan>>[number])=>({id:t.id,number:t.nomor,student:{id:t.muridId,name:t.muridNama},guardian:{id:t.waliId,name:t.waliNama},type:jenisTagihan(t.jenis),
  package_id:t.paketId,period:t.periode,description:t.deskripsi,amount:t.jumlah,discount:t.diskon,discount_reason:t.jenisDiskon?alasanDiskon(t.jenisDiskon):null,discount_note:t.catatanDiskon,net_amount:t.netto,
  paid_amount:t.dibayar,balance:t.sisa,status:statusTagihanApi(t.status),due_date:t.jatuhTempo,days_overdue:t.terlambatHari,replaces_invoice_id:t.penggantiDari,
  installments:t.cicilan.map(c=>({number:c.ke,due_date:c.jatuhTempo,amount:c.jumlah,balance:c.sisa})),created_at:iso(t.dibuatPada),cancelled_at:isoAtauNull(t.dibatalkanPada)});

const Payment=skema('Payment',{id:Id,number:z.string().describe('Receipt number'),invoice_id:Id,invoice_number:z.string(),student:Orang,amount:Rupiah,method:z.enum(METODE_BAYAR).describe('other: any method without a word of its own yet'),paid_on:Tanggal,created_at:Waktu,
  cancelled_at:Waktu.nullable().describe('A cancelled payment no longer counts')});
const kePayment=(b:PembayaranApi)=>({id:b.id,number:b.nomor,invoice_id:b.tagihanId,invoice_number:b.tagihanNomor,student:{id:b.muridId,name:b.muridNama},amount:b.jumlah,method:metodeBayar(b.metode),paid_on:b.dibayarPada,
  created_at:iso(b.dibuatPada),cancelled_at:isoAtauNull(b.dibatalkanPada)});

const TutorFee=skema('TutorFee',{tutor:Orang,period:Periode,sessions:z.number().int(),rate:Rupiah.describe('Per session'),amount:Rupiah,
  paid:z.object({sessions:z.number().int(),amount:Rupiah,paid_on:Tanggal}).nullable().describe('Frozen when the month was marked paid')});
const keTutorFee=(h:any,period:string)=>({tutor:{id:h.tutorId,name:h.nama},period,sessions:h.sesi,rate:h.tarif,amount:h.jumlah,paid:h.pembayaranId?{sessions:h.dibayarSesi,amount:h.dibayarJumlah,paid_on:h.dibayarPada}:null});

const Metode=z.object({cash:Rupiah,transfer:Rupiah,online:Rupiah,other:Rupiah});
/** Every internal method lands in one of the public ones, so by_method always adds up to total. */
export function perMetode(p:Record<string,number>) {
  const h={cash:0,transfer:0,online:0,other:0};
  for(const [m,n] of Object.entries(p))h[metodeBayar(m)]+=n;
  return h;
}
const Finance=skema('FinanceSummary',{period:Periode,invoiced:z.object({count:z.number().int(),amount:Rupiah,paid:Rupiah,balance:Rupiah,discount:Rupiah}).describe('Invoices issued in the month'),
  received:z.object({total:Rupiah,by_method:Metode,by_type:z.array(z.object({type:z.enum(JENIS_TAGIHAN),amount:Rupiah}))}).describe('Payments dated in the month, whichever invoice they settle'),
  by_program:z.array(z.object({program_id:Id.nullable(),name:z.string().nullable(),type:z.enum(JENIS_TAGIHAN),amount:Rupiah,students:z.number().int()})),
  monthly_fees:z.object({students:z.number().int(),paid:z.number().int(),partial:z.number().int(),unpaid:z.number().int(),not_invoiced:z.number().int(),amount:Rupiah,collected:Rupiah,balance:Rupiah}),
  tutor_fees:z.object({total:Rupiah,paid:Rupiah,unpaid:Rupiah}),received_after_tutor_fees:Rupiah.describe('Not profit: other costs are not recorded in BimbelDesk'),
  receivables:z.object({invoices:z.number().int(),amount:Rupiah,overdue:Rupiah}).describe('All open invoices today, whatever their month'),
  trend:z.array(z.object({period:Periode,received:Rupiah,invoiced:Rupiah,tutor_fees:Rupiah})),
  forecast:z.object({until:Tanggal,renewals:z.object({count:z.number().int(),amount:Rupiah}),next_month_fees:z.object({period:Periode,students:z.number().int(),amount:Rupiah})}).describe('The next 30 days from today')});

const terbuka=(s:string)=>s==='belum_bayar'||s==='sebagian';
export const ruteUang=[
  rute({metode:'GET',jalur:'/invoices',cakupan:'invoices:read',nama:'listInvoices',kelompok:'Invoices',ringkas:'List invoices',
    keterangan:'An invoice is never edited: a later discount cancels it and makes a new one (replaces_invoice_id).',
    query:queryDaftar({status:z.enum(['open','unpaid','partial','paid','cancelled']).optional().describe('open = unpaid or partial'),student_id:Id.optional(),guardian_id:Id.optional(),due_from:Tanggal.optional(),due_to:Tanggal.optional(),
      created_since:Sejak.optional()}),respons:daftar(Invoice),
    jalankan:async({ctx,query:q})=>halamanKe(await halamanTagihan(ctx,{batal:q.status?q.status==='cancelled':undefined,
      status:!q.status||q.status==='cancelled'?undefined:q.status==='open'?terbuka:s=>statusTagihanApi(s)===q.status,
      muridId:q.student_id,waliId:q.guardian_id,tempoDari:q.due_from,tempoSampai:q.due_to,dibuatSejak:q.created_since},batasHalaman(q)),keInvoice)}),
  rute({metode:'GET',jalur:'/invoices/{id}',cakupan:'invoices:read',nama:'getInvoice',kelompok:'Invoices',ringkas:'One invoice',respons:Invoice,jalankan:async({ctx,id})=>keInvoice(await tagihan.detailTagihan(ctx,id))}),
  rute({metode:'POST',jalur:'/invoices',cakupan:'invoices:write',nama:'createInvoice',kelompok:'Invoices',ringkas:'Bill a student for something other than a package',galat:['discount_exceeds_amount'],
    keterangan:'Packages are invoiced when they are sold and monthly fees by the monthly run in the app. With automatic WhatsApp on, the guardian receives this invoice.',
    body:z.object({student_id:Id,type:z.enum(['registration','books','other']),description:z.string().trim().min(1).max(200),amount:z.number().int().min(0).max(1_000_000_000).describe('Rupiah'),discount:Diskon.optional(),
      due_date:Tanggal.optional().describe('Today when left out')}).strict(),respons:Invoice,
    jalankan:async({ctx,body:{type,discount,...b}})=>keInvoice(await tagihan.detailTagihan(ctx,(await tagihan.buatTagihan(ctx,keMasukan(tagihan.tagihanInput,b,
      {student_id:'muridId',description:'deskripsi',amount:'jumlah',due_date:'jatuhTempo',discount:'diskon'},{jenis:dariJenisTagihan[type],...keDiskon(discount)}))).id))}),
  rute({metode:'POST',jalur:'/invoices/{id}/cancel',cakupan:'invoices:write',nama:'cancelInvoice',kelompok:'Invoices',ringkas:'Cancel an invoice without payments',galat:['invoice_has_payments'],status:200,respons:Invoice,
    jalankan:async({ctx,id})=>{await tagihan.batalkanTagihan(ctx,id);return keInvoice(await tagihan.detailTagihan(ctx,id));}}),

  rute({metode:'GET',jalur:'/payments',cakupan:'payments:read',nama:'listPayments',kelompok:'Payments',ringkas:'List payments',
    query:queryDaftar({from:Tanggal.optional().describe('paid_on'),to:Tanggal.optional(),invoice_id:Id.optional(),student_id:Id.optional(),cancelled:z.enum(['true','false']).transform(v=>v==='true').optional(),
      updated_since:Sejak.optional().describe('Recorded or cancelled at or after this moment')}),respons:daftar(Payment),
    jalankan:async({ctx,query:q})=>halamanKe(await halamanPembayaran(ctx,{dari:q.from,sampai:q.to,tagihanId:q.invoice_id,muridId:q.student_id,batal:q.cancelled,diubahSejak:q.updated_since},batasHalaman(q)),kePayment)}),
  rute({metode:'GET',jalur:'/payments/{id}',cakupan:'payments:read',nama:'getPayment',kelompok:'Payments',ringkas:'One payment',respons:Payment,jalankan:async({ctx,id})=>kePayment(await pembayaranApi(ctx,id))}),
  rute({metode:'POST',jalur:'/payments',cakupan:'payments:write',nama:'recordPayment',kelompok:'Payments',ringkas:'Record money that was received',
    keterangan:'This records a payment, it does not collect one. Use an Idempotency-Key, so a retry cannot record it twice. With automatic WhatsApp on, the guardian receives the receipt.',
    galat:['paid_date_in_future','invoice_cancelled','invoice_already_paid','amount_exceeds_balance'],
    body:z.object({invoice_id:Id,amount:z.number().int().min(1).max(1_000_000_000).describe('Rupiah'),method:z.enum(METODE_CATAT),paid_on:Tanggal.optional().describe('Today when left out')}).strict(),respons:Payment,
    jalankan:async({ctx,body:b})=>kePayment(await pembayaranApi(ctx,(await tagihan.catatPembayaran(ctx,b.invoice_id,keMasukan(tagihan.bayarInput,{amount:b.amount,paid_on:b.paid_on},{amount:'jumlah',paid_on:'dibayarPada'},
      {metode:dariMetodeBayar[b.method]}))).id))}),
  rute({metode:'POST',jalur:'/payments/{id}/cancel',cakupan:'payments:write',nama:'cancelPayment',kelompok:'Payments',ringkas:'Cancel a payment recorded by mistake',status:200,
    body:z.object({reason:z.string().trim().min(3).max(200)}).strict(),respons:Payment,
    jalankan:async({ctx,id,body})=>{await tagihan.batalkanPembayaran(ctx,id,{alasan:body.reason});return kePayment(await pembayaranApi(ctx,id));}}),

  rute({metode:'GET',jalur:'/tutor-fees',cakupan:'tutor_fees:read',nama:'listTutorFees',kelompok:'Tutor fees',ringkas:'Tutor fees of one month',query:queryDaftar({period:Periode.optional()}),respons:daftar(TutorFee),
    jalankan:async({ctx,query:q})=>{const p=q.period??hariIniLembaga(ctx).slice(0,7);return potong(urutTetap(await rekapHonor(ctx,{periode:p},true) as any[],h=>h.tutorId),q,h=>h.tutorId,h=>keTutorFee(h,p),adaHonor);}}),
  rute({metode:'POST',jalur:'/tutor-fees',cakupan:'tutor_fees:write',nama:'markTutorFeePaid',kelompok:'Tutor fees',ringkas:'Mark a finished month as paid to a tutor',
    galat:['period_not_finished','no_sessions','tutor_fee_already_paid','tutor_fee_is_zero'],body:z.object({tutor_id:Id,period:Periode}).strict(),respons:TutorFee,
    jalankan:async({ctx,body})=>{const i=keMasukan(bayarHonorInput,body,{tutor_id:'tutorId',period:'periode'});await bayarHonor(ctx,i);
      return keTutorFee((await rekapHonor(ctx,{periode:i.periode}) as any[]).find(h=>h.tutorId===i.tutorId),i.periode);}}),

  rute({metode:'GET',jalur:'/finance/summary',cakupan:'finance:read',nama:'getFinanceSummary',kelompok:'Finance',ringkas:'The month in figures',query:z.object({period:Periode.optional()}).strict(),respons:Finance,
    jalankan:async({ctx,query:q})=>{
      const k=await keuangan(ctx,{periode:q.period}),p=await tagihan.piutang(ctx);
      return {period:k.periode,invoiced:{count:k.tagihan.jumlah,amount:k.tagihan.netto,paid:k.tagihan.terbayar,balance:k.tagihan.sisa,discount:k.tagihan.diskon},
        received:{total:k.uangMasuk.total,by_method:perMetode(k.uangMasuk.perMetode),by_type:k.uangMasuk.perJenis.map(j=>({type:jenisTagihan(j.jenis),amount:j.jumlah}))},
        by_program:k.perProgram.map(g=>({program_id:g.programId,name:g.nama,type:jenisTagihan(g.jenis),amount:g.jumlah,students:g.jumlahMurid})),
        monthly_fees:{students:k.spp.jumlahMurid,paid:k.spp.lunas,partial:k.spp.sebagian,unpaid:k.spp.belumBayar,not_invoiced:k.spp.belumTerbit,amount:k.spp.nilai,collected:k.spp.terkumpul,balance:k.spp.sisa},
        tutor_fees:{total:k.honor.total,paid:k.honor.dibayar,unpaid:k.honor.belum},received_after_tutor_fees:k.sisaSetelahHonor,
        receivables:{invoices:p.jumlahTagihan,amount:p.total,overdue:p.totalTerlambat},
        trend:k.tren.map(t=>({period:t.periode,received:t.uangMasuk,invoiced:t.ditagih,tutor_fees:t.honor})),
        forecast:{until:k.perkiraan.sampai,renewals:{count:k.perkiraan.perpanjangan.jumlah,amount:k.perkiraan.perpanjangan.nilai},
          next_month_fees:{period:k.perkiraan.sppBulanDepan.periode,students:k.perkiraan.sppBulanDepan.jumlahMurid,amount:k.perkiraan.sppBulanDepan.nilai}}};
    }}),
];

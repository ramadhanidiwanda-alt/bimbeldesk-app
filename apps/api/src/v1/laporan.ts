import { z } from 'zod';
import * as laporan from '../../../../packages/modules/src/laporan.js';
import { daftarTryout,hasilTryout } from '../../../../packages/modules/src/tryout.js';
import type { Ctx } from '../../../../packages/modules/src/context.js';
import { notFound } from '../../../../packages/modules/src/errors.js';
import { HASIL_BELAJAR,hasilBelajar,STATUS_HADIR,STATUS_LAPORAN,STATUS_TRYOUT,statusHadir,statusLaporanApi,statusTryoutApi } from '../../../../packages/modules/src/kosakata-api.js';
import { daftar,Id,iso,isoAtauNull,keMasukan,Orang,Periode,potong,queryDaftar,rute,skema,Tanggal,urutTetap,Waktu } from './kerangka.js';

/** Monthly reports and tryouts. Never here: the guardian's link, the class link of a tryout, questions and answer keys. */
const bulat=z.number().int();
const Hitungan=z.object({present:bulat,excused:bulat,sick:bulat,absent:bulat,total:bulat});
const keHitungan=(k:laporan.DataLaporan['kehadiran'])=>({present:k.hadir,excused:k.izin,sick:k.sakit,absent:k.alpa,total:k.total});
const ReportRow=skema('ReportSummary',{id:Id,student:Orang,period:Periode,status:z.enum(STATUS_LAPORAN),attendance:Hitungan,updated_at:Waktu,approved_at:Waktu.nullable()});
const Report=skema('Report',{id:Id,student:Orang,period:Periode,status:z.enum(STATUS_LAPORAN),approved_at:Waktu.nullable(),evaluation:z.string().nullable().describe('The paragraph the guardian reads'),
  evaluation_source:z.enum(['ai','template','manual','other']),attendance:Hitungan,
  sessions:z.array(z.object({date:Tanggal,title:z.string(),tutor_name:z.string(),status:z.enum(STATUS_HADIR).nullable(),topic:z.string().nullable(),result:z.enum(HASIL_BELAJAR).nullable(),score:z.number().nullable(),
    homework:z.string().nullable(),remarks:z.string().nullable()})),
  scores:z.object({average:z.number().nullable(),first:z.number().nullable(),last:z.number().nullable()}),results:z.object({understood:bulat,needs_practice:bulat,not_yet:bulat}),needs_practice:z.array(z.string()),
  package:z.object({name:z.string(),remaining_sessions:bulat.nullable(),expires_on:Tanggal.nullable()}).nullable()},'Frozen once approved.');
const SUMBER:Record<string,'ai'|'template'|'manual'>={ai:'ai',templat:'template',manual:'manual'};
async function satuLaporan(ctx:Ctx,id:string) {
  const l=await laporan.detailLaporan(ctx,id) as {id:string;muridId:string;periode:string;status:string;data:laporan.DataLaporan;evaluasi:string|null;sumberEvaluasi:string;disetujuiPada:Date|null};
  const d=l.data;
  return {id:l.id,student:{id:l.muridId,name:d.murid.nama},period:l.periode,status:statusLaporanApi(l.status),approved_at:isoAtauNull(l.disetujuiPada),evaluation:l.evaluasi,evaluation_source:SUMBER[l.sumberEvaluasi]??'other' as const,
    attendance:keHitungan(d.kehadiran),sessions:d.sesi.map(s=>({date:s.tanggal,title:s.judul,tutor_name:s.tutor,status:s.status?statusHadir(s.status):null,topic:s.materi,result:s.capaian?hasilBelajar(s.capaian):null,score:s.nilai,homework:s.pr,remarks:s.catatan})),
    scores:{average:d.nilai.rataRata,first:d.nilai.awal,last:d.nilai.akhir},results:{understood:d.capaian.paham,needs_practice:d.capaian.perlu_latihan,not_yet:d.capaian.belum},needs_practice:d.perluDilatih,
    package:d.paket?{name:d.paket.nama,remaining_sessions:d.paket.sisa,expires_on:d.paket.kedaluwarsa}:null};
}

const Tryout=skema('Tryout',{id:Id,title:z.string(),subject:z.string().nullable(),status:z.enum(STATUS_TRYOUT),question_count:bulat,participant_count:bulat,finished_count:bulat,created_at:Waktu,opened_at:Waktu.nullable(),closed_at:Waktu.nullable(),
  results_shared_at:Waktu.nullable().describe('When guardians were shown the results')},'A practice exam.');
const keTryout=(t:any)=>({id:t.id,title:t.judul,subject:t.mapel,status:statusTryoutApi(t.status),question_count:t.jumlahSoal,participant_count:t.jumlahPeserta,finished_count:t.selesai,created_at:iso(t.dibuatPada),
  opened_at:isoAtauNull(t.dibukaPada),closed_at:isoAtauNull(t.ditutupPada),results_shared_at:isoAtauNull(t.hasilDibagikanPada)});
const TryoutResults=skema('TryoutResults',{tryout_id:Id,question_count:bulat,max_score:z.number(),unfinished_count:bulat,ranking:z.array(z.object({student_id:Id.nullable().describe('null: a visitor of a public tryout, whose name is left out'),
  name:z.string().nullable(),rank:bulat,score:z.number(),grade:z.number().describe('0 to 100'),correct:bulat,wrong:bulat,blank:bulat,duration_seconds:z.number().nullable(),finished_at:Waktu}))});

export const ruteLaporan=[
  rute({metode:'GET',jalur:'/reports',cakupan:'reports:read',nama:'listReports',kelompok:'Reports',ringkas:'Monthly reports of one month',keterangan:'The current month when period is left out.',
    query:queryDaftar({period:Periode.optional(),status:z.enum(['draft','approved']).optional(),student_id:Id.optional()}),respons:daftar(ReportRow),
    jalankan:async({ctx,query:q})=>potong(urutTetap(await laporan.daftarLaporan(ctx,{periode:q.period}) as any[]),q,l=>l.id,
      l=>({id:l.id,student:{id:l.muridId,name:l.muridNama},period:l.periode,status:statusLaporanApi(l.status),attendance:keHitungan(l.kehadiran),updated_at:iso(l.diubahPada),approved_at:isoAtauNull(l.disetujuiPada)}),
      l=>(!q.status||statusLaporanApi(l.status)===q.status)&&(!q.student_id||l.muridId===q.student_id))}),
  rute({metode:'GET',jalur:'/reports/{id}',cakupan:'reports:read',nama:'getReport',kelompok:'Reports',ringkas:'One monthly report',respons:Report,jalankan:({ctx,id})=>satuLaporan(ctx,id)}),
  rute({metode:'PATCH',jalur:'/reports/{id}',cakupan:'reports:write',nama:'updateReport',kelompok:'Reports',ringkas:'Rewrite the evaluation of a draft',galat:['report_already_approved'],
    body:z.object({evaluation:z.string().trim().min(1).max(3000)}).strict(),respons:Report,
    jalankan:async({ctx,id,body})=>{await laporan.ubahLaporan(ctx,id,keMasukan(laporan.ubahLaporanInput,body,{evaluation:'evaluasi'}));return satuLaporan(ctx,id);}}),
  rute({metode:'POST',jalur:'/reports/{id}/approve',cakupan:'reports:write',nama:'approveReport',kelompok:'Reports',ringkas:'Approve a report',status:200,
    keterangan:'The guardian can read it from then on, and receives it when automatic WhatsApp is on. Approving twice changes nothing.',respons:Report,
    jalankan:async({ctx,id})=>{await laporan.detailLaporan(ctx,id);await laporan.setujui(ctx,{ids:[id]});return satuLaporan(ctx,id);}}),

  rute({metode:'GET',jalur:'/tryouts',cakupan:'tryouts:read',nama:'listTryouts',kelompok:'Tryouts',ringkas:'List practice exams',query:queryDaftar({status:z.enum(['draft','open','closed']).optional()}),respons:daftar(Tryout),
    jalankan:async({ctx,query:q})=>potong(await daftarTryout(ctx),q,t=>t.id,keTryout,t=>!q.status||statusTryoutApi(t.status)===q.status)}),
  rute({metode:'GET',jalur:'/tryouts/{id}',cakupan:'tryouts:read',nama:'getTryout',kelompok:'Tryouts',ringkas:'One practice exam',respons:Tryout,
    jalankan:async({ctx,id})=>{const t=(await daftarTryout(ctx)).find(x=>x.id===id);if(!t)throw notFound();return keTryout(t);}}),
  rute({metode:'GET',jalur:'/tryouts/{id}/results',cakupan:'tryouts:read',nama:'getTryoutResults',kelompok:'Tryouts',ringkas:'Results of a practice exam',respons:TryoutResults,
    jalankan:async({ctx,id})=>{const h=await hasilTryout(ctx,id);
      return {tryout_id:id,question_count:h.jumlahSoal,max_score:h.skorMaks,unfinished_count:h.belumSelesai.length,ranking:h.peringkat.map(p=>({student_id:p.muridId,name:p.muridId?p.nama:null,rank:p.peringkat,score:p.skor,grade:p.nilai,
        correct:p.benar,wrong:p.salah,blank:p.kosong,duration_seconds:p.durasiDetik,finished_at:iso(p.selesaiPada)}))};}}),
];

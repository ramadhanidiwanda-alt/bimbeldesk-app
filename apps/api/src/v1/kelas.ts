import { z } from 'zod';
import * as jadwal from '../../../../packages/modules/src/jadwal.js';
import type { Ctx } from '../../../../packages/modules/src/context.js';
import { hariIniLembaga } from '../../../../packages/modules/src/paket.js';
import { dariHasilBelajar,dariStatusHadir,HASIL_BELAJAR,hasilBelajar,STATUS_HADIR,STATUS_PAKET,statusHadir,statusPaketApi } from '../../../../packages/modules/src/kosakata-api.js';
import { halamanKehadiran,pengajarApi,type KehadiranApi } from '../../../../packages/modules/src/daftar-api.js';
import { batasHalaman,Benar,daftar,halamanKe,Id,iso,Jam,keMasukan,Orang,potong,queryDaftar,rute,Sejak,skema,Tanggal,Waktu,urutTetap } from './kerangka.js';

/** Weekly classes, the sessions they produce, attendance and session notes. */
const Tutor=skema('Tutor',{id:Id,name:z.string()});
const Class=skema('Class',{id:Id,title:z.string(),weekday:z.number().int().min(1).max(7).describe('1 = Monday, 7 = Sunday'),start_time:Jam,duration_minutes:z.number().int(),starts_on:Tanggal,ends_on:Tanggal.nullable(),
  active:z.boolean(),tutor:Orang,capacity:z.number().int().nullable(),waiting_count:z.number().int().describe('Students on the waiting list'),students:z.array(Orang)},'A weekly class.');
const orang=(id:string,name:string)=>({id,name});
const keClass=(j:any)=>({id:j.id,title:j.judul,weekday:j.hari,start_time:j.jamMulai,duration_minutes:j.durasiMenit,starts_on:j.berlakuMulai,ends_on:j.berlakuSampai,active:j.aktif,
  tutor:orang(j.tutorId,j.tutorNama),capacity:j.kapasitas,waiting_count:j.jumlahTunggu,students:j.murid.map((m:any)=>orang(m.id,m.nama))});

const Session=skema('Session',{id:Id,title:z.string(),date:Tanggal,start_time:Jam,duration_minutes:z.number().int(),makeup:z.boolean(),cancelled:z.boolean(),tutor:Orang,students:z.array(Orang),
  recorded_count:z.number().int().describe('Students whose attendance is recorded')},'One meeting on one date. Who was there is under attendance.');
const keSession=(s:any)=>({id:s.id,title:s.judul,date:s.tanggal,start_time:s.jamMulai,duration_minutes:s.durasiMenit,makeup:s.pengganti,cancelled:s.batal,tutor:orang(s.tutorId,s.tutorNama),
  students:s.murid.map((m:any)=>orang(m.muridId,m.nama)),recorded_count:s.murid.filter((m:any)=>m.status).length});

const Note=skema('SessionNote',{topic:z.string().nullable(),result:z.enum(HASIL_BELAJAR).nullable(),score:z.number().int().nullable(),homework:z.string().nullable(),remarks:z.string().nullable()},
  'What the tutor wrote about one student in one session. Guardians read it in the monthly report.');
const keNote=(c:any)=>({topic:c.materi,result:c.capaian?hasilBelajar(c.capaian):null,score:c.nilai,homework:c.pr,remarks:c.catatan});
const Attendance=skema('Attendance',{id:Id,session_id:Id,session_title:z.string(),date:Tanggal,student:Orang,status:z.enum(STATUS_HADIR),package_id:Id.nullable().describe('The package this attendance used a session of'),
  note:Note.nullable(),updated_at:Waktu});
const keAttendance=(k:KehadiranApi)=>({id:k.id,session_id:k.sesiId,session_title:k.judul,date:k.tanggal,student:orang(k.muridId,k.muridNama),status:statusHadir(k.status),package_id:k.paketId,
  note:k.adaCatatan?keNote(k):null,updated_at:iso(k.catatanPada&&k.catatanPada>k.dicatatPada?k.catatanPada:k.dicatatPada)});
const Roll=skema('SessionAttendance',{session_id:Id,date:Tanggal,cancelled:z.boolean(),students:z.array(z.object({student:Orang,status:z.enum(STATUS_HADIR).nullable().describe('null: not recorded yet'),note:Note.nullable(),
  absence_request:z.boolean().describe('The guardian asked for leave')}))},'Everyone in one session, recorded or not.');
const AttendanceResult=skema('AttendanceResult',{session_id:Id,student_id:Id,status:z.enum(STATUS_HADIR),package:z.object({id:Id,name:z.string(),status:z.enum(STATUS_PAKET),
  total_sessions:z.number().int().nullable(),remaining_sessions:z.number().int().nullable()}).nullable().describe('null: no session was deducted')});
const kursi=z.number().int().min(1).max(40).nullable(),durasi=z.number().int().min(15).max(480),siswa=z.array(Id).min(1).max(40);
const judul=z.string().trim().min(1).max(120);
const PETA_KELAS={title:'judul',tutor_id:'tutorId',weekday:'hari',start_time:'jamMulai',duration_minutes:'durasiMenit',starts_on:'berlakuMulai',ends_on:'berlakuSampai',student_ids:'muridIds',capacity:'kapasitas',active:'aktif'};
const satuSesi=async(ctx:Ctx,id:string)=>keSession(await jadwal.detailSesi(ctx,id));

export const ruteKelas=[
  rute({metode:'GET',jalur:'/tutors',cakupan:'classes:read',nama:'listTutors',kelompok:'Classes',ringkas:'Who can teach a class',query:queryDaftar({}),respons:daftar(Tutor),
    jalankan:async({ctx,query:q})=>potong(urutTetap(await pengajarApi(ctx)),q,t=>t.id,t=>orang(t.id,t.nama),t=>t.aktif)}),
  rute({metode:'GET',jalur:'/classes',cakupan:'classes:read',nama:'listClasses',kelompok:'Classes',ringkas:'List weekly classes',
    query:queryDaftar({active:Benar.optional(),tutor_id:Id.optional(),student_id:Id.optional()}),respons:daftar(Class),
    jalankan:async({ctx,query:q})=>potong(urutTetap(await jadwal.daftarJadwal(ctx) as any[]),q,j=>j.id,keClass,j=>(q.active===undefined||j.aktif===q.active)&&(!q.tutor_id||j.tutorId===q.tutor_id)
      &&(!q.student_id||j.murid.some((m:any)=>m.id===q.student_id)))}),
  rute({metode:'GET',jalur:'/classes/{id}',cakupan:'classes:read',nama:'getClass',kelompok:'Classes',ringkas:'One weekly class',respons:Class,jalankan:async({ctx,id})=>keClass(await jadwal.detailJadwal(ctx,id))}),
  rute({metode:'POST',jalur:'/classes',cakupan:'classes:write',nama:'createClass',kelompok:'Classes',ringkas:'Add a weekly class',galat:['class_full'],
    keterangan:'Without tutor_id the owner teaches it.',
    body:z.object({title:judul,weekday:z.number().int().min(1).max(7),start_time:Jam,duration_minutes:durasi.default(90),starts_on:Tanggal.optional(),ends_on:Tanggal.nullable().optional(),tutor_id:Id.optional(),
      student_ids:siswa,capacity:kursi.optional()}).strict(),respons:Class,
    jalankan:async({ctx,body})=>keClass(await jadwal.detailJadwal(ctx,(await jadwal.buatJadwal(ctx,keMasukan(jadwal.jadwalInput,body,PETA_KELAS))).id))}),
  rute({metode:'PATCH',jalur:'/classes/{id}',cakupan:'classes:write',nama:'updateClass',kelompok:'Classes',ringkas:'Change a weekly class',galat:['class_full'],
    keterangan:'student_ids replaces the whole list. Coming sessions without attendance or notes are made again with the new settings, so their ids change.',
    body:z.object({title:judul.optional(),weekday:z.number().int().min(1).max(7).optional(),start_time:Jam.optional(),duration_minutes:durasi.optional(),starts_on:Tanggal.optional(),ends_on:Tanggal.nullable().optional(),
      tutor_id:Id.optional(),student_ids:siswa.optional(),capacity:kursi.optional(),active:z.boolean().optional()}).strict(),respons:Class,
    jalankan:async({ctx,id,body})=>{await jadwal.ubahJadwal(ctx,id,keMasukan(jadwal.ubahJadwalInput,body,PETA_KELAS));return keClass(await jadwal.detailJadwal(ctx,id));}}),
  rute({metode:'POST',jalur:'/classes/{id}/students',cakupan:'classes:write',nama:'addStudentToClass',kelompok:'Classes',ringkas:'Add one student to a class',galat:['class_full','class_inactive'],status:200,
    body:z.object({student_id:Id}).strict(),respons:Class,
    jalankan:async({ctx,id,body})=>{await jadwal.tambahMuridKeJadwal(ctx,id,{muridId:body.student_id});return keClass(await jadwal.detailJadwal(ctx,id));}}),

  rute({metode:'GET',jalur:'/sessions',cakupan:'sessions:read',nama:'listSessions',kelompok:'Sessions',ringkas:'Sessions in a range of dates',galat:['date_out_of_range'],
    keterangan:'Today when from and to are left out; at most 31 days, ending at most 30 days from today. In order of date and time. From today on, the weekly classes are included; for earlier dates you get only the sessions that already exist.',
    query:queryDaftar({from:Tanggal.optional(),to:Tanggal.optional(),tutor_id:Id.optional(),student_id:Id.optional()}),respons:daftar(Session),
    jalankan:async({ctx,query:q})=>{
      const dari=q.from??q.to??hariIniLembaga(ctx);
      return potong(await jadwal.sesiRentang(ctx,dari,q.to??dari),q,(s:any)=>s.id,keSession,(s:any)=>(!q.tutor_id||s.tutorId===q.tutor_id)&&(!q.student_id||s.murid.some((m:any)=>m.muridId===q.student_id)));
    }}),
  rute({metode:'GET',jalur:'/sessions/{id}',cakupan:'sessions:read',nama:'getSession',kelompok:'Sessions',ringkas:'One session',respons:Session,jalankan:({ctx,id})=>satuSesi(ctx,id)}),
  rute({metode:'POST',jalur:'/sessions',cakupan:'sessions:write',nama:'createSession',kelompok:'Sessions',ringkas:'Add a session outside the weekly classes',
    body:z.object({title:judul,date:Tanggal,start_time:Jam,duration_minutes:durasi.default(90),tutor_id:Id.optional(),makeup:z.boolean().default(false),student_ids:siswa}).strict(),respons:Session,
    jalankan:async({ctx,body})=>satuSesi(ctx,(await jadwal.buatSesiTambahan(ctx,keMasukan(jadwal.sesiTambahanInput,body,
      {title:'judul',date:'tanggal',start_time:'jamMulai',duration_minutes:'durasiMenit',tutor_id:'tutorId',makeup:'pengganti',student_ids:'muridIds'}))).id)}),
  rute({metode:'POST',jalur:'/sessions/{id}/cancel',cakupan:'sessions:write',nama:'cancelSession',kelompok:'Sessions',ringkas:'Cancel a session that has no attendance',galat:['session_has_attendance'],status:200,respons:Session,
    jalankan:async({ctx,id})=>{await jadwal.batalkanSesi(ctx,id);return satuSesi(ctx,id);}}),

  rute({metode:'GET',jalur:'/attendance',cakupan:'attendance:read',nama:'listAttendance',kelompok:'Attendance',ringkas:'Recorded attendance with its notes',
    query:queryDaftar({from:Tanggal.optional().describe('Session date'),to:Tanggal.optional(),student_id:Id.optional(),status:z.enum(Object.keys(dariStatusHadir) as [keyof typeof dariStatusHadir]).optional(),
      updated_since:Sejak.optional().describe('Attendance or note changed at or after this moment')}),respons:daftar(Attendance),
    jalankan:async({ctx,query:q})=>halamanKe(await halamanKehadiran(ctx,{dari:q.from,sampai:q.to,muridId:q.student_id,status:q.status&&dariStatusHadir[q.status],diubahSejak:q.updated_since},batasHalaman(q)),keAttendance)}),
  rute({metode:'GET',jalur:'/sessions/{id}/attendance',cakupan:'attendance:read',nama:'getSessionAttendance',kelompok:'Attendance',ringkas:'Everyone in one session, recorded or not',respons:Roll,
    jalankan:async({ctx,id})=>{const s=await jadwal.detailSesi(ctx,id);
      return {session_id:s.id,date:s.tanggal,cancelled:s.batal,students:s.murid.map((m:any)=>({student:orang(m.muridId,m.nama),status:m.status?statusHadir(m.status):null,note:m.catatan?keNote(m.catatan):null,absence_request:!!m.izinWali}))};}}),
  rute({metode:'POST',jalur:'/sessions/{id}/attendance',cakupan:'attendance:write',nama:'recordAttendance',kelompok:'Attendance',ringkas:'Record or correct one student\'s attendance',galat:['session_cancelled','session_in_future'],status:200,
    keterangan:'Uses a session of the student\'s package by the institution\'s own rules, and gives it back when a correction asks for that.',
    body:z.object({student_id:Id,status:z.enum(Object.keys(dariStatusHadir) as [keyof typeof dariStatusHadir])}).strict(),respons:AttendanceResult,
    jalankan:async({ctx,id,body})=>{const h=await jadwal.catatKehadiran(ctx,id,{muridId:body.student_id,status:dariStatusHadir[body.status]});const p=h.paket;
      return {session_id:id,student_id:body.student_id,status:body.status,package:p?{id:p.id,name:p.nama,status:statusPaketApi(p.status),total_sessions:p.totalPertemuan,remaining_sessions:p.sisa}:null};}}),
  rute({metode:'POST',jalur:'/sessions/{id}/notes',cakupan:'attendance:write',nama:'saveSessionNote',kelompok:'Attendance',ringkas:'Write the note of one student in one session',status:200,
    keterangan:'Replaces the whole note: a field you leave out becomes empty.',
    body:z.object({student_id:Id,topic:z.string().trim().max(500).nullable().optional(),result:z.enum(Object.keys(dariHasilBelajar) as [keyof typeof dariHasilBelajar]).nullable().optional(),
      score:z.number().int().min(0).max(100).nullable().optional(),homework:z.string().trim().max(500).nullable().optional(),remarks:z.string().trim().max(1000).nullable().optional()}).strict(),respons:Note,
    jalankan:async({ctx,id,body:{result,...b}})=>{
      const i=keMasukan(jadwal.catatanInput,b,{student_id:'muridId',topic:'materi',result:'capaian',score:'nilai',homework:'pr',remarks:'catatan'},result?{capaian:dariHasilBelajar[result]}:{});
      await jadwal.simpanCatatan(ctx,id,i);
      return keNote((await jadwal.detailSesi(ctx,id)).murid.find((m:any)=>m.muridId===b.student_id).catatan);
    }}),
];

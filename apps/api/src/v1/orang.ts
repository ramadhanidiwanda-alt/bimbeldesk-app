import { z } from 'zod';
import * as murid from '../../../../packages/modules/src/murid.js';
import { normalizeMsisdn } from '../../../../packages/shared/src/msisdn.js';
import { ALASAN_STOP } from '../../../../packages/modules/src/kosakata-api.js';
import { halamanMurid,halamanWali,lembagaApi,muridApi,waliApi,type MuridApi,type WaliApi } from '../../../../packages/modules/src/daftar-api.js';
import { hariIniLembaga } from '../../../../packages/modules/src/paket.js';
import { batasHalaman,Benar,daftar,halamanKe,Id,iso,isoAtauNull,keMasukan,Orang,queryDaftar,rute,Sejak,skema,Tanggal,Waktu } from './kerangka.js';

/** Institution, students, guardians. Never here: the staff's internal note on a student, the parent-page link. */
const Institution=skema('Institution',{id:Id,name:z.string(),city:z.string().nullable(),kind:z.enum(['private','centre']).describe('A private tutor or a tutoring centre'),
  time_zone:z.string().describe('Dates and class times are in this zone'),today:Tanggal.describe('Today in that zone'),
  key:z.object({id:Id,name:z.string(),scopes:z.array(z.string()),expires_at:Waktu.nullable()}).describe('The key this request used')});

const Student=skema('Student',{id:Id,name:z.string(),grade_level:z.string().nullable(),school:z.string().nullable(),birth_date:Tanggal.nullable(),active:z.boolean(),
  guardian:Orang,created_at:Waktu,updated_at:Waktu});
const keStudent=(m:MuridApi)=>({id:m.id,name:m.nama,grade_level:m.jenjang,school:m.sekolah,birth_date:m.tanggalLahir,active:m.aktif,guardian:{id:m.waliId,name:m.waliNama},
  created_at:iso(m.dibuatPada),updated_at:iso(m.diubahPada)});

const Guardian=skema('Guardian',{id:Id,name:z.string(),phone:z.string().describe('WhatsApp number, +62...'),relation:z.string().nullable(),student_ids:z.array(Id),created_at:Waktu,updated_at:Waktu});
const keGuardian=(w:WaliApi)=>({id:w.id,name:w.nama,phone:`+${w.msisdn}`,relation:w.hubungan,student_ids:w.muridIds,created_at:iso(w.dibuatPada),updated_at:iso(w.diubahPada)});

const Telepon=z.string().max(30).refine(v=>normalizeMsisdn(v)!==null,{message:'Not a valid Indonesian mobile number'}).describe('Indonesian mobile number: 0812..., 62812... or +62812...');
const nama=z.string().trim().min(1).max(120);
const PETA_MURID={name:'nama',grade_level:'jenjang',school:'sekolah',birth_date:'tanggalLahir'};

export const ruteOrang=[
  rute({metode:'GET',jalur:'/institution',cakupan:null,nama:'getInstitution',kelompok:'Institution',ringkas:'The institution and the key in use',respons:Institution,
    jalankan:async({ctx,kunci})=>{const l=await lembagaApi(ctx);
      return {id:l.id,name:l.nama,city:l.kota,kind:l.mode==='privat'?'private' as const:'centre' as const,time_zone:l.zona,today:hariIniLembaga(ctx),
        key:{id:kunci.id,name:kunci.nama,scopes:[...kunci.cakupan],expires_at:isoAtauNull(kunci.kedaluwarsaPada)}};}}),

  rute({metode:'GET',jalur:'/students',cakupan:'students:read',nama:'listStudents',kelompok:'Students',ringkas:'List students',
    query:queryDaftar({active:Benar.optional(),guardian_id:Id.optional(),q:z.string().trim().min(1).max(100).optional().describe('Part of the name'),
      updated_since:Sejak.optional().describe('Only rows changed at or after this moment')}),respons:daftar(Student),
    jalankan:async({ctx,query:q})=>halamanKe(await halamanMurid(ctx,{aktif:q.active,waliId:q.guardian_id,cari:q.q,diubahSejak:q.updated_since},batasHalaman(q)),keStudent)}),
  rute({metode:'GET',jalur:'/students/{id}',cakupan:'students:read',nama:'getStudent',kelompok:'Students',ringkas:'One student',respons:Student,
    jalankan:async({ctx,id})=>keStudent(await muridApi(ctx,id))}),
  rute({metode:'POST',jalur:'/students',cakupan:'students:write',nama:'createStudent',kelompok:'Students',ringkas:'Add a student',
    keterangan:'Send guardian_id for a guardian that exists, or guardian for a new one. A guardian with the same phone number is reused, so siblings share one: this scope can add guardians.',galat:['student_limit_reached'],
    body:z.object({name:nama,grade_level:z.string().trim().max(40).optional(),school:z.string().trim().max(120).optional(),birth_date:Tanggal.optional(),guardian_id:Id.optional(),
      guardian:z.object({name:nama,phone:Telepon,relation:z.string().trim().max(40).optional()}).strict().optional()}).strict()
      .refine(v=>!!v.guardian_id!==!!v.guardian,{message:'Send either guardian_id or guardian',path:['guardian']}),respons:Student,
    jalankan:async({ctx,body,berbayar})=>{
      const {guardian:g,...b}=body;
      const wali=g?{wali:keMasukan(z.object({nama:z.string(),msisdn:z.string(),hubungan:z.string().optional()}),g,{name:'nama',phone:'msisdn',relation:'hubungan'})}:{};
      return keStudent(await muridApi(ctx,(await murid.buatMurid(ctx,keMasukan(murid.muridInput,b,{...PETA_MURID,guardian_id:'waliId',guardian:'wali'},wali),{berbayar})).id));
    }}),
  rute({metode:'PATCH',jalur:'/students/{id}',cakupan:'students:write',nama:'updateStudent',kelompok:'Students',ringkas:'Change a student',
    keterangan:'Only the fields you send change. Send active false when a student stops; stop_reason is counted in the trends page.',galat:['student_limit_reached'],
    body:z.object({name:nama.optional(),grade_level:z.string().trim().max(40).nullable().optional(),school:z.string().trim().max(120).nullable().optional(),birth_date:Tanggal.nullable().optional(),
      active:z.boolean().optional(),stop_reason:z.enum(Object.keys(ALASAN_STOP) as [keyof typeof ALASAN_STOP]).optional()}).strict(),respons:Student,
    jalankan:async({ctx,id,body,berbayar})=>{
      const {stop_reason:s,...b}=body;
      await murid.ubahMurid(ctx,id,keMasukan(murid.ubahMuridInput,b,{...PETA_MURID,active:'aktif'},s?{alasanBerhenti:ALASAN_STOP[s]}:{}),{berbayar});
      return keStudent(await muridApi(ctx,id));
    }}),

  rute({metode:'GET',jalur:'/guardians',cakupan:'guardians:read',nama:'listGuardians',kelompok:'Guardians',ringkas:'List guardians',
    query:queryDaftar({phone:Telepon.optional(),updated_since:Sejak.optional()}),respons:daftar(Guardian),
    jalankan:async({ctx,query:q})=>halamanKe(await halamanWali(ctx,{msisdn:q.phone===undefined?undefined:normalizeMsisdn(q.phone)!,diubahSejak:q.updated_since},batasHalaman(q)),keGuardian)}),
  rute({metode:'GET',jalur:'/guardians/{id}',cakupan:'guardians:read',nama:'getGuardian',kelompok:'Guardians',ringkas:'One guardian',respons:Guardian,
    jalankan:async({ctx,id})=>keGuardian(await waliApi(ctx,id))}),
  rute({metode:'PATCH',jalur:'/guardians/{id}',cakupan:'guardians:write',nama:'updateGuardian',kelompok:'Guardians',ringkas:'Change a guardian',
    keterangan:'Bills, reports and reminders go to this phone number. Guardians are added together with a student.',galat:['phone_already_used'],
    body:z.object({name:nama.optional(),phone:Telepon.optional(),relation:z.string().trim().max(40).nullable().optional()}).strict(),respons:Guardian,
    jalankan:async({ctx,id,body})=>{await murid.ubahWali(ctx,id,keMasukan(murid.ubahWaliInput,body,{name:'nama',phone:'msisdn',relation:'hubungan'}));return keGuardian(await waliApi(ctx,id));}}),
];

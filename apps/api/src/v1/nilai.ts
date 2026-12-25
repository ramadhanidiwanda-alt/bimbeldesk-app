import { z } from 'zod';
import * as nilai from '../../../../packages/modules/src/nilai.js';
import { cetakKelas,pernahTerbit,satuRapor } from '../../../../packages/modules/src/rapor.js';
import { hitungNilai,type HasilNilai } from '../../../../packages/shared/src/nilai.js';
import type { Ctx } from '../../../../packages/modules/src/context.js';
import { AppError,notFound } from '../../../../packages/modules/src/errors.js';
import { ALASAN_BELUM,alasanBelum,ATURAN_REMEDIAL,aturanRemedial } from '../../../../packages/modules/src/kosakata-api.js';
import { Benar,daftar,Id,iso,Orang,potong,queryDaftar,rute,skema,Tanggal,urutTetap,Waktu } from './kerangka.js';

/*
 * Gradebooks and published report cards (decision 0007): school results of children.
 * Never here: guardians, descriptions and notes that are still a draft, and the national student number (NISN).
 * Report cards are always read through cetakKelas, so what it leaves out (older revisions, withdrawn cards) is left out here too.
 */
const bulat=z.number().int(),Huruf=z.enum(['A','B','C','D']);
const RosterId=Id.describe('The student in this class; another class has another roster_id');
const StudentId=Id.nullable().describe('The same child under /students; null when the class is not linked to one');
const Batas=z.object({a:bulat,b:bulat,c:bulat}).describe('Lowest final grade for A, B and C; below C is D');

const kelasDasar={id:Id,name:z.string(),school_year:z.string().describe('2026/2027'),semester:bulat.describe('1 or 2'),level:z.string().nullable(),school_name:z.string().nullable(),homeroom_teacher:z.string().nullable(),active:z.boolean()};
const keDasar=(k:nilai.KelasRow)=>({id:k.id,name:k.nama,school_year:k.tahunAjaran,semester:k.semester,level:k.tingkat,school_name:k.sekolah,homeroom_teacher:k.waliKelas,active:k.aktif});
const GradeClass=skema('GradeClass',{...kelasDasar,student_count:bulat,subject_count:bulat,published_count:bulat.describe('Students with a published report card')},'A school class with its own roster. Not a weekly class.');

const Component=z.object({id:Id,name:z.string(),weight:z.number().describe('Percent'),counts:z.boolean().describe('false: not part of the final grade'),
  assessments:z.array(z.object({id:Id,name:z.string(),date:Tanggal.nullable(),max_score:z.number(),tryout_id:Id.nullable()}))});
const Subject=skema('GradeSubject',{id:Id,name:z.string(),passing_grade:z.number(),components:z.array(Component)});
const keSubject=(m:nilai.MapelBaca)=>({id:m.id,name:m.nama,passing_grade:m.kkm,components:m.komponen.map(k=>({id:k.id,name:k.nama,weight:k.bobot,counts:k.dihitung,
  assessments:k.penilaian.map(p=>({id:p.id,name:p.nama,date:p.tanggal,max_score:p.maks,tryout_id:p.tryoutId}))}))});
const siswaDasar={roster_id:RosterId,student_id:StudentId,name:z.string()};
const keSiswa=(s:nilai.SiswaBaca)=>({roster_id:s.id,student_id:s.muridId,name:s.nama});
const GradeClassDetail=skema('GradeClassDetail',{...kelasDasar,letter_minimums:Batas,remedial_rule:z.enum(ATURAN_REMEDIAL).describe('capped: a remedial score counts up to the passing grade. full: it counts in full'),teachers:z.array(Orang),
  students:z.array(z.object({...siswaDasar,student_number:z.string().nullable().describe('The school\'s own number (NIS)')})),subjects:z.array(Subject)});

const hasilDasar={final_grade:bulat.nullable().describe('0 to 100; null until every counting assessment has a score and the weights total 100'),letter:Huruf.nullable(),passed:z.boolean().nullable(),
  missing_count:bulat.describe('Counting assessments without a score'),incomplete_reason:z.enum(ALASAN_BELUM).nullable()};
const keHasil=(h:HasilNilai)=>({final_grade:h.akhir,letter:h.predikat,passed:h.tuntas,missing_count:h.kosong,incomplete_reason:h.alasan&&alasanBelum(h.alasan)});
const ClassGrades=skema('ClassGrades',{class_id:Id,students:z.array(z.object({...siswaDasar,subjects:z.array(z.object({subject_id:Id,...hasilDasar}))}))},'Final grades, computed from the scores as they are now.');
const sel={score:z.number().nullable().describe('null: empty, which is not zero'),remedial_score:z.number().nullable(),version:bulat.describe('0: never saved. Send it back when you change this score')};
const keSel=(s:nilai.Sel|undefined)=>({score:s?.nilai??null,remedial_score:s?.remedial??null,version:s?.versi??0});
const SubjectGrades=skema('SubjectGrades',{subject_id:Id,class_id:Id,students:z.array(z.object({...siswaDasar,...hasilDasar,scores:z.array(z.object({assessment_id:Id,...sel}))}))},'Every score of one subject, with the final grade as it is now.');

const petaSel=(s:nilai.Sel[])=>new Map(s.map(x=>[nilai.kunciSel(x.penilaianId,x.siswaId),x]));
const hitung=(k:nilai.KelasRow,m:nilai.MapelBaca,s:Map<string,nilai.Sel>,siswaId:string)=>keHasil(hitungNilai(nilai.skemaHitung(k,m),p=>s.get(nilai.kunciSel(p,siswaId))));
async function nilaiKelas(ctx:Ctx,id:string) {
  const {siswa,mapel,...k}=await nilai.detailKelas(ctx,id),s=petaSel(await nilai.bacaSel(ctx.db,ctx.lembagaId,mapel.map(m=>m.id)));
  return {class_id:id,students:siswa.map(x=>({...keSiswa(x),subjects:mapel.map(m=>({subject_id:m.id,...hitung(k,m,s,x.id)}))}))};
}
async function nilaiMapel(ctx:Ctx,id:string) {
  const {kelas,mapel,siswa,sel}=await nilai.lembarMapel(ctx,id),s=petaSel(sel);
  return {subject_id:id,class_id:kelas.id,students:siswa.map(x=>({...keSiswa(x),...hitung(kelas,mapel,s,x.id),
    scores:mapel.komponen.flatMap(c=>c.penilaian.map(p=>({assessment_id:p.id,...keSel(s.get(nilai.kunciSel(p.id,x.id)))})))}))};
}

const ReportCard=skema('ReportCard',{id:Id.describe('Of this revision'),revision:bulat,published_at:Waktu,class_id:Id,...siswaDasar,student_id:Id.nullable().describe('The child under /students it was published for; null when the row was not linked. A later change of the link does not alter it'),student_number:z.string().nullable(),language:z.string(),school_name:z.string(),city:z.string().nullable(),
  class_name:z.string(),school_year:z.string(),semester:bulat,level:z.string().nullable(),homeroom_teacher:z.string().nullable(),letter_minimums:Batas,complete:z.boolean().describe('false: published although a grade was missing'),
  subjects:z.array(z.object({subject_id:Id,name:z.string(),passing_grade:z.number(),final_grade:bulat.nullable(),letter:Huruf.nullable(),passed:z.boolean().nullable(),description:z.string().nullable()})),
  conduct:z.object({letter:Huruf.nullable(),description:z.string().nullable()}),absences:z.object({sick:bulat.nullable(),excused:bulat.nullable(),absent:bulat.nullable()}).describe('Days'),
  activities:z.array(z.object({name:z.string(),remarks:z.string().nullable()})),note:z.string().nullable()},'Exactly as it was published. A later change in the grades does not alter it; publishing again makes a new revision, which replaces every earlier card with the same class_id and roster_id.');
type Terbit=Awaited<ReturnType<typeof cetakKelas>>[number];
const keRapor=(kelasId:string,r:Terbit)=>{
  const i=r.isi;
  return {id:r.id,revision:r.revisi,published_at:iso(r.diterbitkanPada),class_id:kelasId,roster_id:r.siswaId,student_id:r.muridId,name:i.siswa.nama,student_number:i.siswa.nis,language:i.bahasa,school_name:i.sekolah,city:i.kota,
    class_name:i.kelas.nama,school_year:i.kelas.tahunAjaran,semester:i.kelas.semester,level:i.kelas.tingkat,homeroom_teacher:i.kelas.waliKelas,letter_minimums:{a:i.ambang.a,b:i.ambang.b,c:i.ambang.c},complete:i.lengkap,
    subjects:i.mapel.map(m=>({subject_id:m.mapelId,name:m.nama,passing_grade:m.kkm,final_grade:m.akhir,letter:m.predikat,passed:m.tuntas,description:m.deskripsi})),
    conduct:{letter:i.sikap.predikat,description:i.sikap.deskripsi},absences:{sick:i.hadir.sakit,excused:i.hadir.izin,absent:i.hadir.alpa},activities:i.ekskul.map(e=>({name:e.nama,remarks:e.keterangan})),note:i.catatan};
};
const raporKelas=async(ctx:Ctx,kelasId:string)=>(await cetakKelas(ctx,kelasId)).map(r=>keRapor(kelasId,r));

const duaDesimal=z.number().min(0).max(1000).multipleOf(0.01).nullable();
const Simpan=z.object({grades:z.array(z.object({roster_id:Id,score:duaDesimal.describe('null empties it'),remedial_score:duaDesimal.describe('null empties it'),version:bulat.min(0).describe('As you last read it; 0 when it was never saved')}).strict()
  .refine(g=>g.remedial_score===null||g.score!==null,{message:'REMEDIAL_TANPA_NILAI',path:['remedial_score']})).min(1).max(nilai.MAKS_SISWA)}).strict();
const SavedGrades=skema('SavedGrades',{assessment_id:Id,saved:z.array(z.object({roster_id:RosterId,version:bulat.describe('Use this for the next change')})),
  conflicts:z.array(z.object({roster_id:RosterId,...sel})).describe('Not saved: somebody changed these since you read them. This is what they hold now'),
  skipped:z.array(RosterId).describe('Not saved: these can no longer be graded, because the student left the class')});
async function simpan(ctx:Ctx,id:string,grades:z.output<typeof Simpan>['grades']) {
  const k=await nilai.kelasDari(ctx,ctx.db,'penilaian',id);
  const m=(await nilai.bacaMapel(ctx.db,ctx.lembagaId,k.id)).find(m=>m.komponen.some(c=>c.penilaian.some(p=>p.id===id)));
  if(!m)throw notFound();
  // The app marks such a cell and saves the rest; a program is told that its input is wrong, as documented.
  const maks=m.komponen.flatMap(c=>c.penilaian).find(p=>p.id===id)!.maks,lebih=grades.find(g=>(g.score??0)>maks||(g.remedial_score??0)>maks);
  if(lebih)throw new AppError(400,'NILAI_DI_ATAS_MAKS',{penilaianId:id,siswaId:lebih.roster_id,maks});
  const h=await nilai.simpanNilai(ctx,m.id,nilai.simpanNilaiInput.parse({sumber:'impor',sel:grades.map(g=>({penilaianId:id,siswaId:g.roster_id,nilai:g.score,remedial:g.remedial_score,versi:g.version}))}));
  const dijawab=new Set([...h.tersimpan,...h.bentrok].map(s=>s.siswaId));
  return {assessment_id:id,saved:h.tersimpan.map(s=>({roster_id:s.siswaId,version:s.versi})),conflicts:h.bentrok.map(s=>({roster_id:s.siswaId,...keSel(s)})),
    skipped:grades.map(g=>g.roster_id).filter(r=>!dijawab.has(r))};
}

export const ruteNilai=[
  rute({metode:'GET',jalur:'/grade-classes',cakupan:'grades:read',nama:'listGradeClasses',kelompok:'Grades',ringkas:'List school classes with grades',query:queryDaftar({active:Benar.optional()}),respons:daftar(GradeClass),
    jalankan:async({ctx,query:q})=>potong(urutTetap(await nilai.daftarKelas(ctx) as any[]),q,k=>k.id,k=>({...keDasar(k),student_count:k.jumlahSiswa,subject_count:k.jumlahMapel,published_count:k.jumlahTerbit}),k=>q.active===undefined||k.aktif===q.active)}),
  rute({metode:'GET',jalur:'/grade-classes/{id}',cakupan:'grades:read',nama:'getGradeClass',kelompok:'Grades',ringkas:'One school class: students, subjects, components and assessments',respons:GradeClassDetail,
    jalankan:async({ctx,id})=>{const k=await nilai.detailKelas(ctx,id);
      return {...keDasar(k),letter_minimums:{a:k.ambang.a,b:k.ambang.b,c:k.ambang.c},remedial_rule:aturanRemedial(k.aturanRemedial),teachers:k.tutor.map(t=>({id:t.id,name:t.nama})),
        students:k.siswa.map(s=>({...keSiswa(s),student_number:s.nis})),subjects:k.mapel.map(keSubject)};}}),
  rute({metode:'GET',jalur:'/grade-classes/{id}/grades',cakupan:'grades:read',nama:'getClassGrades',kelompok:'Grades',ringkas:'Final grades of a class, per student and subject',respons:ClassGrades,jalankan:({ctx,id})=>nilaiKelas(ctx,id)}),
  rute({metode:'GET',jalur:'/grade-subjects/{id}/grades',cakupan:'grades:read',nama:'getSubjectGrades',kelompok:'Grades',ringkas:'Every score of one subject, with final grades',respons:SubjectGrades,jalankan:({ctx,id})=>nilaiMapel(ctx,id)}),
  rute({metode:'POST',jalur:'/assessments/{id}/grades',cakupan:'grades:write',nama:'saveGrades',kelompok:'Grades',ringkas:'Save the scores of one assessment',status:200,galat:['grade_class_archived','score_above_maximum'],
    keterangan:'Send each score with the version you last read. A score that somebody changed since then is not overwritten: it comes back in conflicts with its present value, while the others are saved. So look at conflicts and skipped, also when the status is 200. A published report card does not change.',
    body:Simpan,respons:SavedGrades,jalankan:({ctx,id,body})=>simpan(ctx,id,body.grades)}),
  rute({metode:'GET',jalur:'/grade-classes/{id}/report-cards',cakupan:'grades:read',nama:'listReportCards',kelompok:'Grades',ringkas:'Published report cards of a class',
    keterangan:'The latest revision for each student who is in the class now. Students without a published report card, or whose card was withdrawn, are left out.',query:queryDaftar({}),respons:daftar(ReportCard),
    jalankan:async({ctx,id,query:q})=>{
      // Withdrawn cards and students who left stay in the row of ids, or a cursor that names one would be refused.
      const kartu=new Map((await raporKelas(ctx,id)).map(r=>[r.roster_id,r]));
      return potong(urutTetap(await pernahTerbit(ctx,id),s=>s),q,s=>s,s=>kartu.get(s)!,s=>kartu.has(s));}}),
  rute({metode:'GET',jalur:'/report-cards/{id}',cakupan:'grades:read',nama:'getReportCard',kelompok:'Grades',ringkas:'One published report card',keterangan:'Only the latest revision: once a newer one is published or the card is withdrawn, the id answers not_found.',respons:ReportCard,
    jalankan:async({ctx,id})=>{const r=(await raporKelas(ctx,(await satuRapor(ctx,id)).kelasId)).find(r=>r.id===id);if(!r)throw notFound();return r;}}),
];

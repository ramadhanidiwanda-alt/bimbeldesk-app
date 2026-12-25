import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { totalBobot,type AturanRemedial,type Ambang,type SkemaHitung } from '../../shared/src/nilai.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { wajibMuatKelasNilai } from './hak.js';
import type { OpsiBatas } from './murid.js';
import { hasilTryout } from './tryout.js';
import { tanggalZ } from './validasi.js';
import { catatPeristiwa } from './webhook.js';
import type { Bahasa } from './bahasa.js';

/*
 * Gradebooks for school teachers (decision 0007): a class with its own roster, subjects, weighted
 * components, assessments and grades. Grades are the only facts; every result is computed by
 * hitungNilai (packages/shared/src/nilai.ts).
 *
 * Access: the owner and admins see every class, a tutor only the classes they are assigned to; any
 * other class is a 404. In an assigned class a tutor fills in grades, conduct and descriptions, and
 * that is all. What decides how those count or who sees them (the class, its roster, subjects,
 * components, assessments, publishing and withdrawing) is for the owner and admins (`struktur`).
 * A school teacher owns the institution they signed up with, so nothing is closed to them; a
 * homeroom teacher is only a printed name, with the rights of the account they use.
 * An archived class can be read and printed but not changed.
 *
 * Every write takes the class row's lock first, so a grade can't be saved into an assessment that
 * is being removed, and two saves of the same cells can't interleave.
 */

export const MAKS_SISWA=100,MAKS_MAPEL=30,MAKS_KOMPONEN=12,MAKS_PENILAIAN=40;

const teksAtauNull=(maks:number)=>z.string().trim().max(maks).nullable().transform(s=>s||null);
const duaDesimal=(n:number)=>Math.abs(n*100-Math.round(n*100))<1e-6;
const angkaZ=(min:number,maks:number)=>z.number().min(min).max(maks).refine(duaDesimal,{message:'MAKS_DUA_DESIMAL'});
const namaZ=(maks:number)=>z.string().trim().min(1).max(maks);
const tahunAjaranZ=z.string().regex(/^\d{4}\/\d{4}$/).refine(s=>Number(s.slice(5))===Number(s.slice(0,4))+1,{message:'TAHUN_AJARAN_TIDAK_SAH'});
const ambangZ=z.object({a:z.number().int().max(100),b:z.number().int(),c:z.number().int().min(1)}).strict().refine(x=>x.a>x.b&&x.b>x.c,{message:'AMBANG_TIDAK_URUT'});

const kelasDasar={
  nama:namaZ(80),
  tahunAjaran:tahunAjaranZ,
  semester:z.union([z.literal(1),z.literal(2)]),
  tingkat:teksAtauNull(40).optional(),
  sekolah:teksAtauNull(120).optional(),
  waliKelas:teksAtauNull(120).optional(),
};
/** `salinDari`: take over the roster, subjects, components and weights of another class, without any grades. */
export const kelasNilaiInput=z.object({...kelasDasar,salinDari:z.uuid().optional()}).strict();
export const ubahKelasNilaiInput=z.object({...kelasDasar,ambang:ambangZ,aturanRemedial:z.enum(['maks_kkm','penuh']),aktif:z.boolean()}).partial().strict();
export const tutorKelasInput=z.object({tutorIds:z.array(z.uuid()).max(30)}).strict();
export const siswaInput=z.object({siswa:z.array(z.object({nama:namaZ(120),nis:teksAtauNull(30).optional(),nisn:teksAtauNull(30).optional(),muridId:z.uuid().optional()}).strict()).min(1).max(MAKS_SISWA)}).strict();
export const ubahSiswaInput=z.object({nama:namaZ(120),nis:teksAtauNull(30),nisn:teksAtauNull(30),muridId:z.uuid().nullable()}).partial().strict();
export const urutanSiswaInput=z.object({siswaIds:z.array(z.uuid()).min(1).max(MAKS_SISWA)}).strict();
export const mapelInput=z.object({
  nama:z.array(namaZ(80)).min(1).max(20),
  kkm:angkaZ(0,100).default(75),
  skema:z.enum(['tradisional','sumatif','ujian']).default('tradisional'),
  /** Take the components and weights of this subject instead of a template. */
  salinMapelId:z.uuid().optional(),
}).strict();
export const ubahMapelInput=z.object({nama:namaZ(80),kkm:angkaZ(0,100)}).partial().strict();
export const komponenInput=z.object({
  komponen:z.array(z.object({id:z.uuid().optional(),nama:namaZ(60),bobot:angkaZ(0,100),dihitung:z.boolean()}).strict()).min(1).max(MAKS_KOMPONEN),
  /** Confirms that components missing from the list may go although they hold grades. */
  hapusBerisi:z.boolean().default(false),
}).strict();
export const penilaianInput=z.object({nama:namaZ(60),tanggal:tanggalZ.nullable().optional(),maks:angkaZ(1,1000).default(100)}).strict();
export const ubahPenilaianInput=z.object({nama:namaZ(60),tanggal:tanggalZ.nullable(),maks:angkaZ(1,1000)}).partial().strict();
export const tryoutNilaiInput=z.object({tryoutId:z.uuid()}).strict();
export const simpanNilaiInput=z.object({
  sumber:z.enum(['ketik','impor']).default('ketik'),
  sel:z.array(z.object({
    penilaianId:z.uuid(),siswaId:z.uuid(),nilai:angkaZ(0,1000).nullable(),remedial:angkaZ(0,1000).nullable().default(null),
    /** The version of the cell when it was loaded; 0 = it had never been saved. */
    versi:z.number().int().min(0),
  }).strict().refine(s=>s.remedial===null||s.nilai!==null,{message:'REMEDIAL_TANPA_NILAI',path:['remedial']})).min(1).max(2000),
}).strict();

// ---------- Component templates ----------
type SkemaBawaan=z.infer<typeof mapelInput>['skema'];
type BarisSkema=[nama:string,bobot:number,dihitung:boolean,penilaian:string];
/** A starting point only: everything can be edited. Each component starts with one assessment, ready to fill. */
export const SKEMA:Readonly<Record<Bahasa,Record<SkemaBawaan,BarisSkema[]>>>={
  id:{
    tradisional:[['Nilai harian',20,true,'Harian 1'],['Ujian harian',20,true,'UH 1'],['PR',10,true,'PR 1'],['Ujian mid semester',20,true,'Mid semester'],['Ujian semester',30,true,'Semester']],
    sumatif:[['Nilai harian',0,false,'Harian 1'],['PR',0,false,'PR 1'],['Sumatif lingkup materi',60,true,'Sumatif 1'],['Sumatif akhir semester',40,true,'Akhir semester']],
    ujian:[['Nilai harian',15,true,'Harian 1'],['Ujian harian',15,true,'UH 1'],['PR',10,true,'PR 1'],['Ujian mid semester',15,true,'Mid semester'],['Ujian semester',20,true,'Semester'],['Ujian sekolah',25,true,'Ujian sekolah']],
  },
  en:{
    tradisional:[['Daily grades',20,true,'Daily 1'],['Daily tests',20,true,'Test 1'],['Homework',10,true,'Homework 1'],['Mid-term exam',20,true,'Mid-term'],['Final exam',30,true,'Final']],
    sumatif:[['Daily grades',0,false,'Daily 1'],['Homework',0,false,'Homework 1'],['Unit tests',60,true,'Unit 1'],['End-of-term test',40,true,'End of term']],
    ujian:[['Daily grades',15,true,'Daily 1'],['Daily tests',15,true,'Test 1'],['Homework',10,true,'Homework 1'],['Mid-term exam',15,true,'Mid-term'],['Final exam',20,true,'Final'],['School exam',25,true,'School exam']],
  },
};

// ---------- Reading ----------
export interface KelasRow {
  id:string; nama:string; tahunAjaran:string; semester:1|2; tingkat:string|null; sekolah:string|null; waliKelas:string|null;
  ambang:Ambang; aturanRemedial:AturanRemedial; aktif:boolean;
}
export interface PenilaianBaca { id:string; nama:string; tanggal:string|null; maks:number; tryoutId:string|null; }
export interface KomponenBaca { id:string; nama:string; bobot:number; dihitung:boolean; penilaian:PenilaianBaca[]; }
export interface MapelBaca { id:string; nama:string; kkm:number; komponen:KomponenBaca[]; }
export interface SiswaBaca { id:string; nama:string; nis:string|null; nisn:string|null; muridId:string|null; muridNama:string|null; }
export interface Sel { penilaianId:string; siswaId:string; nilai:number|null; remedial:number|null; versi:number; }

const KOLOM_KELAS=`k.id,k.nama,k.tahun_ajaran AS "tahunAjaran",k.semester,k.tingkat,k.sekolah,k.wali_kelas AS "waliKelas",
  json_build_object('a',k.ambang_a,'b',k.ambang_b,'c',k.ambang_c) AS ambang,k.aturan_remedial AS "aturanRemedial",k.aktif`;
/** $1 = institution, $2 = the tutor's account, or NULL for the owner and admins. */
const BOLEH=`k.lembaga_id=$1 AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM kelas_nilai_tutor kt WHERE kt.lembaga_id=k.lembaga_id AND kt.kelas_id=k.id AND kt.pengguna_id=$2))`;
const akses=(ctx:Ctx)=>[ctx.lembagaId,ctx.peran==='tutor'?ctx.penggunaId:null];

/** The class, or 404 when it is another institution's or not this tutor's. */
export async function bacaKelas(ctx:Ctx,db:Queryable,id:string):Promise<KelasRow> {
  const r=await db.query<KelasRow>(`SELECT ${KOLOM_KELAS} FROM kelas_nilai k WHERE ${BOLEH} AND k.id=$3`,[...akses(ctx),id]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** Which class an object below it belongs to; objects taken off the class are gone (404). */
const INDUK={
  siswa:'SELECT kelas_id FROM siswa_nilai WHERE lembaga_id=$1 AND id=$2 AND keluar_pada IS NULL',
  mapel:'SELECT kelas_id FROM mapel_nilai WHERE lembaga_id=$1 AND id=$2 AND dihapus_pada IS NULL',
  komponen:`SELECT m.kelas_id FROM komponen_nilai c JOIN mapel_nilai m ON m.lembaga_id=c.lembaga_id AND m.id=c.mapel_id
    WHERE c.lembaga_id=$1 AND c.id=$2 AND c.dihapus_pada IS NULL AND m.dihapus_pada IS NULL`,
  penilaian:`SELECT m.kelas_id FROM penilaian p JOIN komponen_nilai c ON c.lembaga_id=p.lembaga_id AND c.id=p.komponen_id JOIN mapel_nilai m ON m.lembaga_id=c.lembaga_id AND m.id=c.mapel_id
    WHERE p.lembaga_id=$1 AND p.id=$2 AND p.dihapus_pada IS NULL AND c.dihapus_pada IS NULL AND m.dihapus_pada IS NULL`,
} as const;
export type JenisInduk=keyof typeof INDUK;

export async function kelasDari(ctx:Ctx,db:Queryable,jenis:JenisInduk,id:string):Promise<KelasRow> {
  const r=await db.query<{kelas_id:string}>(INDUK[jenis],[ctx.lembagaId,id]);
  if(!r.rows[0])throw notFound();
  return bacaKelas(ctx,db,r.rows[0].kelas_id);
}

interface OpsiKunci { arsipBoleh?:boolean; /** Not for tutors, also not in their own classes. */ struktur?:boolean; }
/** For a write: locks the class, then refuses when it is archived. */
export async function kunciKelas(ctx:Ctx,tx:Queryable,id:string,opsi:OpsiKunci={}):Promise<KelasRow> {
  await tx.query('SELECT 1 FROM kelas_nilai WHERE lembaga_id=$1 AND id=$2 FOR NO KEY UPDATE',[ctx.lembagaId,id]);
  const k=await bacaKelas(ctx,tx,id);
  if(opsi.struktur)wajibPengelola(ctx);
  if(!k.aktif&&!opsi.arsipBoleh)throw new AppError(409,'KELAS_DIARSIPKAN');
  return k;
}
/** Like kunciKelas, by something inside the class; read again after the lock, so it still exists. */
export async function kunciDari(ctx:Ctx,tx:Queryable,jenis:JenisInduk,id:string,opsi:OpsiKunci={}):Promise<KelasRow> {
  const k=await kunciKelas(ctx,tx,(await kelasDari(ctx,tx,jenis,id)).id,opsi);
  await kelasDari(ctx,tx,jenis,id);
  return k;
}

export async function bacaMapel(db:Queryable,lembagaId:string,kelasId:string,mapelId?:string):Promise<MapelBaca[]> {
  const m=(await db.query<Omit<MapelBaca,'komponen'>>(`SELECT id,nama,kkm::float8 AS kkm FROM mapel_nilai
    WHERE lembaga_id=$1 AND kelas_id=$2 AND dihapus_pada IS NULL AND ($3::uuid IS NULL OR id=$3) ORDER BY urutan,id`,[lembagaId,kelasId,mapelId??null])).rows;
  const c=(await db.query<Omit<KomponenBaca,'penilaian'>&{mapelId:string}>(`SELECT id,mapel_id AS "mapelId",nama,bobot::float8 AS bobot,dihitung FROM komponen_nilai
    WHERE lembaga_id=$1 AND mapel_id=ANY($2::uuid[]) AND dihapus_pada IS NULL ORDER BY urutan,id`,[lembagaId,m.map(x=>x.id)])).rows;
  const p=(await db.query<PenilaianBaca&{komponenId:string}>(`SELECT id,komponen_id AS "komponenId",nama,tanggal,maks::float8 AS maks,tryout_id AS "tryoutId" FROM penilaian
    WHERE lembaga_id=$1 AND komponen_id=ANY($2::uuid[]) AND dihapus_pada IS NULL ORDER BY urutan,id`,[lembagaId,c.map(x=>x.id)])).rows;
  return m.map(x=>({...x,komponen:c.filter(y=>y.mapelId===x.id).map(({mapelId:_,...y})=>({...y,
    penilaian:p.filter(q=>q.komponenId===y.id).map(({komponenId:_k,...q})=>q)}))}));
}

export async function bacaSiswa(db:Queryable,lembagaId:string,kelasId:string):Promise<SiswaBaca[]> {
  return (await db.query<SiswaBaca>(`SELECT s.id,s.nama,s.nis,s.nisn,s.murid_id AS "muridId",m.nama AS "muridNama"
    FROM siswa_nilai s LEFT JOIN murid m ON m.lembaga_id=s.lembaga_id AND m.id=s.murid_id
    WHERE s.lembaga_id=$1 AND s.kelas_id=$2 AND s.keluar_pada IS NULL ORDER BY s.urutan,s.id`,[lembagaId,kelasId])).rows;
}

/** Saved cells of the live assessments of these subjects, for students still on the roster. */
export async function bacaSel(db:Queryable,lembagaId:string,mapelIds:string[]):Promise<Sel[]> {
  return (await db.query<Sel>(`SELECT n.penilaian_id AS "penilaianId",n.siswa_id AS "siswaId",n.nilai::float8 AS nilai,n.remedial::float8 AS remedial,n.versi
    FROM nilai n JOIN penilaian p ON p.lembaga_id=n.lembaga_id AND p.id=n.penilaian_id AND p.dihapus_pada IS NULL
    JOIN komponen_nilai c ON c.lembaga_id=p.lembaga_id AND c.id=p.komponen_id AND c.dihapus_pada IS NULL
    JOIN siswa_nilai s ON s.lembaga_id=n.lembaga_id AND s.id=n.siswa_id AND s.keluar_pada IS NULL
    WHERE n.lembaga_id=$1 AND c.mapel_id=ANY($2::uuid[]) ORDER BY n.penilaian_id,n.siswa_id`,[lembagaId,mapelIds])).rows;
}

export const kunciSel=(penilaianId:string,siswaId:string)=>`${penilaianId}:${siswaId}`;
export const skemaHitung=(k:KelasRow,m:MapelBaca):SkemaHitung=>({kkm:m.kkm,ambang:k.ambang,aturanRemedial:k.aturanRemedial,komponen:m.komponen});

export async function daftarKelas(ctx:Ctx) {
  return (await ctx.db.query(`SELECT ${KOLOM_KELAS},
      (SELECT count(*)::int FROM siswa_nilai s WHERE s.lembaga_id=k.lembaga_id AND s.kelas_id=k.id AND s.keluar_pada IS NULL) AS "jumlahSiswa",
      (SELECT count(*)::int FROM mapel_nilai m WHERE m.lembaga_id=k.lembaga_id AND m.kelas_id=k.id AND m.dihapus_pada IS NULL) AS "jumlahMapel",
      (SELECT count(DISTINCT r.siswa_id)::int FROM rapor r JOIN siswa_nilai s ON s.lembaga_id=r.lembaga_id AND s.id=r.siswa_id WHERE r.lembaga_id=k.lembaga_id AND s.kelas_id=k.id AND s.keluar_pada IS NULL
        AND NOT EXISTS (SELECT 1 FROM rapor_ditarik d WHERE d.siswa_id=r.siswa_id AND d.sampai_revisi>=r.revisi)) AS "jumlahTerbit"
    FROM kelas_nilai k WHERE ${BOLEH} ORDER BY k.aktif DESC,k.tahun_ajaran DESC,k.semester DESC,k.nama,k.id`,akses(ctx))).rows;
}

export async function detailKelas(ctx:Ctx,id:string) {
  const k=await bacaKelas(ctx,ctx.db,id);
  const [siswa,mapel,tutor]=await Promise.all([bacaSiswa(ctx.db,ctx.lembagaId,id),bacaMapel(ctx.db,ctx.lembagaId,id),
    ctx.db.query<{id:string;nama:string}>(`SELECT p.id,p.nama FROM kelas_nilai_tutor t JOIN pengguna p ON p.id=t.pengguna_id WHERE t.lembaga_id=$1 AND t.kelas_id=$2 ORDER BY p.nama,p.id`,[ctx.lembagaId,id])]);
  return {...k,siswa,mapel,tutor:tutor.rows};
}

// ---------- Classes ----------
const catat=(tx:Queryable,ctx:Ctx,aksi:string,data:unknown)=>
  tx.query('INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,$3,$4)',[ctx.lembagaId,ctx.penggunaId,aksi,JSON.stringify(data)]);

export async function buatKelas(ctx:Ctx,input:z.infer<typeof kelasNilaiInput>,opsi:OpsiBatas={}) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const asal=input.salinDari?await bacaKelas(ctx,tx,input.salinDari):null;
    if(opsi.berbayar)await wajibMuatKelasNilai(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()});
    const pilih=(v:string|null|undefined,lama:string|null|undefined)=>v===undefined?lama??null:v;
    const id=(await tx.query<{id:string}>(`INSERT INTO kelas_nilai(lembaga_id,nama,tahun_ajaran,semester,tingkat,sekolah,wali_kelas,dibuat_oleh,dibuat_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,[ctx.lembagaId,input.nama,input.tahunAjaran,input.semester,
      pilih(input.tingkat,asal?.tingkat),pilih(input.sekolah,asal?.sekolah),pilih(input.waliKelas,asal?.waliKelas),ctx.penggunaId,ctx.now()])).rows[0]!.id;
    if(asal){
      await tx.query('UPDATE kelas_nilai SET ambang_a=$3,ambang_b=$4,ambang_c=$5,aturan_remedial=$6 WHERE lembaga_id=$1 AND id=$2',
        [ctx.lembagaId,id,asal.ambang.a,asal.ambang.b,asal.ambang.c,asal.aturanRemedial]);
      await tx.query(`INSERT INTO kelas_nilai_tutor(lembaga_id,kelas_id,pengguna_id) SELECT lembaga_id,$3,pengguna_id FROM kelas_nilai_tutor WHERE lembaga_id=$1 AND kelas_id=$2`,[ctx.lembagaId,asal.id,id]);
      await tx.query(`INSERT INTO siswa_nilai(lembaga_id,kelas_id,nama,nis,nisn,murid_id,urutan)
        SELECT lembaga_id,$3,nama,nis,nisn,murid_id,urutan FROM siswa_nilai WHERE lembaga_id=$1 AND kelas_id=$2 AND keluar_pada IS NULL`,[ctx.lembagaId,asal.id,id]);
      await sisipMapel(tx,ctx.lembagaId,id,0,(await bacaMapel(tx,ctx.lembagaId,asal.id)).map(m=>({nama:m.nama,kkm:m.kkm,skema:skemaDari(m)})));
    }
    await catat(tx,ctx,'nilai.kelas_dibuat',{kelasId:id,...input.salinDari?{salinDari:input.salinDari}:{}});
    return {id};
  });
}

export async function ubahKelas(ctx:Ctx,id:string,input:z.infer<typeof ubahKelasNilaiInput>,opsi:OpsiBatas={}) {
  // Reactivating locks the plan's cap before the class row, in the same order as creating.
  await bacaKelas(ctx,ctx.db,id);
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar&&input.aktif===true&&!(await bacaKelas(ctx,tx,id)).aktif)await wajibMuatKelasNilai(tx,{lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()});
    const k=await kunciKelas(ctx,tx,id,{arsipBoleh:true});
    if(!k.aktif&&input.aktif!==true)throw new AppError(409,'KELAS_DIARSIPKAN');
    const b={...k,...Object.fromEntries(Object.entries(input).filter(([,v])=>v!==undefined))} as KelasRow;
    await tx.query(`UPDATE kelas_nilai SET nama=$3,tahun_ajaran=$4,semester=$5,tingkat=$6,sekolah=$7,wali_kelas=$8,ambang_a=$9,ambang_b=$10,ambang_c=$11,aturan_remedial=$12,aktif=$13
      WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,id,b.nama,b.tahunAjaran,b.semester,b.tingkat,b.sekolah,b.waliKelas,b.ambang.a,b.ambang.b,b.ambang.c,b.aturanRemedial,b.aktif]);
    if(b.aktif!==k.aktif)await catat(tx,ctx,b.aktif?'nilai.kelas_diaktifkan':'nilai.kelas_diarsipkan',{kelasId:id});
    return {ok:true};
  });
}

/** Only a class without grades or reports can be deleted; any other is archived. */
export async function hapusKelas(ctx:Ctx,id:string) {
  await bacaKelas(ctx,ctx.db,id);
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,id,{arsipBoleh:true});
    const ada=await tx.query(`SELECT 1 FROM siswa_nilai s WHERE s.lembaga_id=$1 AND s.kelas_id=$2
      AND (EXISTS (SELECT 1 FROM riwayat_nilai r WHERE r.siswa_id=s.id) OR EXISTS (SELECT 1 FROM rapor r WHERE r.siswa_id=s.id)) LIMIT 1`,[ctx.lembagaId,id]);
    if(ada.rowCount)throw new AppError(409,'KELAS_ADA_NILAI');
    await tx.query('DELETE FROM kelas_nilai WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
    await catat(tx,ctx,'nilai.kelas_dihapus',{kelasId:id});
    return {ok:true};
  });
}

export async function aturTutor(ctx:Ctx,id:string,input:z.infer<typeof tutorKelasInput>) {
  await bacaKelas(ctx,ctx.db,id);
  wajibPengelola(ctx);
  const ids=[...new Set(input.tutorIds)];
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,id);
    const n=await tx.query('SELECT 1 FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=ANY($2::uuid[]) AND aktif',[ctx.lembagaId,ids]);
    if(n.rowCount!==ids.length)throw notFound();
    await tx.query('DELETE FROM kelas_nilai_tutor WHERE lembaga_id=$1 AND kelas_id=$2',[ctx.lembagaId,id]);
    await tx.query('INSERT INTO kelas_nilai_tutor(lembaga_id,kelas_id,pengguna_id) SELECT $1,$2,unnest($3::uuid[])',[ctx.lembagaId,id,ids]);
    await catat(tx,ctx,'nilai.tutor_diatur',{kelasId:id,tutorIds:ids});
    return {ok:true};
  });
}

// ---------- Roster ----------
async function wajibMurid(tx:Queryable,lembagaId:string,kelasId:string,muridIds:string[],kecuali:string|null=null) {
  if(!muridIds.length)return;
  if(new Set(muridIds).size!==muridIds.length)throw new AppError(409,'MURID_SUDAH_DI_KELAS');
  const ada=await tx.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[lembagaId,muridIds]);
  if(ada.rowCount!==muridIds.length)throw notFound();
  const dipakai=await tx.query('SELECT 1 FROM siswa_nilai WHERE lembaga_id=$1 AND kelas_id=$2 AND murid_id=ANY($3::uuid[]) AND keluar_pada IS NULL AND ($4::uuid IS NULL OR id<>$4) LIMIT 1',
    [lembagaId,kelasId,muridIds,kecuali]);
  if(dipakai.rowCount)throw new AppError(409,'MURID_SUDAH_DI_KELAS');
}

export async function tambahSiswa(ctx:Ctx,kelasId:string,input:z.infer<typeof siswaInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,kelasId,{struktur:true});
    const muridIds=input.siswa.flatMap(s=>s.muridId??[]);
    await wajibMurid(tx,ctx.lembagaId,kelasId,muridIds);
    const n=(await tx.query<{n:number;maks:number}>('SELECT count(*) FILTER (WHERE keluar_pada IS NULL)::int AS n,COALESCE(max(urutan),-1)::int AS maks FROM siswa_nilai WHERE lembaga_id=$1 AND kelas_id=$2',[ctx.lembagaId,kelasId])).rows[0]!;
    if(n.n+input.siswa.length>MAKS_SISWA)throw new AppError(409,'SISWA_TERLALU_BANYAK',{maks:MAKS_SISWA});
    await tx.query(`INSERT INTO siswa_nilai(lembaga_id,kelas_id,nama,nis,nisn,murid_id,urutan)
      SELECT $1,$2,x.nama,x.nis,x.nisn,x.murid_id,$3+x.ke FROM unnest($4::text[],$5::text[],$6::text[],$7::uuid[]) WITH ORDINALITY AS x(nama,nis,nisn,murid_id,ke)`,
      [ctx.lembagaId,kelasId,n.maks,input.siswa.map(s=>s.nama),input.siswa.map(s=>s.nis??null),input.siswa.map(s=>s.nisn??null),input.siswa.map(s=>s.muridId??null)]);
    return {ditambah:input.siswa.length};
  });
}

export async function ubahSiswa(ctx:Ctx,id:string,input:z.infer<typeof ubahSiswaInput>) {
  return withTransaction(ctx.db,async tx=>{
    const k=await kunciDari(ctx,tx,'siswa',id,{struktur:true});
    if(input.muridId)await wajibMurid(tx,ctx.lembagaId,k.id,[input.muridId],id);
    await tx.query(`UPDATE siswa_nilai SET nama=COALESCE($3,nama),nis=CASE WHEN $4 THEN $5 ELSE nis END,nisn=CASE WHEN $6 THEN $7 ELSE nisn END,
      murid_id=CASE WHEN $8 THEN $9::uuid ELSE murid_id END WHERE lembaga_id=$1 AND id=$2`,
      [ctx.lembagaId,id,input.nama??null,input.nis!==undefined,input.nis??null,input.nisn!==undefined,input.nisn??null,input.muridId!==undefined,input.muridId??null]);
    return {ok:true};
  });
}

/** Takes what is published of a student off the parent page. False when nothing is visible there. The caller holds the class lock. */
export async function catatDitarik(ctx:Ctx,tx:Queryable,siswaId:string,sebab:'tarik'|'keluar'):Promise<boolean> {
  const r=(await tx.query<{report_card_id:string;class_id:string;roster_id:string;student_id:string|null}>(`WITH t AS (SELECT * FROM rapor WHERE lembaga_id=$1 AND siswa_id=$2 ORDER BY revisi DESC LIMIT 1),
      d AS (INSERT INTO rapor_ditarik(lembaga_id,siswa_id,sampai_revisi,sebab,pengguna_id,pengguna_nama,pada)
        SELECT lembaga_id,siswa_id,revisi,$3,$4::uuid,(SELECT nama FROM pengguna WHERE id=$4),$5::timestamptz FROM t ON CONFLICT (siswa_id,sampai_revisi) DO NOTHING RETURNING siswa_id)
    SELECT t.id AS report_card_id,s.kelas_id AS class_id,s.id AS roster_id,t.murid_id AS student_id FROM d JOIN t ON t.siswa_id=d.siswa_id JOIN siswa_nilai s ON s.lembaga_id=t.lembaga_id AND s.id=t.siswa_id`,
    [ctx.lembagaId,siswaId,sebab,ctx.penggunaId,ctx.now()])).rows[0];
  if(!r)return false;
  // Whoever copied the card through the API can remove it.
  await catatPeristiwa(tx,ctx.lembagaId,'report_card.withdrawn',{...r},ctx.now());
  await catat(tx,ctx,'nilai.rapor_ditarik',{siswaId,sebab});
  return true;
}

/**
 * A student without any grade or report is removed; one with them leaves the roster and the facts
 * stay. Their report card comes off the parent page: someone removed by mistake or linked to the
 * wrong child must not stay visible in a place the class page no longer reaches.
 */
export async function hapusSiswa(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'siswa',id,{struktur:true});
    const ada=await tx.query('SELECT 1 FROM riwayat_nilai WHERE lembaga_id=$1 AND siswa_id=$2 UNION ALL SELECT 1 FROM rapor WHERE lembaga_id=$1 AND siswa_id=$2 LIMIT 1',[ctx.lembagaId,id]);
    if(ada.rowCount)await tx.query('UPDATE siswa_nilai SET keluar_pada=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,ctx.now()]);
    else await tx.query('DELETE FROM siswa_nilai WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id]);
    await catatDitarik(ctx,tx,id,'keluar');
    await catat(tx,ctx,'nilai.siswa_dikeluarkan',{siswaId:id});
    return {ok:true};
  });
}

/** The new order, as the full list of the roster's ids. */
export async function urutkanSiswa(ctx:Ctx,kelasId:string,input:z.infer<typeof urutanSiswaInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,kelasId,{struktur:true});
    const kini=new Set((await bacaSiswa(tx,ctx.lembagaId,kelasId)).map(s=>s.id));
    if(input.siswaIds.some(s=>!kini.has(s)))throw notFound();
    if(new Set(input.siswaIds).size!==kini.size||input.siswaIds.length!==kini.size)throw new AppError(409,'DAFTAR_BERUBAH');
    await tx.query(`UPDATE siswa_nilai s SET urutan=x.ke-1 FROM unnest($3::uuid[]) WITH ORDINALITY AS x(id,ke) WHERE s.lembaga_id=$1 AND s.kelas_id=$2 AND s.id=x.id`,[ctx.lembagaId,kelasId,input.siswaIds]);
    return {ok:true};
  });
}

// ---------- Subjects, components, assessments ----------
const skemaDari=(m:MapelBaca):BarisSkema[]=>m.komponen.map(k=>[k.nama,k.bobot,k.dihitung,k.penilaian[0]?.nama??k.nama]);
/** New subjects with their components and one assessment each, in three statements however many there are. */
async function sisipMapel(tx:Queryable,lembagaId:string,kelasId:string,mulai:number,mapel:Array<{nama:string;kkm:number;skema:BarisSkema[]}>):Promise<string[]> {
  const m=mapel.map(x=>({...x,id:randomUUID()}));
  const k=m.flatMap(x=>x.skema.map(([nama,bobot,dihitung,penilaian],i)=>({id:randomUUID(),mapelId:x.id,nama,bobot,dihitung,penilaian,i})));
  await tx.query('INSERT INTO mapel_nilai(lembaga_id,kelas_id,id,nama,kkm,urutan) SELECT $1,$2,* FROM unnest($3::uuid[],$4::text[],$5::numeric[],$6::int[])',
    [lembagaId,kelasId,m.map(x=>x.id),m.map(x=>x.nama),m.map(x=>x.kkm),m.map((_,i)=>mulai+i)]);
  await tx.query('INSERT INTO komponen_nilai(lembaga_id,id,mapel_id,nama,bobot,dihitung,urutan) SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::text[],$5::numeric[],$6::boolean[],$7::int[])',
    [lembagaId,k.map(x=>x.id),k.map(x=>x.mapelId),k.map(x=>x.nama),k.map(x=>x.bobot),k.map(x=>x.dihitung),k.map(x=>x.i)]);
  await tx.query('INSERT INTO penilaian(lembaga_id,komponen_id,nama,urutan) SELECT $1,x.*,0 FROM unnest($2::uuid[],$3::text[]) x',[lembagaId,k.map(x=>x.id),k.map(x=>x.penilaian)]);
  return m.map(x=>x.id);
}

export async function tambahMapel(ctx:Ctx,kelasId:string,input:z.infer<typeof mapelInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,kelasId,{struktur:true});
    const bahasa=(await tx.query<{b:Bahasa}>('SELECT bahasa AS b FROM pengguna WHERE id=$1',[ctx.penggunaId])).rows[0]?.b??'en';
    let skema=SKEMA[bahasa][input.skema];
    if(input.salinMapelId){
      const asal=await kelasDari(ctx,tx,'mapel',input.salinMapelId);
      skema=skemaDari((await bacaMapel(tx,ctx.lembagaId,asal.id,input.salinMapelId))[0]!);
    }
    const n=(await tx.query<{n:number;maks:number}>('SELECT count(*) FILTER (WHERE dihapus_pada IS NULL)::int AS n,COALESCE(max(urutan),-1)::int AS maks FROM mapel_nilai WHERE lembaga_id=$1 AND kelas_id=$2',[ctx.lembagaId,kelasId])).rows[0]!;
    if(n.n+input.nama.length>MAKS_MAPEL)throw new AppError(409,'MAPEL_TERLALU_BANYAK',{maks:MAKS_MAPEL});
    return {ids:await sisipMapel(tx,ctx.lembagaId,kelasId,n.maks+1,input.nama.map(nama=>({nama,kkm:input.kkm,skema})))};
  });
}

export async function ubahMapel(ctx:Ctx,id:string,input:z.infer<typeof ubahMapelInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'mapel',id,{struktur:true});
    await tx.query('UPDATE mapel_nilai SET nama=COALESCE($3,nama),kkm=COALESCE($4::numeric,kkm) WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,input.nama??null,input.kkm??null]);
    return {ok:true};
  });
}

/** Grades, their history and published reports stay in the database; the subject leaves the class. */
export async function hapusMapel(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'mapel',id,{struktur:true});
    await tx.query('UPDATE mapel_nilai SET dihapus_pada=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,ctx.now()]);
    await catat(tx,ctx,'nilai.mapel_dihapus',{mapelId:id});
    return {ok:true};
  });
}

/** Replaces a subject's component list: known ids are changed, new rows added, missing ones removed. */
export async function aturKomponen(ctx:Ctx,mapelId:string,input:z.infer<typeof komponenInput>) {
  return withTransaction(ctx.db,async tx=>{
    const kelas=await kunciDari(ctx,tx,'mapel',mapelId,{struktur:true});
    const lama=(await bacaMapel(tx,ctx.lembagaId,kelas.id,mapelId))[0]!.komponen;
    const dikirim=input.komponen.flatMap(k=>k.id??[]);
    if(dikirim.some(id=>!lama.some(k=>k.id===id)))throw notFound();
    if(new Set(dikirim).size!==dikirim.length)throw new AppError(400,'INPUT_TIDAK_VALID',{komponen:'ganda'});
    const buang=lama.filter(k=>!dikirim.includes(k.id));
    if(buang.length){
      const isi=await tx.query<{nama:string}>(`SELECT DISTINCT c.nama FROM komponen_nilai c JOIN penilaian p ON p.lembaga_id=c.lembaga_id AND p.komponen_id=c.id AND p.dihapus_pada IS NULL
        JOIN nilai n ON n.lembaga_id=p.lembaga_id AND n.penilaian_id=p.id AND n.nilai IS NOT NULL WHERE c.lembaga_id=$1 AND c.id=ANY($2::uuid[])`,[ctx.lembagaId,buang.map(k=>k.id)]);
      if(isi.rowCount&&!input.hapusBerisi)throw new AppError(409,'KOMPONEN_ADA_NILAI',{komponen:isi.rows.map(r=>r.nama)});
      await tx.query('UPDATE komponen_nilai SET dihapus_pada=$3 WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[ctx.lembagaId,buang.map(k=>k.id),ctx.now()]);
    }
    for(const [i,k] of input.komponen.entries()){
      if(k.id)await tx.query('UPDATE komponen_nilai SET nama=$3,bobot=$4,dihitung=$5,urutan=$6 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,k.id,k.nama,k.bobot,k.dihitung,i]);
      else{
        const id=(await tx.query<{id:string}>('INSERT INTO komponen_nilai(lembaga_id,mapel_id,nama,bobot,dihitung,urutan) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',[ctx.lembagaId,mapelId,k.nama,k.bobot,k.dihitung,i])).rows[0]!.id;
        await tx.query('INSERT INTO penilaian(lembaga_id,komponen_id,nama,urutan) VALUES ($1,$2,$3,0)',[ctx.lembagaId,id,k.nama]);
      }
    }
    await catat(tx,ctx,'nilai.komponen_diatur',{mapelId,komponen:input.komponen});
    return {totalBobot:totalBobot(input.komponen)};
  });
}

async function sisipPenilaian(tx:Queryable,lembagaId:string,komponenId:string,p:{nama:string;tanggal?:string|null;maks:number;tryoutId?:string}):Promise<string> {
  const n=(await tx.query<{n:number;maks:number}>('SELECT count(*) FILTER (WHERE dihapus_pada IS NULL)::int AS n,COALESCE(max(urutan),-1)::int AS maks FROM penilaian WHERE lembaga_id=$1 AND komponen_id=$2',[lembagaId,komponenId])).rows[0]!;
  if(n.n>=MAKS_PENILAIAN)throw new AppError(409,'PENILAIAN_TERLALU_BANYAK',{maks:MAKS_PENILAIAN});
  return (await tx.query<{id:string}>('INSERT INTO penilaian(lembaga_id,komponen_id,nama,tanggal,maks,tryout_id,urutan) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [lembagaId,komponenId,p.nama,p.tanggal??null,p.maks,p.tryoutId??null,n.maks+1])).rows[0]!.id;
}

export async function tambahPenilaian(ctx:Ctx,komponenId:string,input:z.infer<typeof penilaianInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'komponen',komponenId,{struktur:true});
    return {id:await sisipPenilaian(tx,ctx.lembagaId,komponenId,input)};
  });
}

export async function ubahPenilaian(ctx:Ctx,id:string,input:z.infer<typeof ubahPenilaianInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'penilaian',id,{struktur:true});
    if(input.maks!==undefined){
      const t=(await tx.query<{t:number|null}>('SELECT max(greatest(nilai,remedial))::float8 AS t FROM nilai WHERE lembaga_id=$1 AND penilaian_id=$2',[ctx.lembagaId,id])).rows[0]!.t;
      if(t!==null&&t>input.maks)throw new AppError(409,'MAKS_DI_BAWAH_NILAI',{tertinggi:t});
    }
    await tx.query('UPDATE penilaian SET nama=COALESCE($3,nama),tanggal=CASE WHEN $4 THEN $5::date ELSE tanggal END,maks=COALESCE($6::numeric,maks) WHERE lembaga_id=$1 AND id=$2',
      [ctx.lembagaId,id,input.nama??null,input.tanggal!==undefined,input.tanggal??null,input.maks??null]);
    return {ok:true};
  });
}

export async function hapusPenilaian(ctx:Ctx,id:string) {
  return withTransaction(ctx.db,async tx=>{
    await kunciDari(ctx,tx,'penilaian',id,{struktur:true});
    await tx.query('UPDATE penilaian SET dihapus_pada=$3 WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,id,ctx.now()]);
    await catat(tx,ctx,'nilai.penilaian_dihapus',{penilaianId:id});
    return {ok:true};
  });
}

// ---------- Grades ----------
/** One subject's grid: its scheme and the saved cells. Results are computed by the caller. */
export async function lembarMapel(ctx:Ctx,mapelId:string) {
  const k=await kelasDari(ctx,ctx.db,'mapel',mapelId);
  const [mapel,siswa,sel]=await Promise.all([bacaMapel(ctx.db,ctx.lembagaId,k.id,mapelId),bacaSiswa(ctx.db,ctx.lembagaId,k.id),bacaSel(ctx.db,ctx.lembagaId,[mapelId])]);
  return {kelas:k,mapel:mapel[0]!,siswa,sel};
}

type SelBaru=Omit<Sel,'versi'>;
/** Writes cells and their history. The caller holds the class lock and has compared versions with `lama`. */
async function tulisSel(ctx:Ctx,tx:Queryable,sel:SelBaru[],lama:Map<string,Sel>,sumber:'ketik'|'impor'|'tryout'):Promise<Array<{penilaianId:string;siswaId:string;versi:number}>> {
  if(!sel.length)return [];
  const kolom=[sel.map(s=>s.penilaianId),sel.map(s=>s.siswaId),sel.map(s=>s.nilai),sel.map(s=>s.remedial)];
  const r=await tx.query<{penilaianId:string;siswaId:string;versi:number}>(`INSERT INTO nilai(lembaga_id,penilaian_id,siswa_id,nilai,remedial)
    SELECT $1,* FROM unnest($2::uuid[],$3::uuid[],$4::numeric[],$5::numeric[])
    ON CONFLICT (penilaian_id,siswa_id) DO UPDATE SET nilai=EXCLUDED.nilai,remedial=EXCLUDED.remedial,versi=nilai.versi+1
    RETURNING penilaian_id AS "penilaianId",siswa_id AS "siswaId",versi`,[ctx.lembagaId,...kolom]);
  const l=sel.map(s=>lama.get(kunciSel(s.penilaianId,s.siswaId)));
  await tx.query(`INSERT INTO riwayat_nilai(lembaga_id,penilaian_id,siswa_id,nilai_baru,remedial_baru,nilai_lama,remedial_lama,sumber,pengguna_id,pengguna_nama,pada)
    SELECT $1,x.*,$8,$9,(SELECT nama FROM pengguna WHERE id=$9),$10 FROM unnest($2::uuid[],$3::uuid[],$4::numeric[],$5::numeric[],$6::numeric[],$7::numeric[]) x`,
    [ctx.lembagaId,...kolom,l.map(x=>x?.nilai??null),l.map(x=>x?.remedial??null),sumber,ctx.penggunaId,ctx.now()]);
  return r.rows;
}

/** Which of these were ever on this class's roster. A student without grades is deleted, so the audit log is asked too. */
export async function pernahSiswa(tx:Queryable,lembagaId:string,kelasId:string,ids:string[]):Promise<Set<string>> {
  const r=await tx.query<{id:string}>(`SELECT id::text FROM siswa_nilai WHERE lembaga_id=$1 AND kelas_id=$2 AND id=ANY($3::uuid[])
    UNION SELECT data->>'siswaId' FROM audit_log WHERE lembaga_id=$1 AND aksi='nilai.siswa_dikeluarkan' AND data->>'siswaId'=ANY($3::text[])`,[lembagaId,kelasId,ids]);
  return new Set(r.rows.map(x=>x.id));
}

/**
 * Saves many cells at once. A cell whose assessment or student was removed meanwhile, or whose
 * maximum was lowered below the grade, comes back in `ditolak` and does not hold up the others; an
 * id that never belonged here is still a 404. A cell that changed since the caller loaded it is left alone and
 * returned in `bentrok` with its current value; the others are saved. Sending a value that is
 * already there counts as saved, so a retry after a lost answer is not a conflict.
 */
export async function simpanNilai(ctx:Ctx,mapelId:string,input:z.infer<typeof simpanNilaiInput>) {
  return withTransaction(ctx.db,async tx=>{
    const k=await kunciDari(ctx,tx,'mapel',mapelId);
    const m=(await bacaMapel(tx,ctx.lembagaId,k.id,mapelId))[0]!;
    const maks=new Map(m.komponen.flatMap(c=>c.penilaian.map(p=>[p.id,p.maks] as const)));
    const siswa=new Set((await bacaSiswa(tx,ctx.lembagaId,k.id)).map(s=>s.id));
    const lenyap={p:input.sel.flatMap(s=>maks.has(s.penilaianId)?[]:s.penilaianId),s:input.sel.flatMap(s=>siswa.has(s.siswaId)?[]:s.siswaId)};
    if(lenyap.p.length){
      const dulu=await tx.query('SELECT 1 FROM penilaian p JOIN komponen_nilai c ON c.lembaga_id=p.lembaga_id AND c.id=p.komponen_id WHERE p.lembaga_id=$1 AND c.mapel_id=$2 AND p.id=ANY($3::uuid[])',[ctx.lembagaId,mapelId,lenyap.p]);
      if(dulu.rowCount!==new Set(lenyap.p).size)throw notFound();
    }
    if(lenyap.s.length&&(await pernahSiswa(tx,ctx.lembagaId,k.id,lenyap.s)).size!==new Set(lenyap.s).size)throw notFound();
    const terlihat=new Set<string>(),ditolak:Array<{penilaianId:string;siswaId:string;alasan:'hilang'|'maks'}>=[];
    const boleh:typeof input.sel=[];
    for(const s of input.sel){
      const batas=maks.get(s.penilaianId),kunci=kunciSel(s.penilaianId,s.siswaId);
      if(terlihat.has(kunci))throw new AppError(400,'INPUT_TIDAK_VALID',{sel:'ganda'});
      terlihat.add(kunci);
      const alasan=batas===undefined||!siswa.has(s.siswaId)?'hilang':(s.nilai??0)>batas||(s.remedial??0)>batas?'maks':null;
      if(alasan)ditolak.push({penilaianId:s.penilaianId,siswaId:s.siswaId,alasan});else boleh.push(s);
    }
    const lama=new Map((await bacaSel(tx,ctx.lembagaId,[mapelId])).map(s=>[kunciSel(s.penilaianId,s.siswaId),s]));
    const tulis:SelBaru[]=[],bentrok:Sel[]=[],tersimpan:Array<{penilaianId:string;siswaId:string;versi:number}>=[];
    for(const {versi,...s} of boleh){
      const ada=lama.get(kunciSel(s.penilaianId,s.siswaId));
      if((ada?.nilai??null)===s.nilai&&(ada?.remedial??null)===s.remedial)tersimpan.push({penilaianId:s.penilaianId,siswaId:s.siswaId,versi:ada?.versi??0});
      else if((ada?.versi??0)!==versi)bentrok.push(ada??{penilaianId:s.penilaianId,siswaId:s.siswaId,nilai:null,remedial:null,versi:0});
      else tulis.push(s);
    }
    tersimpan.push(...await tulisSel(ctx,tx,tulis,lama,input.sumber));
    return {tersimpan,bentrok,ditolak};
  });
}

export async function riwayatMapel(ctx:Ctx,mapelId:string) {
  await kelasDari(ctx,ctx.db,'mapel',mapelId);
  return (await ctx.db.query(`SELECT r.id,s.nama AS siswa,c.nama AS komponen,p.nama AS penilaian,r.nilai_lama::float8 AS "nilaiLama",r.nilai_baru::float8 AS "nilaiBaru",
      r.remedial_lama::float8 AS "remedialLama",r.remedial_baru::float8 AS "remedialBaru",r.sumber,r.pengguna_nama AS oleh,r.pada
    FROM riwayat_nilai r JOIN penilaian p ON p.lembaga_id=r.lembaga_id AND p.id=r.penilaian_id JOIN komponen_nilai c ON c.lembaga_id=p.lembaga_id AND c.id=p.komponen_id
    JOIN siswa_nilai s ON s.lembaga_id=r.lembaga_id AND s.id=r.siswa_id WHERE r.lembaga_id=$1 AND c.mapel_id=$2 ORDER BY r.id DESC LIMIT 200`,[ctx.lembagaId,mapelId])).rows;
}

// ---------- Taking in tryout results ----------
/** Fills the empty cells of an assessment from a tryout's finished attempts (0 to 100), matched by the murid link. */
async function isiDariTryout(ctx:Ctx,tx:Queryable,kelasId:string,mapelId:string,penilaianId:string,hasil:Awaited<ReturnType<typeof hasilTryout>>) {
  const siswa=await bacaSiswa(tx,ctx.lembagaId,kelasId);
  const lama=new Map((await bacaSel(tx,ctx.lembagaId,[mapelId])).filter(s=>s.penilaianId===penilaianId).map(s=>[kunciSel(s.penilaianId,s.siswaId),s]));
  const nilai=new Map(hasil.peringkat.flatMap(p=>p.muridId?[[p.muridId,p.nilai] as const]:[]));
  const sel:SelBaru[]=[],tanpaHasil:string[]=[];
  for(const s of siswa){
    const n=s.muridId?nilai.get(s.muridId):undefined;
    if(n===undefined)tanpaHasil.push(s.nama);
    else if((lama.get(kunciSel(penilaianId,s.id))?.nilai??null)===null)sel.push({penilaianId,siswaId:s.id,nilai:n,remedial:null});
  }
  await tulisSel(ctx,tx,sel,lama,'tryout');
  return {penilaianId,terisi:sel.length,tanpaHasil};
}

/** A tryout becomes a new assessment (maximum 100) in this component. */
export async function ambilTryout(ctx:Ctx,komponenId:string,input:z.infer<typeof tryoutNilaiInput>) {
  await kelasDari(ctx,ctx.db,'komponen',komponenId);
  const hasil=await hasilTryout(ctx,input.tryoutId);
  if(!hasil.peringkat.length)throw new AppError(409,'TRYOUT_BELUM_ADA_HASIL');
  return withTransaction(ctx.db,async tx=>{
    const k=await kunciDari(ctx,tx,'komponen',komponenId,{struktur:true});
    const mapelId=(await tx.query<{id:string}>('SELECT mapel_id AS id FROM komponen_nilai WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,komponenId])).rows[0]!.id;
    const ada=(await bacaMapel(tx,ctx.lembagaId,k.id,mapelId))[0]!.komponen.some(c=>c.penilaian.some(p=>p.tryoutId===input.tryoutId));
    if(ada)throw new AppError(409,'TRYOUT_SUDAH_DIAMBIL');
    const judul=(await tx.query<{judul:string}>('SELECT judul FROM tryout WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,input.tryoutId])).rows[0];
    if(!judul)throw notFound();
    const id=await sisipPenilaian(tx,ctx.lembagaId,komponenId,{nama:judul.judul.slice(0,60).trim(),maks:100,tryoutId:input.tryoutId});
    return isiDariTryout(ctx,tx,k.id,mapelId,id,hasil);
  });
}

/** Takes in results that came later. Grades that are already there are not touched. */
export async function perbaruiTryout(ctx:Ctx,penilaianId:string) {
  await kelasDari(ctx,ctx.db,'penilaian',penilaianId);
  const p=(await ctx.db.query<{tryout_id:string|null;mapel_id:string;maks:number}>(`SELECT p.tryout_id,c.mapel_id,p.maks::float8 AS maks FROM penilaian p JOIN komponen_nilai c ON c.lembaga_id=p.lembaga_id AND c.id=p.komponen_id
    WHERE p.lembaga_id=$1 AND p.id=$2`,[ctx.lembagaId,penilaianId])).rows[0]!;
  // With another maximum the 0 to 100 score would mean something else.
  if(!p.tryout_id||p.maks!==100)throw new AppError(409,'BUKAN_DARI_TRYOUT');
  const hasil=await hasilTryout(ctx,p.tryout_id);
  return withTransaction(ctx.db,async tx=>{
    const k=await kunciDari(ctx,tx,'penilaian',penilaianId,{struktur:true});
    return isiDariTryout(ctx,tx,k.id,p.mapel_id,penilaianId,hasil);
  });
}

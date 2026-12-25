import { z } from 'zod';
import { tanggalZ } from './validasi.js';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { hariIso,instanLokal,jamPattern,selisihHari,tanggalPattern,tambahHari } from '../../shared/src/time.js';
import { AppError,forbidden,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { hariIniLembaga,pilihPaketUntukSesi,bacaPaket } from './paket.js';
import { izinPerSesi } from './izin-wali.js';
import { aturanLibur,liburAntara,liburPada } from './libur.js';
import { catatPeristiwa } from './webhook.js';
import { statusHadir } from './kosakata-api.js';

const jadwalDasar=z.object({
  judul:z.string().trim().min(1).max(120),
  tutorId:z.uuid().optional(),
  hari:z.number().int().min(1).max(7),
  jamMulai:z.string().regex(jamPattern),
  durasiMenit:z.number().int().min(15).max(480),
  berlakuMulai:tanggalZ.optional(),
  berlakuSampai:tanggalZ.nullable().optional(),
  muridIds:z.array(z.uuid()).min(1).max(40),
  /** Seats in the class; null = no limit beyond the usual 40. */
  kapasitas:z.number().int().min(1).max(40).nullable().optional(),
}).strict();
const rentangSah=(v:{berlakuMulai?:string;berlakuSampai?:string|null})=>!v.berlakuMulai||!v.berlakuSampai||v.berlakuSampai>=v.berlakuMulai;
export const jadwalInput=jadwalDasar.extend({durasiMenit:z.number().int().min(15).max(480).default(90)})
  .refine(rentangSah,{message:'RENTANG_TANGGAL_TERBALIK',path:['berlakuSampai']});

async function pastikanTutor(ctx:Ctx,db:Queryable,tutorId:string) {
  const r=await db.query('SELECT 1 FROM keanggotaan WHERE lembaga_id=$1 AND pengguna_id=$2 AND aktif',[ctx.lembagaId,tutorId]);
  if(!r.rowCount)throw notFound();
}
async function pastikanMurid(ctx:Ctx,db:Queryable,ids:string[]) {
  const r=await db.query('SELECT count(*)::int AS n FROM murid WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[ctx.lembagaId,ids]);
  if(r.rows[0].n!==new Set(ids).size)throw notFound();
}

export async function buatJadwal(ctx:Ctx,input:z.infer<typeof jadwalInput>) {
  wajibPengelola(ctx);
  const tutorId=input.tutorId??ctx.penggunaId;
  return withTransaction(ctx.db,async tx=>{
    await pastikanTutor(ctx,tx,tutorId);
    await pastikanMurid(ctx,tx,input.muridIds);
    if(input.kapasitas&&new Set(input.muridIds).size>input.kapasitas)throw new AppError(409,'KELAS_PENUH',{kapasitas:input.kapasitas});
    const r=await tx.query<{id:string}>(`INSERT INTO jadwal(lembaga_id,tutor_id,judul,hari,jam_mulai,durasi_menit,berlaku_mulai,berlaku_sampai,kapasitas)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [ctx.lembagaId,tutorId,input.judul,input.hari,input.jamMulai,input.durasiMenit,input.berlakuMulai??hariIniLembaga(ctx),input.berlakuSampai??null,input.kapasitas??null]);
    const id=r.rows[0]!.id;
    for(const m of new Set(input.muridIds))await tx.query('INSERT INTO jadwal_murid(lembaga_id,jadwal_id,murid_id) VALUES ($1,$2,$3)',[ctx.lembagaId,id,m]);
    return {id};
  });
}

const SELECT_JADWAL=`SELECT j.id,j.judul,j.hari,to_char(j.jam_mulai,'HH24:MI') AS "jamMulai",j.durasi_menit AS "durasiMenit",
    j.berlaku_mulai AS "berlakuMulai",j.berlaku_sampai AS "berlakuSampai",j.aktif,j.tutor_id AS "tutorId",p.nama AS "tutorNama",j.kapasitas,
    (SELECT count(*)::int FROM daftar_tunggu dt JOIN murid mt ON mt.lembaga_id=dt.lembaga_id AND mt.id=dt.murid_id AND mt.aktif
      WHERE dt.lembaga_id=j.lembaga_id AND dt.jadwal_id=j.id AND dt.selesai_pada IS NULL) AS "jumlahTunggu",
    COALESCE(json_agg(json_build_object('id',m.id,'nama',m.nama) ORDER BY m.nama) FILTER (WHERE m.id IS NOT NULL),'[]') AS murid
  FROM jadwal j JOIN pengguna p ON p.id=j.tutor_id
  LEFT JOIN jadwal_murid jm ON jm.jadwal_id=j.id LEFT JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id`;

export async function daftarJadwal(ctx:Ctx) {
  const r=await ctx.db.query(`${SELECT_JADWAL} WHERE j.lembaga_id=$1 AND ($2::uuid IS NULL OR j.tutor_id=$2)
    GROUP BY j.id,p.nama ORDER BY j.aktif DESC,j.hari,j.jam_mulai,j.id`,[ctx.lembagaId,ctx.peran==='tutor'?ctx.penggunaId:null]);
  return r.rows;
}

export async function detailJadwal(ctx:Ctx,id:string) {
  const r=await ctx.db.query(`${SELECT_JADWAL} WHERE j.lembaga_id=$1 AND j.id=$2 AND ($3::uuid IS NULL OR j.tutor_id=$3) GROUP BY j.id,p.nama`,
    [ctx.lembagaId,id,ctx.peran==='tutor'?ctx.penggunaId:null]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

// No default: a PATCH that doesn't mention the duration must not change it.
export const ubahJadwalInput=jadwalDasar.partial().extend({aktif:z.boolean().optional()}).strict().refine(rentangSah,{message:'RENTANG_TANGGAL_TERBALIK',path:['berlakuSampai']});

/**
 * Changing a schedule deletes upcoming sessions that haven't been touched (no
 * attendance/notes, no absence request from a guardian) so they are recreated with the new rule. Sessions that already
 * contain attendance are never changed by the schedule.
 */
export async function ubahJadwal(ctx:Ctx,id:string,input:z.infer<typeof ubahJadwalInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const ada=await tx.query<{kapasitas:number|null}>('SELECT kapasitas FROM jadwal WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',[ctx.lembagaId,id]);
    if(!ada.rows[0])throw notFound();
    // Lowering the seats below the students already in removes nobody; it only stops new additions.
    const kapasitas=input.kapasitas!==undefined?input.kapasitas:ada.rows[0].kapasitas;
    // Only active students take a seat (the same rule as masukkanKeJadwal).
    if(input.muridIds&&kapasitas){
      const aktif=Number((await tx.query<{n:number}>('SELECT count(*)::int AS n FROM murid WHERE lembaga_id=$1 AND id=ANY($2::uuid[]) AND aktif',
        [ctx.lembagaId,[...new Set(input.muridIds)]])).rows[0]!.n);
      if(aktif>kapasitas)throw new AppError(409,'KELAS_PENUH',{kapasitas});
    }
    if(input.tutorId)await pastikanTutor(ctx,tx,input.tutorId);
    await tx.query(`UPDATE jadwal SET judul=COALESCE($3::text,judul),tutor_id=COALESCE($4::uuid,tutor_id),hari=COALESCE($5::smallint,hari),
        jam_mulai=COALESCE($6::time,jam_mulai),durasi_menit=COALESCE($7::int,durasi_menit),berlaku_mulai=COALESCE($8::date,berlaku_mulai),
        berlaku_sampai=CASE WHEN $9::boolean THEN $10::date ELSE berlaku_sampai END,aktif=COALESCE($11::boolean,aktif),
        kapasitas=CASE WHEN $12::boolean THEN $13::int ELSE kapasitas END
      WHERE lembaga_id=$1 AND id=$2`,
      [ctx.lembagaId,id,input.judul??null,input.tutorId??null,input.hari??null,input.jamMulai??null,input.durasiMenit??null,input.berlakuMulai??null,
       input.berlakuSampai!==undefined,input.berlakuSampai??null,input.aktif??null,input.kapasitas!==undefined,input.kapasitas??null]);
    if(input.muridIds){
      await pastikanMurid(ctx,tx,input.muridIds);
      await tx.query('DELETE FROM jadwal_murid WHERE lembaga_id=$1 AND jadwal_id=$2',[ctx.lembagaId,id]);
      for(const m of new Set(input.muridIds))await tx.query('INSERT INTO jadwal_murid(lembaga_id,jadwal_id,murid_id) VALUES ($1,$2,$3)',[ctx.lembagaId,id,m]);
      // Students put into the class this way stop waiting for it.
      await tx.query(`UPDATE daftar_tunggu SET selesai_pada=now(),hasil='masuk' WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=ANY($3::uuid[]) AND selesai_pada IS NULL`,
        [ctx.lembagaId,id,input.muridIds]);
    }
    // Lock the candidate sessions first (attendance & notes also lock the session row), then
    // inspect their contents: without this, attendance in progress could get deleted.
    // Cancelled sessions are not deleted — recreating them would undo the cancellation.
    const kandidat=await tx.query<{id:string}>(`SELECT id FROM sesi WHERE lembaga_id=$1 AND jadwal_id=$2 AND tanggal>=$3 AND dibatalkan_pada IS NULL FOR UPDATE`,
      [ctx.lembagaId,id,hariIniLembaga(ctx)]);
    if(kandidat.rows.length)await tx.query(`DELETE FROM sesi s WHERE s.lembaga_id=$1 AND s.id=ANY($2::uuid[])
      AND NOT EXISTS (SELECT 1 FROM kehadiran k WHERE k.sesi_id=s.id) AND NOT EXISTS (SELECT 1 FROM catatan_sesi c WHERE c.sesi_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM izin_wali i WHERE i.sesi_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM kegiatan_sesi g WHERE g.sesi_id=s.id) AND NOT EXISTS (SELECT 1 FROM foto_kegiatan f WHERE f.sesi_id=s.id)`,
      [ctx.lembagaId,kandidat.rows.map(r=>r.id)]);
    return {ok:true};
  });
}

export const tambahMuridJadwalInput=z.object({muridId:z.uuid()}).strict();

/**
 * Adds one student to a weekly class without touching anyone else (the add-student form uses it).
 * Upcoming sessions already created from this class get the student too, the same reach as
 * ubahJadwal; sessions in the past are left alone. Adding a student who is already in is a no-op.
 * A session that wujudkanSesi creates at the very same moment can miss the student, as with ubahJadwal.
 */
export async function tambahMuridKeJadwal(ctx:Ctx,id:string,input:z.infer<typeof tambahMuridJadwalInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{await masukkanKeJadwal(ctx,tx,id,input.muridId);return {ok:true};});
}

/**
 * The body of tambahMuridKeJadwal, inside the caller's transaction (the waiting list uses it too).
 * A class with a capacity refuses a student past it with 409 KELAS_PENUH {kapasitas, terisi}; only active
 * students hold a seat. A student who was waiting for this class leaves the waiting list as moved in.
 */
export async function masukkanKeJadwal(ctx:Ctx,tx:Queryable,id:string,muridId:string) {
  const input={muridId};
  // Locked like ubahJadwal, so two adds to a nearly full class cannot both pass the limit.
  // berjalan: switched on and not ended; a class that ended never produces another session.
  const j=await tx.query<{berjalan:boolean;kapasitas:number|null}>('SELECT aktif AND (berlaku_sampai IS NULL OR berlaku_sampai>=$3::date) AS berjalan,kapasitas FROM jadwal WHERE lembaga_id=$1 AND id=$2 FOR UPDATE',
    [ctx.lembagaId,id,hariIniLembaga(ctx)]);
  if(!j.rows[0])throw notFound();
  const m=await tx.query('SELECT 1 FROM murid WHERE lembaga_id=$1 AND id=$2 AND aktif',[ctx.lembagaId,input.muridId]);
  if(!m.rowCount)throw notFound();
  if(!j.rows[0].berjalan)throw new AppError(409,'JADWAL_NONAKTIF');
  const n=await tx.query<{n:number;aktif:number}>(`SELECT count(*)::int AS n,(count(*) FILTER (WHERE m.aktif))::int AS aktif FROM jadwal_murid jm
    JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id WHERE jm.lembaga_id=$1 AND jm.jadwal_id=$2 AND jm.murid_id<>$3`,[ctx.lembagaId,id,input.muridId]);
  const sudah=(await tx.query('SELECT 1 FROM jadwal_murid WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=$3',[ctx.lembagaId,id,input.muridId])).rowCount;
  if(n.rows[0]!.n>=40)throw new AppError(409,'JADWAL_PENUH');
  const kap=j.rows[0].kapasitas;
  if(!sudah&&kap!==null&&n.rows[0]!.aktif>=kap)throw new AppError(409,'KELAS_PENUH',{kapasitas:kap,terisi:n.rows[0]!.aktif});
  await tx.query(`UPDATE daftar_tunggu SET selesai_pada=now(),hasil='masuk' WHERE lembaga_id=$1 AND jadwal_id=$2 AND murid_id=$3 AND selesai_pada IS NULL`,
    [ctx.lembagaId,id,input.muridId]);
  await tx.query('INSERT INTO jadwal_murid(lembaga_id,jadwal_id,murid_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[ctx.lembagaId,id,input.muridId]);
  await tx.query(`INSERT INTO sesi_murid(lembaga_id,sesi_id,murid_id)
    SELECT lembaga_id,id,$3 FROM sesi WHERE lembaga_id=$1 AND jadwal_id=$2 AND tanggal>=$4::date AND dibatalkan_pada IS NULL
    ON CONFLICT DO NOTHING`,[ctx.lembagaId,id,input.muridId,hariIniLembaga(ctx)]);
}

/** Creates sessions from the schedule for one date (idempotent). Used by the Today screen and the message scheduler. */
export async function wujudkanSesi(db:Queryable,lembagaId:string,tanggal:string,opsi:{abaikanLibur?:boolean}={}):Promise<void> {
  // On a national holiday an institution that chose 'lewati' gets no session from its weekly classes.
  // Nothing that exists is touched; with 'tandai' (the default) the session is created and the
  // calendar flags the day so staff can cancel it (libur.ts).
  if(!opsi.abaikanLibur&&liburPada(tanggal)&&await aturanLibur({db,lembagaId})==='lewati')return;
  await db.query(`WITH baru AS (
      INSERT INTO sesi(lembaga_id,jadwal_id,tutor_id,judul,tanggal,jam_mulai,durasi_menit)
      SELECT j.lembaga_id,j.id,j.tutor_id,j.judul,$2::date,j.jam_mulai,j.durasi_menit FROM jadwal j
      WHERE j.lembaga_id=$1 AND j.aktif AND j.hari=$3 AND j.berlaku_mulai<=$2::date AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai>=$2::date)
      ON CONFLICT (jadwal_id,tanggal) DO NOTHING
      RETURNING id,jadwal_id)
    INSERT INTO sesi_murid(lembaga_id,sesi_id,murid_id)
    SELECT $1,b.id,jm.murid_id FROM baru b JOIN jadwal_murid jm ON jm.jadwal_id=b.jadwal_id
    JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif`,
    [lembagaId,tanggal,hariIso(tanggal)]);
}

export async function sesiPadaTanggal(ctx:Ctx,tanggal:string) {
  const hariIni=hariIniLembaga(ctx);
  // Sessions are only materialized around today, so a request for a random date
  // doesn't fill the database with sessions years away.
  if(tanggal<tambahHari(hariIni,-60)||tanggal>tambahHari(hariIni,30))throw new AppError(400,'TANGGAL_DI_LUAR_JANGKAUAN');
  await wujudkanSesi(ctx.db,ctx.lembagaId,tanggal);
  return bacaSesi(ctx,{tanggal});
}

/**
 * Sessions in a range (public API). Sessions of the weekly classes are created first, but only from today on:
 * a program that copies old dates must not fill the past with sessions nobody ever opened, which would then
 * wait for attendance.
 */
export async function sesiRentang(ctx:Ctx,dari:string,sampai:string) {
  const hariIni=hariIniLembaga(ctx);
  if(sampai<dari||selisihHari(dari,sampai)>30||sampai>tambahHari(hariIni,30))throw new AppError(400,'TANGGAL_DI_LUAR_JANGKAUAN');
  for(let t=dari<hariIni?hariIni:dari;t<=sampai;t=tambahHari(t,1))await wujudkanSesi(ctx.db,ctx.lembagaId,t);
  return bacaSesi(ctx,{dari,sampai});
}

async function bacaSesi(ctx:Ctx,filter:{tanggal?:string;id?:string;dari?:string;sampai?:string}) {
  const hariIni=hariIniLembaga(ctx);
  const r=await ctx.db.query(`SELECT s.id,s.judul,s.tanggal,to_char(s.jam_mulai,'HH24:MI') AS "jamMulai",s.durasi_menit AS "durasiMenit",
      s.pengganti,s.dibatalkan_pada IS NOT NULL AS batal,s.tutor_id AS "tutorId",p.nama AS "tutorNama",
      COALESCE(json_agg(json_build_object('muridId',m.id,'nama',m.nama,'status',k.status,'paketId',k.paket_id,
        'catatan',CASE WHEN c.sesi_id IS NULL THEN NULL ELSE json_build_object('materi',c.materi,'capaian',c.capaian,'nilai',c.nilai,'pr',c.pr,'catatan',c.catatan) END)
        ORDER BY m.nama) FILTER (WHERE m.id IS NOT NULL),'[]') AS murid
    FROM sesi s JOIN pengguna p ON p.id=s.tutor_id
    LEFT JOIN sesi_murid sm ON sm.sesi_id=s.id LEFT JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id
    LEFT JOIN kehadiran k ON k.sesi_id=s.id AND k.murid_id=m.id
    LEFT JOIN catatan_sesi c ON c.sesi_id=s.id AND c.murid_id=m.id
    WHERE s.lembaga_id=$1 AND ($2::date IS NULL OR s.tanggal=$2) AND ($4::uuid IS NULL OR s.id=$4) AND ($3::uuid IS NULL OR s.tutor_id=$3)
      AND ($5::date IS NULL OR s.tanggal BETWEEN $5 AND $6)
    GROUP BY s.id,p.nama ORDER BY s.tanggal,s.jam_mulai,s.judul,s.id`,[ctx.lembagaId,filter.tanggal??null,ctx.peran==='tutor'?ctx.penggunaId:null,filter.id??null,filter.dari??null,filter.sampai??null]);
  // Each student's remaining package, so the teacher sees "2 left" right on the attendance screen.
  const muridIds=[...new Set(r.rows.flatMap((s:any)=>s.murid.map((m:any)=>m.muridId)))] as string[];
  const sisa=new Map<string,{sisa:number|null;totalPertemuan:number|null;status:string;nama:string}>();
  if(muridIds.length){
    const semua=await bacaPaket(ctx.db,ctx.lembagaId,hariIni,{});
    for(const id of muridIds){
      const p=semua.filter(x=>x.muridId===id&&x.tipe==='paket'&&['aktif','dibekukan','habis','belum_mulai'].includes(x.status))
        .sort((a,b)=>(a.kedaluwarsaEfektif??'').localeCompare(b.kedaluwarsaEfektif??''));
      const aktif=p.find(x=>x.status==='aktif')??p[0];
      if(aktif)sisa.set(id,{sisa:aktif.sisa,totalPertemuan:aktif.totalPertemuan,status:aktif.status,nama:aktif.nama});
    }
  }
  // A guardian's absence request: the attendance screen suggests "excused" (staff still record it).
  const izin=await izinPerSesi(ctx.db,ctx.lembagaId,r.rows.map((s:any)=>s.id));
  const izinWali=(sesiId:string,muridId:string)=>{const x=izin.get(`${sesiId}:${muridId}`);return x?{alasan:x.alasan,dibuatPada:x.dibuatPada}:null;};
  return r.rows.map((s:any)=>({...s,murid:s.murid.map((m:any)=>({...m,paketAktif:sisa.get(m.muridId)??null,izinWali:izinWali(s.id,m.muridId)}))}));
}

async function sesiMilik(ctx:Ctx,db:Queryable,sesiId:string,kunci=false) {
  const r=await db.query<{tutor_id:string;tanggal:string;batal:boolean}>(
    `SELECT tutor_id,tanggal,dibatalkan_pada IS NOT NULL AS batal FROM sesi WHERE lembaga_id=$1 AND id=$2${kunci?' FOR UPDATE':''}`,[ctx.lembagaId,sesiId]);
  const s=r.rows[0];
  if(!s)throw notFound();
  if(ctx.peran==='tutor'&&s.tutor_id!==ctx.penggunaId)throw notFound();
  return s;
}

export const sesiTambahanInput=z.object({
  judul:z.string().trim().min(1).max(120),
  tanggal:tanggalZ,
  jamMulai:z.string().regex(jamPattern),
  durasiMenit:z.number().int().min(15).max(480).default(90),
  tutorId:z.uuid().optional(),
  pengganti:z.boolean().default(false),
  muridIds:z.array(z.uuid()).min(1).max(40),
}).strict();

/** A session outside the schedule: a make-up or extra meeting. A tutor may only do this for themselves. */
export async function buatSesiTambahan(ctx:Ctx,input:z.infer<typeof sesiTambahanInput>) {
  const tutorId=ctx.peran==='tutor'?ctx.penggunaId:(input.tutorId??ctx.penggunaId);
  if(ctx.peran==='tutor'&&input.tutorId&&input.tutorId!==ctx.penggunaId)throw forbidden();
  return withTransaction(ctx.db,async tx=>{
    await pastikanTutor(ctx,tx,tutorId);
    await pastikanMurid(ctx,tx,input.muridIds);
    if(ctx.peran==='tutor'){
      // A tutor may only create sessions for students they actually teach
      // (on their schedule), not pull in other students and deduct their packages.
      const r=await tx.query<{n:number}>(`SELECT count(DISTINCT jm.murid_id)::int AS n FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id
        WHERE jm.lembaga_id=$1 AND j.tutor_id=$2 AND jm.murid_id=ANY($3::uuid[])`,[ctx.lembagaId,ctx.penggunaId,input.muridIds]);
      if(r.rows[0]!.n!==new Set(input.muridIds).size)throw notFound();
    }
    const r=await tx.query<{id:string}>(`INSERT INTO sesi(lembaga_id,tutor_id,judul,tanggal,jam_mulai,durasi_menit,pengganti) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.lembagaId,tutorId,input.judul,input.tanggal,input.jamMulai,input.durasiMenit,input.pengganti]);
    const id=r.rows[0]!.id;
    for(const m of new Set(input.muridIds))await tx.query('INSERT INTO sesi_murid(lembaga_id,sesi_id,murid_id) VALUES ($1,$2,$3)',[ctx.lembagaId,id,m]);
    return {id};
  });
}

/** Cancels a session that has no attendance yet (holiday, teacher unavailable). */
export async function batalkanSesi(ctx:Ctx,sesiId:string) {
  return withTransaction(ctx.db,async tx=>{
    await sesiMilik(ctx,tx,sesiId,true);
    if((await tx.query('SELECT 1 FROM kehadiran WHERE lembaga_id=$1 AND sesi_id=$2',[ctx.lembagaId,sesiId])).rowCount)
      throw new AppError(409,'SESI_SUDAH_BERISI_ABSEN');
    await tx.query('UPDATE sesi SET dibatalkan_pada=now() WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,sesiId]);
    return {ok:true};
  });
}

export const kehadiranInput=z.object({
  muridId:z.uuid(),
  status:z.enum(['hadir','izin','izin_mendadak','sakit','alpa']),
}).strict();

type StatusHadir=z.infer<typeof kehadiranInput>['status'];

/**
 * Records or changes attendance. The ledger receives the DIFFERENCE in effect, so
 * however many times the status changes, total mutations = purchase + effect of the last status.
 * The effect is read from the institution's CURRENT rules for the new status, and from the mutations
 * already recorded for the old status — changing the rules doesn't rewrite the past.
 * `hanyaJikaBelum`: only record when the student has no status yet (answers `sudahAda` otherwise).
 */
export async function catatKehadiran(ctx:Ctx,sesiId:string,input:z.infer<typeof kehadiranInput>,opsi:{hanyaJikaBelum?:boolean}={}) {
  return withTransaction(ctx.db,async tx=>{
    const sesi=await sesiMilik(ctx,tx,sesiId,true);
    if(sesi.batal)throw new AppError(409,'SESI_DIBATALKAN');
    const hariIni=hariIniLembaga(ctx);
    if(sesi.tanggal>hariIni)throw new AppError(400,'SESI_BELUM_TERJADI');
    // A tutor can only change attendance up to 7 days back; managers are unrestricted (correcting past quota).
    if(ctx.peran==='tutor'&&sesi.tanggal<tambahHari(hariIni,-7))throw new AppError(403,'ABSEN_LAMA_HANYA_PENGELOLA');
    // Lock the student: two simultaneous attendance entries for the same student must not
    // deduct the last remaining session twice.
    const peserta=await tx.query('SELECT 1 FROM sesi_murid sm JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id WHERE sm.lembaga_id=$1 AND sm.sesi_id=$2 AND sm.murid_id=$3 FOR UPDATE OF m',
      [ctx.lembagaId,sesiId,input.muridId]);
    if(!peserta.rowCount)throw notFound();
    const aturan=(await tx.query<{aturan_kuota:Record<StatusHadir,number>}>('SELECT aturan_kuota FROM lembaga WHERE id=$1',[ctx.lembagaId])).rows[0]!.aturan_kuota;
    // Older institutions without an izin_mendadak key: treated like alpa.
    const efekBaru=aturan[input.status]??(input.status==='izin_mendadak'?(aturan.alpa??1):0);
    const lama=await tx.query<{id:string;status:StatusHadir;paket_id:string|null}>('SELECT id,status,paket_id FROM kehadiran WHERE lembaga_id=$1 AND sesi_id=$2 AND murid_id=$3',
      [ctx.lembagaId,sesiId,input.muridId]);
    // kehadiran.paket_id = the package that CURRENTLY covers this attendance (null if
    // nothing is deducted). The old effect is read from the mutations actually
    // recorded on that package, not from the rules — changing the rules doesn't rewrite the past.
    let kehadiranId:string,paketLama:string|null=null,efekLama=0;
    if(lama.rows[0]){
      const k=lama.rows[0];
      kehadiranId=k.id;paketLama=k.paket_id;
      // QR check-in (absen-qr.ts): a status staff already recorded is never overwritten.
      if(opsi.hanyaJikaBelum)return {...await hasilKehadiran(ctx,tx,kehadiranId,paketLama,hariIni),sudahAda:true};
      if(k.status===input.status)return hasilKehadiran(ctx,tx,kehadiranId,paketLama,hariIni);
      if(paketLama)efekLama=-(await tx.query<{s:number}>('SELECT COALESCE(SUM(delta),0)::int AS s FROM mutasi_kuota WHERE lembaga_id=$1 AND kehadiran_id=$2 AND paket_id=$3',
        [ctx.lembagaId,k.id,paketLama])).rows[0]!.s;
    } else {
      const r=await tx.query<{id:string}>('INSERT INTO kehadiran(lembaga_id,sesi_id,murid_id,status,dicatat_oleh) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [ctx.lembagaId,sesiId,input.muridId,input.status,ctx.penggunaId]);
      kehadiranId=r.rows[0]!.id;
    }
    let paketBaru:string|null;
    if(efekBaru>0&&efekLama>0){
      paketBaru=paketLama; // still covered by the same package; only the effect difference
    } else if(efekBaru>0){
      // Starts deducting: pick the package AGAIN, one valid on the session date and still
      // with remaining sessions. The old link (e.g. from an izin status) is no longer used.
      paketBaru=await pilihPaketUntukSesi(tx,ctx.lembagaId,input.muridId,sesi.tanggal,hariIni);
    } else {
      paketBaru=null; // no deduction: return the old effect to its package, release the link
    }
    if(paketLama&&efekLama>0&&paketBaru!==paketLama){
      await tx.query(`INSERT INTO mutasi_kuota(lembaga_id,paket_id,jenis,delta,kehadiran_id,dibuat_oleh,dibuat_pada) VALUES ($1,$2,'sesi',$3,$4,$5,$6)`,
        [ctx.lembagaId,paketLama,efekLama,kehadiranId,ctx.penggunaId,ctx.now()]);
    }
    if(paketBaru){
      const delta=paketBaru===paketLama?-(efekBaru-efekLama):-efekBaru;
      if(delta!==0)await tx.query(`INSERT INTO mutasi_kuota(lembaga_id,paket_id,jenis,delta,kehadiran_id,dibuat_oleh,dibuat_pada) VALUES ($1,$2,'sesi',$3,$4,$5,$6)`,
        [ctx.lembagaId,paketBaru,delta,kehadiranId,ctx.penggunaId,ctx.now()]);
    }
    await tx.query('UPDATE kehadiran SET status=$3,paket_id=$4,dicatat_oleh=$5,dicatat_pada=now() WHERE lembaga_id=$1 AND id=$2',
      [ctx.lembagaId,kehadiranId,input.status,paketBaru,ctx.penggunaId]);
    const statusLama=lama.rows[0]?.status;
    await catatPeristiwa(tx,ctx.lembagaId,'attendance.recorded',{session_id:sesiId,session_date:sesi.tanggal,student_id:input.muridId,
      status:statusHadir(input.status),previous_status:statusLama?statusHadir(statusLama):null},ctx.now());
    const paketId=paketBaru;
    return hasilKehadiran(ctx,tx,kehadiranId,paketId,hariIni);
  });
}

async function hasilKehadiran(ctx:Ctx,db:Queryable,kehadiranId:string,paketId:string|null,hariIni:string) {
  const paket=paketId?(await bacaPaket(db,ctx.lembagaId,hariIni,{paketId}))[0]??null:null;
  return {kehadiranId,paket:paket?{id:paket.id,nama:paket.nama,sisa:paket.sisa,totalPertemuan:paket.totalPertemuan,status:paket.status}:null,tanpaPaket:!paketId};
}

export const catatanInput=z.object({
  muridId:z.uuid(),
  materi:z.string().trim().max(500).nullable().optional(),
  capaian:z.enum(['paham','perlu_latihan','belum']).nullable().optional(),
  nilai:z.number().int().min(0).max(100).nullable().optional(),
  pr:z.string().trim().max(500).nullable().optional(),
  catatan:z.string().trim().max(1000).nullable().optional(),
}).strict();

export async function simpanCatatan(ctx:Ctx,sesiId:string,input:z.infer<typeof catatanInput>) {
  return withTransaction(ctx.db,async tx=>{
    await sesiMilik(ctx,tx,sesiId,true);
    const peserta=await tx.query('SELECT 1 FROM sesi_murid WHERE lembaga_id=$1 AND sesi_id=$2 AND murid_id=$3',[ctx.lembagaId,sesiId,input.muridId]);
    if(!peserta.rowCount)throw notFound();
    await tx.query(`INSERT INTO catatan_sesi(lembaga_id,sesi_id,murid_id,materi,capaian,nilai,pr,catatan,dicatat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (sesi_id,murid_id) DO UPDATE SET materi=EXCLUDED.materi,capaian=EXCLUDED.capaian,nilai=EXCLUDED.nilai,pr=EXCLUDED.pr,
        catatan=EXCLUDED.catatan,dicatat_oleh=EXCLUDED.dicatat_oleh,diubah_pada=now()`,
      [ctx.lembagaId,sesiId,input.muridId,input.materi||null,input.capaian??null,input.nilai??null,input.pr||null,input.catatan||null,ctx.penggunaId]);
    return {ok:true};
  });
}

/** Tutors who haven't recorded a session that has already passed (tutoring-center mode). */
export async function sesiBelumDicatat(ctx:Ctx) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  const r=await ctx.db.query(`SELECT s.id,s.tanggal,s.judul,p.nama AS "tutorNama",count(sm.murid_id)::int AS peserta,count(k.id)::int AS tercatat
    FROM sesi s JOIN pengguna p ON p.id=s.tutor_id JOIN sesi_murid sm ON sm.sesi_id=s.id
    LEFT JOIN kehadiran k ON k.sesi_id=s.id AND k.murid_id=sm.murid_id
    WHERE s.lembaga_id=$1 AND s.dibatalkan_pada IS NULL AND s.tanggal BETWEEN $2 AND $3
    GROUP BY s.id,p.nama HAVING count(k.id)<count(sm.murid_id) ORDER BY s.tanggal DESC`,[ctx.lembagaId,tambahHari(hariIni,-14),tambahHari(hariIni,-1)]);
  return r.rows;
}

export async function detailSesi(ctx:Ctx,sesiId:string) {
  await sesiMilik(ctx,ctx.db,sesiId);
  const [hasil]=await bacaSesi(ctx,{id:sesiId});
  if(!hasil)throw notFound();
  return hasil;
}

// ---------- Month calendar ----------
const periodeSesudah=(p:string)=>{const [y,m]=p.split('-').map(Number) as [number,number];return m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`;};
/** Up to 42 days (a 6-week month grid). Without a range: the current month. */
export const kalenderQuery=z.object({dari:tanggalZ.optional(),sampai:tanggalZ.optional()}).strict()
  .refine(q=>!q.dari||!q.sampai||(q.sampai>=q.dari&&selisihHari(q.dari,q.sampai)<=41),{message:'RENTANG_TANGGAL_TIDAK_SAH',path:['sampai']})
  .refine(q=>!q.dari===!q.sampai,{message:'RENTANG_TANGGAL_TIDAK_SAH',path:['dari']});

export type StatusKalender='batal'|'selesai'|'sebagian'|'belum_dicatat'|'akan_datang';
interface ItemKalender {
  sesiId:string|null; jadwalId:string|null; tanggal:string; jamMulai:string; durasiMenit:number; judul:string;
  tutorId:string; tutorNama:string; jumlahMurid:number; tambahan:boolean; pengganti:boolean; status:StatusKalender; bentrok:boolean;
}

/**
 * Every session in a date range, as the calendar shows it, WITHOUT writing anything:
 * sessions that already exist (possibly cancelled, with a substitute or a moved time) plus
 * recurring schedules projected onto the dates that don't have their session yet.
 * Status says what still needs doing: past sessions without attendance are 'belum_dicatat'.
 */
export async function kalender(ctx:Ctx,input:z.infer<typeof kalenderQuery>) {
  const bulan=hariIniLembaga(ctx).slice(0,7);
  const q={dari:input.dari??`${bulan}-01`,sampai:input.sampai??tambahHari(`${periodeSesudah(bulan)}-01`,-1)};
  const tutor=ctx.peran==='tutor'?ctx.penggunaId:null;
  const ada=await ctx.db.query<{sesi_id:string;jadwal_id:string|null;tanggal:string;jam:string;durasi:number;judul:string;tutor_id:string;tutor_nama:string;
    pengganti:boolean;batal:boolean;murid:number;tercatat:number}>(`SELECT s.id AS sesi_id,s.jadwal_id,s.tanggal,to_char(s.jam_mulai,'HH24:MI') AS jam,s.durasi_menit AS durasi,
      s.judul,s.tutor_id,p.nama AS tutor_nama,s.pengganti,s.dibatalkan_pada IS NOT NULL AS batal,
      (SELECT count(*)::int FROM sesi_murid sm WHERE sm.sesi_id=s.id) AS murid,
      (SELECT count(*)::int FROM kehadiran k WHERE k.sesi_id=s.id) AS tercatat
    FROM sesi s JOIN pengguna p ON p.id=s.tutor_id
    WHERE s.lembaga_id=$1 AND s.tanggal BETWEEN $2 AND $3 AND ($4::uuid IS NULL OR s.tutor_id=$4)`,[ctx.lembagaId,q.dari,q.sampai,tutor]);
  const proyeksi=await ctx.db.query<{jadwal_id:string;tanggal:string;jam:string;durasi:number;judul:string;tutor_id:string;tutor_nama:string;murid:number}>(`
    SELECT j.id AS jadwal_id,d::date::text AS tanggal,to_char(j.jam_mulai,'HH24:MI') AS jam,j.durasi_menit AS durasi,j.judul,j.tutor_id,p.nama AS tutor_nama,
      (SELECT count(*)::int FROM jadwal_murid jm JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id AND m.aktif WHERE jm.jadwal_id=j.id) AS murid
    FROM generate_series($2::date,$3::date,interval '1 day') d
    JOIN jadwal j ON j.lembaga_id=$1 AND j.aktif AND j.hari=extract(isodow FROM d) AND j.berlaku_mulai<=d::date AND (j.berlaku_sampai IS NULL OR j.berlaku_sampai>=d::date)
    JOIN pengguna p ON p.id=j.tutor_id
    WHERE ($4::uuid IS NULL OR j.tutor_id=$4)
      AND NOT EXISTS (SELECT 1 FROM sesi s WHERE s.lembaga_id=$1 AND s.jadwal_id=j.id AND s.tanggal=d::date)`,[ctx.lembagaId,q.dari,q.sampai,tutor]);
  // Holidays in range; with 'lewati' the weekly classes are not projected onto them (no session will be made).
  const libur=liburAntara(q.dari,q.sampai);
  const aturan=await aturanLibur(ctx);
  if(aturan==='lewati')proyeksi.rows=proyeksi.rows.filter(p=>!liburPada(p.tanggal));
  const now=ctx.now().getTime();
  const lewat=(tanggal:string,jam:string,durasi:number)=>instanLokal(tanggal,jam,ctx.zona).getTime()+durasi*60_000<=now;
  const item:ItemKalender[]=[
    ...ada.rows.map(s=>{
      const status:StatusKalender=s.batal?'batal':s.murid>0&&s.tercatat>=s.murid?'selesai':s.tercatat>0?'sebagian'
        :lewat(s.tanggal,s.jam,s.durasi)?(s.murid===0?'selesai':'belum_dicatat'):'akan_datang';
      return {sesiId:s.sesi_id,jadwalId:s.jadwal_id,tanggal:s.tanggal,jamMulai:s.jam,durasiMenit:s.durasi,judul:s.judul,tutorId:s.tutor_id,tutorNama:s.tutor_nama,
        jumlahMurid:s.murid,tambahan:!s.jadwal_id,pengganti:s.pengganti,status,bentrok:false};
    }),
    ...proyeksi.rows.map(p=>({sesiId:null,jadwalId:p.jadwal_id,tanggal:p.tanggal,jamMulai:p.jam,durasiMenit:p.durasi,judul:p.judul,tutorId:p.tutor_id,tutorNama:p.tutor_nama,
      jumlahMurid:p.murid,tambahan:false,pengganti:false,bentrok:false,
      status:(lewat(p.tanggal,p.jam,p.durasi)?(p.murid===0?'selesai':'belum_dicatat'):'akan_datang') as StatusKalender})),
  ].sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.jamMulai.localeCompare(b.jamMulai)||a.judul.localeCompare(b.judul));
  // A clash: the same tutor in two sessions on the same date whose times overlap (cancelled ones don't count).
  const menit=(j:string)=>{const [h,m]=j.split(':').map(Number);return (h??0)*60+(m??0);};
  const jalan=item.filter(i=>i.status!=='batal');
  for(const a of jalan)for(const b of jalan){
    if(a===b||a.tutorId!==b.tutorId||a.tanggal!==b.tanggal)continue;
    if(menit(a.jamMulai)<menit(b.jamMulai)+b.durasiMenit&&menit(b.jamMulai)<menit(a.jamMulai)+a.durasiMenit)a.bentrok=true;
  }
  const selesaiLewat=jalan.filter(i=>i.status!=='akan_datang');
  const perTutor=new Map<string,{tutorId:string;nama:string;sesi:number;jam:number}>();
  for(const i of jalan){const t=perTutor.get(i.tutorId)??{tutorId:i.tutorId,nama:i.tutorNama,sesi:0,jam:0};t.sesi++;t.jam+=i.durasiMenit/60;perTutor.set(i.tutorId,t);}
  const satuDesimal=(n:number)=>Math.round(n*10)/10;
  return {dari:q.dari,sampai:q.sampai,hariIni:hariIniLembaga(ctx),item,libur,aturanLibur:aturan,ringkasan:{
    sesi:jalan.length,jamMengajar:satuDesimal(jalan.reduce((s,i)=>s+i.durasiMenit,0)/60),batal:item.length-jalan.length,
    belumDicatat:jalan.filter(i=>i.status==='belum_dicatat'||i.status==='sebagian').length,
    persenTercatat:selesaiLewat.length?Math.round(100*selesaiLewat.filter(i=>i.status==='selesai').length/selesaiLewat.length):null,
    perTutor:[...perTutor.values()].map(t=>({...t,jam:satuDesimal(t.jam)})).sort((a,b)=>b.jam-a.jam||a.nama.localeCompare(b.nama)),
  }};
}

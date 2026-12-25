import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { namaPeriode,periodePattern,periodeDari,periodeSebelumnya,rentangPeriode,tanggalLokal,type ZonaWaktu } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { bacaPaket } from './paket.js';
import type { Bahasa } from './bahasa.js';
import { cadangkan,selesaikan } from './kredit.js';
import type { AksesKunci } from './ai.js';
// laporan-ai.ts imports the template from here; both sides use the import only when called.
import { naratorKunciSendiri } from './laporan-ai.js';
import { tautanPortal } from './murid.js';
import { catatPeristiwa } from './webhook.js';

/*
 * Monthly report: assembled from session notes (facts), its evaluation paragraph
 * polished by AI when available, reviewed by a manager, then approved. Once
 * approved, its content is frozen and sent via WhatsApp (trigger "laporan").
 */
export interface DataLaporan {
  murid:{nama:string;jenjang:string|null};
  periode:string;
  kehadiran:{hadir:number;izin:number;sakit:number;alpa:number;total:number};
  sesi:Array<{tanggal:string;judul:string;tutor:string;status:string|null;materi:string|null;capaian:string|null;nilai:number|null;pr:string|null;catatan:string|null}>;
  nilai:{rataRata:number|null;awal:number|null;akhir:number|null};
  capaian:{paham:number;perlu_latihan:number;belum:number};
  perluDilatih:string[];
  paket:{nama:string;sisa:number|null;kedaluwarsa:string|null}|null;
}

/** Writes the evaluation paragraph from the data. The AI implementation is in laporan-ai.ts; the fallback is the template below. */
export type Narator=(data:DataLaporan,bahasa?:Bahasa)=>Promise<{teks:string;sumber:'ai'|'templat'}>;

export const naratorTemplat:Narator=async (d,bahasa='id')=>{
  const nama=d.murid.nama.split(' ')[0]??d.murid.nama;
  const k=d.kehadiran;
  const kalimat:string[]=[];
  const periode=namaPeriode(d.periode,bahasa);
  if(bahasa==='en'){
    if(k.total===0)return {teks:`No sessions have been recorded for ${nama} in ${periode}.`,sumber:'templat'};
    kalimat.push(`In ${periode}, ${nama} attended ${k.hadir} of ${k.total} session${k.total===1?'':'s'}`+
      (k.izin+k.sakit>0?` (${[k.izin?`${k.izin} excused`:'',k.sakit?`${k.sakit} sick`:''].filter(Boolean).join(', ')})`:'')+'.');
    const materi=[...new Set(d.sesi.filter(s=>s.materi&&s.capaian==='paham').map(s=>s.materi!))].slice(0,3);
    if(materi.length)kalimat.push(`${nama} has understood ${daftar(materi,'and')}.`);
    if(d.perluDilatih.length)kalimat.push(`Topics that still need practice: ${daftar(d.perluDilatih.slice(0,3),'and')}.`);
    if(d.nilai.awal!==null&&d.nilai.akhir!==null&&d.nilai.awal!==d.nilai.akhir)
      kalimat.push(d.nilai.akhir>d.nilai.awal?`Practice scores rose from ${d.nilai.awal} to ${d.nilai.akhir}.`:`Practice scores dropped from ${d.nilai.awal} to ${d.nilai.akhir}; we will add more practice.`);
    if(k.alpa>0)kalimat.push(`${k.alpa} session${k.alpa===1?' was':'s were'} missed without notice; please let us know in advance if ${nama} cannot attend.`);
    if(d.perluDilatih.length)kalimat.push(`Suggestion for home: repeat the ${d.perluDilatih[0]} exercises for 10–15 minutes a few times a week.`);
    return {teks:kalimat.join(' '),sumber:'templat'};
  }
  if(k.total===0)return {teks:`Belum ada pertemuan tercatat untuk ${nama} pada ${periode}.`,sumber:'templat'};
  kalimat.push(`Pada ${periode}, ${nama} mengikuti ${k.hadir} dari ${k.total} pertemuan`+
    (k.izin+k.sakit>0?` (${[k.izin?`${k.izin} izin`:'',k.sakit?`${k.sakit} sakit`:''].filter(Boolean).join(', ')})`:'')+'.');
  const materi=[...new Set(d.sesi.filter(s=>s.materi&&s.capaian==='paham').map(s=>s.materi!))].slice(0,3);
  if(materi.length)kalimat.push(`${nama} sudah memahami ${daftar(materi,'dan')}.`);
  if(d.perluDilatih.length)kalimat.push(`Materi yang masih perlu dilatih: ${daftar(d.perluDilatih.slice(0,3),'dan')}.`);
  if(d.nilai.awal!==null&&d.nilai.akhir!==null&&d.nilai.awal!==d.nilai.akhir)
    kalimat.push(d.nilai.akhir>d.nilai.awal?`Nilai latihan naik dari ${d.nilai.awal} ke ${d.nilai.akhir}.`:`Nilai latihan turun dari ${d.nilai.awal} ke ${d.nilai.akhir}; kami akan menambah latihan.`);
  if(k.alpa>0)kalimat.push(`Ada ${k.alpa} pertemuan tanpa kabar; mohon dikabari bila berhalangan.`);
  if(d.perluDilatih.length)kalimat.push(`Saran di rumah: ulangi latihan ${d.perluDilatih[0]} 10–15 menit beberapa kali seminggu.`);
  return {teks:kalimat.join(' '),sumber:'templat'};
};
/**
 * Circuit breaker: after 3 narrator failures in a row (e.g. the LLM is down) the rest of the run
 * uses the template, so 100 students don't each wait 30 seconds. One success starts the count again.
 * `hitung` lets a run that continues in slices carry the count along.
 */
export function pemutus(n:Narator,hitung:{beruntun:number}={beruntun:0},maks=3):Narator {
  if(n===naratorTemplat)return n;
  return async (d,bahasa)=>{
    if(hitung.beruntun>=maks)return naratorTemplat(d,bahasa);
    let r:Awaited<ReturnType<Narator>>|null=null;
    try {r=await n(d,bahasa);} catch {}
    hitung.beruntun=r?.sumber==='ai'?0:hitung.beruntun+1;
    return r??naratorTemplat(d,bahasa);
  };
}
/**
 * Billing on: the AI paragraph is written only when the institution can pay for it (free
 * allowance or credit). Otherwise the template is used silently and nothing is recorded.
 * The use is reserved before the call and charged only when the AI actually wrote the text;
 * a template fallback gives the free slot or the credit back (kredit.ts).
 */
export function naratorBerkredit(db:Db,l:{lembagaId:string;zona:ZonaWaktu;demo:boolean},jam:()=>Date,n:Narator):Narator {
  if(n===naratorTemplat)return n;
  return async (d,bahasa)=>{
    const r=await cadangkan(db,{...l,penggunaId:null,now:jam()},'laporan',true);
    if(!r)return naratorTemplat(d,bahasa);
    let hasil:Awaited<ReturnType<Narator>>|null=null;
    try {hasil=await n(d,bahasa);} catch {hasil=null;}
    await selesaikan(db,r,hasil?.sumber==='ai',jam());
    return hasil??naratorTemplat(d,bahasa);
  };
}
const daftar=(xs:string[],dan:string)=>xs.length<=1?xs.join(''):`${xs.slice(0,-1).join(', ')} ${dan} ${xs.at(-1)}`;

export async function kumpulkanData(db:Queryable,lembagaId:string,muridId:string,periode:string,hariIni:string):Promise<DataLaporan|null> {
  const [awal,akhir]=rentangPeriode(periode);
  const m=await db.query<{nama:string;jenjang:string|null}>('SELECT nama,jenjang FROM murid WHERE lembaga_id=$1 AND id=$2',[lembagaId,muridId]);
  if(!m.rows[0])return null;
  const s=await db.query<DataLaporan['sesi'][number]>(`SELECT s.tanggal,s.judul,p.nama AS tutor,k.status,c.materi,c.capaian,c.nilai,c.pr,c.catatan
    FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id JOIN pengguna p ON p.id=s.tutor_id
    LEFT JOIN kehadiran k ON k.sesi_id=s.id AND k.murid_id=sm.murid_id LEFT JOIN catatan_sesi c ON c.sesi_id=s.id AND c.murid_id=sm.murid_id
    WHERE s.lembaga_id=$1 AND sm.murid_id=$2 AND s.tanggal BETWEEN $3 AND $4 AND s.dibatalkan_pada IS NULL AND s.tanggal<=$5
    ORDER BY s.tanggal,s.jam_mulai`,[lembagaId,muridId,awal,akhir,hariIni]);
  const sesi=s.rows;
  const hit=(st:string)=>sesi.filter(x=>x.status===st).length;
  const nilai=sesi.map(x=>x.nilai).filter((n):n is number=>n!==null);
  const capaian={paham:0,perlu_latihan:0,belum:0};
  for(const x of sesi)if(x.capaian)capaian[x.capaian as keyof typeof capaian]++;
  const perluDilatih=[...new Set(sesi.filter(x=>x.materi&&(x.capaian==='perlu_latihan'||x.capaian==='belum')).map(x=>x.materi!))];
  const paket=(await bacaPaket(db,lembagaId,hariIni,{muridId})).find(p=>p.tipe==='paket'&&['aktif','dibekukan','habis'].includes(p.status));
  return {murid:m.rows[0],periode,
    kehadiran:{hadir:hit('hadir'),izin:hit('izin')+hit('izin_mendadak'),sakit:hit('sakit'),alpa:hit('alpa'),total:sesi.filter(x=>x.status).length},
    sesi,nilai:{rataRata:nilai.length?Math.round(nilai.reduce((a,b)=>a+b,0)/nilai.length):null,awal:nilai[0]??null,akhir:nilai.at(-1)??null},
    capaian,perluDilatih,paket:paket?{nama:paket.nama,sisa:paket.sisa,kedaluwarsa:paket.kedaluwarsaEfektif}:null};
}

export interface OpsiDraf {
  /** Only students without a draft yet (the worker). */ hanyaBaru?:boolean;
  berbayar?:boolean;
  /** own AI keys (ai.ts) */ akses?:AksesKunci;
  /** Real time after which no new student is started. The one being written is finished first, so add one model call. */ anggaranMs?:number;
  /** Continuing a run that began then: drafts written since are done. */ sejak?:Date;
  /** Paragraphs that failed in a row up to the end of the previous slice (`pemutus`). */ gagalBeruntun?:number;
  /** The process is shutting down. */ berhenti?:()=>boolean;
}
export interface HasilDraf {
  dibuat:number;
  /** Not started: the time was up. */ sisa:number;
  /** Being written by another run right now. */ dikerjakanLain:number;
  /** Failed on our side; tried again later (worker only, a manager sees the error). */ gagal:number;
  /** AI paragraphs left as they were, facts included: the AI was not available to write a new one. */ ditahan:number;
  gagalBeruntun:number;
}

/** Students with attendance in the period whose draft this run has to look at. */
async function muridUntukDraf(db:Db,lembagaId:string,periode:string,hariIni:string,opsi:OpsiDraf):Promise<string[]> {
  const [awal,akhir]=rentangPeriode(periode);
  // With no attendance recorded at all, there is nothing to report to the guardian.
  const r=await db.query<{id:string}>(`SELECT DISTINCT sm.murid_id AS id FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id
    JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id AND m.aktif
    JOIN kehadiran k ON k.sesi_id=s.id AND k.murid_id=sm.murid_id
    WHERE s.lembaga_id=$1 AND s.tanggal BETWEEN $2 AND $3 AND s.dibatalkan_pada IS NULL AND s.tanggal<=$4
      AND NOT EXISTS (SELECT 1 FROM laporan_bulanan l WHERE l.lembaga_id=$1 AND l.murid_id=sm.murid_id AND l.periode=$5
        AND (l.status='disetujui' OR $6::boolean OR l.diubah_pada>=$7::timestamptz)) ORDER BY 1`,
    [lembagaId,awal,akhir,hariIni,periode,opsi.hanyaBaru===true,opsi.sejak??null]);
  return r.rows.map(x=>x.id);
}

/** Longer than any single paragraph takes (45 seconds at most, plus our own queries). */
const SEWA='3 minutes';
/** Runs `tulis` unless another run is writing this student's draft; null = it is. Real time, not the caller's clock. */
async function sendirian<T>(db:Db,lembagaId:string,muridId:string,periode:string,tulis:()=>Promise<T>):Promise<T|null> {
  const penulis=randomUUID();
  const r=await db.query(`INSERT INTO laporan_ditulis(lembaga_id,murid_id,periode,penulis,sampai) VALUES ($1,$2,$3,$4,now()+$5::interval)
    ON CONFLICT (lembaga_id,murid_id,periode) DO UPDATE SET penulis=EXCLUDED.penulis,sampai=EXCLUDED.sampai WHERE laporan_ditulis.sampai<now()`,
    [lembagaId,muridId,periode,penulis,SEWA]);
  if(!r.rowCount)return null;
  try {return await tulis();}
  finally {await db.query('DELETE FROM laporan_ditulis WHERE lembaga_id=$1 AND murid_id=$2 AND periode=$3 AND penulis=$4',[lembagaId,muridId,periode,penulis]);}
}

/**
 * Creates/updates the report draft for students who have attendance in that period, as many as fit in the
 * time given; at least one, so repeated slices always finish. Already approved reports aren't touched.
 * `jam` is the clock, asked again for every student: a run can last long enough for its start to mislead
 * the clean-up of unfinished AI uses (kredit.ts).
 */
export async function buatDrafLembaga(db:Db,lembagaId:string,periode:string,hariIni:string,narator:Narator,jam:()=>Date,opsi:OpsiDraf={}):Promise<HasilDraf> {
  const mulai=Date.now(),awal=jam();
  const hasil:HasilDraf={dibuat:0,sisa:0,dikerjakanLain:0,gagal:0,ditahan:0,gagalBeruntun:opsi.gagalBeruntun??0};
  const murid=await muridUntukDraf(db,lembagaId,periode,hariIni,opsi);
  if(!murid.length)return hasil;
  // The evaluation is read by the guardian, so it uses the institution's guardian language.
  const l=(await db.query<{bahasa_wali:Bahasa;zona:ZonaWaktu;demo:boolean}>('SELECT bahasa_wali,zona_waktu AS zona,demo FROM lembaga WHERE id=$1',[lembagaId])).rows[0];
  const bahasa=l?.bahasa_wali??'id';
  // The institution's own key when it has one; its failures end in the template, never in our key.
  const sendiri=l?await naratorKunciSendiri(db,{lembagaId,zona:l.zona,demo:l.demo},jam,opsi.akses??{}):null;
  // There is an AI to wait for, even if it does not answer now (a stored key that cannot be opened is one too).
  const adaAi=sendiri!==null||narator!==naratorTemplat;
  // Credit gate inside the circuit breaker: once the breaker trips, nothing more is reserved.
  if(sendiri)narator=sendiri;
  else if(opsi.berbayar&&l)narator=naratorBerkredit(db,{lembagaId,zona:l.zona,demo:l.demo},jam,narator);
  const hitung={beruntun:hasil.gagalBeruntun};
  narator=pemutus(narator,hitung);
  const tulis=async(id:string):Promise<'dibuat'|'ditahan'|'lewat'>=>{
    const data=await kumpulkanData(db,lembagaId,id,periode,hariIni);
    if(!data||data.kehadiran.total===0)return 'lewat';
    // A paragraph is written only when it can change: never over a hand-written one, and not again
    // when the data it would be written from is the same (each AI paragraph may cost credit).
    // With an own key a template text is tried again: that is how the owner redoes the drafts after repairing the key.
    // Read only now that no other run can be writing it: that run may have finished a moment ago.
    const ada=(await db.query<{sama:boolean;evaluasi:string;sumber:string;baru:boolean}>(`SELECT data=$4::jsonb AND bahasa_evaluasi IS NOT DISTINCT FROM $5 AS sama,
        evaluasi,sumber_evaluasi AS sumber,(COALESCE(diubah_pada>=$6::timestamptz,false) OR diubah_pada>$7) AS baru FROM laporan_bulanan WHERE lembaga_id=$1 AND murid_id=$2 AND periode=$3`,
        [lembagaId,id,periode,JSON.stringify(data),bahasa,opsi.sejak??null,awal])).rows[0];
    if(ada&&(opsi.hanyaBaru||ada.baru))return 'lewat';
    const tetap=ada!==undefined&&(ada.sumber==='manual'||ada.sama&&!(sendiri&&ada.sumber==='templat'));
    const ev=tetap&&ada?{teks:ada.evaluasi,sumber:ada.sumber as 'ai'|'templat'|'manual'}:await narator(data,bahasa).catch(()=>naratorTemplat(data,bahasa));
    // Without the AI, an AI paragraph stays, together with the facts it was written from: new numbers beside an
    // old text would contradict each other, and would look up to date to the next run. That run tries again.
    if(adaAi&&ada?.sumber==='ai'&&ev.sumber==='templat'){
      await db.query(`UPDATE laporan_bulanan SET diubah_pada=$4 WHERE lembaga_id=$1 AND murid_id=$2 AND periode=$3 AND status='draf'`,[lembagaId,id,periode,jam()]);
      return 'ditahan';
    }
    // An evaluation already hand-written by a manager isn't overwritten by a new draft.
    await db.query(`INSERT INTO laporan_bulanan(lembaga_id,murid_id,periode,data,evaluasi,sumber_evaluasi,dibuat_pada,diubah_pada,bahasa_evaluasi) VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8)
      ON CONFLICT (lembaga_id,murid_id,periode) DO UPDATE SET data=EXCLUDED.data,diubah_pada=EXCLUDED.diubah_pada,
        bahasa_evaluasi=CASE WHEN laporan_bulanan.sumber_evaluasi='manual' THEN laporan_bulanan.bahasa_evaluasi ELSE EXCLUDED.bahasa_evaluasi END,
        evaluasi=CASE WHEN laporan_bulanan.sumber_evaluasi='manual' THEN laporan_bulanan.evaluasi ELSE EXCLUDED.evaluasi END,
        sumber_evaluasi=CASE WHEN laporan_bulanan.sumber_evaluasi='manual' THEN 'manual' ELSE EXCLUDED.sumber_evaluasi END
      WHERE laporan_bulanan.status='draf'`,[lembagaId,id,periode,JSON.stringify(data),ev.teks.slice(0,3000),ev.sumber,jam(),bahasa]);
    return 'dibuat';
  };
  for(const [i,id] of murid.entries()){
    if(i>0&&(opsi.berhenti?.()||opsi.anggaranMs!==undefined&&Date.now()-mulai>=opsi.anggaranMs)){hasil.sisa=murid.length-i;break;}
    try {
      const r=await sendirian(db,lembagaId,id,periode,()=>tulis(id));
      if(r===null)hasil.dikerjakanLain++;else if(r!=='lewat')hasil[r]++;
    } catch(e) {
      // One student's trouble must not keep the others from their report.
      if(!opsi.hanyaBaru)throw e;
      hasil.gagal++;console.error('draf laporan gagal',lembagaId,id,(e as Error).message);
    }
  }
  hasil.gagalBeruntun=hitung.beruntun;
  return hasil;
}

/** `sejak` and `gagalBeruntun`: as returned by the previous slice, to continue it. */
export const periodeInput=z.object({periode:z.string().regex(periodePattern),sejak:z.string().datetime().optional(),gagalBeruntun:z.number().int().min(0).max(1000).optional()}).strict();

/** One request writes for this long, then says how many remain: the proxy in front of us gives up at 100 seconds, and a last paragraph can take 45. */
const ANGGARAN_DRAF_MS=40_000;

export async function buatDraf(ctx:Ctx,input:z.infer<typeof periodeInput>,narator:Narator,berbayar=false,akses:AksesKunci={},anggaranMs=ANGGARAN_DRAF_MS) {
  wajibPengelola(ctx);
  const now=ctx.now(),hariIni=tanggalLokal(now,ctx.zona);
  if(input.periode>periodeDari(hariIni))throw new AppError(400,'PERIODE_BELUM_DIMULAI');
  // The first slice looks at every draft; only the following ones leave out what this run already did.
  const sejak=input.sejak?new Date(input.sejak):undefined;
  const h=await buatDrafLembaga(ctx.db,ctx.lembagaId,input.periode,hariIni,narator,ctx.now,{berbayar,akses,anggaranMs,sejak,gagalBeruntun:input.gagalBeruntun});
  return {diproses:h.dibuat,sisa:h.sisa,dikerjakanLain:h.dikerjakanLain,ditahan:h.ditahan,sejak:(sejak??now).toISOString(),gagalBeruntun:h.gagalBeruntun};
}

export const daftarLaporanQuery=z.object({periode:z.string().regex(periodePattern).optional()}).strict();

export async function daftarLaporan(ctx:Ctx,q:z.infer<typeof daftarLaporanQuery>) {
  wajibPengelola(ctx);
  const periode=q.periode??periodeDari(tanggalLokal(ctx.now(),ctx.zona));
  const r=await ctx.db.query(`SELECT l.id,l.murid_id AS "muridId",m.nama AS "muridNama",l.periode,l.status,l.sumber_evaluasi AS "sumberEvaluasi",
      l.data->'kehadiran' AS kehadiran,l.diubah_pada AS "diubahPada",l.disetujui_pada AS "disetujuiPada"
    FROM laporan_bulanan l JOIN murid m ON m.lembaga_id=l.lembaga_id AND m.id=l.murid_id
    WHERE l.lembaga_id=$1 AND l.periode=$2 ORDER BY m.nama,l.id`,[ctx.lembagaId,periode]);
  return r.rows;
}

export async function bacaLaporan(db:Queryable,lembagaId:string,id:string,filter:{waliId?:string;hanyaDisetujui?:boolean}={}) {
  const r=await db.query(`SELECT l.id,l.murid_id AS "muridId",l.periode,l.status,l.data,l.evaluasi,l.sumber_evaluasi AS "sumberEvaluasi",
      l.disetujui_pada AS "disetujuiPada",lb.nama AS "lembagaNama",lb.kota AS "lembagaKota"
    FROM laporan_bulanan l JOIN murid m ON m.lembaga_id=l.lembaga_id AND m.id=l.murid_id JOIN lembaga lb ON lb.id=l.lembaga_id
    WHERE l.lembaga_id=$1 AND l.id=$2 AND ($3::uuid IS NULL OR m.wali_id=$3) AND (NOT $4::boolean OR l.status='disetujui')`,
    [lembagaId,id,filter.waliId??null,filter.hanyaDisetujui===true]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/**
 * With `publicAppUrl`, also the guardian to send the report to: their WhatsApp number and the
 * report's address on their parent page (it opens there once the report is approved).
 */
export async function detailLaporan(ctx:Ctx,id:string,publicAppUrl?:string) {
  wajibPengelola(ctx);
  const l=await bacaLaporan(ctx.db,ctx.lembagaId,id);
  if(!publicAppUrl)return l;
  const w=(await ctx.db.query<{nama:string;msisdn:string;token:string}>(`SELECT w.nama,w.msisdn,w.token_portal AS token FROM laporan_bulanan l
    JOIN murid m ON m.lembaga_id=l.lembaga_id AND m.id=l.murid_id JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
    WHERE l.lembaga_id=$1 AND l.id=$2`,[ctx.lembagaId,id])).rows[0];
  return {...l,wali:w?{nama:w.nama,msisdn:w.msisdn,tautanLaporan:`${tautanPortal(publicAppUrl,w.token)}/laporan/${id}`}:null};
}

export const ubahLaporanInput=z.object({evaluasi:z.string().trim().min(1).max(3000)}).strict();

export async function ubahLaporan(ctx:Ctx,id:string,input:z.infer<typeof ubahLaporanInput>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`UPDATE laporan_bulanan SET evaluasi=$3,sumber_evaluasi='manual',diubah_pada=now() WHERE lembaga_id=$1 AND id=$2 AND status='draf' RETURNING id`,
    [ctx.lembagaId,id,input.evaluasi]);
  if(!r.rowCount){await bacaLaporan(ctx.db,ctx.lembagaId,id);throw new AppError(409,'LAPORAN_SUDAH_DISETUJUI');}
  return {ok:true};
}

export const setujuiInput=z.object({ids:z.array(z.uuid()).min(1).max(500)}).strict();

export async function setujui(ctx:Ctx,input:z.infer<typeof setujuiInput>) {
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const r=await tx.query<Tersetujui>(`UPDATE laporan_bulanan SET status='disetujui',disetujui_oleh=$3,disetujui_pada=$4 WHERE lembaga_id=$1 AND id=ANY($2::uuid[]) AND status='draf'
      RETURNING id,murid_id AS "muridId",periode`,
      [ctx.lembagaId,input.ids,ctx.penggunaId,ctx.now()]);
    await catatPeristiwa(tx,ctx.lembagaId,'report.approved',peristiwaSetuju(r.rows,false),ctx.now());
    return {disetujui:r.rowCount};
  });
}

interface Tersetujui { id:string; muridId:string; periode:string }
const peristiwaSetuju=(r:Tersetujui[],automatic:boolean)=>r.map(l=>({report_id:l.id,student_id:l.muridId,period:l.periode,automatic}));

/** Time for one institution before the next one gets its turn: enough for the circuit breaker's three slow failures. */
const ANGGARAN_LEMBAGA_MS=100_000;

/**
 * Worker: on days 1–3 of each month, last month's drafts for all institutions; and auto-approve those not
 * reviewed within 48 hours. Every institution gets a turn of limited time per round. What does not fit stays
 * in `laporan_tertunda` and is finished in later rounds, also after day 3. `lanjut`: some ran out of time, so
 * the next round should follow soon. `jam`: see buatDrafLembaga; one round can take much longer than an institution's turn.
 */
export async function jalankanLaporan(db:Db,jam:()=>Date,narator:Narator,berbayar=false,akses:AksesKunci={},opsi:{anggaranMs?:number;berhenti?:()=>boolean}={}) {
  const l=await db.query<{id:string;zona:ZonaWaktu;laporan_otomatis:boolean;tertunda:Array<{periode:string;gagalBeruntun:number}>}>(`SELECT id,zona_waktu AS zona,laporan_otomatis,
    COALESCE((SELECT json_agg(json_build_object('periode',t.periode,'gagalBeruntun',t.gagal_beruntun) ORDER BY t.periode) FROM laporan_tertunda t WHERE t.lembaga_id=lembaga.id),'[]') AS tertunda FROM lembaga`);
  let draf=0,otomatis=0,lanjut=false;
  const now=jam();
  // Approvals first: they are quick and must not wait for the writing.
  for(const x of l.rows.filter(x=>x.laporan_otomatis)){
    // Only months that have ended: a current-month (preview) draft is never sent automatically.
    otomatis+=await withTransaction(db,async tx=>{
      const r=await tx.query<Tersetujui>(`UPDATE laporan_bulanan SET status='disetujui',disetujui_pada=$2 WHERE lembaga_id=$1 AND status='draf' AND dibuat_pada<$3 AND periode<$4
        RETURNING id,murid_id AS "muridId",periode`,[x.id,now,new Date(now.getTime()-48*3600_000),periodeDari(tanggalLokal(now,x.zona))]);
      await catatPeristiwa(tx,x.id,'report.approved',peristiwaSetuju(r.rows,true),now);
      return r.rowCount??0;
    });
  }
  for(const x of l.rows){
    if(opsi.berhenti?.())break;
    const hariIni=tanggalLokal(jam(),x.zona),bulanLalu=periodeSebelumnya(periodeDari(hariIni));
    const giliran=[...x.tertunda];
    if(Number(hariIni.slice(8,10))<=3&&!giliran.some(g=>g.periode===bulanLalu))giliran.push({periode:bulanLalu,gagalBeruntun:0});
    for(const g of giliran){
      const kunci=[x.id,g.periode];
      try {
        // Per student, not per institution: an unfinished round is continued without overwriting drafts that already exist.
        const dasar={hanyaBaru:true,berbayar,akses};
        // Written down before the work: a worker that dies on day 3 still finishes on day 4.
        if((await muridUntukDraf(db,x.id,g.periode,hariIni,dasar)).length)
          await db.query('INSERT INTO laporan_tertunda(lembaga_id,periode) VALUES ($1,$2) ON CONFLICT DO NOTHING',kunci);
        const h=await buatDrafLembaga(db,x.id,g.periode,hariIni,narator,jam,{...dasar,gagalBeruntun:g.gagalBeruntun,anggaranMs:opsi.anggaranMs??ANGGARAN_LEMBAGA_MS,berhenti:opsi.berhenti});
        draf+=h.dibuat;
        if(h.sisa)lanjut=true;
        if(h.sisa+h.dikerjakanLain+h.gagal===0)await db.query('DELETE FROM laporan_tertunda WHERE lembaga_id=$1 AND periode=$2',kunci);
        else await db.query('UPDATE laporan_tertunda SET gagal_beruntun=$3 WHERE lembaga_id=$1 AND periode=$2',[...kunci,h.gagalBeruntun]);
      } catch(e) {console.error('laporan gagal',x.id,(e as Error).message);}
    }
  }
  return {draf,otomatis,lanjut};
}

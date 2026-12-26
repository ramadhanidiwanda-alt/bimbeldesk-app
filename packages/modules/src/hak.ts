import type { Queryable } from '../../database/src/client.js';
import { AppError } from './errors.js';

/*
 * What each plan allows (decision 0006).
 *
 * Three plans, held by the OWNER ACCOUNT; an institution's plan is its owner's plan (decision
 * 0004: branches are institutions owned by one account). The plan is derived from hak_paket, the
 * append-only grants (decision 0003), and never stored:
 *
 *   - Pro counts until its last end (`sampai`) plus MASA_TENGGANG_HARI days of grace.
 *   - The lifetime seat never ends.
 *   - Pro outranks the lifetime seat while it runs, because it allows more; when it ends the
 *     account falls back to the lifetime seat, not to the free plan.
 *
 * Everything here applies only with billing on (BILLING_ENABLED, ApiOptions.berbayar /
 * WorkerDeps.berbayar). With billing off callers do not consult it and nothing is limited.
 *
 * Soft limits: reaching a limit, or Pro ending, never deletes or locks data. Only adding (or
 * re-activating) a student or a team member past the cap, and creating an institution past the
 * plan's count, or uploading a file past the plan's storage, are refused. Demo institutions are
 * never limited by the student, team and storage caps.
 */

export type JenisPaket='gratis'|'seumur_hidup'|'pro';

export interface BatasPaket {
  /** Institutions (branches included) the owner account may own. */
  lembaga:number;
  /** Active students per institution; null = unlimited. */
  muridAktif:number|null;
  /** Active admin and tutor memberships per institution, the owner not counted; null = unlimited. */
  tim:number|null;
  /** Active gradebook classes per institution (nilai.ts); null = unlimited. Their rosters do not count as students. */
  kelasNilai:number|null;
  /** Automatic WhatsApp to guardians, tutors and the owner (reminders, receipts, reports, summaries). */
  waOtomatis:boolean;
  /**
   * Bytes of uploads (question images, activity photos, transfer proofs) over all institutions of the
   * owner account together. Every plan has a cap, because stored files cost money every month.
   */
  penyimpanan:number;
  /** Tryout AI actions free each calendar month; 0 = credit or the institution's own key only. Report paragraphs have no free allowance on any plan. */
  aiGratisBulanan:number;
  /** Tryout AI actions per local day, free or paid. */
  aiHarian:number;
  /** Own logo (built: logo.ts), export, priority support, own domain, storefront (not built yet). */
  premium:boolean;
}

export const BATAS_PAKET:Readonly<Record<JenisPaket,BatasPaket>>={
  gratis:{lembaga:1,muridAktif:15,tim:1,kelasNilai:1,waOtomatis:false,penyimpanan:200*1024**2,aiGratisBulanan:10,aiHarian:5,premium:false},
  seumur_hidup:{lembaga:3,muridAktif:null,tim:null,kelasNilai:null,waOtomatis:true,penyimpanan:2*1024**3,aiGratisBulanan:0,aiHarian:30,premium:false},
  pro:{lembaga:20,muridAktif:null,tim:null,kelasNilai:null,waOtomatis:true,penyimpanan:10*1024**3,aiGratisBulanan:100,aiHarian:100,premium:true},
};

/** Pro keeps working this many days after its end date. */
export const MASA_TENGGANG_HARI=3;
const TENGGANG_MS=MASA_TENGGANG_HARI*86_400_000;

export interface PaketEfektif {
  jenis:JenisPaket;
  /** Pro only: when the paid period ends (ISO). */
  sampai:string|null;
  /** Pro only: `sampai` plus the grace period (ISO). Pro stops counting at this instant. */
  tenggangSampai:string|null;
  /** Pro only: the paid period has ended and the grace period is running. */
  dalamTenggang:boolean;
  batas:BatasPaket;
}

const efektif=(jenis:JenisPaket,sampai:Date|null=null,now?:Date):PaketEfektif=>({
  jenis,
  sampai:sampai?.toISOString()??null,
  tenggangSampai:sampai?new Date(sampai.getTime()+TENGGANG_MS).toISOString():null,
  dalamTenggang:!!sampai&&!!now&&now>=sampai,
  batas:BATAS_PAKET[jenis],
});

/** The account's plan at `now`. */
export async function paketEfektifPemilik(db:Queryable,penggunaId:string,now:Date):Promise<PaketEfektif> {
  const r=await db.query<{seumur:boolean|null;sampai:Date|null}>(`SELECT bool_or(jenis='seumur_hidup') AS seumur,max(sampai) FILTER (WHERE jenis='pro') AS sampai
    FROM hak_paket WHERE pengguna_id=$1`,[penggunaId]);
  const b=r.rows[0];
  if(b?.sampai&&now.getTime()<b.sampai.getTime()+TENGGANG_MS)return efektif('pro',b.sampai,now);
  if(b?.seumur)return efektif('seumur_hidup');
  return efektif('gratis');
}

/** The owner account of an institution, or null (never expected: every institution has one). */
export async function pemilikLembaga(db:Queryable,lembagaId:string):Promise<string|null> {
  const r=await db.query<{pengguna_id:string}>(`SELECT pengguna_id FROM keanggotaan WHERE lembaga_id=$1 AND peran='owner'`,[lembagaId]);
  return r.rows[0]?.pengguna_id??null;
}

/** An institution's plan: its owner's plan. */
export async function paketEfektifLembaga(db:Queryable,lembagaId:string,now:Date):Promise<PaketEfektif> {
  const pemilik=await pemilikLembaga(db,lembagaId);
  return pemilik?paketEfektifPemilik(db,pemilik,now):efektif('gratis');
}

/** What counts against the per-institution caps right now. */
export async function pemakaianBatas(db:Queryable,lembagaId:string):Promise<{muridAktif:number;tim:number}> {
  const r=await db.query<{murid:number;tim:number}>(`SELECT
      (SELECT count(*)::int FROM murid WHERE lembaga_id=$1 AND aktif) AS murid,
      (SELECT count(*)::int FROM keanggotaan WHERE lembaga_id=$1 AND aktif AND peran<>'owner') AS tim`,[lembagaId]);
  return {muridAktif:r.rows[0]!.murid,tim:r.rows[0]!.tim};
}

/**
 * Since when the account has held automatic WhatsApp without a break: the start of the run of
 * grants (Pro periods with their grace, the lifetime seat) that covers `now`. The scheduler only
 * turns events from this instant on into messages, so a plan that comes back never sends what
 * happened while it was away. Null when no grant covers `now`.
 */
export async function waOtomatisSejak(db:Queryable,penggunaId:string,now:Date):Promise<Date|null> {
  const r=await db.query<{mulai:Date;sampai:Date|null}>(`SELECT mulai,sampai FROM hak_paket WHERE pengguna_id=$1 ORDER BY mulai,id`,[penggunaId]);
  let awal:number|null=null,akhir=-Infinity;
  const t=now.getTime();
  for(const h of r.rows){
    const m=h.mulai.getTime(),s=h.sampai?h.sampai.getTime()+TENGGANG_MS:Infinity;
    if(awal===null||m>akhir){
      if(awal!==null&&awal<=t&&t<akhir)return new Date(awal);
      awal=m;akhir=s;
    }else akhir=Math.max(akhir,s);
  }
  return awal!==null&&awal<=t&&t<akhir?new Date(awal):null;
}

// ---------- Enforcement (callers check `berbayar` first) ----------

/** Serialises cap checks per institution, so two parallel requests can't both pass a cap. */
const kunciBatas=(tx:Queryable,lembagaId:string)=>tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`batas:${lembagaId}`]);

interface Tempat { lembagaId:string; demo:boolean; now:Date; }

/**
 * Inside the caller's transaction: refuses (403 BATAS_MURID {batas, paket, sisa, diminta}) when
 * making `tambah` more students active would pass the plan's cap; `sisa` is how many more the plan
 * allows. Takes the per-institution lock, held until the caller commits. Returns `sisa` (null = no cap).
 */
export async function wajibMuatMurid(tx:Queryable,t:Tempat,tambah:number):Promise<number|null> {
  if(t.demo)return null;
  await kunciBatas(tx,t.lembagaId);
  const p=await paketEfektifLembaga(tx,t.lembagaId,t.now);
  const batas=p.batas.muridAktif;
  if(batas===null)return null;
  const {muridAktif}=await pemakaianBatas(tx,t.lembagaId);
  const sisa=Math.max(0,batas-muridAktif);
  if(tambah>sisa)throw new AppError(403,'BATAS_MURID',{batas,paket:p.jenis,sisa,diminta:tambah});
  return sisa;
}

/** Like wajibMuatMurid, for one more active admin or tutor (403 BATAS_TIM {batas, paket}). */
export async function wajibMuatTim(tx:Queryable,t:Tempat):Promise<void> {
  if(t.demo)return;
  await kunciBatas(tx,t.lembagaId);
  const p=await paketEfektifLembaga(tx,t.lembagaId,t.now);
  const batas=p.batas.tim;
  if(batas===null)return;
  if((await pemakaianBatas(tx,t.lembagaId)).tim>=batas)throw new AppError(403,'BATAS_TIM',{batas,paket:p.jenis});
}

/** Like wajibMuatTim, for one more active gradebook class (403 BATAS_KELAS_NILAI {batas, paket}). */
export async function wajibMuatKelasNilai(tx:Queryable,t:Tempat):Promise<void> {
  if(t.demo)return;
  await kunciBatas(tx,t.lembagaId);
  const p=await paketEfektifLembaga(tx,t.lembagaId,t.now);
  const batas=p.batas.kelasNilai;
  if(batas===null)return;
  const n=(await tx.query<{n:number}>('SELECT count(*)::int AS n FROM kelas_nilai WHERE lembaga_id=$1 AND aktif',[t.lembagaId])).rows[0]!.n;
  if(n>=batas)throw new AppError(403,'BATAS_KELAS_NILAI',{batas,paket:p.jenis});
}

/**
 * Bytes stored by all institutions the account owns, demos aside. Logos are left out: one small file per
 * institution, replaced in place. A photo moved to R2 before its size was recorded (migration 0042) counts as 0.
 */
export async function penyimpananTerpakai(db:Queryable,penggunaId:string):Promise<number> {
  const r=await db.query<{n:string}>(`WITH milik AS (SELECT k.lembaga_id AS id FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id
      WHERE k.pengguna_id=$1 AND k.peran='owner' AND NOT l.demo)
    SELECT (SELECT coalesce(sum(octet_length(isi)),0) FROM gambar_soal WHERE lembaga_id IN (SELECT id FROM milik))
      +(SELECT coalesce(sum(coalesce(ukuran,octet_length(isi))),0) FROM foto_kegiatan WHERE lembaga_id IN (SELECT id FROM milik))
      +(SELECT coalesce(sum(octet_length(isi)),0) FROM bukti_pembayaran WHERE lembaga_id IN (SELECT id FROM milik)) AS n`,[penggunaId]);
  return Number(r.rows[0]!.n);
}

/**
 * Refuses (403 BATAS_PENYIMPANAN {batas, paket, terpakai}) an upload of `ukuran` bytes that would pass the
 * plan's storage. Call it last before the insert, inside the same transaction: the lock is per owner
 * account, because the cap is shared by all its institutions. Existing files are never touched.
 */
export async function wajibMuatBerkas(tx:Queryable,t:Tempat,ukuran:number):Promise<void> {
  if(t.demo)return;
  const pemilik=await pemilikLembaga(tx,t.lembagaId);
  if(!pemilik)return;
  const p=await paketEfektifPemilik(tx,pemilik,t.now);
  const batas=p.batas.penyimpanan;
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`penyimpanan:${pemilik}`]);
  const terpakai=await penyimpananTerpakai(tx,pemilik);
  if(terpakai+ukuran>batas)throw new AppError(403,'BATAS_PENYIMPANAN',{batas,paket:p.jenis,terpakai});
}

/** Students the plan still allows, for a preview (no lock); null = no cap. */
export async function sisaMurid(db:Queryable,t:Tempat):Promise<{batas:number;sisa:number;paket:JenisPaket}|null> {
  if(t.demo)return null;
  const p=await paketEfektifLembaga(db,t.lembagaId,t.now);
  if(p.batas.muridAktif===null)return null;
  const {muridAktif}=await pemakaianBatas(db,t.lembagaId);
  return {batas:p.batas.muridAktif,sisa:Math.max(0,p.batas.muridAktif-muridAktif),paket:p.jenis};
}

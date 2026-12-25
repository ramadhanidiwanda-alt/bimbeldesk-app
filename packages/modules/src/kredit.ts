import { z } from 'zod';
import { instanLokal,periodeDari,tanggalLokal,type ZonaWaktu } from '../../shared/src/time.js';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { paketEfektifLembaga } from './hak.js';

/*
 * Credits for AI (decision 0006 §2).
 *
 * - Free allowance: with billing on, the first BATAS_PAKET[plan].aiGratisBulanan tryout AI uses
 *   of each calendar month (in the institution's time zone) are free; the plan is the
 *   institution's owner's (hak.ts). They are counted from pemakaian_ai, so they need no ledger
 *   rows and "reset" on the 1st by themselves. A use that failed does not count. Report
 *   paragraphs have no free allowance on any plan: they run on credit only, else the template.
 * - Above the allowance a use costs BIAYA[jenis] credits. The balance is SUM(jumlah) over
 *   the append-only ledger mutasi_kredit; it is never stored.
 * - Debit, then refund: the cost is written to the ledger when the use is reserved, before
 *   the (slow) model call, under the same per-institution advisory lock as the daily cap, so
 *   parallel requests can never overspend. If the call fails, a refund row gives the credit
 *   back. Both steps are plain inserts, so the ledger stays append-only.
 * - The daily cap on tryout AI (BATAS_PAKET[plan].aiHarian with billing on) is an abuse ceiling
 *   on the shared API key, for free and paid uses alike. The report paragraph is not capped per
 *   day: it runs for every student at the start of a month and is limited by credit only.
 * - Demo institutions keep their small allowances (GRATIS_DEMO, GRATIS_LAPORAN_DEMO, BATAS_DEMO)
 *   whatever the plan, and can never receive credit.
 *
 * - The institution's own key (BYOK, ai.ts; `kunci_sendiri`): recorded, but no credit, no free allowance
 *   and no place in the plan's daily cap. Only the abuse ceilings BATAS_SENDIRI apply, on every plan.
 *
 * Feature flag: all of this applies only when billing is on (BILLING_ENABLED=true, passed in
 * as `berbayar`). When off, AI keeps its earlier behaviour: the daily tryout cap BATAS_HARIAN is
 * the only limit, and the report paragraph is not metered at all.
 */
export type JenisAi='buat'|'rapikan'|'pembahasan'|'laporan'|'rapor';

/** Credits per AI use. PLACEHOLDERS until the cost per call is measured (decision 0006, "Numbers still to measure"). */
export const BIAYA:Readonly<Record<JenisAi,number>>={buat:5,rapikan:3,pembahasan:1,laporan:1,rapor:1};
/** Demo institutions: free AI uses per month (tryout, report paragraphs). They can never top up. */
export const GRATIS_DEMO=5,GRATIS_LAPORAN_DEMO=10;
/** A reserved use still open after this long belongs to a process that died mid-call: it is refunded. */
export const MENGGANTUNG_MS=15*60_000;
/** Tryout AI requests per local day with billing off (every plan has its own with billing on), and in the demo. */
export const BATAS_HARIAN=30,BATAS_DEMO=5;
/**
 * Uses per local day on an institution's own key: far above normal use, they stop a runaway loop or a
 * misused account from burning the owner's money and our server. Reports run for every student at once.
 */
export const BATAS_SENDIRI:Readonly<Record<KelompokGratis,number>>={soal:300,laporan:2000};

export type KelompokGratis='soal'|'laporan';
/** Monthly report paragraphs and report card descriptions are both written for a whole class at once, so they share one group. */
export const kelompokUntuk=(jenis:JenisAi):KelompokGratis=>jenis==='laporan'||jenis==='rapor'?'laporan':'soal';
/** The kinds of the 'laporan' group in SQL; keep equal to kelompokUntuk. */
const SQL_LAPORAN=`jenis IN ('laporan','rapor')`;

/** The AI rules for one institution: daily tryout cap and free uses per month for each group. */
export interface AturanAi { harian:number; gratis:Record<KelompokGratis,number>; }

/**
 * Billing off: the earlier behaviour (only the daily cap; everything free). Demo: the demo's
 * small numbers. Otherwise the plan of the institution's owner (hak.ts).
 */
export async function aturanAi(db:Queryable,lembagaId:string,demo:boolean,now:Date,berbayar:boolean):Promise<AturanAi> {
  if(demo)return {harian:BATAS_DEMO,gratis:{soal:GRATIS_DEMO,laporan:GRATIS_LAPORAN_DEMO}};
  if(!berbayar)return {harian:BATAS_HARIAN,gratis:{soal:Infinity,laporan:Infinity}};
  const {batas}=await paketEfektifLembaga(db,lembagaId,now);
  return {harian:batas.aiHarian,gratis:{soal:batas.aiGratisBulanan,laporan:0}};
}

/** The institution an AI use is for: from the request context, or from the worker's own query. */
export interface Pemakai { lembagaId:string; zona:ZonaWaktu; demo:boolean; penggunaId:string|null; now:Date; }
export const pemakaiDari=(ctx:Ctx):Pemakai=>({lembagaId:ctx.lembagaId,zona:ctx.zona,demo:ctx.demo,penggunaId:ctx.penggunaId,now:ctx.now()});

export interface Reservasi { id:number; lembagaId:string; gratis:boolean; biaya:number; }

const kunciLock=(lembagaId:string)=>`pemakaian_ai:${lembagaId}`;
const awalBulan=(now:Date,zona:ZonaWaktu)=>instanLokal(`${periodeDari(tanggalLokal(now,zona))}-01`,'00:00',zona);
const awalHari=(now:Date,zona:ZonaWaktu)=>instanLokal(tanggalLokal(now,zona),'00:00',zona);

export async function saldoKredit(db:Queryable,lembagaId:string):Promise<number> {
  const r=await db.query<{n:number}>('SELECT coalesce(sum(jumlah),0)::int AS n FROM mutasi_kredit WHERE lembaga_id=$1',[lembagaId]);
  return r.rows[0]?.n??0;
}

/** Free uses this month that were not lost to a failure (those still running count). */
export async function gratisTerpakai(db:Queryable,lembagaId:string,zona:ZonaWaktu,now:Date,kelompok:KelompokGratis='soal'):Promise<number> {
  const r=await db.query<{n:number}>(`SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1 AND gratis AND NOT kunci_sendiri AND NOT gagal AND pada>=$2
      AND (${SQL_LAPORAN})=$3`,[lembagaId,awalBulan(now,zona),kelompok==='laporan']);
  return r.rows[0]?.n??0;
}

/** Tryout AI requests today on our key, every outcome included (the abuse ceiling counts attempts). */
export async function soalHariIni(db:Queryable,lembagaId:string,zona:ZonaWaktu,now:Date):Promise<number> {
  const r=await db.query<{n:number}>(`SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1 AND NOT (${SQL_LAPORAN}) AND NOT kunci_sendiri AND pada>=$2`,[lembagaId,awalHari(now,zona)]);
  return r.rows[0]?.n??0;
}

/** Requests today on the institution's own key, every outcome included. */
export async function sendiriHariIni(db:Queryable,lembagaId:string,zona:ZonaWaktu,now:Date,kelompok:KelompokGratis='soal'):Promise<number> {
  const r=await db.query<{n:number}>(`SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1 AND kunci_sendiri AND (${SQL_LAPORAN})=$3 AND pada>=$2`,
    [lembagaId,awalHari(now,zona),kelompok==='laporan']);
  return r.rows[0]?.n??0;
}

/** Successful uses this month on the institution's own key, for its owner's information. */
export async function sendiriBulanIni(db:Queryable,lembagaId:string,zona:ZonaWaktu,now:Date):Promise<number> {
  const r=await db.query<{n:number}>('SELECT count(*)::int AS n FROM pemakaian_ai WHERE lembaga_id=$1 AND kunci_sendiri AND berhasil AND pada>=$2',[lembagaId,awalBulan(now,zona)]);
  return r.rows[0]?.n??0;
}

/**
 * Reserves one AI use: free while the monthly allowance lasts, otherwise paid by debiting its
 * cost now. Returns null when the institution can pay neither way (nothing is recorded).
 * With billing off (`berbayar` false) every use is free: only the daily cap applies.
 * `sendiri`: the institution's own key pays; the use is only recorded.
 * Throws 429 KUOTA_AI_HABIS when a use would pass the daily ceiling.
 */
export async function cadangkan(db:Db,p:Pemakai,jenis:JenisAi,berbayar:boolean,sendiri=false):Promise<Reservasi|null> {
  return withTransaction(db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[kunciLock(p.lembagaId)]);
    if(sendiri){
      const k=kelompokUntuk(jenis);
      if(await sendiriHariIni(tx,p.lembagaId,p.zona,p.now,k)>=BATAS_SENDIRI[k])throw new AppError(429,'KUOTA_AI_HABIS');
      const r=await tx.query<{id:number}>('INSERT INTO pemakaian_ai(lembaga_id,pengguna_id,jenis,berhasil,gratis,kunci_sendiri,pada) VALUES ($1,$2,$3,false,false,true,$4) RETURNING id',
        [p.lembagaId,p.penggunaId,jenis,p.now]);
      return {id:r.rows[0]!.id,lembagaId:p.lembagaId,gratis:false,biaya:0};
    }
    const aturan=await aturanAi(tx,p.lembagaId,p.demo,p.now,berbayar);
    if(kelompokUntuk(jenis)==='soal'&&await soalHariIni(tx,p.lembagaId,p.zona,p.now)>=aturan.harian)throw new AppError(429,'KUOTA_AI_HABIS');
    // Billing off: every use is free and only the daily cap applies.
    const kelompok=kelompokUntuk(jenis);
    const gratis=!berbayar||await gratisTerpakai(tx,p.lembagaId,p.zona,p.now,kelompok)<aturan.gratis[kelompok];
    const biaya=gratis?0:BIAYA[jenis];
    if(!gratis&&await saldoKredit(tx,p.lembagaId)<biaya)return null;
    const r=await tx.query<{id:number}>('INSERT INTO pemakaian_ai(lembaga_id,pengguna_id,jenis,berhasil,gratis,pada) VALUES ($1,$2,$3,false,$4,$5) RETURNING id',
      [p.lembagaId,p.penggunaId,jenis,gratis,p.now]);
    const id=r.rows[0]!.id;
    if(!gratis)await tx.query(`INSERT INTO mutasi_kredit(lembaga_id,jumlah,jenis,pemakaian_id,pada) VALUES ($1,$2,'pemakaian',$3,$4)`,[p.lembagaId,-biaya,id,p.now]);
    return {id,lembagaId:p.lembagaId,gratis,biaya};
  });
}

/**
 * Records the outcome of a reserved use. A failed use gives its free slot or its credit back.
 * The first outcome stands: when the clean-up below already closed the use, its refund stays and a late
 * success changes nothing. The institution then keeps the text and the credit; the loss is ours.
 * `now` is the real current time, not the start of a longer job, as for `cadangkan`: the clean-up goes by it.
 */
export async function selesaikan(db:Db,r:Reservasi,berhasil:boolean,now:Date):Promise<void> {
  await withTransaction(db,async tx=>{
    const u=await tx.query(`UPDATE pemakaian_ai SET ${berhasil?'berhasil':'gagal'}=true WHERE lembaga_id=$1 AND id=$2 AND NOT berhasil AND NOT gagal`,[r.lembagaId,r.id]);
    if(u.rowCount&&!berhasil&&r.biaya>0)await tx.query(`INSERT INTO mutasi_kredit(lembaga_id,jumlah,jenis,pemakaian_id,pada) VALUES ($1,$2,'pengembalian',$3,$4)
      ON CONFLICT (pemakaian_id,jenis) WHERE pemakaian_id IS NOT NULL DO NOTHING`,[r.lembagaId,r.biaya,r.id,now]);
  });
}

/**
 * Uses reserved but never finished (the process died during the model call) are marked failed and
 * their credit refunded. Runs from the worker; the refund's unique index makes it safe to repeat.
 */
export async function kembalikanMenggantung(db:Db,now:Date):Promise<number> {
  return withTransaction(db,async tx=>{
    const r=await tx.query<{id:number;lembaga_id:string}>(`UPDATE pemakaian_ai SET gagal=true
      WHERE NOT berhasil AND NOT gagal AND pada<$1 RETURNING id,lembaga_id`,[new Date(now.getTime()-MENGGANTUNG_MS)]);
    for(const u of r.rows)await tx.query(`INSERT INTO mutasi_kredit(lembaga_id,jumlah,jenis,pemakaian_id,pada)
        SELECT lembaga_id,-jumlah,'pengembalian',pemakaian_id,$3 FROM mutasi_kredit WHERE lembaga_id=$1 AND pemakaian_id=$2 AND jenis='pemakaian'
      ON CONFLICT (pemakaian_id,jenis) WHERE pemakaian_id IS NOT NULL DO NOTHING`,[u.lembaga_id,u.id,now]);
    return r.rowCount??0;
  });
}

/** The credit picture for one institution with billing on: balance and this month's free tryout allowance. */
export async function keadaanKredit(db:Queryable,lembagaId:string,zona:ZonaWaktu,demo:boolean,now:Date) {
  const [saldo,terpakai,aturan]=await Promise.all([saldoKredit(db,lembagaId),gratisTerpakai(db,lembagaId,zona,now),aturanAi(db,lembagaId,demo,now,true)]);
  const batas=aturan.gratis.soal;
  return {saldo,gratis:{batas,terpakai:Math.min(terpakai,batas),sisa:Math.max(0,batas-terpakai)}};
}

export type JenisMutasi='beli'|'tambah_manual'|'pemakaian'|'pengembalian'|'koreksi';
export interface BarisMutasi { id:number; jumlah:number; jenis:JenisMutasi; /** the AI action, for usage and refunds */ jenisAi:JenisAi|null; referensi:string|null; catatan:string|null; dicatatOleh:string|null; pada:string; }

export async function riwayatKredit(db:Queryable,lembagaId:string,batas=30):Promise<BarisMutasi[]> {
  const r=await db.query<BarisMutasi>(`SELECT m.id,m.jumlah,m.jenis,p.jenis AS "jenisAi",m.referensi,m.catatan,m.dicatat_oleh AS "dicatatOleh",m.pada
    FROM mutasi_kredit m LEFT JOIN pemakaian_ai p ON p.lembaga_id=m.lembaga_id AND p.id=m.pemakaian_id
    WHERE m.lembaga_id=$1 ORDER BY m.pada DESC,m.id DESC LIMIT $2`,[lembagaId,batas]);
  return r.rows;
}

/** GET /api/kredit: the current institution's credit state, for the owner and admins. */
export async function infoKredit(ctx:Ctx,berbayar:boolean) {
  wajibPengelola(ctx);
  const k=await keadaanKredit(ctx.db,ctx.lembagaId,ctx.zona,ctx.demo,ctx.now());
  return {berbayar,...k,biaya:BIAYA,bisaIsiUlang:!ctx.demo,riwayat:(await riwayatKredit(ctx.db,ctx.lembagaId)).map(({dicatatOleh:_,...b})=>b)};
}

// ---------- Adding credit: checkout and the platform operator ----------
// These run outside any institution's session (a payment webhook, the operator's command
// line), so they take the institution id as an argument. No HTTP route passes user input here.

export interface TambahKredit {
  lembagaId:string; jumlah:number; jenis:'beli'|'tambah_manual'|'koreksi';
  referensi?:string|null; catatan?:string|null; dicatatOleh?:string|null; now:Date;
}

/**
 * Appends a credit row inside the caller's transaction. `beli` and `tambah_manual` add credit;
 * `koreksi` may take it away but never below zero (409 SALDO_KURANG). Idempotent on `referensi`:
 * when that reference was already recorded, nothing is inserted and the result is false.
 * Demo institutions never receive credit (409 DEMO_TANPA_KREDIT); unknown institution: 404.
 */
export async function tambahKredit(tx:Queryable,o:TambahKredit):Promise<boolean> {
  if(!Number.isInteger(o.jumlah)||o.jumlah===0||Math.abs(o.jumlah)>1_000_000)throw new AppError(400,'INPUT_TIDAK_VALID',{jumlah:o.jumlah});
  if(o.jenis!=='koreksi'&&o.jumlah<0)throw new AppError(400,'INPUT_TIDAK_VALID',{jumlah:o.jumlah});
  if(o.jenis==='beli'&&!o.referensi?.trim())throw new AppError(400,'INPUT_TIDAK_VALID',{referensi:null});
  if(o.jenis!=='beli'&&!o.catatan?.trim())throw new AppError(400,'INPUT_TIDAK_VALID',{catatan:null});
  if(o.jenis==='tambah_manual'&&!o.dicatatOleh?.trim())throw new AppError(400,'INPUT_TIDAK_VALID',{dicatatOleh:null});
  const l=await lembagaUntukOperator(tx,o.lembagaId);
  if(l.demo)throw new AppError(409,'DEMO_TANPA_KREDIT');
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[kunciLock(l.id)]);
  if(o.jumlah<0){
    const saldo=await saldoKredit(tx,l.id);
    if(saldo+o.jumlah<0)throw new AppError(409,'SALDO_KURANG',{saldo});
  }
  const r=await tx.query(`INSERT INTO mutasi_kredit(lembaga_id,jumlah,jenis,referensi,catatan,dicatat_oleh,pada) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (referensi) WHERE referensi IS NOT NULL DO NOTHING`,
    [l.id,o.jumlah,o.jenis,o.referensi?.trim()||null,o.catatan?.trim()||null,o.dicatatOleh?.trim()||null,o.now]);
  return (r.rowCount??0)>0;
}

const uuid=z.uuid();

async function lembagaUntukOperator(db:Queryable,lembagaId:string) {
  if(!uuid.safeParse(lembagaId).success)throw notFound();
  const r=await db.query<{id:string;nama:string;demo:boolean;zona:ZonaWaktu}>('SELECT id,nama,demo,zona_waktu AS zona FROM lembaga WHERE id=$1',[lembagaId]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** What the operator's CLI accepts for `tambah` and `koreksi`. */
export const operatorInput=z.object({
  lembagaId:uuid,
  jumlah:z.number().int().min(-1_000_000).max(1_000_000).refine(n=>n!==0,'JUMLAH_NOL'),
  catatan:z.string().trim().min(3).max(300),
  referensi:z.string().trim().min(1).max(120).optional(),
  oleh:z.string().trim().min(1).max(80),
}).strict();

/** Operator: records a confirmed manual transfer (or a correction) and returns the new balance. */
export async function catatOperator(db:Db,jenis:'tambah_manual'|'koreksi',input:z.input<typeof operatorInput>,now:Date) {
  const i=operatorInput.parse(input);
  if(jenis==='tambah_manual'&&i.jumlah<0)throw new AppError(400,'INPUT_TIDAK_VALID',{jumlah:i.jumlah});
  return withTransaction(db,async tx=>{
    const baru=await tambahKredit(tx,{lembagaId:i.lembagaId,jumlah:i.jumlah,jenis,referensi:i.referensi??null,catatan:i.catatan,dicatatOleh:i.oleh,now});
    const l=await lembagaUntukOperator(tx,i.lembagaId);
    return {dicatat:baru,lembaga:l.nama,saldo:await saldoKredit(tx,l.id)};
  });
}

/** Balance and allowance of one institution, for the operator. */
export async function saldoUntukOperator(db:Db,lembagaId:string,now:Date) {
  const l=await lembagaUntukOperator(db,lembagaId);
  return {lembaga:l,...await keadaanKredit(db,l.id,l.zona,l.demo,now)};
}

export async function riwayatUntukOperator(db:Db,lembagaId:string,batas=50) {
  const l=await lembagaUntukOperator(db,lembagaId);
  return {lembaga:l,riwayat:await riwayatKredit(db,l.id,batas)};
}

/** Institutions where this email is a member (owner first), to find the id to top up. */
export async function cariLembagaDariEmail(db:Db,email:string) {
  const e=z.email().parse(email.trim().toLowerCase());
  const r=await db.query<{lembagaId:string;nama:string;peran:string;demo:boolean;aktif:boolean;pengguna:string}>(
    `SELECT l.id AS "lembagaId",l.nama,k.peran,l.demo,k.aktif,p.nama AS pengguna FROM pengguna p
      JOIN keanggotaan k ON k.pengguna_id=p.id JOIN lembaga l ON l.id=k.lembaga_id
      WHERE p.email=$1 ORDER BY (k.peran='owner') DESC,l.nama`,[e]);
  return r.rows;
}

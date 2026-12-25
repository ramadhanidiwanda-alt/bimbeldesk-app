import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import { tambahHari } from '../../shared/src/time.js';
import { tanggalZ } from './validasi.js';
import { AppError } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';
import { wujudkanSesi } from './jadwal.js';

/*
 * Indonesian national holidays (libur nasional) and collective leave days (cuti bersama), built in.
 *
 * Source: the joint decree of three ministers (SKB 3 Menteri) for each year, as published by the
 * Ministry of the State Secretariat:
 *   2026: SKB Nomor 1497 Tahun 2025, Nomor 2 Tahun 2025, Nomor 5 Tahun 2025 (signed 19 September 2025),
 *         https://www.setneg.go.id/baca/index/inilah_skb_3_menteri_libur_nasional_dan_cuti_bersama_2026
 *   2027: SKB signed 15 September 2026,
 *         https://setneg.go.id/baca/index/inilah_skb_3_menteri_libur_nasional_dan_cuti_bersama_2027
 * Checked 11 December 2026. The government can move a date by a new decree; update this list then.
 * A date we were not sure of would be left out rather than guessed. Names stay in Indonesian: they are
 * proper names of the days, shown as they appear on Indonesian calendars.
 */
export type JenisLibur='nasional'|'cuti_bersama';
export interface Libur { tanggal:string; nama:string; jenis:JenisLibur; }

const L=(tanggal:string,nama:string):Libur=>({tanggal,nama,jenis:'nasional'});
const C=(tanggal:string,nama:string):Libur=>({tanggal,nama,jenis:'cuti_bersama'});

export const LIBUR_NASIONAL:readonly Libur[]=[
  // 2026
  L('2026-01-01','Tahun Baru 2026 Masehi'),
  L('2026-01-16','Isra Mikraj Nabi Muhammad SAW'),
  C('2026-02-16','Cuti bersama Tahun Baru Imlek'),
  L('2026-02-17','Tahun Baru Imlek 2577 Kongzili'),
  C('2026-03-18','Cuti bersama Hari Suci Nyepi'),
  L('2026-03-19','Hari Suci Nyepi (Tahun Baru Saka 1948)'),
  C('2026-03-20','Cuti bersama Idulfitri'),
  L('2026-03-21','Idulfitri 1447 H'),
  L('2026-03-22','Idulfitri 1447 H'),
  C('2026-03-23','Cuti bersama Idulfitri'),
  C('2026-03-24','Cuti bersama Idulfitri'),
  L('2026-04-03','Wafat Yesus Kristus'),
  L('2026-04-05','Kebangkitan Yesus Kristus (Paskah)'),
  L('2026-05-01','Hari Buruh Internasional'),
  L('2026-05-14','Kenaikan Yesus Kristus'),
  C('2026-05-15','Cuti bersama Kenaikan Yesus Kristus'),
  L('2026-05-27','Iduladha 1447 H'),
  C('2026-05-28','Cuti bersama Iduladha'),
  L('2026-05-31','Hari Raya Waisak 2570 BE'),
  L('2026-06-01','Hari Lahir Pancasila'),
  L('2026-06-16','Tahun Baru Islam 1448 H'),
  L('2026-08-17','Hari Kemerdekaan Republik Indonesia'),
  L('2026-08-25','Maulid Nabi Muhammad SAW'),
  C('2026-12-24','Cuti bersama Natal'),
  L('2026-12-25','Hari Raya Natal'),
  // 2027
  L('2027-01-01','Tahun Baru 2027 Masehi'),
  L('2027-01-05','Isra Mikraj Nabi Muhammad SAW'),
  C('2027-02-05','Cuti bersama Tahun Baru Imlek'),
  L('2027-02-06','Tahun Baru Imlek 2578 Kongzili'),
  L('2027-03-08','Hari Suci Nyepi (Tahun Baru Saka 1949)'),
  C('2027-03-09','Cuti bersama Idulfitri'),
  L('2027-03-10','Idulfitri 1448 H'),
  L('2027-03-11','Idulfitri 1448 H'),
  C('2027-03-12','Cuti bersama Idulfitri'),
  C('2027-03-15','Cuti bersama Idulfitri'),
  C('2027-03-25','Cuti bersama Wafat Yesus Kristus'),
  L('2027-03-26','Wafat Yesus Kristus'),
  L('2027-03-28','Kebangkitan Yesus Kristus (Paskah)'),
  L('2027-05-01','Hari Buruh Internasional'),
  L('2027-05-06','Kenaikan Yesus Kristus'),
  L('2027-05-17','Iduladha 1448 H'),
  C('2027-05-18','Cuti bersama Iduladha'),
  C('2027-05-19','Cuti bersama Waisak'),
  L('2027-05-20','Hari Raya Waisak 2571 BE'),
  L('2027-06-01','Hari Lahir Pancasila'),
  L('2027-06-06','Tahun Baru Islam 1449 H'),
  L('2027-08-15','Maulid Nabi Muhammad SAW'),
  L('2027-08-17','Hari Kemerdekaan Republik Indonesia'),
  C('2027-12-24','Cuti bersama Natal'),
  L('2027-12-25','Hari Raya Natal'),
  // The Islamic calendar is shorter than the solar year: Isra Mikraj 1449 H falls in the same year.
  L('2027-12-26','Isra Mikraj Nabi Muhammad SAW'),
];

const PER_TANGGAL=new Map(LIBUR_NASIONAL.map(l=>[l.tanggal,l]));

/** The holiday on a date, or null. */
export const liburPada=(tanggal:string):Libur|null=>PER_TANGGAL.get(tanggal)??null;

/** Holidays between two dates, inclusive. */
export const liburAntara=(dari:string,sampai:string):Libur[]=>LIBUR_NASIONAL.filter(l=>l.tanggal>=dari&&l.tanggal<=sampai);

export type AturanLibur='tandai'|'lewati';

export async function aturanLibur(ctx:{db:Queryable;lembagaId:string}):Promise<AturanLibur> {
  const r=await ctx.db.query<{libur_nasional:AturanLibur}>('SELECT libur_nasional FROM lembaga WHERE id=$1',[ctx.lembagaId]);
  return r.rows[0]?.libur_nasional??'tandai';
}

/** GET /api/libur-nasional: the built-in list from a year back to the end of the list, and this institution's rule. */
export async function daftarLibur(ctx:Ctx) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  return {aturan:await aturanLibur(ctx),hariIni,libur:LIBUR_NASIONAL.filter(l=>l.tanggal>=tambahHari(hariIni,-365))};
}

export const batalkanLiburInput=z.object({tanggal:tanggalZ}).strict();

/**
 * Cancels every session on a holiday that has no attendance yet, creating the sessions of the
 * weekly classes for that date first so they can be cancelled. Sessions that already hold
 * attendance are left alone and counted: nothing recorded is ever removed (decision 0003).
 * Only for dates in the built-in list, from today up to 60 days ahead.
 */
export async function batalkanSesiLibur(ctx:Ctx,input:z.infer<typeof batalkanLiburInput>) {
  wajibPengelola(ctx);
  if(!liburPada(input.tanggal))throw new AppError(400,'BUKAN_HARI_LIBUR');
  const hariIni=hariIniLembaga(ctx);
  if(input.tanggal<hariIni||input.tanggal>tambahHari(hariIni,60))throw new AppError(400,'TANGGAL_DI_LUAR_JANGKAUAN');
  return withTransaction(ctx.db,async tx=>{
    await wujudkanSesi(tx,ctx.lembagaId,input.tanggal,{abaikanLibur:true});
    const r=await tx.query<{id:string;berisi:boolean}>(`SELECT s.id,EXISTS (SELECT 1 FROM kehadiran k WHERE k.sesi_id=s.id) AS berisi
      FROM sesi s WHERE s.lembaga_id=$1 AND s.tanggal=$2 AND s.dibatalkan_pada IS NULL AND s.jadwal_id IS NOT NULL FOR UPDATE`,[ctx.lembagaId,input.tanggal]);
    const batal=r.rows.filter(s=>!s.berisi).map(s=>s.id);
    if(batal.length)await tx.query('UPDATE sesi SET dibatalkan_pada=now() WHERE lembaga_id=$1 AND id=ANY($2::uuid[])',[ctx.lembagaId,batal]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'sesi.libur_dibatalkan',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({tanggal:input.tanggal,dibatalkan:batal.length})]);
    return {dibatalkan:batal.length,berisiAbsen:r.rows.length-batal.length};
  });
}

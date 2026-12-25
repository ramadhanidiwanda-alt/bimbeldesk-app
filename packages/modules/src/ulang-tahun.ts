import { z } from 'zod';
import type { Queryable } from '../../database/src/client.js';
import { tanggalSah } from '../../shared/src/time.js';
import type { Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';

/*
 * Students' birthdays. The birth date is optional. Someone born on 29 February celebrates on
 * 28 February in a year that has no 29th. The automatic WhatsApp greeting lives in whatsapp.ts
 * (trigger 'ulang_tahun', off by default); this file holds the shared date rule and the
 * "Birthdays today" list for the home screen.
 */

const kabisat=(y:number)=>(y%4===0&&y%100!==0)||y%400===0;

/**
 * SQL condition: the birth date in column `kolom` falls on `$n` (a local date, YYYY-MM-DD). Takes
 * one parameter, built with `paramUlangTahun`.
 */
export const syaratUlangTahun=(kolom:string,n:number)=>
  `(to_char(${kolom},'MM-DD')=$${n}::text OR ($${n}::text='02-28' AND to_char(${kolom},'MM-DD')='02-29' AND NOT $${n+1}::boolean))`;
/** The two parameters for `syaratUlangTahun`: month-day of the local date and whether its year is a leap year. */
export const paramUlangTahun=(hariIni:string):[string,boolean]=>[hariIni.slice(5),kabisat(Number(hariIni.slice(0,4)))];

/** Age reached on `hariIni` (local date). */
export function umurPada(tanggalLahir:string,hariIni:string):number {
  const umur=Number(hariIni.slice(0,4))-Number(tanggalLahir.slice(0,4));
  return hariIni.slice(5)<tanggalLahir.slice(5)&&!(tanggalLahir.slice(5)==='02-29'&&hariIni.slice(5)==='02-28')?umur-1:umur;
}

/** Optional birth date: a real calendar date, not in the future of any plausible use, or null to clear it. */
export const tanggalLahirZ=z.string().refine(s=>tanggalSah(s)&&s>='1900-01-01'&&s<='2100-12-31',{message:'TANGGAL_TIDAK_SAH'});

/**
 * A birth date from an imported file: YYYY-MM-DD, or day first (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY)
 * as Indonesian spreadsheets write it. Returns null when it can't be read.
 */
export function bacaTanggalLahir(teks:string):string|null {
  const t=teks.trim();
  let y:string,m:string,d:string;
  const iso=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const lokal=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if(iso)[y,m,d]=[iso[1]!,iso[2]!,iso[3]!];
  else if(lokal)[d,m,y]=[lokal[1]!,lokal[2]!,lokal[3]!];
  else return null;
  const hasil=`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  return tanggalLahirZ.safeParse(hasil).success?hasil:null;
}

/** Active students whose birthday is today. A tutor sees only students in their own classes or sessions. */
export async function ulangTahunHariIni(ctx:Ctx) {
  return daftarUlangTahun(ctx.db,ctx.lembagaId,hariIniLembaga(ctx),ctx.peran==='tutor'?ctx.penggunaId:null);
}

export async function daftarUlangTahun(db:Queryable,lembagaId:string,hariIni:string,tutorId:string|null=null) {
  const r=await db.query<{id:string;nama:string;tanggalLahir:string}>(`SELECT m.id,m.nama,m.tanggal_lahir AS "tanggalLahir" FROM murid m
    WHERE m.lembaga_id=$1 AND m.aktif AND m.tanggal_lahir IS NOT NULL AND m.tanggal_lahir<=$4::date AND ${syaratUlangTahun('m.tanggal_lahir',2)}
      AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM jadwal_murid jm JOIN jadwal j ON j.lembaga_id=jm.lembaga_id AND j.id=jm.jadwal_id AND j.aktif
          WHERE jm.lembaga_id=m.lembaga_id AND jm.murid_id=m.id AND j.tutor_id=$5)
        OR EXISTS (SELECT 1 FROM sesi_murid sm JOIN sesi s ON s.lembaga_id=sm.lembaga_id AND s.id=sm.sesi_id
          WHERE sm.lembaga_id=m.lembaga_id AND sm.murid_id=m.id AND s.tutor_id=$5 AND s.tanggal>=$4::date-30))
    ORDER BY m.nama`,[lembagaId,...paramUlangTahun(hariIni),hariIni,tutorId]);
  return r.rows.map(m=>({id:m.id,nama:m.nama,umur:umurPada(m.tanggalLahir,hariIni)}));
}

import { z } from 'zod';

/*
 * Invoice discounts: one per invoice, fixed when the invoice is issued (decision 0003), with a
 * type that says why. Shared by the invoice and package modules (kept apart so the package
 * module doesn't depend on the invoice module).
 */
export const JENIS_DISKON=['saudara','promo','beasiswa','lain'] as const;
export type JenisDiskon=typeof JENIS_DISKON[number];

/** A discount as entered: a fixed rupiah amount or a percentage, with a type and a note. */
export const diskonZ=z.object({
  diskon:z.number().int().min(0).max(1_000_000_000).default(0),
  /** Alternative to a fixed discount: percent 0–100 (2 decimals), rounded to the nearest rupiah. */
  diskonPersen:z.number().min(0).max(100).optional(),
  catatanDiskon:z.string().trim().max(120).optional(),
  jenisDiskon:z.enum(JENIS_DISKON).optional(),
}).strict().refine(v=>!(v.diskonPersen!==undefined&&v.diskonPersen>0&&v.diskon>0),{message:'DISKON_GANDA',path:['diskonPersen']});
export type DiskonMasuk=z.infer<typeof diskonZ>;

/**
 * The rupiah discount on `jumlah`. A percentage is computed in integers, so rounding doesn't
 * depend on floats. No discount -> no type and no note, so an invoice never says "scholarship"
 * for Rp0.
 */
export function hitungDiskon(jumlah:number,v:{diskon?:number;diskonPersen?:number;catatanDiskon?:string;jenisDiskon?:JenisDiskon}) {
  let diskon=v.diskon??0,catatanDiskon=v.catatanDiskon;
  if(v.diskonPersen!==undefined&&v.diskonPersen>0){
    const basisPoin=Math.round(v.diskonPersen*100);
    diskon=Math.floor((jumlah*basisPoin+5000)/10000);
    catatanDiskon=v.catatanDiskon||`diskon ${v.diskonPersen}%`;
  }
  return {diskon,catatanDiskon:diskon>0?catatanDiskon:undefined,jenisDiskon:diskon>0?v.jenisDiskon:undefined};
}

import { z } from 'zod';
import { withTransaction,type Queryable } from '../../database/src/client.js';
import type { BahasaTeks } from '../../shared/src/time.js';
import type { Ctx } from './context.js';

/*
 * Two languages: 'en' and 'id'. The UI follows the user (default 'en');
 * everything facing guardians follows the institution (`bahasa_wali`, default 'id').
 */
export type Bahasa=BahasaTeks;
export const BAHASA=['en','id'] as const;
export const bahasaSchema=z.enum(BAHASA);

export const ubahSayaSchema=z.object({
  bahasa:bahasaSchema.optional(),
  /** The person's own display name (greeting, account menu, team list). Same limits as at sign-up. */
  nama:z.string().trim().min(1).max(120).optional(),
}).strict().refine(v=>v.bahasa!==undefined||v.nama!==undefined,{message:'KOSONG'});

/** A user changes their own UI language and/or display name. A name change is audited in the open institution. */
export async function ubahSaya(ctx:Ctx,input:z.infer<typeof ubahSayaSchema>) {
  // The name and its audit row land together or not at all. The old and new names stay out of the log (personal data).
  await withTransaction(ctx.db,async tx=>{
    await tx.query('UPDATE pengguna SET bahasa=COALESCE($2,bahasa),nama=COALESCE($3,nama) WHERE id=$1',
      [ctx.penggunaId,input.bahasa??null,input.nama??null]);
    if(input.nama!==undefined)await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi) VALUES ($1,$2,'pengguna.nama_diubah')`,[ctx.lembagaId,ctx.penggunaId]);
  });
  return {ok:true};
}

/** UI language of the institution's owner (for messages to staff who aren't registered users). */
export async function bahasaOwner(db:Queryable,lembagaId:string):Promise<Bahasa> {
  const r=await db.query<{bahasa:Bahasa}>(`SELECT p.bahasa FROM keanggotaan k JOIN pengguna p ON p.id=k.pengguna_id
    WHERE k.lembaga_id=$1 AND k.peran='owner' ORDER BY k.aktif DESC,p.id ASC LIMIT 1`,[lembagaId]);
  return r.rows[0]?.bahasa??'en';
}

/** Language for everything facing guardians in this institution. */
export async function bahasaWaliLembaga(db:Queryable,lembagaId:string):Promise<Bahasa> {
  return (await db.query<{b:Bahasa}>('SELECT bahasa_wali AS b FROM lembaga WHERE id=$1',[lembagaId])).rows[0]?.b??'id';
}

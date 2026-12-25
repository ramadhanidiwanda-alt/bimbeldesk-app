import { z } from 'zod';
import type { Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { paketEfektifLembaga } from './hak.js';

/*
 * The institution's own logo, shown on the parent page, receipts and reports instead of the
 * initials avatar. A Pro extra (decision 0006, BatasPaket.premium): with billing on, only an
 * institution on Pro may upload one, and it is shown only while Pro (or its grace) runs. When
 * Pro ends nothing is deleted: the logo is simply not shown until Pro comes back. With billing
 * off every institution may use it, like every other Pro limit. Demo institutions keep the full
 * product.
 *
 * Stored like question images (gambar-soal.ts): bytes in the database, the file signature is
 * checked (not just the label), raster formats only. A new upload replaces the old logo and gets
 * a new `versi`, which the web puts in the image URL so caches never show a stale logo.
 */
export const BATAS_UKURAN_LOGO=512*1024;

export const logoInput=z.object({dataUrl:z.string().max(800_000)}).strict();

export interface OpsiLogo { berbayar?:boolean; }

function cekGambar(buf:Buffer):'image/jpeg'|'image/png'|'image/webp'|null {
  if(buf.length>=3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff)return 'image/jpeg';
  if(buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))return 'image/png';
  if(buf.length>=12&&buf.subarray(0,4).toString('ascii')==='RIFF'&&buf.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
  return null;
}

/** Whether the institution's plan allows its own logo right now. */
export async function logoDiizinkan(db:Queryable,l:{lembagaId:string;demo:boolean},now:Date,opsi:OpsiLogo):Promise<boolean> {
  if(!opsi.berbayar||l.demo)return true;
  return (await paketEfektifLembaga(db,l.lembagaId,now)).batas.premium;
}

/** The version of the logo to show, or null (no logo, or the plan does not include it now). */
export async function versiLogoTampil(db:Queryable,lembagaId:string,now:Date,opsi:OpsiLogo):Promise<string|null> {
  const r=await db.query<{versi:string;demo:boolean}>('SELECT g.versi,l.demo FROM logo_lembaga g JOIN lembaga l ON l.id=g.lembaga_id WHERE g.lembaga_id=$1',[lembagaId]);
  const row=r.rows[0];
  if(!row)return null;
  return await logoDiizinkan(db,{lembagaId,demo:row.demo},now,opsi)?row.versi:null;
}

/** For the signed-in app: the stored logo (if any), whether it is shown, and whether the plan allows uploading. */
export async function infoLogo(ctx:Ctx,opsi:OpsiLogo) {
  const r=await ctx.db.query<{versi:string}>('SELECT versi FROM logo_lembaga WHERE lembaga_id=$1',[ctx.lembagaId]);
  const boleh=await logoDiizinkan(ctx.db,ctx,ctx.now(),opsi);
  const versi=r.rows[0]?.versi??null;
  return {versi,tampil:versi!==null&&boleh,boleh};
}

export async function unggahLogo(ctx:Ctx,input:z.infer<typeof logoInput>,opsi:OpsiLogo) {
  wajibOwner(ctx);
  if(!await logoDiizinkan(ctx.db,ctx,ctx.now(),opsi))throw new AppError(403,'FITUR_PRO');
  const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(input.dataUrl);
  if(!m)throw new AppError(400,'LOGO_TIDAK_SAH');
  const isi=Buffer.from(m[2]!,'base64');
  if(isi.length===0)throw new AppError(400,'LOGO_TIDAK_SAH');
  if(isi.length>BATAS_UKURAN_LOGO)throw new AppError(400,'LOGO_TERLALU_BESAR');
  const mime=cekGambar(isi);
  if(!mime)throw new AppError(400,'LOGO_TIDAK_SAH');
  const r=await ctx.db.query<{versi:string}>(`INSERT INTO logo_lembaga(lembaga_id,mime,isi,diunggah_oleh,diunggah_pada) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (lembaga_id) DO UPDATE SET versi=gen_random_uuid(),mime=EXCLUDED.mime,isi=EXCLUDED.isi,diunggah_oleh=EXCLUDED.diunggah_oleh,diunggah_pada=EXCLUDED.diunggah_pada
    RETURNING versi`,[ctx.lembagaId,mime,isi,ctx.penggunaId,ctx.now()]);
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'logo.diunggah',$3)`,
    [ctx.lembagaId,ctx.penggunaId,JSON.stringify({mime,ukuran:isi.length})]);
  return {versi:r.rows[0]!.versi};
}

export async function hapusLogo(ctx:Ctx) {
  wajibOwner(ctx);
  const r=await ctx.db.query('DELETE FROM logo_lembaga WHERE lembaga_id=$1',[ctx.lembagaId]);
  if(r.rowCount)await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'logo.dihapus','{}')`,[ctx.lembagaId,ctx.penggunaId]);
  return {ok:true};
}

/** The logo bytes for staff of the institution (always, so Settings can show a logo the plan currently hides); null = none. */
export async function ambilLogo(ctx:Ctx):Promise<{mime:string;isi:Buffer}|null> {
  const r=await ctx.db.query<{mime:string;isi:Buffer}>('SELECT mime,isi FROM logo_lembaga WHERE lembaga_id=$1',[ctx.lembagaId]);
  return r.rows[0]??null;
}

/** The logo bytes for a parent page, only while the plan shows it. */
export async function ambilLogoPublik(db:Queryable,lembagaId:string,now:Date,opsi:OpsiLogo):Promise<{mime:string;isi:Buffer}> {
  if(!await versiLogoTampil(db,lembagaId,now,opsi))throw notFound();
  const r=await db.query<{mime:string;isi:Buffer}>('SELECT mime,isi FROM logo_lembaga WHERE lembaga_id=$1',[lembagaId]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

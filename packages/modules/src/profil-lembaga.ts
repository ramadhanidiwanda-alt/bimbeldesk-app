import { z } from 'zod';
import { withTransaction } from '../../database/src/client.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { AppError } from './errors.js';

/** Demo institutions hold sample data: their answers and consent would pollute marketing segments. */
function tolakDemo(ctx:Ctx) {
  if(ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_MENGISI_PROFIL');
}
import { wajibOwner,type Ctx } from './context.js';

/** Question-set version stored with each answer, so later changes to the questions stay comparable. */
export const VERSI_PROFIL=1;

export const jenjang=['tk','sd','smp','sma','utbk','bahasa','lainnya'] as const;
export const jumlahMurid=['lt10','10-30','31-100','gt100'] as const;
export const alatSekarang=['buku','excel','grup_wa','aplikasi_lain','belum_ada'] as const;
export const kebutuhan=['tagihan','jadwal','absen','tryout','laporan_wali','honor'] as const;
export const sumber=['teman','instagram','tiktok','facebook','google','grup_guru','lainnya'] as const;

export const simpanProfilSchema=z.object({
  jenjang:z.array(z.enum(jenjang)).min(1).refine(a=>new Set(a).size===a.length,'duplicate values'),
  jumlahMurid:z.enum(jumlahMurid),
  // Step 2 of the wizard is optional: tools, needs and source may be left empty.
  alatSekarang:z.array(z.enum(alatSekarang)).refine(a=>new Set(a).size===a.length,'duplicate values').default([]),
  kebutuhan:z.array(z.enum(kebutuhan)).refine(a=>new Set(a).size===a.length,'duplicate values').default([]),
  sumber:z.enum(sumber).optional(),
  sumberLain:z.string().trim().max(80).optional(),
  izinMarketing:z.boolean(),
  kota:z.string().trim().max(80).optional(),
  nomorWa:z.string().optional(),
}).strict();

export async function ambilProfil(ctx:Ctx) {
  if(ctx.peran!=='owner')return {perlu:false,profil:null};
  const r=await ctx.db.query(`SELECT l.demo,p.lembaga_id,p.jenjang,p.jumlah_murid AS "jumlahMurid",p.alat_sekarang AS "alatSekarang",p.kebutuhan,
      p.sumber,p.sumber_lain AS "sumberLain",p.izin_marketing AS "izinMarketing",p.izin_marketing_pada AS "izinMarketingPada",
      p.selesai_pada AS "selesaiPada",p.dilewati_pada AS "dilewatiPada"
    FROM lembaga l LEFT JOIN profil_lembaga p ON p.lembaga_id=l.id WHERE l.id=$1`,[ctx.lembagaId]);
  const row=r.rows[0];
  if(!row)return {perlu:false,profil:null};
  const {demo,lembaga_id,...profil}=row;
  const ada=lembaga_id!==null;
  // Only a finished or skipped wizard ends the prompt; a consent change from settings does not.
  return {perlu:!demo&&(!ada||(profil.selesaiPada===null&&profil.dilewatiPada===null)),profil:ada?profil:null};
}

export async function simpanProfil(ctx:Ctx,input:z.infer<typeof simpanProfilSchema>) {
  wajibOwner(ctx);tolakDemo(ctx);
  const kota=input.kota?.trim()||null;
  const nomorMentah=input.nomorWa?.trim();
  let nomor:string|null=null;
  if(nomorMentah){
    nomor=normalizeMsisdn(nomorMentah);
    if(!nomor)throw new AppError(400,'NOMOR_TIDAK_VALID');
  }
  const sumberLain=input.sumber==='lainnya'?input.sumberLain||null:null;
  await withTransaction(ctx.db,async tx=>{
    await tx.query(`INSERT INTO profil_lembaga(lembaga_id,versi,jenjang,jumlah_murid,alat_sekarang,kebutuhan,sumber,sumber_lain,
        izin_marketing,izin_marketing_pada,selesai_pada,diubah_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $9 THEN now() END,now(),now())
      ON CONFLICT (lembaga_id) DO UPDATE SET versi=EXCLUDED.versi,jenjang=EXCLUDED.jenjang,jumlah_murid=EXCLUDED.jumlah_murid,
        alat_sekarang=EXCLUDED.alat_sekarang,kebutuhan=EXCLUDED.kebutuhan,sumber=EXCLUDED.sumber,sumber_lain=EXCLUDED.sumber_lain,
        izin_marketing_pada=CASE WHEN profil_lembaga.izin_marketing IS DISTINCT FROM EXCLUDED.izin_marketing THEN now() ELSE profil_lembaga.izin_marketing_pada END,
        izin_marketing=EXCLUDED.izin_marketing,selesai_pada=now(),diubah_pada=now()`,
      [ctx.lembagaId,VERSI_PROFIL,input.jenjang,input.jumlahMurid,input.alatSekarang,input.kebutuhan,input.sumber??null,sumberLain,input.izinMarketing]);
    // The wizard only fills in what sign-up left empty; it never replaces an existing city or number.
    if(kota)await tx.query('UPDATE lembaga SET kota=COALESCE(kota,$2) WHERE id=$1',[ctx.lembagaId,kota]);
    if(nomor)await tx.query('UPDATE lembaga SET kontak_msisdn=COALESCE(kontak_msisdn,$2) WHERE id=$1',[ctx.lembagaId,nomor]);
    // The WhatsApp number is personal data and stays out of the audit log.
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'profil_lembaga.disimpan',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify({versi:VERSI_PROFIL,jenjang:input.jenjang,jumlahMurid:input.jumlahMurid,alatSekarang:input.alatSekarang,
        kebutuhan:input.kebutuhan,sumber:input.sumber??null,izinMarketing:input.izinMarketing})]);
  });
  return ambilProfil(ctx);
}

export async function lewatiProfil(ctx:Ctx) {
  wajibOwner(ctx);tolakDemo(ctx);
  await withTransaction(ctx.db,async tx=>{
    // A row created by a consent change in settings is still unanswered: mark it skipped too.
    const r=await tx.query(`INSERT INTO profil_lembaga(lembaga_id,versi,dilewati_pada) VALUES ($1,$2,now())
      ON CONFLICT (lembaga_id) DO UPDATE SET dilewati_pada=now(),diubah_pada=now()
      WHERE profil_lembaga.selesai_pada IS NULL AND profil_lembaga.dilewati_pada IS NULL`,[ctx.lembagaId,VERSI_PROFIL]);
    if(r.rowCount)await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'profil_lembaga.dilewati','{}')`,[ctx.lembagaId,ctx.penggunaId]);
  });
  return ambilProfil(ctx);
}

export const ubahIzinSchema=z.object({izinMarketing:z.boolean()}).strict();

/** Gives or withdraws marketing consent from settings, without touching the profiling answers. */
export async function ubahIzinMarketing(ctx:Ctx,input:z.infer<typeof ubahIzinSchema>) {
  wajibOwner(ctx);tolakDemo(ctx);
  await withTransaction(ctx.db,async tx=>{
    const r=await tx.query(`INSERT INTO profil_lembaga(lembaga_id,versi,izin_marketing,izin_marketing_pada) VALUES ($1,$2,$3,CASE WHEN $3 THEN now() END)
      ON CONFLICT (lembaga_id) DO UPDATE SET izin_marketing=EXCLUDED.izin_marketing,izin_marketing_pada=now(),diubah_pada=now()
      WHERE profil_lembaga.izin_marketing IS DISTINCT FROM EXCLUDED.izin_marketing`,[ctx.lembagaId,VERSI_PROFIL,input.izinMarketing]);
    if(r.rowCount)await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'profil_lembaga.izin_diubah',$3)`,
      [ctx.lembagaId,ctx.penggunaId,JSON.stringify(input)]);
  });
  return ambilProfil(ctx);
}

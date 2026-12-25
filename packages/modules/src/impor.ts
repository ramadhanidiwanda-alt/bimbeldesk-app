import { z } from 'zod';
import { withTransaction } from '../../database/src/client.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { wajibPengelola,type Ctx } from './context.js';
import { cariAtauBuatWali,type OpsiBatas } from './murid.js';
import { sisaMurid,wajibMuatMurid } from './hak.js';
import { bacaTanggalLahir } from './ulang-tahun.js';
import { catatPeristiwa } from './webhook.js';

/*
 * Student import from Excel. The file is read in the browser (read-excel-file) and
 * sent as JSON rows. Two steps: preview (simpan=false) returns
 * errors per row; simpan=true succeeds only if ALL rows are valid, in
 * a single transaction — no half-finished imports.
 *
 * With billing on, the plan's cap on active students applies to the whole file: the preview says
 * how many more students the plan allows (`batasMurid`, null = no cap), and saving a file that
 * would pass the cap saves nothing and answers 403 BATAS_MURID {batas, paket, sisa, diminta}.
 */
const baris=z.object({
  nama:z.string().trim().max(120).default(''),
  jenjang:z.string().trim().max(40).optional(),
  sekolah:z.string().trim().max(120).optional(),
  namaWali:z.string().trim().max(120).default(''),
  nomorWali:z.string().trim().max(30).default(''),
  hubungan:z.string().trim().max(40).optional(),
  /** Optional birth date: YYYY-MM-DD or day first (DD/MM/YYYY). */
  tanggalLahir:z.string().trim().max(20).optional(),
}).strip();

export const imporInput=z.object({baris:z.array(baris).min(1).max(500),simpan:z.boolean().default(false)}).strict();

export async function imporMurid(ctx:Ctx,input:z.infer<typeof imporInput>,opsi:OpsiBatas={}) {
  wajibPengelola(ctx);
  const ada=new Set((await ctx.db.query<{k:string}>(`SELECT lower(m.nama)||'|'||w.msisdn AS k FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id WHERE m.lembaga_id=$1`,[ctx.lembagaId])).rows.map(r=>r.k));
  const dilihat=new Set<string>();
  const hasil=input.baris.map((b,i)=>{
    const salah:string[]=[];
    if(!b.nama)salah.push('NAMA_KOSONG');
    if(!b.namaWali)salah.push('NAMA_WALI_KOSONG');
    const msisdn=normalizeMsisdn(b.nomorWali);
    if(!msisdn)salah.push('NOMOR_TIDAK_VALID');
    const kunci=`${b.nama.toLowerCase()}|${msisdn}`;
    if(msisdn&&b.nama&&(ada.has(kunci)||dilihat.has(kunci)))salah.push('MURID_SUDAH_ADA');
    dilihat.add(kunci);
    const tanggalLahir=b.tanggalLahir?bacaTanggalLahir(b.tanggalLahir):null;
    if(b.tanggalLahir&&!tanggalLahir)salah.push('TANGGAL_LAHIR_TIDAK_VALID');
    return {baris:i+1,...b,nomorWali:msisdn??b.nomorWali,...(b.tanggalLahir?{tanggalLahir:tanggalLahir??b.tanggalLahir}:{}),salah};
  });
  const valid=hasil.every(h=>h.salah.length===0);
  const tempat={lembagaId:ctx.lembagaId,demo:ctx.demo,now:ctx.now()};
  const batasMurid=opsi.berbayar?await sisaMurid(ctx.db,tempat):null;
  if(!input.simpan||!valid)return {valid,disimpan:0,baris:hasil,batasMurid};
  await withTransaction(ctx.db,async tx=>{
    if(opsi.berbayar)await wajibMuatMurid(tx,tempat,hasil.length);
    const baru:Record<string,unknown>[]=[];
    for(const h of hasil){
      const waliId=await cariAtauBuatWali(ctx,tx,{nama:h.namaWali,msisdn:h.nomorWali,...h.hubungan?{hubungan:h.hubungan}:{}});
      const r=await tx.query<{id:string}>('INSERT INTO murid(lembaga_id,wali_id,nama,jenjang,sekolah,tanggal_lahir) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [ctx.lembagaId,waliId,h.nama,h.jenjang||null,h.sekolah||null,h.tanggalLahir||null]);
      baru.push({student_id:r.rows[0]!.id,guardian_id:waliId});
    }
    await catatPeristiwa(tx,ctx.lembagaId,'student.created',baru,tempat.now);
  });
  return {valid,disimpan:hasil.length,baris:hasil,batasMurid:opsi.berbayar?await sisaMurid(ctx.db,tempat):null};
}

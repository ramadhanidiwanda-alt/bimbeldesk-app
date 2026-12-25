import { z } from 'zod';
import { withTransaction } from '../../database/src/client.js';
import { ZONA_WAKTU,type ZonaWaktu } from '../../shared/src/time.js';
import { AppError } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { VERSI_PROFIL } from './profil-lembaga.js';
import { keuangan } from './keuangan.js';
import { ringkasan } from './ringkasan.js';
import { wajibBolehTambahLembaga } from './langganan.js';

/*
 * Branches. Each branch is its own institution (lembaga) with its own data, WhatsApp
 * number, invoice numbering and finance; nothing is shared through the database. What
 * makes them "branches" is that one owner account is a member of all of them and can
 * switch between them (pindahLembaga in auth.ts). A second membership is only ever
 * created here (the owner creates a branch) or by tambahAnggota (the owner adds someone
 * who already works at another branch the same owner owns).
 */

/**
 * Branches one owner may hold, so a script can't create institutions without end. With billing on
 * (BILLING_ENABLED) the plan sets the number instead (BATAS_PAKET[..].lembaga in hak.ts: free 1,
 * lifetime 3, Pro 20).
 */
export const BATAS_CABANG=20;

export const buatCabangSchema=z.object({
  nama:z.string().trim().min(2).max(120),
  kota:z.string().trim().max(80).optional(),
  mode:z.enum(['privat','bimbel']).optional(),
  zonaWaktu:z.enum(ZONA_WAKTU).optional(),
}).strict();

/**
 * The owner creates a new branch and becomes its owner. Settings that are about the owner's way
 * of working (quota rules, parent language, automatic reports, contact number) are copied from
 * the branch they are in; data is not. The onboarding questions were answered for the first
 * institution, so the branch starts with them marked as skipped.
 */
export async function buatCabang(ctx:Ctx,input:z.infer<typeof buatCabangSchema>,opsi:{berbayar?:boolean}={}):Promise<{id:string}> {
  wajibOwner(ctx);
  if(ctx.demo)throw new AppError(403,'DEMO_TIDAK_BISA_TAMBAH_CABANG');
  return withTransaction(ctx.db,async tx=>{
    // Serialise branch creation per owner so two requests can't both pass the limit.
    await tx.query('SELECT 1 FROM pengguna WHERE id=$1 FOR UPDATE',[ctx.penggunaId]);
    const n=await tx.query<{n:number}>(`SELECT count(*)::int AS n FROM keanggotaan WHERE pengguna_id=$1 AND peran='owner'`,[ctx.penggunaId]);
    if(opsi.berbayar)await wajibBolehTambahLembaga(tx,ctx.penggunaId,n.rows[0]!.n,ctx.now());
    if(n.rows[0]!.n>=BATAS_CABANG)throw new AppError(400,'BATAS_CABANG',{batas:BATAS_CABANG});
    const l=await tx.query<{id:string}>(`INSERT INTO lembaga(nama,kota,mode,zona_waktu,aturan_kuota,kontak_msisdn,laporan_otomatis,bahasa_wali,guru_sekolah)
      SELECT $2,$3,COALESCE($4::text,a.mode),COALESCE($5::text,a.zona_waktu),a.aturan_kuota,a.kontak_msisdn,a.laporan_otomatis,a.bahasa_wali,a.guru_sekolah AND COALESCE($4::text,a.mode)='privat'
        FROM lembaga a WHERE a.id=$1 RETURNING id`,
      [ctx.lembagaId,input.nama,input.kota||null,input.mode??null,input.zonaWaktu??null]);
    const id=l.rows[0]!.id;
    await tx.query(`INSERT INTO keanggotaan(lembaga_id,pengguna_id,peran) VALUES ($1,$2,'owner')`,[id,ctx.penggunaId]);
    await tx.query(`INSERT INTO profil_lembaga(lembaga_id,versi,dilewati_pada) VALUES ($1,$2,now())`,[id,VERSI_PROFIL]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'lembaga.dibuat',$3)`,[id,ctx.penggunaId,JSON.stringify({cabangDari:ctx.lembagaId})]);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'cabang.dibuat',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({cabang:id})]);
    return {id};
  });
}

/** Active memberships of the signed-in user, for the branch switcher. */
export async function lembagaSaya(ctx:Ctx) {
  const r=await ctx.db.query<{id:string;nama:string;kota:string|null;peran:string}>(`SELECT l.id,l.nama,l.kota,k.peran
    FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id WHERE k.pengguna_id=$1 AND k.aktif ORDER BY l.dibuat_pada,l.id`,[ctx.penggunaId]);
  return r.rows;
}

export interface BarisCabang {
  id:string;nama:string;kota:string|null;periode:string;muridAktif:number;
  /** Payments dated this month. */ uangMasuk:number;
  /** Invoices issued this month (after discount). */ ditagih:number;
  /** Every open invoice balance; `terlambat` is the part past its due date. */ piutang:number;terlambat:number;
  honor:number;
  /** Money in minus tutor fees. Not profit: other costs aren't recorded (see AGENTS.md). */ sisaSetelahHonor:number;
}

/**
 * The owner's view across branches: this month's figures for every institution where the
 * signed-in user is an active owner. Each branch is computed by the same functions as its own
 * Home and Finance pages, with a Ctx for that branch, so the numbers always match those pages
 * and no query reads two institutions at once. Branches where the user is only admin or tutor
 * are left out. "Bulan ini" is each branch's own month in its own time zone.
 */
export async function ringkasanCabang(ctx:Ctx) {
  wajibOwner(ctx);
  const milik=await ctx.db.query<{id:string;nama:string;kota:string|null;mode:'privat'|'bimbel';zona_waktu:ZonaWaktu;demo:boolean}>(`SELECT l.id,l.nama,l.kota,l.mode,l.zona_waktu,l.demo
    FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id WHERE k.pengguna_id=$1 AND k.aktif AND k.peran='owner' ORDER BY l.dibuat_pada,l.id`,[ctx.penggunaId]);
  const cabang:BarisCabang[]=[];
  for(const l of milik.rows){
    const c:Ctx={db:ctx.db,lembagaId:l.id,penggunaId:ctx.penggunaId,peran:'owner',mode:l.mode,zona:l.zona_waktu,demo:l.demo,now:ctx.now};
    const k=await keuangan(c,{});
    const r=await ringkasan(c,{bulan:1});
    const murid=(await c.db.query<{n:number}>('SELECT count(*)::int AS n FROM murid WHERE lembaga_id=$1 AND aktif',[c.lembagaId])).rows[0]!.n;
    const u=r.umurPiutang;
    cabang.push({id:l.id,nama:l.nama,kota:l.kota,periode:k.periode,muridAktif:murid,uangMasuk:k.uangMasuk.total,ditagih:k.tagihan.netto,
      piutang:u.belumJatuhTempo+u.h1_7+u.h8_30+u.lebih30,terlambat:u.h1_7+u.h8_30+u.lebih30,honor:k.honor.total,sisaSetelahHonor:k.sisaSetelahHonor});
  }
  const jumlah=(f:(x:BarisCabang)=>number)=>cabang.reduce((a,x)=>a+f(x),0);
  return {cabang,total:{muridAktif:jumlah(x=>x.muridAktif),uangMasuk:jumlah(x=>x.uangMasuk),ditagih:jumlah(x=>x.ditagih),piutang:jumlah(x=>x.piutang),
    terlambat:jumlah(x=>x.terlambat),honor:jumlah(x=>x.honor),sisaSetelahHonor:jumlah(x=>x.sisaSetelahHonor)}};
}

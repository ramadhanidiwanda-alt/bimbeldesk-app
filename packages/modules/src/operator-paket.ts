import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { AppError,notFound } from './errors.js';
import { saldoKredit } from './kredit.js';
import { KATALOG,KURSI_SEUMUR_HIDUP } from './katalog.js';
import { daftarPesananManual,hakPro,hakSeumurHidup,kursiTerjual } from './langganan.js';
import { paketEfektifPemilik } from './hak.js';

/*
 * Plans for the platform operator (scripts/paket.ts). There is no admin UI: while payments go through
 * WhatsApp and a bank transfer, the operator finds the buyer, then either confirms their order
 * (`tandai-dibayar`, langganan.ts) or grants a plan directly (a gift, a deal made by phone). Both
 * append hak_paket facts through hakPro/hakSeumurHidup, so the seat cap, the Pro extension maths and
 * the one-off lifetime bonus are the same rules a Midtrans payment follows. Every direct grant carries
 * who recorded it and why; an optional reference makes running the same grant twice grant once.
 */

const emailSchema=z.email().max(254);

async function akunDariEmail(db:Queryable,email:string) {
  const e=emailSchema.parse(email.trim().toLowerCase());
  const r=await db.query<{id:string;nama:string;email:string}>('SELECT id,nama,email FROM pengguna WHERE email=$1',[e]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** Institutions the account owns (oldest first), the candidates for the lifetime bonus credit. */
async function lembagaMilik(db:Queryable,penggunaId:string) {
  return (await db.query<{id:string;nama:string;demo:boolean;aktif:boolean}>(`SELECT l.id,l.nama,l.demo,k.aktif FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id
    WHERE k.pengguna_id=$1 AND k.peran='owner' ORDER BY l.dibuat_pada,l.nama`,[penggunaId])).rows;
}

/** `cari <email>`: the account, the institutions it belongs to, its plan, grants and manual orders. */
export async function cariAkun(db:Db,email:string,now:Date) {
  const akun=await akunDariEmail(db,email);
  const [paket,lembaga,hak,pesanan]=await Promise.all([
    paketEfektifPemilik(db,akun.id,now),
    db.query<{id:string;nama:string;peran:string;demo:boolean;aktif:boolean}>(`SELECT l.id,l.nama,k.peran,l.demo,k.aktif FROM keanggotaan k JOIN lembaga l ON l.id=k.lembaga_id
      WHERE k.pengguna_id=$1 ORDER BY (k.peran='owner') DESC,l.dibuat_pada,l.nama`,[akun.id]),
    db.query<{jenis:string;mulai:Date;sampai:Date|null;pesanan:string|null;catatan:string|null;oleh:string|null;referensi:string|null;pada:Date}>(
      `SELECT h.jenis,h.mulai,h.sampai,o.referensi AS pesanan,h.catatan,h.dicatat_oleh AS oleh,h.referensi,h.pada FROM hak_paket h
        LEFT JOIN pesanan o ON o.id=h.pesanan_id WHERE h.pengguna_id=$1 ORDER BY h.id`,[akun.id]),
    db.query<{referensi:string;produk:string;jumlah:number;status:string;dibuat_pada:Date}>(`SELECT referensi,produk,jumlah,status,dibuat_pada FROM pesanan
      WHERE pengguna_id=$1 AND metode='manual' ORDER BY dibuat_pada DESC LIMIT 20`,[akun.id]),
  ]);
  return {
    akun,
    /** What the account may do now (hak.ts): Pro counts through its grace period and outranks the lifetime seat. */
    paket,
    lembaga:await Promise.all(lembaga.rows.map(async l=>({...l,saldoKredit:await saldoKredit(db,l.id)}))),
    hak:hak.rows,
    pesanan:pesanan.rows,
    kursi:{terjual:await kursiTerjual(db),total:KURSI_SEUMUR_HIDUP},
  };
}

const beriSchema=z.object({
  catatan:z.string().trim().min(3).max(300),
  oleh:z.string().trim().min(1).max(80),
  referensi:z.string().trim().min(1).max(120).optional(),
}).strict();

/** Whether a grant with this reference was already recorded (and for whom). */
async function hakDenganReferensi(db:Queryable,referensi:string|undefined) {
  if(!referensi)return null;
  return (await db.query<{pengguna_id:string;jenis:string;mulai:Date;sampai:Date|null}>('SELECT pengguna_id,jenis,mulai,sampai FROM hak_paket WHERE referensi=$1',[referensi])).rows[0]??null;
}

/**
 * `beri-pro <email> <bulan>`: Pro for that many months, continuing the current Pro (or one ended within
 * the grace period), else from now. A lifetime holder can get Pro too (it adds the premium plan on top).
 */
export async function beriPro(db:Db,email:string,bulan:number,input:z.input<typeof beriSchema>,now:Date) {
  const i=beriSchema.parse(input);
  if(!Number.isInteger(bulan)||bulan<1||bulan>36)throw new AppError(400,'INPUT_TIDAK_VALID',{bulan});
  return withTransaction(db,async tx=>{
    const akun=await akunDariEmail(tx,email);
    await tx.query('SELECT 1 FROM pengguna WHERE id=$1 FOR NO KEY UPDATE',[akun.id]);
    const lama=await hakDenganReferensi(tx,i.referensi);
    if(lama){
      if(lama.pengguna_id!==akun.id||lama.jenis!=='pro')throw new AppError(409,'REFERENSI_SUDAH_DIPAKAI');
      return {akun,sudah:true,mulai:lama.mulai,sampai:lama.sampai!};
    }
    const h=await hakPro(tx,akun.id,bulan,{catatan:i.catatan,oleh:i.oleh,referensi:i.referensi??null},now);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES (NULL,$1,'paket.diberi',$2)`,
      [akun.id,JSON.stringify({jenis:'pro',bulan,oleh:i.oleh,catatan:i.catatan,referensi:i.referensi??null})]);
    return {akun,sudah:false,...h};
  });
}

/**
 * `beri-seumur-hidup <email> [--lembaga <id>]`: the founders' lifetime seat, within the seat cap, plus
 * its one-off bonus credit to the chosen institution the account owns, or its oldest non-demo one.
 */
export async function beriSeumurHidup(db:Db,email:string,input:z.input<typeof beriSchema>&{lembagaId?:string},now:Date) {
  const {lembagaId,...rest}=input;
  const i=beriSchema.parse(rest);
  return withTransaction(db,async tx=>{
    const akun=await akunDariEmail(tx,email);
    const lama=await hakDenganReferensi(tx,i.referensi);
    if(lama){
      if(lama.pengguna_id!==akun.id||lama.jenis!=='seumur_hidup')throw new AppError(409,'REFERENSI_SUDAH_DIPAKAI');
      return {akun,sudah:true,lembaga:null,bonus:0};
    }
    const milik=(await lembagaMilik(tx,akun.id)).filter(l=>!l.demo);
    const lembaga=lembagaId?milik.find(l=>l.id===lembagaId):milik.find(l=>l.aktif)??milik[0];
    if(lembagaId&&!lembaga)throw new AppError(400,'LEMBAGA_BUKAN_MILIK');
    const bonus=KATALOG.seumur_hidup.kredit??0;
    const h=await hakSeumurHidup(tx,akun.id,{catatan:i.catatan,oleh:i.oleh,referensi:i.referensi??null},{lembagaId:lembaga?.id??null,kredit:bonus},now);
    if(h!=='ok')throw new AppError(409,h);
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'paket.diberi',$3)`,
      [lembaga?.id??null,akun.id,JSON.stringify({jenis:'seumur_hidup',oleh:i.oleh,catatan:i.catatan,referensi:i.referensi??null})]);
    return {akun,sudah:false,lembaga:lembaga??null,bonus:lembaga?bonus:0};
  });
}

export { daftarPesananManual };

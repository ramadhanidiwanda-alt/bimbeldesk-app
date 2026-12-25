import { z } from 'zod';
import type { Db } from '../../database/src/client.js';
import { instanLokal,tanggalLokal,tambahHari,type ZonaWaktu } from '../../shared/src/time.js';
import { AppError,notFound } from './errors.js';
import { bacaPaket } from './paket.js';
import { bacaTagihan,dataKuitansi } from './tagihan.js';
import { bacaLaporan } from './laporan.js';
import { wujudkanSesi } from './jadwal.js';
import type { Bahasa } from './bahasa.js';
import { tryoutUntukMurid } from './tryout.js';
import { kegiatanUntukMurid } from './kegiatan.js';
import { testimoniWali } from './calon-murid.js';
import { ambilLogoPublik,versiLogoTampil,type OpsiLogo } from './logo.js';
import { raporUntukMurid } from './rapor.js';
import { izinPerSesi } from './izin-wali.js';
import { bisaBayarOnline,onlineBerjalan,type OpsiGateway } from './gateway-lembaga.js';

/*
 * Parent portal: no login, opened with a token in the link. Only that
 * guardian's own child data, and only what is needed: no one's phone number,
 * no other guardians' names, no unapproved reports.
 */
export const tokenPattern=/^[A-Za-z0-9_-]{22,64}$/;
const sudahDiwujudkan=new Set<string>();

interface Wali { id:string; nama:string; lembagaId:string; lembagaNama:string; lembagaKota:string|null; zona:ZonaWaktu; bahasa:Bahasa; }

export async function waliDariToken(db:Db,token:string):Promise<Wali> {
  if(!tokenPattern.test(token))throw notFound();
  const r=await db.query<Wali>(`SELECT w.id,w.nama,w.lembaga_id AS "lembagaId",l.nama AS "lembagaNama",l.kota AS "lembagaKota",l.zona_waktu AS zona,l.bahasa_wali AS bahasa
    FROM wali w JOIN lembaga l ON l.id=w.lembaga_id WHERE w.token_portal=$1`,[token]);
  if(!r.rows[0])throw notFound();
  return r.rows[0];
}

/** `opsi.berbayar` (BILLING_ENABLED) decides whether the institution's logo is shown (logo.ts). */
export async function portal(db:Db,token:string,now:Date,opsi:OpsiLogo&{gateway?:OpsiGateway}={}) {
  const w=await waliDariToken(db,token);
  const hariIni=tanggalLokal(now,w.zona);
  const murid=await db.query<{id:string;nama:string;jenjang:string|null}>('SELECT id,nama,jenjang FROM murid WHERE lembaga_id=$1 AND wali_id=$2 AND aktif ORDER BY nama',[w.lembagaId,w.id]);
  const ids=murid.rows.map(m=>m.id);
  // Public requests must not write repeatedly: each (institution, date)
  // is materialized once per process.
  for(let i=0;i<14;i++){
    const t=tambahHari(hariIni,i),k=`${w.lembagaId}:${t}`;
    if(sudahDiwujudkan.has(k))continue;
    await wujudkanSesi(db,w.lembagaId,t);sudahDiwujudkan.add(k);
    if(sudahDiwujudkan.size>50_000)sudahDiwujudkan.clear();
  }
  const jadwalMentah=ids.length?(await db.query<{muridId:string;sesiId:string;tanggal:string;jamMulai:string;judul:string;batal:boolean;tercatat:boolean}>(
    `SELECT sm.murid_id AS "muridId",s.id AS "sesiId",s.tanggal,to_char(s.jam_mulai,'HH24:MI') AS "jamMulai",s.judul,s.dibatalkan_pada IS NOT NULL AS batal,
      EXISTS (SELECT 1 FROM kehadiran k WHERE k.sesi_id=s.id AND k.murid_id=sm.murid_id) AS tercatat
    FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id WHERE s.lembaga_id=$1 AND sm.murid_id=ANY($2::uuid[]) AND s.tanggal BETWEEN $3 AND $4
    ORDER BY s.tanggal,s.jam_mulai`,[w.lembagaId,ids,hariIni,tambahHari(hariIni,13)])).rows:[];
  // Absence requests already sent, and whether one can still be sent (before the session starts).
  const izin=await izinPerSesi(db,w.lembagaId,[...new Set(jadwalMentah.map(j=>j.sesiId))]);
  const jadwal=jadwalMentah.map(({tercatat,...j})=>{
    const x=izin.get(`${j.sesiId}:${j.muridId}`);
    return {...j,izin:x?{alasan:x.alasan,dibuatPada:x.dibuatPada}:null,
      bisaIzin:!x&&!j.batal&&!tercatat&&instanLokal(j.tanggal,j.jamMulai,w.zona).getTime()>now.getTime()};
  });
  const riwayat=ids.length?(await db.query(`SELECT "muridId",tanggal,judul,status,materi,capaian,pr FROM (
      SELECT k.murid_id AS "muridId",s.tanggal,s.judul,k.status,c.materi,c.capaian,c.pr,
        row_number() OVER (PARTITION BY k.murid_id ORDER BY s.tanggal DESC,s.jam_mulai DESC) AS n
      FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id AND s.dibatalkan_pada IS NULL
      LEFT JOIN catatan_sesi c ON c.sesi_id=k.sesi_id AND c.murid_id=k.murid_id
      WHERE k.lembaga_id=$1 AND k.murid_id=ANY($2::uuid[])) x WHERE n<=20 ORDER BY tanggal DESC`,[w.lembagaId,ids])).rows:[];
  const laporan=ids.length?(await db.query(`SELECT id,murid_id AS "muridId",periode FROM laporan_bulanan WHERE lembaga_id=$1 AND murid_id=ANY($2::uuid[]) AND status='disetujui'
    ORDER BY periode DESC`,[w.lembagaId,ids])).rows:[];
  const paket=(await Promise.all(ids.map(id=>bacaPaket(db,w.lembagaId,hariIni,{muridId:id})))).flat()
    .filter(p=>p.status!=='batal')
    .map(p=>({id:p.id,muridId:p.muridId,nama:p.nama,tipe:p.tipe,total:p.totalPertemuan,sisa:p.sisa,mulai:p.mulai,kedaluwarsa:p.kedaluwarsaEfektif,status:p.status,
      perpanjangDiminta:!!p.perpanjangDimintaPada}));
  const terpilih=(await bacaTagihan(db,w.lembagaId,hariIni,{waliId:w.id})).filter(t=>t.status!=='batal').slice(0,30);
  const bisaBayar=!!opsi.gateway&&(await bisaBayarOnline(db,w.lembagaId,now,opsi.gateway)).bisa;
  const berjalan=await onlineBerjalan(db,w.lembagaId,terpilih.filter(t=>t.sisa>0).map(t=>t.id),now);
  const tagihan=terpilih
    .map(t=>({id:t.id,nomor:t.nomor,muridId:t.muridId,deskripsi:t.deskripsi,jumlah:t.jumlah,diskon:t.diskon,jenisDiskon:t.jenisDiskon,catatanDiskon:t.catatanDiskon,
      netto:t.netto,dibayar:t.dibayar,sisa:t.sisa,status:t.status,jatuhTempo:t.jatuhTempo,terlambatHari:t.terlambatHari,
      cicilan:t.cicilan.map(c=>({ke:c.ke,jatuhTempo:c.jatuhTempo,jumlah:c.jumlah,sisa:c.sisa,status:c.status,terlambatHari:c.terlambatHari})),
      // What may be paid online now (null = not offered, also while money for it is being checked), and an attempt already under way.
      bayarOnline:bisaBayar&&t.sisa>0&&!berjalan.get(t.id)?.diperiksa?{sisa:t.sisa,cicilan:t.cicilanBerikut?{ke:t.cicilanBerikut.ke,jumlah:t.cicilanBerikut.sisa}:null}:null,
      onlineBerjalan:berjalan.get(t.id)??null}));
  const tIds=tagihan.map(t=>t.id);
  const pembayaran=tIds.length?(await db.query(`SELECT id,tagihan_id AS "tagihanId",nomor,jumlah,dibayar_pada AS "dibayarPada" FROM pembayaran
    WHERE lembaga_id=$1 AND tagihan_id=ANY($2::uuid[]) AND dibatalkan_pada IS NULL ORDER BY dibayar_pada DESC`,[w.lembagaId,tIds])).rows:[];
  // Tryout results the institution has shared with guardians.
  const tryout=await tryoutUntukMurid(db,w.lembagaId,ids,now);
  // Published school report cards of roster students linked to these children (rapor.ts).
  const rapor=await raporUntukMurid(db,w.lembagaId,ids);
  // Activity notes and photos of sessions the child attended (photo ids load through this token only).
  const kegiatan=await kegiatanUntukMurid(db,w.lembagaId,ids);
  const logo=await versiLogoTampil(db,w.lembagaId,now,opsi);
  return {bahasa:w.bahasa,lembaga:{nama:w.lembagaNama,kota:w.lembagaKota,logo},wali:{nama:w.nama},hariIni,
    murid:murid.rows.map(m=>({...m,paket:paket.filter(p=>p.muridId===m.id),jadwal:jadwal.filter((j:any)=>j.muridId===m.id),
      riwayat:riwayat.filter((r:any)=>r.muridId===m.id).slice(0,20),laporan:laporan.filter((l:any)=>l.muridId===m.id),
      rapor:rapor.filter(x=>x.muridId===m.id).map(({muridId:_m,...x})=>x),
      tryout:tryout.filter(x=>x.muridId===m.id).map(({muridId:_m,...x})=>x),
      kegiatan:kegiatan.filter(x=>x.muridId===m.id).map(({muridId:_m,...x})=>x)})),
    tagihan,pembayaran,
    // The guardian's own testimonial (null until written); only active families may write one.
    testimoni:await testimoniWali(db,w.lembagaId,w.id),bisaTestimoni:ids.length>0};
}

export async function laporanPortal(db:Db,token:string,id:string,now:Date=new Date(),opsi:OpsiLogo={}) {
  const w=await waliDariToken(db,token);
  return {...await bacaLaporan(db,w.lembagaId,id,{waliId:w.id,hanyaDisetujui:true}),bahasa:w.bahasa,logo:await versiLogoTampil(db,w.lembagaId,now,opsi)};
}

export async function kuitansiPortal(db:Db,token:string,id:string,now:Date=new Date(),opsi:OpsiLogo={}) {
  const w=await waliDariToken(db,token);
  return {...await dataKuitansi(db,w.lembagaId,id,w.id),bahasa:w.bahasa,logo:await versiLogoTampil(db,w.lembagaId,now,opsi)};
}

/** The institution's logo for the parent page; 404 when there is none or the plan does not show it. */
export async function logoPortal(db:Db,token:string,now:Date,opsi:OpsiLogo={}) {
  const w=await waliDariToken(db,token);
  return ambilLogoPublik(db,w.lembagaId,now,opsi);
}

export const perpanjangInput=z.object({paketId:z.uuid()}).strict();

/** The guardian presses "Confirm renewal": flags the package, the owner follows up (not a payment). */
export async function mintaPerpanjang(db:Db,token:string,input:z.infer<typeof perpanjangInput>) {
  const w=await waliDariToken(db,token);
  const r=await db.query(`UPDATE paket_murid p SET perpanjang_diminta_pada=now() FROM murid m
    WHERE p.lembaga_id=$1 AND p.id=$2 AND m.lembaga_id=p.lembaga_id AND m.id=p.murid_id AND m.wali_id=$3 AND p.tipe='paket' AND p.dibatalkan_pada IS NULL
      AND p.perpanjang_diminta_pada IS NULL RETURNING p.id`,[w.lembagaId,input.paketId,w.id]);
  if(!r.rowCount){
    const ada=await db.query('SELECT 1 FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id WHERE p.lembaga_id=$1 AND p.id=$2 AND m.wali_id=$3',[w.lembagaId,input.paketId,w.id]);
    if(!ada.rowCount)throw notFound();
    throw new AppError(409,'SUDAH_DIMINTA');
  }
  await db.query(`INSERT INTO audit_log(lembaga_id,aksi,data) VALUES ($1,'wali.minta_perpanjang',$2)`,[w.lembagaId,JSON.stringify({waliId:w.id,paketId:input.paketId})]);
  return {ok:true};
}

export const izinInput=z.object({sesiId:z.uuid(),muridId:z.uuid(),alasan:z.string().trim().min(1).max(300)}).strict();

/**
 * The guardian asks for their child to be excused from an upcoming session (see izin-wali.ts).
 * Only their own active child, only a session the child is in, not cancelled, not started and
 * not yet recorded. One request per child and session. Nothing about attendance or quota changes.
 */
export async function kirimIzin(db:Db,token:string,input:z.infer<typeof izinInput>,now:Date) {
  const w=await waliDariToken(db,token);
  const r=await db.query<{tanggal:string;jam:string;batal:boolean;tercatat:boolean}>(`SELECT s.tanggal,to_char(s.jam_mulai,'HH24:MI') AS jam,s.dibatalkan_pada IS NOT NULL AS batal,
      EXISTS (SELECT 1 FROM kehadiran k WHERE k.sesi_id=s.id AND k.murid_id=sm.murid_id) AS tercatat
    FROM sesi s JOIN sesi_murid sm ON sm.lembaga_id=s.lembaga_id AND sm.sesi_id=s.id
    JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id AND m.wali_id=$4 AND m.aktif
    WHERE s.lembaga_id=$1 AND s.id=$2 AND sm.murid_id=$3`,[w.lembagaId,input.sesiId,input.muridId,w.id]);
  const s=r.rows[0];
  if(!s)throw notFound();
  if(s.batal)throw new AppError(409,'SESI_DIBATALKAN');
  if(s.tercatat||instanLokal(s.tanggal,s.jam,w.zona).getTime()<=now.getTime())throw new AppError(409,'SESI_SUDAH_MULAI');
  const ins=await db.query<{id:string}>(`INSERT INTO izin_wali(lembaga_id,sesi_id,murid_id,wali_id,alasan,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (sesi_id,murid_id) DO NOTHING RETURNING id`,[w.lembagaId,input.sesiId,input.muridId,w.id,input.alasan,now]);
  if(!ins.rowCount)throw new AppError(409,'IZIN_SUDAH_DIKIRIM');
  // The reason may mention health: it stays out of the audit log.
  await db.query(`INSERT INTO audit_log(lembaga_id,aksi,data) VALUES ($1,'wali.minta_izin',$2)`,[w.lembagaId,JSON.stringify({waliId:w.id,sesiId:input.sesiId,muridId:input.muridId})]);
  return {id:ins.rows[0]!.id};
}

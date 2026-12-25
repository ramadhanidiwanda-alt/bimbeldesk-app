import { z } from 'zod';
import { tanggalZ } from './validasi.js';
import { instanLokal,periodeDari,periodeSebelumnya,rentangPeriode,selisihHari,tambahHari,hariIso,namaPeriode,tanggalPanjang } from '../../shared/src/time.js';
import { rupiah } from '../../shared/src/money.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';

/*
 * Summaries for dashboard charts, student history, and notifications. They only
 * READ existing facts (decision 0003): no new tables. Every
 * query includes lembaga_id from ctx; "today", month, and week are computed
 * in the institution's time zone from ctx.now().
 */

const jumlahBulan=(hariIni:string,n:number)=>{
  const hasil:string[]=[];
  let p=periodeDari(hariIni);
  for(let i=0;i<n;i++){hasil.unshift(p);p=periodeSebelumnya(p);}
  return hasil;
};
const awalMinggu=(tanggal:string)=>tambahHari(tanggal,-(hariIso(tanggal)-1));

// ---------- 1. Ringkasan ----------

export const ringkasanQuery=z.object({bulan:z.coerce.number().int().min(1).max(12).default(6)}).strict();

export async function ringkasan(ctx:Ctx,q:z.infer<typeof ringkasanQuery>) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  const periode=jumlahBulan(hariIni,q.bulan);
  const awal=rentangPeriode(periode[0]!)[0];
  const akhir=rentangPeriode(periode.at(-1)!)[1];
  const dasar=[ctx.lembagaId,awal,akhir];
  const peta=<T extends {p:string}>(rows:T[],isi:(r:T)=>number)=>{const m=new Map(rows.map(r=>[r.p,isi(r)]));return periode.map(p=>({periode:p,jumlah:m.get(p)??0}));};

  const masuk=await ctx.db.query<{p:string;n:number}>(`SELECT to_char(dibayar_pada,'YYYY-MM') AS p,SUM(jumlah)::bigint AS n FROM pembayaran
    WHERE lembaga_id=$1 AND dibatalkan_pada IS NULL AND dibayar_pada BETWEEN $2 AND $3 GROUP BY 1`,dasar);
  // Issue month = the local month when the invoice was created.
  const tagih=await ctx.db.query<{p:string;n:number}>(`SELECT to_char(dibuat_pada AT TIME ZONE $4,'YYYY-MM') AS p,SUM(jumlah-diskon)::bigint AS n FROM tagihan
    WHERE lembaga_id=$1 AND dibatalkan_pada IS NULL AND dibuat_pada>=$2 AND dibuat_pada<$3 GROUP BY 1`,
    [ctx.lembagaId,instanLokal(awal,'00:00',ctx.zona),instanLokal(tambahHari(akhir,1),'00:00',ctx.zona),ctx.zona]);
  const berlatih=await ctx.db.query<{p:string;n:number}>(`SELECT to_char(s.tanggal,'YYYY-MM') AS p,count(DISTINCT k.murid_id)::int AS n FROM kehadiran k
    JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id WHERE k.lembaga_id=$1 AND k.status='hadir' AND s.dibatalkan_pada IS NULL AND s.tanggal BETWEEN $2 AND $3 GROUP BY 1`,dasar);

  // 8 weeks starting on Monday, including this week.
  const mingguIni=awalMinggu(hariIni);
  const awalDelapan=tambahHari(mingguIni,-49);
  const hadirMingguan=await ctx.db.query<{w:number;status:string;n:number}>(`SELECT ((s.tanggal-$2::date)/7)::int AS w,k.status,count(*)::int AS n FROM kehadiran k
    JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id WHERE k.lembaga_id=$1 AND s.dibatalkan_pada IS NULL AND s.tanggal BETWEEN $2 AND $3 GROUP BY 1,2`,
    [ctx.lembagaId,awalDelapan,tambahHari(mingguIni,6)]);
  const kehadiranMingguan=Array.from({length:8},(_,i)=>{
    const baris=hadirMingguan.rows.filter(r=>r.w===i);
    const hitung=(...s:string[])=>baris.filter(r=>s.includes(r.status)).reduce((a,r)=>a+r.n,0);
    const hadir=hitung('hadir'),izin=hitung('izin','sakit'),tidakHadir=hitung('alpa','izin_mendadak');
    const total=hadir+izin+tidakHadir;
    return {mingguMulai:tambahHari(awalDelapan,i*7),hadir,tidakHadir,izin,total,persen:total?Math.round(hadir*100/total):null};
  });

  // Receivables aging: open invoice balance by days past due (due today = not yet overdue).
  const umur=(await ctx.db.query<{a:number;b:number;c:number;d:number}>(`SELECT
      COALESCE(SUM(sisa) FILTER (WHERE hari<=0),0)::bigint AS a,COALESCE(SUM(sisa) FILTER (WHERE hari BETWEEN 1 AND 7),0)::bigint AS b,
      COALESCE(SUM(sisa) FILTER (WHERE hari BETWEEN 8 AND 30),0)::bigint AS c,COALESCE(SUM(sisa) FILTER (WHERE hari>30),0)::bigint AS d
    FROM (SELECT ($2::date-t.jatuh_tempo) AS hari,t.jumlah-t.diskon-COALESCE((SELECT SUM(b.jumlah) FROM pembayaran b WHERE b.lembaga_id=t.lembaga_id AND b.tagihan_id=t.id AND b.dibatalkan_pada IS NULL),0) AS sisa
      FROM tagihan t WHERE t.lembaga_id=$1 AND t.dibatalkan_pada IS NULL) x WHERE sisa>0`,[ctx.lembagaId,hariIni])).rows[0]!;

  return {periode,uangMasuk:peta(masuk.rows,r=>r.n),tertagih:peta(tagih.rows,r=>r.n),kehadiranMingguan,muridBerlatih:peta(berlatih.rows,r=>r.n),
    umurPiutang:{belumJatuhTempo:umur.a,h1_7:umur.b,h8_30:umur.c,lebih30:umur.d}};
}

// ---------- 2. Daftar pembayaran ----------

export const pembayaranQuery=z.object({dari:tanggalZ.optional(),sampai:tanggalZ.optional()}).strict();

export async function daftarPembayaran(ctx:Ctx,q:z.infer<typeof pembayaranQuery>) {
  wajibPengelola(ctx);
  const sampai=q.sampai??(q.dari&&selisihHari(q.dari,hariIniLembaga(ctx))<0?q.dari:hariIniLembaga(ctx));
  const dari=q.dari??tambahHari(sampai,-30);
  if(dari>sampai)throw new AppError(400,'RENTANG_TIDAK_SAH');
  if(selisihHari(dari,sampai)+1>366)throw new AppError(400,'RENTANG_TERLALU_BESAR',{maksHari:366});
  const r=await ctx.db.query(`SELECT b.id,b.nomor,b.dibayar_pada AS tanggal,b.jumlah,b.metode,b.kanal,b.tagihan_id AS "tagihanId",t.nomor AS "tagihanNomor",t.deskripsi,
      t.murid_id AS "muridId",m.nama AS "muridNama",w.nama AS "waliNama",b.dibatalkan_pada AS "dibatalkanPada",
      EXISTS (SELECT 1 FROM bukti_pembayaran x WHERE x.lembaga_id=b.lembaga_id AND x.pembayaran_id=b.id) AS "adaBukti"
    FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id
    JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
    WHERE b.lembaga_id=$1 AND b.dibayar_pada BETWEEN $2 AND $3 ORDER BY b.dibayar_pada DESC,b.dibuat_pada DESC,b.nomor DESC LIMIT 2000`,[ctx.lembagaId,dari,sampai]);
  return r.rows;
}

// ---------- 3. Aktivitas murid ----------

export type JenisAktivitas='paket_dibeli'|'paket_diperpanjang'|'paket_dibekukan'|'paket_dilanjutkan'|'paket_dibatalkan'|'koreksi_kuota'|'kehadiran'|'tagihan_terbit'|'tagihan_batal'|'pembayaran'|'pembayaran_batal'|'pesan_wa';
export interface Aktivitas {id:string;waktu:string;jenis:JenisAktivitas;judul:string;detail:string|null;ref:{tipe:'paket'|'sesi'|'tagihan'|'pembayaran'|'kiriman';id:string}}

const STATUS_HADIR:Record<string,string>={hadir:'Hadir',izin:'Izin',izin_mendadak:'Izin mendadak',sakit:'Sakit',alpa:'Tidak hadir tanpa kabar'};
const NAMA_PEMICU:Record<string,string>={tagihan_terbit:'Tagihan baru',jatuh_tempo:'Pengingat tagihan',pembayaran:'Kuitansi pembayaran',laporan:'Laporan bulanan',
  sisa_sedikit:'Pengingat sisa paket',paket_habis:'Pemberitahuan paket habis',kedaluwarsa_dekat:'Pengingat paket hampir kedaluwarsa',
  perpanjangan:'Tagihan perpanjangan paket',cicilan_jatuh_tempo:'Pengingat cicilan'};
const METODE:Record<string,string>={tunai:'tunai',transfer:'transfer',online:'online',lain:'cara lain'};
const iso=(d:Date)=>d.toISOString();

export async function aktivitasMurid(ctx:Ctx,muridId:string):Promise<Aktivitas[]> {
  wajibPengelola(ctx);
  const l=ctx.lembagaId;
  const m=await ctx.db.query<{nama:string}>('SELECT nama FROM murid WHERE lembaga_id=$1 AND id=$2',[l,muridId]);
  if(!m.rows[0])throw notFound();
  const out:Aktivitas[]=[];
  const q=<T>(sql:string,extra:unknown[]=[])=>ctx.db.query<T&Record<string,any>>(sql,[l,muridId,...extra]).then(r=>r.rows);

  // Package: bought/renewed (purchase time from the ledger if present), cancelled.
  for(const p of await q<{id:string;nama:string;tipe:string;total:number|null;kedaluwarsa:string|null;dari:string|null;waktu:Date;batal:Date|null}>(
    `SELECT p.id,p.nama,p.tipe,p.total_pertemuan AS total,p.kedaluwarsa,p.perpanjangan_dari AS dari,p.dibatalkan_pada AS batal,
       COALESCE((SELECT q.dibuat_pada FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id AND q.jenis='beli'),p.dibuat_pada) AS waktu
     FROM paket_murid p WHERE p.lembaga_id=$1 AND p.murid_id=$2 ORDER BY 6 DESC LIMIT 100`)){
    const rinci=p.tipe==='paket'?`${p.total} pertemuan${p.kedaluwarsa?`, berlaku sampai ${tanggalPanjang(p.kedaluwarsa)}`:''}`:'Langganan bulanan (SPP)';
    out.push({id:`paket:${p.id}:beli`,waktu:iso(p.waktu),jenis:p.dari?'paket_diperpanjang':'paket_dibeli',judul:`${p.dari?'Paket diperpanjang':'Paket dibeli'}: ${p.nama}`,detail:rinci,ref:{tipe:'paket',id:p.id}});
    if(p.batal)out.push({id:`paket:${p.id}:batal`,waktu:iso(p.batal),jenis:'paket_dibatalkan',judul:`Paket dibatalkan: ${p.nama}`,detail:null,ref:{tipe:'paket',id:p.id}});
  }
  // Freeze. Resume only stores a date: treated as 00:00 in the institution's time.
  for(const b of await q<{id:string;paket_id:string;nama:string;mulai:Date;selesai:Date|null}>(
    `SELECT b.id,b.paket_id,p.nama,b.dibuat_pada AS mulai,
       CASE WHEN b.selesai IS NULL THEN NULL ELSE b.selesai::timestamp AT TIME ZONE $3 END AS selesai
     FROM paket_beku b JOIN paket_murid p ON p.lembaga_id=b.lembaga_id AND p.id=b.paket_id WHERE b.lembaga_id=$1 AND p.murid_id=$2
     ORDER BY b.dibuat_pada DESC LIMIT 100`,[ctx.zona])){
    out.push({id:`beku:${b.id}:mulai`,waktu:iso(b.mulai),jenis:'paket_dibekukan',judul:`Paket dibekukan: ${b.nama}`,detail:null,ref:{tipe:'paket',id:b.paket_id}});
    if(b.selesai)out.push({id:`beku:${b.id}:selesai`,waktu:iso(b.selesai),jenis:'paket_dilanjutkan',judul:`Paket dilanjutkan: ${b.nama}`,detail:null,ref:{tipe:'paket',id:b.paket_id}});
  }
  for(const k of await q<{id:number;paket_id:string;nama:string;delta:number;alasan:string;waktu:Date}>(
    `SELECT q.id,q.paket_id,p.nama,q.delta,q.alasan,q.dibuat_pada AS waktu FROM mutasi_kuota q JOIN paket_murid p ON p.lembaga_id=q.lembaga_id AND p.id=q.paket_id
     WHERE q.lembaga_id=$1 AND p.murid_id=$2 AND q.jenis='koreksi' ORDER BY q.id DESC LIMIT 100`))
    out.push({id:`mutasi:${k.id}`,waktu:iso(k.waktu),jenis:'koreksi_kuota',judul:`Kuota dikoreksi ${k.delta>0?'+':''}${k.delta}: ${k.nama}`,detail:k.alasan,ref:{tipe:'paket',id:k.paket_id}});
  for(const h of await q<{id:string;sesi_id:string;status:string;judul:string;tanggal:string;waktu:Date}>(
    `SELECT k.id,k.sesi_id,k.status,s.judul,s.tanggal,k.dicatat_pada AS waktu FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id
     WHERE k.lembaga_id=$1 AND k.murid_id=$2 ORDER BY k.dicatat_pada DESC LIMIT 100`))
    out.push({id:`kehadiran:${h.id}`,waktu:iso(h.waktu),jenis:'kehadiran',judul:`${STATUS_HADIR[h.status]??h.status}: ${h.judul}`,detail:`Sesi ${tanggalPanjang(h.tanggal)}`,ref:{tipe:'sesi',id:h.sesi_id}});
  for(const t of await q<{id:string;nomor:string;deskripsi:string;netto:number;waktu:Date;batal:Date|null}>(
    `SELECT id,nomor,deskripsi,jumlah-diskon AS netto,dibuat_pada AS waktu,dibatalkan_pada AS batal FROM tagihan WHERE lembaga_id=$1 AND murid_id=$2 ORDER BY dibuat_pada DESC LIMIT 100`)){
    out.push({id:`tagihan:${t.id}:terbit`,waktu:iso(t.waktu),jenis:'tagihan_terbit',judul:`Tagihan terbit: ${t.deskripsi}`,detail:`${t.nomor}, ${rupiah(t.netto)}`,ref:{tipe:'tagihan',id:t.id}});
    if(t.batal)out.push({id:`tagihan:${t.id}:batal`,waktu:iso(t.batal),jenis:'tagihan_batal',judul:`Tagihan dibatalkan: ${t.deskripsi}`,detail:t.nomor,ref:{tipe:'tagihan',id:t.id}});
  }
  for(const b of await q<{id:string;nomor:string;jumlah:number;metode:string;deskripsi:string;waktu:Date;batal:Date|null;alasan:string|null}>(
    `SELECT b.id,b.nomor,b.jumlah,b.metode,t.deskripsi,b.dibuat_pada AS waktu,b.dibatalkan_pada AS batal,b.alasan_batal AS alasan
     FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id WHERE b.lembaga_id=$1 AND t.murid_id=$2 ORDER BY b.dibuat_pada DESC LIMIT 100`)){
    out.push({id:`pembayaran:${b.id}:catat`,waktu:iso(b.waktu),jenis:'pembayaran',judul:`Pembayaran ${rupiah(b.jumlah)} diterima`,detail:`${b.nomor}, ${METODE[b.metode]??b.metode}, untuk ${b.deskripsi}`,ref:{tipe:'pembayaran',id:b.id}});
    if(b.batal)out.push({id:`pembayaran:${b.id}:batal`,waktu:iso(b.batal),jenis:'pembayaran_batal',judul:`Pembayaran ${rupiah(b.jumlah)} dibatalkan`,detail:b.alasan,ref:{tipe:'pembayaran',id:b.id}});
  }
  // Messages to the guardian about this student's invoices/packages/payments/reports. Without message body and without phone number.
  for(const k of await q<{id:string;pemicu:string;status:string;waktu:Date;wali:string|null}>(
    `SELECT k.id,k.pemicu,k.status,COALESCE(k.dikirim_pada,k.dibuat_pada) AS waktu,w.nama AS wali FROM kiriman_wa k
     LEFT JOIN wali w ON w.lembaga_id=k.lembaga_id AND w.id=k.wali_id
     WHERE k.lembaga_id=$1 AND k.status IN ('terkirim','gagal','tidak_pasti') AND k.objek_id IN (
       SELECT id FROM tagihan WHERE lembaga_id=$1 AND murid_id=$2
       UNION SELECT id FROM paket_murid WHERE lembaga_id=$1 AND murid_id=$2
       UNION SELECT b.id FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id WHERE b.lembaga_id=$1 AND t.murid_id=$2
       UNION SELECT id FROM laporan_bulanan WHERE lembaga_id=$1 AND murid_id=$2)
     ORDER BY 4 DESC LIMIT 100`)){
    const judul=k.status==='terkirim'?'Pesan WhatsApp terkirim ke wali':k.status==='gagal'?'Pesan WhatsApp gagal terkirim ke wali':'Pesan WhatsApp ke wali belum pasti terkirim';
    out.push({id:`kiriman:${k.id}`,waktu:iso(k.waktu),jenis:'pesan_wa',judul,detail:`${NAMA_PEMICU[k.pemicu]??'Pesan'}${k.wali?` untuk ${k.wali}`:''}`,ref:{tipe:'kiriman',id:k.id}});
  }
  return out.sort((a,b)=>b.waktu.localeCompare(a.waktu)||a.id.localeCompare(b.id)).slice(0,100);
}

// ---------- 5. Notifikasi ----------

export interface Notifikasi {id:string;jenis:'minta_perpanjang'|'wa_terputus'|'kiriman_gagal'|'tagihan_terlambat'|'laporan_siap'|'paket_habis'|'bayar_online_tinjau';judul:string;detail:string;waktu:string;ke:string;nada:'info'|'warn'|'bad'}

export async function notifikasi(ctx:Ctx):Promise<Notifikasi[]> {
  wajibPengelola(ctx);
  const l=ctx.lembagaId;
  const sekarang=ctx.now();
  const hariIni=hariIniLembaga(ctx);
  const hariLalu=(n:number)=>new Date(sekarang.getTime()-n*86400_000);
  const out:Notifikasi[]=[];

  for(const p of (await ctx.db.query<{id:string;murid_id:string;murid:string;nama:string;waktu:Date}>(`SELECT p.id,p.murid_id,m.nama AS murid,p.nama,p.perpanjang_diminta_pada AS waktu
    FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id WHERE p.lembaga_id=$1 AND p.dibatalkan_pada IS NULL AND p.perpanjang_diminta_pada>=$2
      AND NOT EXISTS (SELECT 1 FROM paket_murid n WHERE n.lembaga_id=p.lembaga_id AND n.perpanjangan_dari=p.id AND n.dibatalkan_pada IS NULL) ORDER BY 5 DESC LIMIT 30`,[l,hariLalu(30)])).rows)
    out.push({id:`minta_perpanjang:${p.id}`,jenis:'minta_perpanjang',judul:`Wali ${p.murid} minta perpanjang paket`,detail:p.nama,waktu:iso(p.waktu),ke:`/murid/${p.murid_id}`,nada:'info'});

  const wa=(await ctx.db.query<{waktu:Date}>(`SELECT COALESCE(terputus_sejak,diubah_pada) AS waktu FROM perangkat_wa WHERE lembaga_id=$1 AND status='terputus'`,[l])).rows[0];
  if(wa)out.push({id:'wa_terputus',jenis:'wa_terputus',judul:'WhatsApp terputus',detail:'Pesan otomatis tidak terkirim sampai nomor disambungkan lagi.',waktu:iso(wa.waktu),ke:'/whatsapp',nada:'bad'});

  // Online money that does not fit an invoice stays here until someone marks it handled, however old.
  const tinjau=(await ctx.db.query<{n:number;waktu:Date|null}>('SELECT count(*)::int AS n,max(dibuat_pada) AS waktu FROM tinjau_online WHERE lembaga_id=$1 AND ditangani_pada IS NULL',[l])).rows[0]!;
  if(tinjau.n>0&&tinjau.waktu)out.push({id:`bayar_online_tinjau:${iso(tinjau.waktu)}`,jenis:'bayar_online_tinjau',judul:`${tinjau.n} pembayaran online perlu ditinjau`,
    detail:'Ada uang yang tidak cocok dengan tagihannya. Buka untuk melihat penjelasannya.',waktu:iso(tinjau.waktu),ke:'/uang?tab=tinjau',nada:'bad'});

  const gagal=(await ctx.db.query<{n:number;waktu:Date|null}>(`SELECT count(*)::int AS n,max(dibuat_pada) AS waktu FROM kiriman_wa WHERE lembaga_id=$1 AND status IN ('gagal','tidak_pasti') AND dibuat_pada>=$2`,[l,hariLalu(7)])).rows[0]!;
  if(gagal.n>0&&gagal.waktu)out.push({id:`kiriman_gagal:${iso(gagal.waktu)}`,jenis:'kiriman_gagal',judul:`${gagal.n} pesan WhatsApp gagal atau belum pasti terkirim`,detail:'Dalam 7 hari terakhir. Periksa kotak keluar.',waktu:iso(gagal.waktu),ke:'/whatsapp',nada:'warn'});

  // Due yesterday through 7 days ago = newly overdue in the last 7 days. First day overdue = due date + 1 day.
  for(const t of (await ctx.db.query<{id:string;nomor:string;murid:string;jatuh_tempo:string;sisa:number}>(`SELECT id,nomor,murid,jatuh_tempo,sisa FROM (
      SELECT t.id,t.nomor,m.nama AS murid,t.jatuh_tempo,t.jumlah-t.diskon-COALESCE((SELECT SUM(b.jumlah) FROM pembayaran b WHERE b.lembaga_id=t.lembaga_id AND b.tagihan_id=t.id AND b.dibatalkan_pada IS NULL),0) AS sisa
      FROM tagihan t JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id
      WHERE t.lembaga_id=$1 AND t.dibatalkan_pada IS NULL AND t.jatuh_tempo BETWEEN $2 AND $3) x WHERE sisa>0 ORDER BY jatuh_tempo DESC,nomor DESC LIMIT 30`,
      [l,tambahHari(hariIni,-7),tambahHari(hariIni,-1)])).rows)
    out.push({id:`tagihan_terlambat:${t.id}`,jenis:'tagihan_terlambat',judul:`Tagihan ${t.murid} terlambat`,detail:`${t.nomor}, sisa ${rupiah(t.sisa)}, jatuh tempo ${tanggalPanjang(t.jatuh_tempo)}`,
      waktu:iso(instanLokal(tambahHari(t.jatuh_tempo,1),'00:00',ctx.zona)),ke:`/uang/tagihan/${t.id}`,nada:'warn'});

  const bulanLalu=periodeSebelumnya(periodeDari(hariIni));
  const lap=(await ctx.db.query<{n:number;waktu:Date|null}>(`SELECT count(*)::int AS n,max(diubah_pada) AS waktu FROM laporan_bulanan WHERE lembaga_id=$1 AND periode=$2 AND status='draf'`,[l,bulanLalu])).rows[0]!;
  if(lap.n>0&&lap.waktu)out.push({id:`laporan_siap:${bulanLalu}`,jenis:'laporan_siap',judul:`${lap.n} draf laporan ${namaPeriode(bulanLalu)} menunggu persetujuan`,detail:'Tinjau lalu setujui supaya terkirim ke wali.',
    waktu:iso(lap.waktu),ke:`/laporan?periode=${bulanLalu}`,nada:'info'});

  // Used up = remaining <= 0, not frozen, no renewal yet; time = last quota mutation.
  for(const p of (await ctx.db.query<{id:string;murid_id:string;murid:string;nama:string;waktu:Date}>(`SELECT id,murid_id,murid,nama,waktu FROM (
      SELECT p.id,p.murid_id,m.nama AS murid,p.nama,(SELECT max(q.dibuat_pada) FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id) AS waktu,
        (SELECT COALESCE(SUM(delta),0) FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id) AS sisa
      FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id AND m.aktif
      WHERE p.lembaga_id=$1 AND p.tipe='paket' AND p.dibatalkan_pada IS NULL
        AND EXISTS (SELECT 1 FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id AND q.dibuat_pada>=$2)
        AND NOT EXISTS (SELECT 1 FROM paket_beku b WHERE b.lembaga_id=p.lembaga_id AND b.paket_id=p.id AND b.selesai IS NULL)
        AND NOT EXISTS (SELECT 1 FROM paket_murid n WHERE n.lembaga_id=p.lembaga_id AND n.perpanjangan_dari=p.id AND n.dibatalkan_pada IS NULL)) x
    WHERE sisa<=0 AND waktu>=$2 ORDER BY waktu DESC LIMIT 30`,[l,hariLalu(7)])).rows)
    out.push({id:`paket_habis:${p.id}`,jenis:'paket_habis',judul:`Paket ${p.murid} habis`,detail:p.nama,waktu:iso(p.waktu),ke:`/murid/${p.murid_id}`,nada:'warn'});

  return out.sort((a,b)=>b.waktu.localeCompare(a.waktu)||a.id.localeCompare(b.id)).slice(0,30);
}

// ---------- 6. Statistik WhatsApp ----------

export const waStatistikQuery=z.object({hari:z.coerce.number().int().min(1).max(60).default(14)}).strict();

export async function waStatistik(ctx:Ctx,q:z.infer<typeof waStatistikQuery>) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  const awal=tambahHari(hariIni,-(q.hari-1));
  // Per local date of kirim_setelah (when the message was scheduled to send; a message created to send immediately = creation date).
  const r=await ctx.db.query<{d:string;status:string;n:number}>(`SELECT to_char(kirim_setelah AT TIME ZONE $4,'YYYY-MM-DD') AS d,status,count(*)::int AS n FROM kiriman_wa
    WHERE lembaga_id=$1 AND kirim_setelah>=$2 AND kirim_setelah<$3 GROUP BY 1,2`,
    [ctx.lembagaId,instanLokal(awal,'00:00',ctx.zona),instanLokal(tambahHari(hariIni,1),'00:00',ctx.zona),ctx.zona]);
  return Array.from({length:q.hari},(_,i)=>{
    const tanggal=tambahHari(awal,i);
    const n=(...s:string[])=>r.rows.filter(x=>x.d===tanggal&&s.includes(x.status)).reduce((a,x)=>a+x.n,0);
    return {tanggal,terkirim:n('terkirim'),gagal:n('gagal'),antre:n('antre','mengirim'),tidakPasti:n('tidak_pasti'),batal:n('batal')};
  });
}

import { z } from 'zod';
import { instanLokal,periodePattern,periodeSebelumnya,rentangPeriode,tambahHari } from '../../shared/src/time.js';
import { wajibPengelola,type Ctx } from './context.js';
import { bacaPaket,hariIniLembaga } from './paket.js';
import { statusTagihan,type StatusTagihan } from './tagihan.js';
import { rekapHonor } from './honor.js';

/*
 * Tutoring-centre finance for one month. Deliberately not a bookkeeping app: no expenses,
 * no ledger. Every figure is derived from facts the centre already records (invoices,
 * payments, packages, SPP enrollments, tutor fees), so there is nothing new to type in
 * and nothing stored (decision 0003).
 *
 *   tagihan      invoices issued in the month (local creation month, as on the Money page)
 *   uangMasuk    payments dated in the month, whichever invoice they settle (cash basis)
 *   perProgram   that money split by program, or by invoice type when there is no program
 *   spp          the month's SPP: who has paid, who hasn't, who hasn't been billed
 *   honor        tutor fees for the month; "sisaSetelahHonor" = money in − fees. It is not
 *                profit: other costs are not recorded here.
 *   tren         six months ending at the selected month: money in, billed, fees, left after fees.
 *   perkiraan    the next 30 days from today: packages about to end (or that ended in the last
 *                30 days) without a renewal, and next month's SPP.
 */
export const keuanganQuery=z.object({periode:z.string().regex(periodePattern).optional()}).strict();

/** Same threshold as the "few sessions left" WhatsApp reminder. */
const SISA_SEDIKIT=2;
const HARI_PERKIRAAN=30;
const BULAN_TREN=6;

const periodeBerikut=(p:string)=>{const [y,m]=p.split('-').map(Number) as [number,number];return m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`;};

export async function keuangan(ctx:Ctx,q:z.infer<typeof keuanganQuery>) {
  wajibPengelola(ctx);
  const hariIni=hariIniLembaga(ctx);
  const periode=q.periode??hariIni.slice(0,7);
  const [awal,akhir]=rentangPeriode(periode);
  const L=ctx.lembagaId;

  // ---------- Invoices issued this month ----------
  const tg=(await ctx.db.query<{jumlah:number;netto:number;diskon:number;jumlah_diskon:number;terbayar:number}>(`SELECT count(*)::int AS jumlah,
      COALESCE(SUM(netto),0)::bigint AS netto,COALESCE(SUM(diskon),0)::bigint AS diskon,(count(*) FILTER (WHERE diskon>0))::int AS jumlah_diskon,
      COALESCE(SUM(LEAST(dibayar,netto)),0)::bigint AS terbayar
    FROM (SELECT t.jumlah-t.diskon AS netto,t.diskon,
        COALESCE((SELECT SUM(b.jumlah) FROM pembayaran b WHERE b.lembaga_id=t.lembaga_id AND b.tagihan_id=t.id AND b.dibatalkan_pada IS NULL),0) AS dibayar
      FROM tagihan t WHERE t.lembaga_id=$1 AND t.dibatalkan_pada IS NULL AND t.dibuat_pada>=$2 AND t.dibuat_pada<$3) x`,
    [L,instanLokal(awal,'00:00',ctx.zona),instanLokal(tambahHari(akhir,1),'00:00',ctx.zona)])).rows[0]!;
  // Discounts given this month by reason (sibling, promo, scholarship; older invoices have no reason).
  const dj=await ctx.db.query<{jenis:string;jumlah:number;nilai:number}>(`SELECT COALESCE(t.jenis_diskon,'lain') AS jenis,count(*)::int AS jumlah,SUM(t.diskon)::bigint AS nilai
    FROM tagihan t WHERE t.lembaga_id=$1 AND t.dibatalkan_pada IS NULL AND t.diskon>0 AND t.dibuat_pada>=$2 AND t.dibuat_pada<$3
    GROUP BY 1 ORDER BY 3 DESC`,[L,instanLokal(awal,'00:00',ctx.zona),instanLokal(tambahHari(akhir,1),'00:00',ctx.zona)]);
  const tagihan={jumlah:tg.jumlah,netto:tg.netto,terbayar:tg.terbayar,sisa:tg.netto-tg.terbayar,
    persenTerbayar:tg.netto>0?Math.round(tg.terbayar*100/tg.netto):null,diskon:tg.diskon,jumlahDiskon:tg.jumlah_diskon};

  // ---------- Money received this month, by method and by program ----------
  const masuk=await ctx.db.query<{program_id:string|null;program:string|null;jenis:string;metode:string;jumlah:number;murid:string[]}>(`SELECT
      pm.program_id,pr.nama AS program,t.jenis,b.metode,SUM(b.jumlah)::bigint AS jumlah,array_agg(DISTINCT t.murid_id::text) AS murid
    FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id
    LEFT JOIN paket_murid pm ON pm.lembaga_id=t.lembaga_id AND pm.id=t.paket_id
    LEFT JOIN program pr ON pr.lembaga_id=pm.lembaga_id AND pr.id=pm.program_id
    WHERE b.lembaga_id=$1 AND b.dibatalkan_pada IS NULL AND b.dibayar_pada BETWEEN $2 AND $3
    GROUP BY 1,2,3,4`,[L,awal,akhir]);
  const perMetode={tunai:0,transfer:0,online:0,lain:0} as Record<'tunai'|'transfer'|'online'|'lain',number>;
  const perJenis=new Map<string,number>();
  const program=new Map<string,{programId:string|null;nama:string|null;jenis:string;jumlah:number;murid:Set<string>}>();
  for(const r of masuk.rows){
    perMetode[r.metode as keyof typeof perMetode]+=r.jumlah;
    perJenis.set(r.jenis,(perJenis.get(r.jenis)??0)+r.jumlah);
    const kunci=r.program_id?`p:${r.program_id}`:`j:${r.jenis}`;
    const g=program.get(kunci)??{programId:r.program_id,nama:r.program,jenis:r.jenis,jumlah:0,murid:new Set<string>()};
    g.jumlah+=r.jumlah;for(const m of r.murid)g.murid.add(m);
    program.set(kunci,g);
  }
  const totalMasuk=perMetode.tunai+perMetode.transfer+perMetode.online+perMetode.lain;
  const uangMasuk={total:totalMasuk,perMetode,perJenis:[...perJenis].map(([jenis,jumlah])=>({jenis,jumlah})).sort((a,b)=>b.jumlah-a.jumlah)};
  const perProgram=[...program.values()].map(g=>({programId:g.programId,nama:g.nama,jenis:g.jenis,jumlah:g.jumlah,jumlahMurid:g.murid.size,
    persen:totalMasuk>0?Math.round(g.jumlah*1000/totalMasuk)/10:0})).sort((a,b)=>b.jumlah-a.jumlah);

  // ---------- SPP for the month ----------
  // Every enrollment that should be billed this month, plus any SPP invoice already issued for it
  // (even if the enrollment was cancelled later: the invoice still counts).
  const sppRows=await ctx.db.query<{paket_id:string;murid_id:string;murid:string;program:string;harga:number;tagihan_id:string|null;
      jumlah:number|null;diskon:number|null;dibayar:number|null}>(`SELECT p.id AS paket_id,m.id AS murid_id,m.nama AS murid,p.nama AS program,p.harga,
      t.id AS tagihan_id,t.jumlah,t.diskon,
      (SELECT COALESCE(SUM(b.jumlah),0)::bigint FROM pembayaran b WHERE b.lembaga_id=t.lembaga_id AND b.tagihan_id=t.id AND b.dibatalkan_pada IS NULL) AS dibayar
    FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id
    LEFT JOIN tagihan t ON t.lembaga_id=p.lembaga_id AND t.paket_id=p.id AND t.jenis='spp' AND t.periode=$2 AND t.dibatalkan_pada IS NULL
    WHERE p.lembaga_id=$1 AND p.tipe='spp'
      AND (t.id IS NOT NULL OR (p.dibatalkan_pada IS NULL AND p.mulai<=$3 AND p.harga>0 AND m.aktif))
    ORDER BY m.nama,p.nama`,[L,periode,akhir]);
  type StatusSpp=Exclude<StatusTagihan,'batal'>|'belum_terbit';
  const spp=sppRows.rows.map(r=>{
    if(!r.tagihan_id)return {paketId:r.paket_id,muridId:r.murid_id,muridNama:r.murid,program:r.program,tagihanId:null,status:'belum_terbit' as StatusSpp,netto:r.harga,sisa:r.harga};
    const netto=r.jumlah!-r.diskon!;
    const status=statusTagihan({jumlah:r.jumlah!,diskon:r.diskon!,dibayar:r.dibayar!,dibatalkanPada:null}) as StatusSpp;
    return {paketId:r.paket_id,muridId:r.murid_id,muridNama:r.murid,program:r.program,tagihanId:r.tagihan_id,status,netto,sisa:Math.max(0,netto-r.dibayar!)};
  });
  const hitung=(s:StatusSpp)=>spp.filter(x=>x.status===s).length;
  const sppNilai=spp.reduce((a,x)=>a+x.netto,0);
  const sppSisa=spp.reduce((a,x)=>a+x.sisa,0);
  const sppBulan={jumlahMurid:spp.length,lunas:hitung('lunas'),sebagian:hitung('sebagian'),belumBayar:hitung('belum_bayar'),belumTerbit:hitung('belum_terbit'),
    nilai:sppNilai,terkumpul:sppNilai-sppSisa,sisa:sppSisa,
    belumLunas:spp.filter(x=>x.status!=='lunas').sort((a,b)=>b.sisa-a.sisa||a.muridNama.localeCompare(b.muridNama))};

  // ---------- Tutor fees for the month ----------
  // Once paid, the frozen figure counts; before that, the current calculation.
  const hitungHonor=async(p:string)=>{
    const rekap=await rekapHonor(ctx,{periode:p});
    let total=0,dibayar=0;
    for(const r of rekap as Array<{pembayaranId:string|null;dibayarJumlah:number|null;jumlah:number}>){
      const n=r.pembayaranId?Number(r.dibayarJumlah??0):Number(r.jumlah);
      total+=n;if(r.pembayaranId)dibayar+=n;
    }
    return {total,dibayar,belum:total-dibayar,jumlahTutor:rekap.length};
  };
  const honor=await hitungHonor(periode);
  const honorTotal=honor.total;

  // ---------- Six-month trend ending at the selected month ----------
  const bulanTren=[periode];
  while(bulanTren.length<BULAN_TREN)bulanTren.unshift(periodeSebelumnya(bulanTren[0]!));
  const awalTren=rentangPeriode(bulanTren[0]!)[0];
  const masukTren=await ctx.db.query<{p:string;n:number}>(`SELECT to_char(dibayar_pada,'YYYY-MM') AS p,SUM(jumlah)::bigint AS n FROM pembayaran
    WHERE lembaga_id=$1 AND dibatalkan_pada IS NULL AND dibayar_pada BETWEEN $2 AND $3 GROUP BY 1`,[L,awalTren,akhir]);
  const tagihTren=await ctx.db.query<{p:string;n:number}>(`SELECT to_char(dibuat_pada AT TIME ZONE $4,'YYYY-MM') AS p,SUM(jumlah-diskon)::bigint AS n FROM tagihan
    WHERE lembaga_id=$1 AND dibatalkan_pada IS NULL AND dibuat_pada>=$2 AND dibuat_pada<$3 GROUP BY 1`,
    [L,instanLokal(awalTren,'00:00',ctx.zona),instanLokal(tambahHari(akhir,1),'00:00',ctx.zona),ctx.zona]);
  const peta=(rows:{p:string;n:number}[])=>new Map(rows.map(r=>[r.p,r.n]));
  const mMasuk=peta(masukTren.rows),mTagih=peta(tagihTren.rows);
  const honorTren=await Promise.all(bulanTren.map(p=>p===periode?Promise.resolve(honor):hitungHonor(p)));
  const tren=bulanTren.map((p,i)=>{const masuk=mMasuk.get(p)??0,h=honorTren[i]!.total;
    return {periode:p,uangMasuk:masuk,ditagih:mTagih.get(p)??0,honor:h,sisaSetelahHonor:masuk-h};});

  // ---------- Next 30 days from today ----------
  const batas=tambahHari(hariIni,HARI_PERKIRAAN);
  const semuaPaket=(await bacaPaket(ctx.db,L,hariIni)).filter(p=>p.tipe==='paket');
  // A package has a successor if it was renewed, or if the same student was later sold the same program again.
  const adaPenerus=new Set(semuaPaket.filter(p=>p.perpanjanganDari&&p.status!=='batal').map(p=>p.perpanjanganDari));
  const punyaPenerus=(p:typeof semuaPaket[number])=>adaPenerus.has(p.id)||semuaPaket.some(q=>q.id!==p.id&&q.muridId===p.muridId
    &&q.programId===p.programId&&(q.status==='belum_mulai'||(q.status==='aktif'&&q.mulai>p.mulai)));
  const sejak=tambahHari(hariIni,-HARI_PERKIRAAN);
  // Still running but nearly done, or already used up / expired within the last 30 days (the strongest candidates).
  const calon=semuaPaket.filter(p=>!punyaPenerus(p)&&(
    (p.status==='aktif'&&((p.sisa??0)<=SISA_SEDIKIT||(!!p.kedaluwarsaEfektif&&p.kedaluwarsaEfektif<=batas)))
    ||(p.status==='kedaluwarsa'&&!!p.kedaluwarsaEfektif&&p.kedaluwarsaEfektif>=sejak)
    ||p.status==='habis'));
  const info=calon.length?(await ctx.db.query<{id:string;murid:string;aktif:boolean;harga_kini:number|null;terakhir:Date|null}>(`SELECT p.id,m.nama AS murid,m.aktif,
      CASE WHEN pr.aktif THEN pr.harga END AS harga_kini,
      (SELECT max(q.dibuat_pada) FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id) AS terakhir
    FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id JOIN program pr ON pr.lembaga_id=p.lembaga_id AND pr.id=p.program_id
    WHERE p.lembaga_id=$1 AND p.id=ANY($2::uuid[])`,[L,calon.map(p=>p.id)])).rows:[];
  const infoById=new Map(info.map(r=>[r.id,r]));
  const awalJendela=instanLokal(sejak,'00:00',ctx.zona);
  const perpanjangan=calon.flatMap(p=>{
    const i=infoById.get(p.id);
    if(!i?.aktif)return [];
    // A package used up long ago is a lost student, not an upcoming renewal.
    if(p.status==='habis'&&!(i.terakhir&&i.terakhir>=awalJendela))return [];
    // A renewal buys the program at today's price; fall back to the old price if the program was switched off.
    return [{paketId:p.id,muridId:p.muridId,muridNama:i.murid,nama:p.nama,sisa:p.sisa,kedaluwarsa:p.kedaluwarsaEfektif,harga:i.harga_kini??p.harga}];
  }).sort((a,b)=>(a.sisa??0)-(b.sisa??0)||(a.kedaluwarsa??'').localeCompare(b.kedaluwarsa??''));

  const bulanDepan=periodeBerikut(hariIni.slice(0,7));
  const sppDepan=(await ctx.db.query<{n:number;nilai:number}>(`SELECT count(*)::int AS n,COALESCE(SUM(p.harga),0)::bigint AS nilai
    FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id AND m.aktif
    WHERE p.lembaga_id=$1 AND p.tipe='spp' AND p.dibatalkan_pada IS NULL AND p.harga>0 AND p.mulai<=$2`,[L,rentangPeriode(bulanDepan)[1]])).rows[0]!;

  return {
    periode,hariIni,tagihan,diskonPerJenis:dj.rows,uangMasuk,perProgram,spp:sppBulan,honor,tren,
    sisaSetelahHonor:totalMasuk-honorTotal,
    perkiraan:{sampai:batas,
      perpanjangan:{jumlah:perpanjangan.length,nilai:perpanjangan.reduce((a,p)=>a+p.harga,0),paket:perpanjangan},
      sppBulanDepan:{periode:bulanDepan,jumlahMurid:sppDepan.n,nilai:sppDepan.nilai}},
  };
}

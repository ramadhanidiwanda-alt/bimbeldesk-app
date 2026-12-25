import { z } from 'zod';
import { instanLokal,periodeSebelumnya,rentangPeriode,tambahHari } from '../../shared/src/time.js';
import { wajibOwner,type Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';

/*
 * Trends for the owner: the last 6 to 12 months, ending with the current month, built only from facts
 * already recorded (decision 0003; nothing new to type in, nothing stored):
 *
 *   muridAktif   students with at least one attendance recorded in a session dated in the month
 *   muridBaru    students added in the month
 *   berhenti     students switched off in the month (murid_berhenti, migration 0029), by reason.
 *                Students switched off before that migration have no record and are not counted.
 *   uangMasuk    valid payments dated in the month (cash basis, the same figure as the finance page)
 *
 * Owner only: it shows the business as a whole, like the finance page's trend, over a longer span.
 */
export const trenQuery=z.object({bulan:z.coerce.number().int().min(6).max(12).optional()}).strict();

export async function tren(ctx:Ctx,q:z.infer<typeof trenQuery>) {
  wajibOwner(ctx);
  const jumlah=q.bulan??12;
  const hariIni=hariIniLembaga(ctx);
  const daftarBulan=[hariIni.slice(0,7)];
  while(daftarBulan.length<jumlah)daftarBulan.unshift(periodeSebelumnya(daftarBulan[0]!));
  const awal=rentangPeriode(daftarBulan[0]!)[0];
  const akhir=rentangPeriode(daftarBulan.at(-1)!)[1];
  const awalInstan=instanLokal(awal,'00:00',ctx.zona),akhirInstan=instanLokal(tambahHari(akhir,1),'00:00',ctx.zona);
  const L=ctx.lembagaId;
  const [aktif,baru,berhenti,masuk,rincian]=await Promise.all([
    ctx.db.query<{p:string;n:number}>(`SELECT to_char(s.tanggal,'YYYY-MM') AS p,count(DISTINCT k.murid_id)::int AS n
      FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id
      WHERE k.lembaga_id=$1 AND s.tanggal BETWEEN $2 AND $3 GROUP BY 1`,[L,awal,akhir]),
    ctx.db.query<{p:string;n:number}>(`SELECT to_char(dibuat_pada AT TIME ZONE $4,'YYYY-MM') AS p,count(*)::int AS n
      FROM murid WHERE lembaga_id=$1 AND dibuat_pada>=$2 AND dibuat_pada<$3 GROUP BY 1`,[L,awalInstan,akhirInstan,ctx.zona]),
    ctx.db.query<{p:string;alasan:string|null;n:number}>(`SELECT to_char(dicatat_pada AT TIME ZONE $4,'YYYY-MM') AS p,alasan,count(*)::int AS n
      FROM murid_berhenti WHERE lembaga_id=$1 AND dicatat_pada>=$2 AND dicatat_pada<$3 GROUP BY 1,2`,[L,awalInstan,akhirInstan,ctx.zona]),
    ctx.db.query<{p:string;n:string}>(`SELECT to_char(dibayar_pada,'YYYY-MM') AS p,SUM(jumlah)::bigint AS n FROM pembayaran
      WHERE lembaga_id=$1 AND dibatalkan_pada IS NULL AND dibayar_pada BETWEEN $2 AND $3 GROUP BY 1`,[L,awal,akhir]),
    ctx.db.query(`SELECT b.murid_id AS "muridId",m.nama,b.alasan,b.catatan,to_char(b.dicatat_pada AT TIME ZONE $4,'YYYY-MM-DD') AS tanggal
      FROM murid_berhenti b JOIN murid m ON m.lembaga_id=b.lembaga_id AND m.id=b.murid_id
      WHERE b.lembaga_id=$1 AND b.dicatat_pada>=$2 AND b.dicatat_pada<$3 ORDER BY b.dicatat_pada DESC LIMIT 50`,[L,awalInstan,akhirInstan,ctx.zona]),
  ]);
  const peta=(rows:{p:string;n:number|string}[])=>new Map(rows.map(r=>[r.p,Number(r.n)]));
  const mAktif=peta(aktif.rows),mBaru=peta(baru.rows),mMasuk=peta(masuk.rows);
  const mBerhenti=new Map<string,number>();
  const perAlasan=new Map<string,number>();
  for(const r of berhenti.rows){
    mBerhenti.set(r.p,(mBerhenti.get(r.p)??0)+r.n);
    const k=r.alasan??'tanpa_alasan';
    perAlasan.set(k,(perAlasan.get(k)??0)+r.n);
  }
  return {
    hariIni,
    bulan:daftarBulan.map(p=>({periode:p,muridAktif:mAktif.get(p)??0,muridBaru:mBaru.get(p)??0,berhenti:mBerhenti.get(p)??0,uangMasuk:mMasuk.get(p)??0})),
    alasanBerhenti:[...perAlasan].map(([alasan,jumlah])=>({alasan,jumlah})).sort((a,b)=>b.jumlah-a.jumlah),
    berhentiTerakhir:rincian.rows,
  };
}

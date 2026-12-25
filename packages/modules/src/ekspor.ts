import { AppError } from './errors.js';
import { wajibOwner,type Ctx } from './context.js';
import { paketEfektifLembaga } from './hak.js';
import { hariIniLembaga } from './paket.js';
import { namaKanal } from '../../midtrans/src/client.js';
import { buatXlsx,type Lembar } from './xlsx.js';

/*
 * "Export all data": one Excel workbook with the institution's own records, for the owner only.
 *
 * It holds personal data of children and parents (UU PDP), so: only the owner may download it, only
 * for the institution that is open, and every download is written to audit_log with row counts.
 * Nothing is stored; the file is built on request.
 *
 * Plan (decision 0006): data export is a Pro extra. With billing on, only an institution on Pro
 * (premium) may export; with billing off everyone may, like every other plan rule. Demo institutions
 * keep the full product.
 */
export interface OpsiEkspor { berbayar?:boolean; }

const TEKS={
  en:{
    lembar:{murid:'Students',wali:'Guardians',paket:'Packages',kelas:'Weekly classes',absen:'Attendance',tagihan:'Invoices',pembayaran:'Payments',honor:'Tutor fees'},
    murid:['Name','Level','School','Guardian','Guardian WhatsApp','Active','Added on','Notes'],
    wali:['Name','WhatsApp','Relationship','Active students'],
    paket:['Student','Package','Type','Sessions','Sessions left','Price','Starts','Expires','Cancelled on'],
    kelas:['Class','Tutor','Day','Time','Minutes','From','Until','On','Seats','Students'],
    absen:['Date','Time','Class','Student','Status','Tutor','Recorded at'],
    tagihan:['Number','Student','Guardian','Type','Description','Month','Amount','Discount','Due','Issued on','Cancelled on'],
    pembayaran:['Receipt','Invoice','Student','Amount','Method','Paid on','Note','Cancelled on','Reason cancelled'],
    honor:['Tutor','Month','Sessions','Rate','Amount','Paid on'],
    ya:'Yes',tidak:'No',
    hari:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],
    tipe:{paket:'Package',spp:'Monthly fee'} as Record<string,string>,
    status:{hadir:'Present',izin:'Excused',izin_mendadak:'Late notice',sakit:'Sick',alpa:'Did not come'} as Record<string,string>,
    jenis:{paket:'Package',spp:'Monthly fee',pendaftaran:'Registration',buku:'Books',lain:'Other'} as Record<string,string>,
    metode:{tunai:'Cash',transfer:'Transfer',online:'Online',lain:'Other'} as Record<string,string>,
  },
  id:{
    lembar:{murid:'Murid',wali:'Wali',paket:'Paket',kelas:'Kelas mingguan',absen:'Absen',tagihan:'Tagihan',pembayaran:'Pembayaran',honor:'Honor tutor'},
    murid:['Nama','Jenjang','Sekolah','Wali','WhatsApp wali','Aktif','Ditambahkan','Catatan'],
    wali:['Nama','WhatsApp','Hubungan','Murid aktif'],
    paket:['Murid','Paket','Jenis','Pertemuan','Sisa pertemuan','Harga','Mulai','Berakhir','Dibatalkan'],
    kelas:['Kelas','Tutor','Hari','Jam','Menit','Mulai berlaku','Sampai','Berjalan','Kursi','Murid'],
    absen:['Tanggal','Jam','Kelas','Murid','Status','Tutor','Dicatat'],
    tagihan:['Nomor','Murid','Wali','Jenis','Keterangan','Bulan','Jumlah','Diskon','Jatuh tempo','Dibuat','Dibatalkan'],
    pembayaran:['Kuitansi','Tagihan','Murid','Jumlah','Cara bayar','Tanggal bayar','Catatan','Dibatalkan','Alasan batal'],
    honor:['Tutor','Bulan','Sesi','Tarif','Jumlah','Dibayar'],
    ya:'Ya',tidak:'Tidak',
    hari:['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'],
    tipe:{paket:'Paket',spp:'SPP'} as Record<string,string>,
    status:{hadir:'Hadir',izin:'Izin',izin_mendadak:'Izin mendadak',sakit:'Sakit',alpa:'Tidak datang'} as Record<string,string>,
    jenis:{paket:'Paket',spp:'SPP',pendaftaran:'Pendaftaran',buku:'Buku',lain:'Lainnya'} as Record<string,string>,
    metode:{tunai:'Tunai',transfer:'Transfer',online:'Online',lain:'Lainnya'} as Record<string,string>,
  },
};

/** Whether this institution may export now (for the settings page and the route). */
export async function bolehEkspor(ctx:Ctx,opsi:OpsiEkspor):Promise<boolean> {
  if(!opsi.berbayar||ctx.demo)return true;
  return (await paketEfektifLembaga(ctx.db,ctx.lembagaId,ctx.now())).batas.premium;
}

export async function eksporData(ctx:Ctx,opsi:OpsiEkspor):Promise<{nama:string;isi:Buffer}> {
  wajibOwner(ctx);
  if(!await bolehEkspor(ctx,opsi))throw new AppError(403,'FITUR_PRO',{fitur:'ekspor'});
  const L=ctx.lembagaId,z=ctx.zona;
  const info=(await ctx.db.query<{nama:string;bahasa:string|null}>(`SELECT l.nama,p.bahasa FROM lembaga l,pengguna p WHERE l.id=$1 AND p.id=$2`,[L,ctx.penggunaId])).rows[0]!;
  const t=info.bahasa==='id'?TEKS.id:TEKS.en;
  const yt=(b:boolean)=>b?t.ya:t.tidak;
  // $2 (the time zone) only where a timestamp is shown as a local date.
  const q=async(sql:string)=>(await ctx.db.query(sql,sql.includes('$2')?[L,z]:[L])).rows as any[];

  const [murid,wali,paket,kelas,absen,tagihan,pembayaran,honor]=await Promise.all([
    q(`SELECT m.nama,m.jenjang,m.sekolah,w.nama AS wali,w.msisdn,m.aktif,to_char(m.dibuat_pada AT TIME ZONE $2,'YYYY-MM-DD') AS dibuat,m.catatan
      FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id WHERE m.lembaga_id=$1 ORDER BY m.nama`),
    q(`SELECT w.nama,w.msisdn,w.hubungan,(SELECT count(*)::int FROM murid m WHERE m.lembaga_id=w.lembaga_id AND m.wali_id=w.id AND m.aktif) AS murid
      FROM wali w WHERE w.lembaga_id=$1 ORDER BY w.nama`),
    q(`SELECT m.nama AS murid,p.nama,p.tipe,p.total_pertemuan,
        CASE WHEN p.tipe='paket' THEN (SELECT COALESCE(SUM(delta),0)::int FROM mutasi_kuota q WHERE q.lembaga_id=p.lembaga_id AND q.paket_id=p.id) END AS sisa,
        p.harga::bigint AS harga,p.mulai::text,p.kedaluwarsa::text,to_char(p.dibatalkan_pada AT TIME ZONE $2,'YYYY-MM-DD') AS batal
      FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id WHERE p.lembaga_id=$1 ORDER BY m.nama,p.mulai`),
    q(`SELECT j.judul,u.nama AS tutor,j.hari,to_char(j.jam_mulai,'HH24:MI') AS jam,j.durasi_menit,j.berlaku_mulai::text,j.berlaku_sampai::text,j.aktif,j.kapasitas,
        (SELECT string_agg(m.nama,', ' ORDER BY m.nama) FROM jadwal_murid jm JOIN murid m ON m.lembaga_id=jm.lembaga_id AND m.id=jm.murid_id WHERE jm.jadwal_id=j.id) AS murid
      FROM jadwal j JOIN pengguna u ON u.id=j.tutor_id WHERE j.lembaga_id=$1 ORDER BY j.aktif DESC,j.hari,j.jam_mulai`),
    q(`SELECT s.tanggal::text,to_char(s.jam_mulai,'HH24:MI') AS jam,s.judul,m.nama AS murid,k.status,u.nama AS tutor,
        to_char(k.dicatat_pada AT TIME ZONE $2,'YYYY-MM-DD HH24:MI') AS dicatat
      FROM kehadiran k JOIN sesi s ON s.lembaga_id=k.lembaga_id AND s.id=k.sesi_id JOIN murid m ON m.lembaga_id=k.lembaga_id AND m.id=k.murid_id
      JOIN pengguna u ON u.id=s.tutor_id WHERE k.lembaga_id=$1 ORDER BY s.tanggal,s.jam_mulai,m.nama`),
    q(`SELECT t.nomor,m.nama AS murid,w.nama AS wali,t.jenis,t.deskripsi,t.periode,t.jumlah::bigint AS jumlah,t.diskon::bigint AS diskon,t.jatuh_tempo::text,
        to_char(t.dibuat_pada AT TIME ZONE $2,'YYYY-MM-DD') AS dibuat,to_char(t.dibatalkan_pada AT TIME ZONE $2,'YYYY-MM-DD') AS batal
      FROM tagihan t JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
      WHERE t.lembaga_id=$1 ORDER BY t.dibuat_pada,t.nomor`),
    q(`SELECT b.nomor,t.nomor AS tagihan,m.nama AS murid,b.jumlah::bigint AS jumlah,b.metode,b.kanal,b.dibayar_pada::text,b.catatan,
        to_char(b.dibatalkan_pada AT TIME ZONE $2,'YYYY-MM-DD') AS batal,b.alasan_batal
      FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id
      WHERE b.lembaga_id=$1 ORDER BY b.dibayar_pada,b.nomor`),
    q(`SELECT u.nama AS tutor,h.periode,h.jumlah_sesi,h.tarif::bigint AS tarif,h.jumlah::bigint AS jumlah,h.dibayar_pada::text
      FROM pembayaran_honor h JOIN pengguna u ON u.id=h.tutor_id WHERE h.lembaga_id=$1 ORDER BY h.periode,u.nama`),
  ]);
  const nomor=(m:string|null)=>m?`0${m.slice(2)}`:null;
  const n=(v:unknown)=>v===null||v===undefined?null:Number(v);
  const lembar:Lembar[]=[
    {nama:t.lembar.murid,kolom:t.murid,baris:murid.map(r=>[r.nama,r.jenjang,r.sekolah,r.wali,nomor(r.msisdn),yt(r.aktif),r.dibuat,r.catatan])},
    {nama:t.lembar.wali,kolom:t.wali,baris:wali.map(r=>[r.nama,nomor(r.msisdn),r.hubungan,r.murid])},
    {nama:t.lembar.paket,kolom:t.paket,baris:paket.map(r=>[r.murid,r.nama,t.tipe[r.tipe]??r.tipe,r.total_pertemuan,r.sisa,n(r.harga),r.mulai,r.kedaluwarsa,r.batal])},
    {nama:t.lembar.kelas,kolom:t.kelas,baris:kelas.map(r=>[r.judul,r.tutor,t.hari[r.hari-1]??r.hari,r.jam,r.durasi_menit,r.berlaku_mulai,r.berlaku_sampai,yt(r.aktif),r.kapasitas,r.murid])},
    {nama:t.lembar.absen,kolom:t.absen,baris:absen.map(r=>[r.tanggal,r.jam,r.judul,r.murid,t.status[r.status]??r.status,r.tutor,r.dicatat])},
    {nama:t.lembar.tagihan,kolom:t.tagihan,baris:tagihan.map(r=>[r.nomor,r.murid,r.wali,t.jenis[r.jenis]??r.jenis,r.deskripsi,r.periode,n(r.jumlah),n(r.diskon),r.jatuh_tempo,r.dibuat,r.batal])},
    {nama:t.lembar.pembayaran,kolom:t.pembayaran,baris:pembayaran.map(r=>[r.nomor,r.tagihan,r.murid,n(r.jumlah),(t.metode[r.metode]??r.metode)+(r.kanal?` (${namaKanal(r.kanal)})`:''),r.dibayar_pada,r.catatan,r.batal,r.alasan_batal])},
    {nama:t.lembar.honor,kolom:t.honor,baris:honor.map(r=>[r.tutor,r.periode,r.jumlah_sesi,n(r.tarif),n(r.jumlah),r.dibayar_pada])},
  ];
  const isi=buatXlsx(lembar);
  const jumlah=Object.fromEntries(lembar.map((l,i)=>[['murid','wali','paket','kelas','absen','tagihan','pembayaran','honor'][i]!,l.baris.length]));
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'data.diekspor',$3)`,
    [L,ctx.penggunaId,JSON.stringify({format:'xlsx',baris:jumlah,ukuran:isi.length})]);
  const slug=info.nama.normalize('NFKD').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase().slice(0,40)||'bimbeldesk';
  return {nama:`${slug}-${hariIniLembaga(ctx)}.xlsx`,isi};
}

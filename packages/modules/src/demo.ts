import { randomBytes,randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { withTransaction,type Db } from '../../database/src/client.js';
import { tanggalLokal,tambahHari,hariIso,periodeDari,periodeSebelumnya } from '../../shared/src/time.js';
import { buatDrafLembaga,naratorTemplat } from './laporan.js';
import { daftar } from './auth.js';
import { tambahAnggota,tambahAnggotaSchema } from './lembaga.js';
import { ctxAnggota } from './auth.js';
import { buatMurid,buatProgram,muridInput,ubahMurid } from './murid.js';
import { tambahTunggu } from './tunggu.js';
import { beliPaket } from './paket.js';
import { buatJadwal,buatSesiTambahan,catatKehadiran,simpanCatatan,wujudkanSesi } from './jadwal.js';
import { aturCicilan,catatPembayaran,bacaTagihan,buatTagihan,tagihanInput } from './tagihan.js';
import { deviceIdUntuk } from './whatsapp.js';
import { simpanKegiatan } from './kegiatan.js';
import type { Bahasa } from './bahasa.js';
import type { Ctx } from './context.js';
import './tagihan.js';
import { buatTryout,bukaTryout,tutupTryout,bagikanHasil,masukPeserta,mulaiPeserta,lanjutPeserta,tryoutInput } from './tryout.js';
import { nilaiDemo } from './nilai-demo.js';
import { ambilSiap } from './bank-siap.js';

/*
 * Public demo without sign-up: every visitor gets their own institution with
 * fictional sample data, a fake WhatsApp (never sends to real numbers),
 * and is deleted by the worker after 24 hours. Sample guardian numbers use the 0812-0000-xxxx block.
 */
const MURID=[['Alya Putri','SD 4','Bu Sari'],['Bima Saputra','SD 6','Pak Hendra'],['Citra Lestari','SMP 1','Bu Rina'],
  ['Dafa Ramadhan','SMP 2','Bu Wulan'],['Elsa Maharani','SD 5','Pak Joko'],['Fajar Nugroho','SMP 3','Bu Tika']] as const;
const NAMA_BULAN=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const MATERI=['Pecahan','Desimal','Perkalian bersusun','Bangun datar','Persen','Aljabar dasar'];
/** Fictional birth dates (month-day); the first student's birthday is today, so Home shows the birthday card. */
const LAHIR=['','2015-08-17','2012-11-02','2011-04-21','2014-01-30','2010-06-12'];
const KEGIATAN='Belajar pecahan dengan potongan kertas warna. Anak-anak bergantian menunjukkan setengah dan seperempat di papan.';

export async function buatDemo(db:Db,now:Date,bahasa:Bahasa='en'):Promise<{penggunaId:string;lembagaId:string}> {
  const id=randomBytes(6).toString('hex');
  const {penggunaId,lembagaId}=await daftar(db,{nama:'Pengunjung Demo',email:`demo-${id}@demo.invalid`,sandi:randomBytes(18).toString('base64url'),
    namaLembaga:'Bimbel Cerdas (Demo)',kota:'Contoh',mode:'bimbel',guruSekolah:false,zonaWaktu:'Asia/Jakarta',nomorWa:undefined,bahasa},{demo:true});
  const ctx=(await ctxAnggota(db,penggunaId,lembagaId,()=>now))!;
  const hariIni=tanggalLokal(now,'Asia/Jakarta');
  const program=await buatProgram(ctx,{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:480000});
  const spp=await buatProgram(ctx,{tipe:'spp',nama:'SPP Calistung',harga:250000});
  // Sample team: two tutors with different rates and one admin. Random password; the accounts are deleted along with the demo.
  const anggota=async(nama:string,kunci:string,peran:'tutor'|'admin',tarifSesi:number,wa:string)=>(await tambahAnggota(ctx,tambahAnggotaSchema.parse({
    nama,email:`demo-${id}-${kunci}@demo.invalid`,sandi:randomBytes(18).toString('base64url'),peran,tarifSesi,nomorWa:wa}))).id;
  const rani=await anggota('Kak Rani Pratiwi','rani','tutor',75000,'081200000091');
  const dimas=await anggota('Pak Dimas Hidayat','dimas','tutor',85000,'081200000092');
  await anggota('Bu Maya Sari','maya','admin',0,'081200000093');
  const murid:string[]=[],awalPaket=tambahHari(hariIni,-20);
  for(const [i,[nama,jenjang,wali]] of MURID.entries()){
    const lahir=i===0?`${Number(hariIni.slice(0,4))-9}-${hariIni.slice(5)==='02-29'?'02-28':hariIni.slice(5)}`:LAHIR[i]!;
    const m=await buatMurid(ctx,muridInput.parse({nama,jenjang,tanggalLahir:lahir,wali:{nama:wali,msisdn:`0812000000${String(i+10)}`}}));
    murid.push(m.id);
    // Sample discounts: a sibling discount and a partial scholarship, so invoices, receipts and finance show them.
    const diskon=i===1?{diskon:0,diskonPersen:10,jenisDiskon:'saudara' as const,catatanDiskon:bahasa==='en'?'Second child':'Anak kedua'}
      :i===4?{diskon:0,diskonPersen:25,jenisDiskon:'beasiswa' as const}:undefined;
    if(i<5)await beliPaket(ctx,{muridId:m.id,programId:program.id,mulai:awalPaket,buatTagihan:true,diskon});
    else await beliPaket(ctx,{muridId:m.id,programId:spp.id,mulai:awalPaket,buatTagihan:false});
  }
  await riwayatDemo(db,ctx,hariIni,awalPaket,murid,[rani,dimas]);
  // Weekly schedule: today and the next two days.
  // Three seats, two taken, one student waiting: Home shows the card to move them in.
  const kelasSd=await buatJadwal(ctx,{tutorId:rani,judul:'Matematika SD',hari:hariIso(hariIni),jamMulai:'15:30',durasiMenit:90,muridIds:murid.slice(0,2),berlakuMulai:tambahHari(hariIni,-21),kapasitas:3});
  await tambahTunggu(ctx,kelasSd.id,{muridId:murid[5]!});
  // Two students who stopped, with their reasons, for the owner's trends.
  for(const [i,[nama,alasan,hari]] of ([['Gilang Pratama','pindah',40],['Hana Safitri','jadwal',12]] as const).entries()){
    const g=await buatMurid(ctx,muridInput.parse({nama,jenjang:'SD 3',wali:{nama:`Wali ${nama.split(' ')[0]}`,msisdn:`0812000000${30+i}`}}));
    await ubahMurid({...ctx,now:()=>new Date(now.getTime()-hari*86_400_000)},g.id,{aktif:false,alasanBerhenti:alasan});
  }
  await buatJadwal(ctx,{tutorId:dimas,judul:'Matematika SMP',hari:hariIso(tambahHari(hariIni,2)),jamMulai:'16:00',durasiMenit:90,muridIds:murid.slice(2,4),berlakuMulai:tambahHari(hariIni,-21)});
  // History of the last two weeks.
  const pola=['hadir','hadir','izin','hadir','alpa','hadir'] as const;
  for(let w=0;w<3;w++){
    const tanggal=tambahHari(hariIni,-(w*4+3));
    const s=await buatSesiTambahan(ctx,{tutorId:rani,judul:'Matematika',tanggal,jamMulai:'15:30',durasiMenit:90,pengganti:false,muridIds:murid.slice(0,5)});
    for(const [i,m] of murid.slice(0,5).entries()){
      const status=pola[(i+w)%pola.length]!;
      await catatKehadiran(ctx,s.id,{muridId:m,status});
      if(status==='hadir')await simpanCatatan(ctx,s.id,{muridId:m,materi:MATERI[(i+w)%MATERI.length]!,capaian:(i+w)%3===0?'perlu_latihan':'paham',nilai:65+((i*7+w*5)%30)});
    }
    // A class activity note on the latest session, for the parent page's Activity feed.
    if(w===0)await simpanKegiatan(ctx,s.id,{catatan:KEGIATAN});
  }
  // Some invoices already paid.
  const tagihan=await bacaTagihan(db,ctx.lembagaId,hariIni);
  for(const t of tagihan.slice(0,2))await catatPembayaran(ctx,t.id,{jumlah:t.netto,metode:'transfer'});
  if(tagihan[2])await catatPembayaran(ctx,tagihan[2].id,{jumlah:200000,metode:'tunai'});
  await tryoutDemo(db,ctx,hariIni,murid);
  // The partly paid invoice is on an instalment plan: the first instalment is covered, the rest is due next month.
  if(tagihan[2]&&tagihan[2].netto>200000)await aturCicilan(ctx,tagihan[2].id,{angsuran:[{jatuhTempo:tambahHari(hariIni,-5),jumlah:200000},
    {jatuhTempo:tambahHari(hariIni,25),jumlah:tagihan[2].netto-200000}]});
  await pemasaranDemo(db,ctx,now,program.id,spp.id);
  // Parent-facing extras: a made-up logo (a Pro extra; the demo shows the full product) and one
  // guardian who asked from the parent page to excuse Citra from the class in two days.
  await db.query('INSERT INTO logo_lembaga(lembaga_id,mime,isi,diunggah_oleh,diunggah_pada) VALUES ($1,$2,$3,$4,$5)',[ctx.lembagaId,'image/png',logoDemo(),penggunaId,now]);
  const lusa=tambahHari(hariIni,2);
  await wujudkanSesi(db,ctx.lembagaId,lusa);
  await db.query(`INSERT INTO izin_wali(lembaga_id,sesi_id,murid_id,wali_id,alasan,dibuat_pada)
    SELECT s.lembaga_id,s.id,m.id,m.wali_id,$4,$5 FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id
    WHERE s.lembaga_id=$1 AND s.tanggal=$2 AND m.id=$3`,
    [ctx.lembagaId,lusa,murid[2],bahasa==='en'?'Family event out of town.':'Ada acara keluarga di luar kota.',new Date(now.getTime()-2*3600_000)]);
  // Last month's progress reports from the template: approved (so the parent page has one to open,
  // print and share), except Alya's, left as a draft to review.
  const bulanLalu=periodeSebelumnya(periodeDari(hariIni));
  await buatDrafLembaga(db,ctx.lembagaId,bulanLalu,hariIni,naratorTemplat,()=>now);
  await db.query(`UPDATE laporan_bulanan SET status='disetujui',disetujui_oleh=$2,disetujui_pada=$3 WHERE lembaga_id=$1 AND periode=$4 AND murid_id<>$5`,
    [ctx.lembagaId,penggunaId,now,bulanLalu,murid[0]]);
  await nilaiDemo(ctx,hariIni,murid[2]!,rani,bahasa);
  // The fake WhatsApp is already "connected".
  await db.query(`INSERT INTO perangkat_wa(lembaga_id,device_id,status,terhubung_pertama_pada) VALUES ($1,$2,'terhubung',$3)`,[ctx.lembagaId,deviceIdUntuk(ctx.lembagaId),now]);
  return {penggunaId,lembagaId};
}

/*
 * Five months of history so the demo charts are meaningful: packages bought and paid every month
 * (growing student count), one invoice from last month unpaid (overdue), sessions twice a week
 * for eight weeks with about 85% attendance, and fake WhatsApp messages already sent.
 * Facts are recorded through the regular modules with the institution's clock set back (ctx.now), except
 * sessions from before the packages and WhatsApp sends (the device is a fake): those are plain history,
 * inserted in batches, because a visitor waits for this.
 */
async function riwayatDemo(db:Db,ctx:Ctx,hariIni:string,awalPaket:string,murid:string[],tutor:[string,string]) {
  const pada=(tanggal:string,jam=10)=>({...ctx,now:()=>new Date(`${tanggal}T${String(jam).padStart(2,'0')}:00:00+07:00`)});
  const [y,m]=hariIni.split('-').map(Number) as [number,number];
  for(let k=5;k>=1;k--){
    const d=new Date(Date.UTC(y,m-1-k,1));
    const awal=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-01`;
    const jumlahMurid=k>=4?3+(5-k):5; // 3, 4, then 5 students: a growing business
    for(let i=0;i<jumlahMurid;i++){
      const tgl=tambahHari(awal,i*2);
      // Monthly invoices only (without creating old packages), so the student's package card stays a single running one.
      const tagihan=await buatTagihan(pada(tgl),tagihanInput.parse({muridId:murid[i]!,jenis:'lain',deskripsi:`Paket Matematika 8x, ${NAMA_BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`,jumlah:480000,jatuhTempo:tambahHari(tgl,7)}));
      if(k===1&&i===4)continue; // last month: one invoice unpaid, now overdue
      const bayar=tambahHari(tgl,2+((i*3+k)%9));
      await catatPembayaran(pada(bayar,14),tagihan.id,{jumlah:480000,metode:(i+k)%3===0?'tunai':'transfer',dibayarPada:bayar});
    }
  }
  // Eight weeks of sessions: Tuesday group A, Thursday group B.
  const kelompok=[murid.slice(0,3),murid.slice(2,5)];
  const lama:Array<{sesi:string;tutor:string;judul:string;tanggal:string;jam:string;murid:string;status:string;materi:string|null;capaian:string|null;nilai:number|null}>=[];
  for(let w=8;w>=1;w--){
    for(const [g,anggota] of kelompok.entries()){
      const tanggal=tambahHari(hariIni,-(w*7)+g*2);
      const sesi={tutorId:tutor[g]!,judul:g===0?'Matematika SD':'Matematika SMP',tanggal,jamMulai:g===0?'15:30':'16:00',durasiMenit:90,pengganti:false,muridIds:anggota};
      const absen=anggota.map((mid,i)=>{
        const r=(w*7+g*3+i*5)%20,status=r<17?'hadir' as const:r===17?'izin' as const:r===18?'sakit' as const:'alpa' as const;
        return {muridId:mid,status,catatan:status==='hadir'&&r%2===0?{materi:MATERI[(w+i)%MATERI.length]!,capaian:r%3===0?'perlu_latihan' as const:'paham' as const,nilai:62+((w*9+i*7)%35)}:null};
      });
      // Before the first package started nothing is deducted, so those sessions are plain rows, written in one go below.
      if(tanggal<awalPaket){
        const id=randomUUID();
        for(const a of absen)lama.push({sesi:id,tutor:sesi.tutorId,judul:sesi.judul,tanggal,jam:sesi.jamMulai,murid:a.muridId,status:a.status,materi:a.catatan?.materi??null,capaian:a.catatan?.capaian??null,nilai:a.catatan?.nilai??null});
        continue;
      }
      const s=await buatSesiTambahan(pada(tanggal,8),sesi);
      for(const a of absen){
        await catatKehadiran(pada(tanggal,18),s.id,{muridId:a.muridId,status:a.status});
        if(a.catatan)await simpanCatatan(pada(tanggal,18),s.id,{muridId:a.muridId,...a.catatan});
      }
    }
  }
  await withTransaction(db,async tx=>{
    const baris=`jsonb_to_recordset($2::jsonb) AS x(sesi uuid,tutor uuid,judul text,tanggal date,jam time,murid uuid,status text,materi text,capaian text,nilai int)`,isi=JSON.stringify(lama);
    await tx.query(`INSERT INTO sesi(id,lembaga_id,tutor_id,judul,tanggal,jam_mulai,durasi_menit,pengganti) SELECT DISTINCT x.sesi,$1::uuid,x.tutor,x.judul,x.tanggal,x.jam,90,false FROM ${baris}`,[ctx.lembagaId,isi]);
    await tx.query(`INSERT INTO sesi_murid(lembaga_id,sesi_id,murid_id) SELECT $1::uuid,x.sesi,x.murid FROM ${baris}`,[ctx.lembagaId,isi]);
    await tx.query(`INSERT INTO kehadiran(lembaga_id,sesi_id,murid_id,status,dicatat_oleh) SELECT $1::uuid,x.sesi,x.murid,x.status,$3::uuid FROM ${baris}`,[ctx.lembagaId,isi,ctx.penggunaId]);
    await tx.query(`INSERT INTO catatan_sesi(lembaga_id,sesi_id,murid_id,materi,capaian,nilai,dicatat_oleh) SELECT $1::uuid,x.sesi,x.murid,x.materi,x.capaian,x.nilai,$3::uuid FROM ${baris} WHERE x.materi IS NOT NULL`,[ctx.lembagaId,isi,ctx.penggunaId]);
  });
  // Fake WhatsApp history for the last 13 days.
  const wali=await db.query<{id:string;msisdn:string;nama:string}>('SELECT id,msisdn,nama FROM wali WHERE lembaga_id=$1 ORDER BY nama',[ctx.lembagaId]);
  const kiriman:Array<Record<string,string|null>>=[];
  for(let h=13;h>=1;h--){
    const tanggal=tambahHari(hariIni,-h);
    const jumlah=2+((h*5)%4);
    for(let j=0;j<jumlah;j++){
      const w=wali.rows[(h+j)%wali.rows.length]!;
      const waktu=new Date(`${tanggal}T${String(8+j*2).padStart(2,'0')}:15:00+07:00`);
      const gagal=h===6&&j===0;
      kiriman.push({kunci:`demo:${tanggal}:${j}`,pemicu:j%2===0?'jadwal_besok':'pembayaran',wali:w.id,tujuan:w.msisdn,
        teks:j%2===0?`Halo ${w.nama}, pengingat les besok pukul 15.30 di Bimbel Cerdas.`:`Halo ${w.nama}, pembayaran sudah kami terima. Terima kasih.`,
        status:gagal?'gagal':'terkirim',alasan:gagal?'GOWA_SEND_400':null,waktu:waktu.toISOString(),dikirim:gagal?null:waktu.toISOString()});
    }
  }
  await db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,wali_id,tujuan,teks,status,alasan,kirim_setelah,batas_kirim,percobaan,dikirim_pada,dibuat_pada)
    SELECT $1::uuid,x.kunci,x.pemicu,x.wali,x.tujuan,x.teks,x.status,x.alasan,x.waktu,x.waktu,1,x.dikirim,x.waktu
    FROM jsonb_to_recordset($2::jsonb) AS x(kunci text,pemicu text,wali uuid,tujuan text,teks text,status text,alasan text,waktu timestamptz,dikirim timestamptz)`,[ctx.lembagaId,JSON.stringify(kiriman)]);
}

/*
 * One finished tryout from the ready-made bank (SMP mathematics), taken three days ago by five of
 * the six sample students, closed and shared with parents: the results tab, the shareable result
 * card and the parent portal all have something to show. Starting and finishing go through the student
 * routes' module functions with the clock set back; the fifty answers are written in one go.
 */
async function tryoutDemo(db:Db,ctx:Ctx,hariIni:string,murid:string[]) {
  const tanggal=tambahHari(hariIni,-3);
  const jam=(h:number,m=0)=>new Date(`${tanggal}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00+07:00`);
  const pada=(d:Date)=>({...ctx,now:()=>d});
  const {id}=await buatTryout(pada(jam(9)),tryoutInput.parse({judul:'Tryout Matematika SMP',mapel:'Matematika',muridIds:murid,
    acakSoal:false,tampilHasil:'setelah_ditutup',bagian:[{judul:'Matematika',durasiMenit:60}]}));
  const t=(await db.query<{token:string;bagian:string}>(`SELECT t.token,b.id AS bagian FROM tryout t JOIN tryout_bagian b ON b.lembaga_id=t.lembaga_id AND b.tryout_id=t.id
    WHERE t.lembaga_id=$1 AND t.id=$2`,[ctx.lembagaId,id])).rows[0]!;
  const kode=Array.from({length:10},(_,i)=>`smp-mat-${String(i+1).padStart(2,'0')}`);
  await ambilSiap(pada(jam(9)),id,{bagianId:t.bagian,kode});
  await bukaTryout(pada(jam(9,30)),id);
  const peserta=(await db.query<{id:string;murid_id:string}>('SELECT id,murid_id FROM tryout_peserta WHERE lembaga_id=$1 AND tryout_id=$2',[ctx.lembagaId,id])).rows;
  const soal=(await db.query<{id:string;kunci:number;n:number}>('SELECT id,kunci,jsonb_array_length(opsi)::int AS n FROM tryout_soal WHERE lembaga_id=$1 AND tryout_id=$2 ORDER BY urutan',[ctx.lembagaId,id])).rows;
  // Correct answers per student (out of 10); the sixth student did not take part.
  const benar=[9,7,8,6,10],jawaban:Array<{peserta:string;soal:string;pilihan:number|null;pada:string}>=[];
  for(const [i,mid] of murid.slice(0,5).entries()){
    const p=peserta.find(x=>x.murid_id===mid)!;
    const {kunci}=await masukPeserta(db,t.token,undefined,{pesertaId:p.id});
    const mulai=jam(10,i*2);
    await mulaiPeserta(db,t.token,kunci,mulai);
    for(const [j,q] of soal.entries()){
      // Wrong answers land on different questions for different students, one left blank now and then.
      const salah=((j+i*3)%10)>=benar[i]!;
      const pilihan=!salah?q.kunci:(j+i)%4===0?null:(q.kunci+1)%q.n;
      jawaban.push({peserta:p.id,soal:q.id,pilihan,pada:new Date(mulai.getTime()+(j+1)*150_000).toISOString()});
    }
    await lanjutPeserta(db,t.token,kunci,{ke:0},new Date(mulai.getTime()+(28+i*3)*60_000));
  }
  await db.query(`INSERT INTO tryout_jawaban(lembaga_id,tryout_id,peserta_id,soal_id,pilihan,dijawab_pada)
    SELECT $1::uuid,$2::uuid,x.peserta,x.soal,x.pilihan,x.pada FROM jsonb_to_recordset($3::jsonb) AS x(peserta uuid,soal uuid,pilihan int,pada timestamptz)`,[ctx.lembagaId,id,JSON.stringify(jawaban)]);
  await tutupTryout(pada(jam(12)),id);
  await bagikanHasil(pada(jam(12,5)),id);
}

/**
 * Getting new students: a page ready to preview (a demo never publishes one), prospects from each
 * source in each status, and testimonials from sample guardians. Fictional names, 0812-0000-xxxx numbers.
 */
const CALON=[
  ['Gilang Saputra','SD 3','Ibu Ratna','081200000031','halaman','baru',0,'Ingin les Matematika 2x seminggu.'],
  ['Hana Kirana','SMP 2','Pak Yusuf','081200000032','halaman','baru',1,null],
  ['Intan Permata','SD 6','Ibu Dewi','081200000033','manual','dihubungi',2,'Tanya jadwal sore.'],
  ['Joko Prasetyo','SMP 3','Ibu Lina','081200000034','halaman','uji_coba',4,'Kelas percobaan Kamis.'],
  ['Kirana Ayu','SD 5','Pak Bambang','081200000035','manual','tidak_lanjut',9,'Jadwal tidak cocok.'],
] as const;
async function pemasaranDemo(db:Db,ctx:Ctx,now:Date,programId:string,sppId:string) {
  await db.query(`UPDATE lembaga SET halaman_deskripsi=$2,halaman_wa=$3,halaman_harga=true,halaman_jadwal=true WHERE id=$1`,
    [ctx.lembagaId,'Bimbel kecil untuk SD dan SMP. Kelas maksimal 6 anak, guru sabar, laporan belajar tiap bulan untuk orang tua.','6281200000090']);
  for(const [i,[nama,jenjang,wali,wa,sumber,status,hari,catatan]] of CALON.entries()){
    const pada=new Date(now.getTime()-hari*24*3600_000-i*3600_000);
    await db.query(`INSERT INTO calon_murid(lembaga_id,nama_anak,jenjang,nama_wali,msisdn,program_id,catatan,sumber,status,dibuat_pada,diubah_pada)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,[ctx.lembagaId,nama,jenjang,wali,`62${wa.slice(1)}`,i%2===0?programId:sppId,catatan,sumber,status,pada]);
  }
  const wali=await db.query<{id:string;nama:string}>('SELECT id,nama FROM wali WHERE lembaga_id=$1 ORDER BY nama LIMIT 3',[ctx.lembagaId]);
  const isi=['Anak saya jadi lebih percaya diri di pelajaran Matematika. Laporannya rapi dan jelas.',
    'Jadwal dan tagihan jelas lewat WhatsApp, kami tidak perlu bertanya terus.',
    'Gurunya sabar dan anak saya senang datang les.'];
  for(const [i,w] of wali.rows.entries())await db.query(`INSERT INTO testimoni(lembaga_id,wali_id,nama_tampil,isi,status,dibuat_pada,diubah_pada) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
    [ctx.lembagaId,w.id,w.nama,isi[i]!,i<2?'tampil':'menunggu',new Date(now.getTime()-(i+1)*86400_000)]);
}

/** A made-up logo for the demo institution: a blue rounded tile with a white open book, as a 128 px PNG. */
function logoDemo():Buffer {
  const n=128;
  const crcTabel=Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  const crc=(b:Buffer)=>{let c=0xffffffff;for(const x of b)c=crcTabel[(c^x)&0xff]!^(c>>>8);return (c^0xffffffff)>>>0;};
  const potong=(jenis:string,data:Buffer)=>{const p=Buffer.alloc(4);p.writeUInt32BE(data.length);const isi=Buffer.concat([Buffer.from(jenis,'ascii'),data]);
    const c=Buffer.alloc(4);c.writeUInt32BE(crc(isi));return Buffer.concat([p,isi,c]);};
  const baris:number[]=[];
  for(let y=0;y<n;y++){
    baris.push(0);
    for(let x=0;x<n;x++){
      // Rounded tile: transparent outside a 24 px corner radius.
      const r=24,dx=Math.max(r-x,x-(n-1-r),0),dy=Math.max(r-y,y-(n-1-r),0);
      const dalam=dx*dx+dy*dy<=r*r;
      // Open book: two pages tilted toward a spine at the centre.
      const kiri=x>=26&&x<62&&y>=38+(x-26)*0.22&&y<=86+(x-26)*0.22;
      const kanan=x>66&&x<=102&&y>=38+(102-x)*0.22&&y<=86+(102-x)*0.22;
      const buku=kiri||kanan;
      const [rr,gg,bb]=buku?[255,255,255]:[37,99,235];
      baris.push(rr,gg,bb,dalam?255:0);
    }
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(n,0);ihdr.writeUInt32BE(n,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),potong('IHDR',ihdr),potong('IDAT',deflateSync(Buffer.from(baris))),potong('IEND',Buffer.alloc(0))]);
}

/** Deletes demo institutions older than 24 hours, along with their accounts. */
export async function bersihkanDemo(db:Db,now:Date):Promise<number> {
  const lama=await db.query<{id:string}>(`SELECT id FROM lembaga WHERE demo AND dibuat_pada<$1`,[new Date(now.getTime()-24*3600_000)]);
  for(const {id} of lama.rows)await hapusLembaga(db,id);
  return lama.rows.length;
}

/** Institution deletion: the only path allowed to delete append-only facts. */
export async function hapusLembaga(db:Db,lembagaId:string) {
  await withTransaction(db,async tx=>{
    await tx.query(`SET LOCAL les.hapus_lembaga = 'on'`);
    const pengguna=await tx.query<{pengguna_id:string}>('SELECT pengguna_id FROM keanggotaan WHERE lembaga_id=$1',[lembagaId]);
    // Explicit order child -> parent: composite foreign keys don't follow CASCADE from the institution.
    // Tryouts first: their participants point at students (tryout cascades to sections, questions, participants, answers).
    await tx.query('DELETE FROM tryout WHERE lembaga_id=$1',[lembagaId]);
    // Gradebooks point at students too; the rest of a class goes with it.
    for(const t of ['rapor_ditarik','rapor','riwayat_nilai','kelas_nilai'])await tx.query(`DELETE FROM ${t} WHERE lembaga_id=$1`,[lembagaId]);
    for(const t of ['kiriman_email','tautan_masuk','kiriman_wa','laporan_bulanan','pembayaran_honor','catatan_gateway','tinjau_online','pembayaran_online','pembayaran','tagihan','mutasi_kuota','foto_kegiatan','kegiatan_sesi','catatan_sesi','kehadiran','sesi_murid','sesi',
      'jadwal_murid','jadwal','paket_beku','paket_murid','program','murid','wali'])
      await tx.query(`DELETE FROM ${t} WHERE lembaga_id=$1`,[lembagaId]);
    await tx.query('DELETE FROM lembaga WHERE id=$1',[lembagaId]);
    // Accounts that still work at another branch keep their account.
    await tx.query('DELETE FROM pengguna p WHERE p.id=ANY($1::uuid[]) AND NOT EXISTS (SELECT 1 FROM keanggotaan k WHERE k.pengguna_id=p.id)',[pengguna.rows.map(r=>r.pengguna_id)]);
  });
}

import { aturTutor,buatKelas,detailKelas,simpanNilai,tambahMapel,tambahPenilaian,tambahSiswa,mapelInput,simpanNilaiInput } from './nilai.js';
import { simpanCatatanRapor,terbitkan } from './rapor.js';
import type { Bahasa } from './bahasa.js';
import type { Ctx } from './context.js';

/*
 * One gradebook for the demo: a fictional class 7A of twelve, three subjects, published report
 * cards, and one newer daily grade that is only half filled in, so the grid shows empty cells, a
 * grade below the passing grade, a remedial, and a report that changed since it was published.
 * Citra is linked to the sample student of that name, so her guardian's page shows the report.
 */
const SISWA=['Aditya Pranata','Bella Anindya','Citra Lestari','Danu Wijaya','Eka Rahmawati','Farhan Maulana','Gita Puspita','Hafiz Ramadhan','Indah Permatasari','Joko Susilo','Kania Dewi','Lukman Hakim'];

export async function nilaiDemo(ctx:Ctx,hariIni:string,citraId:string,tutorId:string,bahasa:Bahasa):Promise<void> {
  const en=bahasa==='en';
  const [y,m]=hariIni.split('-').map(Number) as [number,number];
  const awal=m>=7?y:y-1;
  const {id}=await buatKelas(ctx,{nama:'7A',tahunAjaran:`${awal}/${awal+1}`,semester:m>=7?1:2,tingkat:en?'Grade 7':'Kelas 7',sekolah:'SMP Harapan Cerdas',waliKelas:'Rani Pratiwi'});
  await aturTutor(ctx,id,{tutorIds:[tutorId]});
  await tambahSiswa(ctx,id,{siswa:SISWA.map((nama,i)=>({nama,nis:String(7001+i),...nama.startsWith('Citra')?{muridId:citraId}:{}}))});
  await tambahMapel(ctx,id,mapelInput.parse({nama:en?['Mathematics','Indonesian','Science']:['Matematika','Bahasa Indonesia','IPA'],kkm:75}));
  const awalKelas=await detailKelas(ctx,id);
  // A second daily grade and daily test in every subject.
  const kedua=awalKelas.mapel.flatMap(mp=>mp.komponen.slice(0,2)).map(k=>({id:k.id,nama:k.penilaian[0]!.nama.replace('1','2')}));
  await ctx.db.query('INSERT INTO penilaian(lembaga_id,komponen_id,nama,maks,urutan) SELECT $1::uuid,x.id,x.nama,100,1 FROM unnest($2::uuid[],$3::text[]) AS x(id,nama)',[ctx.lembagaId,kedua.map(k=>k.id),kedua.map(k=>k.nama)]);
  const k=await detailKelas(ctx,id);
  for(const [mi,mp] of k.mapel.entries()){
    const p=mp.komponen.flatMap(c=>c.penilaian);
    await simpanNilai(ctx,mp.id,simpanNilaiInput.parse({sel:p.flatMap((x,pi)=>k.siswa.map((s,si)=>{
      const nilai=70+(si*11+pi*7+mi*5+si*pi)%29-(si===9?8:0);
      return {penilaianId:x.id,siswaId:s.id,nilai,remedial:nilai<75&&(si+pi)%2===0?Math.min(85,nilai+12):null,versi:0};
    }))}));
  }
  const predikat=['A','B','A','B'] as const;
  const sikap=en?['Polite, and helps classmates.','Diligent; needs to speak up more in class.','Disciplined and responsible.','Friendly; needs reminders to hand work in on time.']
    :['Santun dan suka membantu teman.','Rajin, perlu lebih berani bertanya di kelas.','Disiplin dan bertanggung jawab.','Ramah, perlu diingatkan untuk mengumpulkan tugas tepat waktu.'];
  await simpanCatatanRapor(ctx,id,{catatan:k.siswa.map((s,i)=>({siswaId:s.id,sikapPredikat:predikat[i%4]!,sikapDeskripsi:sikap[i%4]!,sakit:i%3,izin:i%4===1?1:0,alpa:i===9?2:0,
    ekskul:i%2===0?[{nama:en?'Scouts':'Pramuka',keterangan:en?'Active':'Aktif'}]:[],catatan:en?'Keep up the good work and keep reading at home.':'Pertahankan semangat belajar dan biasakan membaca di rumah.',versi:0}))});
  await terbitkan(ctx,id,{izinkanBelumLengkap:false});
  // After publishing: a third daily grade, still being entered.
  const harian=k.mapel[0]!.komponen[0]!;
  const baru=await tambahPenilaian(ctx,harian.id,{nama:harian.penilaian[0]!.nama.replace('1','3'),tanggal:hariIni,maks:100});
  await simpanNilai(ctx,k.mapel[0]!.id,simpanNilaiInput.parse({sel:k.siswa.slice(0,7).map((s,i)=>({penilaianId:baru.id,siswaId:s.id,nilai:72+i*4,versi:0}))}));
}

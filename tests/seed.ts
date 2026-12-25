import type { Db } from '../packages/database/src/client.js';
import type { Client } from './helpers.js';

/** A valid 1x1 PNG, for the proof upload tests. */
export const PNG_KECIL='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export interface Seed {
  /** sample id per route prefix: /api/<prefix>/:id */
  ids:Record<string,string>;
  /** VALID body for every route with an id, so the 404 is not masked by a 400 validation error. */
  body(method:string,url:string):unknown;
}

/**
 * Creates one object for every route prefix that has an id, plus a valid body to
 * call it with. Add new prefixes/bodies here when adding routes — the isolation
 * test fails if any route is not covered.
 */
export async function seedObjek(c:Client,db:Db,tanggal='2026-12-09'):Promise<Seed> {
  const tag=Math.random().toString(36).slice(2,8);
  const nomor=`0812${String(Math.floor(Math.random()*1e7)).padStart(7,'0')}`;
  const tutor=await c.ok('POST','/api/tim',{nama:'Tutor',email:`tutor-${tag}@contoh.id`,sandi:'rahasia-123',peran:'tutor',tarifSesi:40000});
  const program=await c.ok('POST','/api/program',{tipe:'paket',nama:'Matematika 8x',jumlahPertemuan:8,masaBerlakuHari:60,harga:400000});
  const m=await c.ok('POST','/api/murid',{nama:'Budi',jenjang:'SMP',wali:{nama:'Ibu Budi',msisdn:nomor}});
  const paket=await c.ok('POST','/api/paket',{muridId:m.id,programId:program.id,mulai:'2026-12-01'});
  const jadwal=await c.ok('POST','/api/jadwal',{judul:'Mat Budi',hari:3,jamMulai:'16:00',muridIds:[m.id],berlakuMulai:'2026-12-01'});
  const sesi=await c.ok('POST','/api/sesi',{judul:'Pengganti',tanggal,jamMulai:'10:00',muridIds:[m.id],pengganti:true});
  const tagihan=(await c.ok('GET',`/api/tagihan?muridId=${m.id}`))[0];
  const bayar=await c.ok('POST',`/api/tagihan/${tagihan.id}/bayar`,{jumlah:1000,metode:'tunai'});
  await c.ok('POST','/api/wa-sambung');
  await c.ok('GET','/api/wa');
  const kiriman=await c.ok('POST','/api/wa-uji',{msisdn:nomor});
  await c.ok('POST',`/api/sesi/${sesi.id}/kehadiran`,{muridId:m.id,status:'hadir'});
  await c.ok('POST','/api/laporan-draf',{periode:'2026-12'});
  const lap=(await c.ok('GET','/api/laporan?periode=2026-12'))[0];
  const gambar=await c.ok('POST','/api/gambar-soal',{dataUrl:PNG_KECIL});
  await c.ok('PUT',`/api/sesi/${sesi.id}/kegiatan`,{catatan:'Belajar pecahan'});
  const foto=await c.ok('POST',`/api/sesi/${sesi.id}/foto`,{dataUrl:PNG_KECIL});
  const bank=await c.ok('POST','/api/bank-soal',{teks:'1+1?',opsi:['1','2'],kunci:1,mapel:'Matematika'});
  const to=await c.ok('POST','/api/tryout',{judul:'Tryout isolasi',jadwalIds:[jadwal.id]});
  const toDetail0=await c.ok('GET',`/api/tryout/${to.id}`);
  const bagianId=toDetail0.bagian[0].id;
  await c.ok('POST',`/api/tryout/${to.id}/soal`,{bagianId,soal:[{teks:'2+2?',opsi:['3','4'],kunci:1}]});
  const toDetail=await c.ok('GET',`/api/tryout/${to.id}`);
  const papan=await c.ok('POST','/api/papan',{tryoutId:to.id});
  // An order (billing on): its route is /api/langganan/pesanan/:id.
  const pesanan=await c.req('POST','/api/langganan/pesanan',{produk:'kredit_kecil'});
  // Prospect and testimonial (the testimonial is written by the guardian through the portal link).
  const calon=await c.ok('POST','/api/calon-murid',{namaAnak:'Calon',msisdn:nomor});
  const portalWali=await c.ok('GET',`/api/wali/${m.waliId}`);
  const tokenWali=String(portalWali.tautanPortal).split('/w/')[1];
  await c.ok('POST',`/api/publik/wali/${tokenWali}/testimoni`,{nama:'Ibu Budi',isi:'Anak saya jadi senang belajar.'});
  const testimoni=(await c.ok('GET','/api/testimoni'))[0];
  // A guardian's absence request for a session a week later, sent through the parent page.
  const nanti=new Date(Date.parse(`${tanggal}T00:00:00Z`)+7*86_400_000).toISOString().slice(0,10);
  const sesiNanti=await c.ok('POST','/api/sesi',{judul:'Nanti',tanggal:nanti,jamMulai:'10:00',muridIds:[m.id]});
  const izin=await c.ok('POST',`/api/publik/wali/${tokenWali}/izin`,{sesiId:sesiNanti.id,muridId:m.id,alasan:'Acara keluarga'});
  // Gradebook: a class with a linked student, a subject, one grade and a published report card.
  const kelasNilai=await c.ok('POST','/api/kelas-nilai',{nama:'7A',tahunAjaran:'2026/2027',semester:1});
  await c.ok('POST',`/api/kelas-nilai/${kelasNilai.id}/siswa`,{siswa:[{nama:'Budi',muridId:m.id}]});
  await c.ok('POST',`/api/kelas-nilai/${kelasNilai.id}/mapel`,{nama:['Matematika']});
  const isiKelas=await c.ok('GET',`/api/kelas-nilai/${kelasNilai.id}`);
  const mapelNilai=isiKelas.mapel[0],komponenNilai=mapelNilai.komponen[0],penilaian=komponenNilai.penilaian[0],siswaNilai=isiKelas.siswa[0];
  await c.ok('PUT',`/api/mapel-nilai/${mapelNilai.id}/nilai`,{sel:[{penilaianId:penilaian.id,siswaId:siswaNilai.id,nilai:80,versi:0}]});
  await c.ok('POST',`/api/kelas-nilai/${kelasNilai.id}/terbit`,{izinkanBelumLengkap:true});
  const raporNilai=(await c.ok('GET',`/api/siswa-nilai/${siswaNilai.id}/rapor`))[0];
  // An online payment that does not fit its invoice. Written directly: the real path needs a gateway and a plan.
  const tinjau=(await db.query<{id:string}>(`WITH p AS (INSERT INTO pembayaran_online(lembaga_id,tagihan_id,kode,simulasi,jumlah,status,dibuat_pada,kedaluwarsa_pada)
      SELECT lembaga_id,id,'inv-'||replace(gen_random_uuid()::text,'-',''),true,1000,'perlu_tinjau',now(),now() FROM tagihan WHERE id=$1 RETURNING id,lembaga_id)
    INSERT INTO tinjau_online(lembaga_id,pembayaran_online_id,alasan,jumlah,dibuat_pada) SELECT lembaga_id,id,'MELEBIHI_SISA',1000,now() FROM p RETURNING id`,[tagihan.id])).rows[0]!;
  // A key and a webhook, where the institution may have them (Pro with billing on, and a vault).
  const kunci=await c.req('POST','/api/kunci-api',{nama:'Isolasi',cakupan:['students:read']});
  const hook=await c.req('POST','/api/webhook',{url:'https://hooks.bimbel-contoh.com/terima',peristiwa:['student.created']});
  const kirimanHook=hook.status===200?await c.ok('POST',`/api/webhook/${hook.body.id}/uji`):null;
  const ids:Record<string,string>={'kelas-nilai':kelasNilai.id,'siswa-nilai':siswaNilai.id,'mapel-nilai':mapelNilai.id,'komponen-nilai':komponenNilai.id,penilaian:penilaian.id,'rapor-nilai':raporNilai.id,'pembayaran-tinjau':tinjau.id,...kunci.status===200?{'kunci-api':kunci.body.id}:{},...kirimanHook?{webhook:hook.body.id,'kiriman-webhook':kirimanHook.id}:{},'calon-murid':calon.id,testimoni:testimoni.id,...pesanan.status===200?{langganan:pesanan.body.id}:{},'wa-kiriman':kiriman.id,laporan:lap.id,tim:tutor.id,program:program.id,murid:m.id,wali:m.waliId,paket:paket.id,jadwal:jadwal.id,sesi:sesi.id,
    tagihan:tagihan.id,pembayaran:bayar.id,tryout:to.id,'tryout-soal':toDetail.bagian[0].soal[0].id,'tryout-peserta':toDetail.peserta[0].id,'bank-soal':bank.id,'gambar-soal':gambar.id,papan:papan.id,
    'foto-kegiatan':foto.id,'izin-wali':izin.id};
  await c.ok('POST',`/api/pembayaran/${bayar.id}/bukti`,{dataUrl:PNG_KECIL});
  const bodies:Record<string,unknown>={
    'PATCH /api/kelas-nilai/:id':{nama:'X'},
    'PUT /api/kelas-nilai/:id/tutor':{tutorIds:[tutor.id]},
    'POST /api/kelas-nilai/:id/siswa':{siswa:[{nama:'X'}]},
    'PUT /api/kelas-nilai/:id/urutan':{siswaIds:[siswaNilai.id]},
    'POST /api/kelas-nilai/:id/mapel':{nama:['X']},
    'PUT /api/kelas-nilai/:id/catatan':{catatan:[{siswaId:siswaNilai.id,sikapPredikat:'A',sikapDeskripsi:null,sakit:1,izin:null,alpa:null,ekskul:[],catatan:null,versi:0}]},
    'PATCH /api/siswa-nilai/:id':{nama:'X'},
    'PUT /api/siswa-nilai/:id/deskripsi':{mapelId:mapelNilai.id,teks:'X'},
    'POST /api/siswa-nilai/:id/deskripsi-ai':{mapelId:mapelNilai.id},
    'PATCH /api/mapel-nilai/:id':{nama:'X'},
    'PUT /api/mapel-nilai/:id/komponen':{komponen:[{nama:'X',bobot:100,dihitung:true}]},
    'PUT /api/mapel-nilai/:id/nilai':{sel:[{penilaianId:penilaian.id,siswaId:siswaNilai.id,nilai:1,versi:1}]},
    'POST /api/komponen-nilai/:id/penilaian':{nama:'X'},
    'POST /api/komponen-nilai/:id/tryout':{tryoutId:to.id},
    'PATCH /api/penilaian/:id':{nama:'X'},
    'PATCH /api/tim/:id':{tarifSesi:1},
    'PATCH /api/program/:id':{nama:'X'},
    'PATCH /api/murid/:id':{nama:'X'},
    'PATCH /api/wali/:id':{nama:'X'},
    'PATCH /api/jadwal/:id':{judul:'X'},
    'POST /api/jadwal/:id/murid':{muridId:m.id},
    'POST /api/jadwal/:id/tunggu':{muridId:m.id},
    'POST /api/jadwal/:id/tunggu-masuk':{muridId:m.id},
    'POST /api/jadwal/:id/tunggu-batal':{muridId:m.id},
    'POST /api/paket/:id/koreksi':{delta:1,alasan:'uji isolasi'},
    'POST /api/paket/:id/perpanjang':{buatTagihan:false},
    'POST /api/sesi/:id/kehadiran':{muridId:m.id,status:'hadir'},
    'PUT /api/sesi/:id/catatan':{muridId:m.id,materi:'X'},
    'PUT /api/sesi/:id/kegiatan':{catatan:'X'},
    'POST /api/sesi/:id/foto':{dataUrl:PNG_KECIL},
    'PUT /api/tagihan/:id/cicilan':{angsuran:[{jatuhTempo:'2030-01-01',jumlah:1},{jatuhTempo:'2030-02-01',jumlah:1}]},
    'POST /api/tagihan/:id/bayar':{jumlah:1,metode:'tunai'},
    'POST /api/pembayaran-tinjau/:id/selesai':{catatan:'uji isolasi'},
    'POST /api/pembayaran/:id/batal':{alasan:'uji isolasi'},
    'PATCH /api/laporan/:id':{evaluasi:'uji isolasi'},
    'POST /api/pembayaran/:id/bukti':{dataUrl:PNG_KECIL},
    'PATCH /api/tryout/:id':{judul:'X'},
    'POST /api/tryout/:id/soal':{bagianId,soal:[{teks:'X',opsi:['a','b'],kunci:0}]},
    'POST /api/tryout/:id/impor-soal':{bagianId,baris:[{teks:'X',a:'1',b:'2',kunci:'A'}]},
    'POST /api/tryout/:id/ambil-bank':{bagianId,soalIds:[bank.id]},
    'POST /api/tryout/:id/ambil-siap':{bagianId,kode:['sd-mat-01']},
    'PATCH /api/tryout-soal/:id':{teks:'X'},
    'POST /api/tryout-soal/:id/geser':{arah:'naik'},
    'POST /api/tryout-peserta/:id/reset':{ulang:false},
    'PATCH /api/bank-soal/:id':{teks:'X'},
    'PATCH /api/papan/:id':{judul:'X'},
    'PATCH /api/calon-murid/:id':{status:'dihubungi'},
    'POST /api/calon-murid/:id/jadikan-murid':{nama:'X',namaWali:'Y',msisdn:'081299990000'},
    'PATCH /api/webhook/:id':{peristiwa:['payment.recorded']},
    'PATCH /api/testimoni/:id':{status:'tampil'},
    'POST /api/papan/:id/aksi':{klien:'isolasi',aksi:[{jenis:'garis',halaman:0,id:'garis1',alat:'pena',warna:'merah',tebal:4,dari:0,titik:[1,2,0.5],selesai:true}]},
  };
  return {ids,body:(method,url)=>bodies[`${method} ${url}`]??(method==='GET'?undefined:{})};
}

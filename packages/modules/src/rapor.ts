import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { hitungNilai,totalBobot,type Ambang,type HasilNilai,type Predikat } from '../../shared/src/nilai.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import type { Bahasa } from './bahasa.js';
import { bacaKelas,bacaMapel,bacaSel,bacaSiswa,catatDitarik,kelasDari,kunciDari,kunciKelas,kunciSel,pernahSiswa,skemaHitung,type KelasRow,type MapelBaca,type SiswaBaca } from './nilai.js';
import { angkaSah,bersihkan } from './laporan-ai.js';
import { pemakaiDari } from './kredit.js';
import { pakaiAi,type AksesKunci,type PanggilAi } from './ai.js';
import { waliDariToken } from './portal.js';
import { catatPeristiwa } from './webhook.js';
import { versiLogoTampil,type OpsiLogo } from './logo.js';

/*
 * Report cards from a gradebook class (decision 0007). A draft is put together from the grades on
 * every read. Publishing freezes that content as a revision in `rapor`, which the database refuses
 * to change; publishing again after a change adds the next revision and the old one stays.
 *
 * The parent page shows a revision to the guardian of the murid it was published for (`murid_id`,
 * frozen with it), only while it is the latest one and not withdrawn. So linking a student to
 * another murid changes nothing there until the report is published again or withdrawn.
 *
 * The text for guardians follows the institution's language (`bahasa_wali`), like every report.
 */

const teksAtauNull=(maks:number)=>z.string().trim().max(maks).nullable().transform(s=>s||null);
const hari=z.number().int().min(0).max(366).nullable();
export const catatanInput=z.object({catatan:z.array(z.object({
  siswaId:z.uuid(),
  sikapPredikat:z.enum(['A','B','C','D']).nullable(),sikapDeskripsi:teksAtauNull(600),
  sakit:hari,izin:hari,alpa:hari,
  ekskul:z.array(z.object({nama:z.string().trim().min(1).max(60),keterangan:teksAtauNull(200)}).strict()).max(6),
  catatan:teksAtauNull(1000),
  /** The version that was loaded; 0 = never saved. */
  versi:z.number().int().min(0),
}).strict()).min(1).max(100)}).strict();
export const deskripsiInput=z.object({mapelId:z.uuid(),teks:teksAtauNull(1000)}).strict();
export const deskripsiAiInput=z.object({mapelId:z.uuid()}).strict();
export const terbitInput=z.object({
  /** Only these students; without it the whole roster. */
  siswaIds:z.array(z.uuid()).min(1).max(100).optional(),
  /** Of these the withdrawn report may be shown again. Every other withdrawn one is skipped, because the caller's screen may be older than the withdrawal. */
  terbitUlang:z.array(z.uuid()).max(100).optional(),
  /** Publish although grades are missing: those subjects are printed without a final grade. */
  izinkanBelumLengkap:z.boolean().default(false),
}).strict();

export interface Catatan {
  siswaId:string; sikapPredikat:Predikat|null; sikapDeskripsi:string|null; sakit:number|null; izin:number|null; alpa:number|null;
  ekskul:Array<{nama:string;keterangan:string|null}>; catatan:string|null; versi:number;
}
export interface MapelRapor {
  mapelId:string; nama:string; kkm:number; akhir:number|null; predikat:Predikat|null; tuntas:boolean|null; deskripsi:string|null;
}
/** Everything a printed report card says. This is what publishing freezes. */
export interface IsiRapor {
  format:1; bahasa:Bahasa; sekolah:string; kota:string|null;
  kelas:{nama:string;tahunAjaran:string;semester:1|2;tingkat:string|null;waliKelas:string|null};
  siswa:{nama:string;nis:string|null;nisn:string|null};
  ambang:Ambang; mapel:MapelRapor[]; lengkap:boolean;
  sikap:{predikat:Predikat|null;deskripsi:string|null};
  hadir:{sakit:number|null;izin:number|null;alpa:number|null};
  ekskul:Array<{nama:string;keterangan:string|null}>; catatan:string|null;
}

// ---------- Conduct, absences, extracurriculars, homeroom note ----------
const KOLOM_CATATAN=`c.siswa_id AS "siswaId",c.sikap_predikat AS "sikapPredikat",c.sikap_deskripsi AS "sikapDeskripsi",c.sakit,c.izin,c.alpa,c.ekskul,c.catatan,c.versi`;
const catatanKosong=(siswaId:string):Catatan=>({siswaId,sikapPredikat:null,sikapDeskripsi:null,sakit:null,izin:null,alpa:null,ekskul:[],catatan:null,versi:0});

async function bacaCatatan(db:Queryable,lembagaId:string,kelasId:string):Promise<Map<string,Catatan>> {
  const r=await db.query<Catatan>(`SELECT ${KOLOM_CATATAN} FROM catatan_rapor c JOIN siswa_nilai s ON s.lembaga_id=c.lembaga_id AND s.id=c.siswa_id
    WHERE c.lembaga_id=$1 AND s.kelas_id=$2 AND s.keluar_pada IS NULL`,[lembagaId,kelasId]);
  return new Map(r.rows.map(c=>[c.siswaId,c]));
}

export async function daftarCatatan(ctx:Ctx,kelasId:string):Promise<Catatan[]> {
  await bacaKelas(ctx,ctx.db,kelasId);
  const [siswa,c]=await Promise.all([bacaSiswa(ctx.db,ctx.lembagaId,kelasId),bacaCatatan(ctx.db,ctx.lembagaId,kelasId)]);
  return siswa.map(s=>c.get(s.id)??catatanKosong(s.id));
}

const samaIsi=(a:unknown,b:unknown):boolean=>kanonik(a)===kanonik(b);
/** JSON with sorted keys: jsonb does not keep their order. */
function kanonik(v:unknown):string {
  if(Array.isArray(v))return `[${v.map(kanonik).join(',')}]`;
  if(v&&typeof v==='object')return `{${Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:1).map(([k,x])=>`${JSON.stringify(k)}:${kanonik(x)}`).join(',')}}`;
  return JSON.stringify(v)??'null';
}

/** Same rule as grades: a row somebody else changed since it was loaded comes back in `bentrok`. */
export async function simpanCatatanRapor(ctx:Ctx,kelasId:string,input:z.infer<typeof catatanInput>) {
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,kelasId);
    const siswa=new Set((await bacaSiswa(tx,ctx.lembagaId,kelasId)).map(s=>s.id));
    const lama=await bacaCatatan(tx,ctx.lembagaId,kelasId);
    const lenyap=input.catatan.filter(c=>!siswa.has(c.siswaId)).map(c=>c.siswaId);
    if(lenyap.length&&(await pernahSiswa(tx,ctx.lembagaId,kelasId,lenyap)).size!==new Set(lenyap).size)throw notFound();
    if(new Set(input.catatan.map(c=>c.siswaId)).size!==input.catatan.length)throw new AppError(400,'INPUT_TIDAK_VALID',{catatan:'ganda'});
    const tersimpan:Array<{siswaId:string;versi:number}>=[],bentrok:Catatan[]=[],tulis:Array<Omit<Catatan,'versi'>>=[];
    for(const {versi,...c} of input.catatan){
      if(!siswa.has(c.siswaId))continue;
      const {versi:kini,...ada}=lama.get(c.siswaId)??catatanKosong(c.siswaId);
      if(samaIsi(c,ada))tersimpan.push({siswaId:c.siswaId,versi:kini});
      else if(kini!==versi)bentrok.push({...ada,versi:kini});
      else tulis.push(c);
    }
    if(tulis.length)tersimpan.push(...(await tx.query<{siswaId:string;versi:number}>(`INSERT INTO catatan_rapor(lembaga_id,siswa_id,sikap_predikat,sikap_deskripsi,sakit,izin,alpa,ekskul,catatan)
      SELECT $1,x."siswaId",x."sikapPredikat",x."sikapDeskripsi",x.sakit,x.izin,x.alpa,x.ekskul,x.catatan
      FROM jsonb_to_recordset($2::jsonb) AS x("siswaId" uuid,"sikapPredikat" text,"sikapDeskripsi" text,sakit smallint,izin smallint,alpa smallint,ekskul jsonb,catatan text)
      ON CONFLICT (siswa_id) DO UPDATE SET sikap_predikat=EXCLUDED.sikap_predikat,sikap_deskripsi=EXCLUDED.sikap_deskripsi,sakit=EXCLUDED.sakit,izin=EXCLUDED.izin,alpa=EXCLUDED.alpa,
        ekskul=EXCLUDED.ekskul,catatan=EXCLUDED.catatan,versi=catatan_rapor.versi+1 RETURNING siswa_id AS "siswaId",versi`,[ctx.lembagaId,JSON.stringify(tulis)])).rows);
    return {tersimpan,bentrok,ditolak:lenyap.map(siswaId=>({siswaId,alasan:'hilang' as const}))};
  });
}

// ---------- Description per subject ----------
const angkaTeks=(n:number,b:Bahasa)=>b==='id'?String(n).replace('.',','):String(n);

/**
 * The description without AI: the result against the passing grade, the strongest and the weakest
 * counting component. Null while the subject is incomplete, because there is nothing to conclude yet.
 */
export function deskripsiTemplat(namaSiswa:string,mapel:string,kkm:number,h:HasilNilai,b:Bahasa):string|null {
  if(h.akhir===null)return null;
  const nama=namaSiswa.split(' ')[0]!,n=(x:number)=>angkaTeks(x,b);
  const k=h.komponen.filter(x=>x.dihitung&&x.rata!==null).sort((x,y)=>y.rata!-x.rata!);
  const atas=k[0],bawah=k.at(-1);
  const beda=atas&&bawah&&atas.rata!>bawah.rata!;
  const kalimat=b==='id'
    ?[h.tuntas?`${nama} mencapai nilai ${h.akhir} dan memenuhi batas tuntas ${n(kkm)} untuk ${mapel}.`:`${nama} mendapat nilai ${h.akhir} dan belum memenuhi batas tuntas ${n(kkm)} untuk ${mapel}.`,
      ...beda?[`Hasil terbaik pada ${atas.nama} (${n(atas.rata!)}).`,`Masih perlu latihan pada ${bawah.nama} (${n(bawah.rata!)}).`]:[]]
    :[h.tuntas?`${nama} earned ${h.akhir} and met the passing grade of ${n(kkm)} for ${mapel}.`:`${nama} earned ${h.akhir} and has not yet met the passing grade of ${n(kkm)} for ${mapel}.`,
      ...beda?[`Best result: ${atas.nama} (${n(atas.rata!)}).`,`Needs more practice: ${bawah.nama} (${n(bawah.rata!)}).`]:[]];
  return kalimat.join(' ');
}

/** Whole numbers and decimals in a text, comma or point. */
const angkaDi=(t:string):number[]=>(t.match(/\d+(?:[.,]\d+)?/g)??[]).map(x=>Number(x.replace(',','.')));
const faktaDeskripsi=(siswa:string,mapel:string,kkm:number,h:HasilNilai)=>({nama:siswa.split(' ')[0]!,mataPelajaran:bersihkan(mapel),nilaiAkhir:h.akhir,predikat:h.predikat,batasTuntas:kkm,tuntas:h.tuntas,
  komponen:h.komponen.filter(k=>k.dihitung).map(k=>({nama:bersihkan(k.nama),rataRata:k.rata}))});
/** True when every number in the text is one of the facts, as a whole number and not only as a part of one ("8" in "81"). */
export function deskripsiCocok(teks:string,fakta:unknown):boolean {
  const ada=new Set(angkaDi(JSON.stringify(fakta)));
  return angkaDi(teks).every(n=>ada.has(n));
}

export async function simpanDeskripsi(ctx:Ctx,siswaId:string,input:z.infer<typeof deskripsiInput>) {
  return withTransaction(ctx.db,async tx=>{
    const k=await kunciDari(ctx,tx,'siswa',siswaId);
    if((await kelasDari(ctx,tx,'mapel',input.mapelId)).id!==k.id)throw notFound();
    if(input.teks===null)await tx.query('DELETE FROM deskripsi_rapor WHERE lembaga_id=$1 AND siswa_id=$2 AND mapel_id=$3',[ctx.lembagaId,siswaId,input.mapelId]);
    else await tx.query('INSERT INTO deskripsi_rapor(lembaga_id,siswa_id,mapel_id,teks) VALUES ($1,$2,$3,$4) ON CONFLICT (siswa_id,mapel_id) DO UPDATE SET teks=EXCLUDED.teks',[ctx.lembagaId,siswaId,input.mapelId,input.teks]);
    return {ok:true};
  });
}

const PERINTAH:Record<Bahasa,string>={
  id:'Anda guru sekolah yang menulis deskripsi capaian satu mata pelajaran untuk rapor, dalam bahasa Indonesia yang baku, jujur, dan ramah (2 sampai 3 kalimat, satu paragraf). Hanya pakai fakta yang diberikan; jangan mengarang materi, kejadian, atau angka. Sebut hal yang sudah baik, yang masih perlu dilatih, dan satu saran. Tanpa salam, tanpa judul, tanpa emoji.',
  en:'You are a school teacher writing the report card description for one subject, in clear, honest, friendly English (2 to 3 sentences, one paragraph). Use only the facts provided; do not invent topics, events or numbers. Say what goes well, what still needs practice, and one suggestion. No greeting, no heading, no emoji.',
};

/**
 * A suggested description. It is returned, not saved: the teacher reads it first. Only the first
 * name and the learning facts leave the server, and a text with a number that is not in the facts
 * is refused (the credit comes back).
 */
export async function deskripsiAi(ctx:Ctx,kami:PanggilAi|null,siswaId:string,input:z.infer<typeof deskripsiAiInput>,berbayar=false,akses?:AksesKunci) {
  const kelas=await kelasDari(ctx,ctx.db,'siswa',siswaId);
  if((await kelasDari(ctx,ctx.db,'mapel',input.mapelId)).id!==kelas.id)throw notFound();
  if(!kelas.aktif)throw new AppError(409,'KELAS_DIARSIPKAN');
  const b=await bahan(ctx.db,ctx.lembagaId,kelas,input.mapelId);
  const siswa=b.siswa.find(s=>s.id===siswaId)!,mapel=b.mapel[0]!;
  const h=b.hitung(siswa.id,mapel);
  if(h.akhir===null)throw new AppError(409,'NILAI_BELUM_LENGKAP',{siswa:1});
  const fakta=faktaDeskripsi(siswa.nama,mapel.nama,mapel.kkm,h);
  const teks=await pakaiAi(ctx.db,pemakaiDari(ctx),{kami,berbayar,akses,jenis:'rapor'},{system:PERINTAH[b.bahasa],user:JSON.stringify(fakta),maxTokens:400,json:false},t=>{
    const x=t.replace(/\s+/g,' ').trim();
    return x&&x.length<=1000&&angkaSah(x,fakta)&&deskripsiCocok(x,fakta)?x:null;
  });
  return {teks};
}

// ---------- Putting a report together ----------
/** Everything a class's reports are made of, with a function that computes one student's subject. */
async function bahan(db:Queryable,lembagaId:string,kelas:KelasRow,mapelId?:string) {
  // One after the other: inside a transaction there is a single connection.
  const l=(await db.query<{nama:string;kota:string|null;bahasa:Bahasa}>('SELECT nama,kota,bahasa_wali AS bahasa FROM lembaga WHERE id=$1',[lembagaId])).rows[0]!;
  const mapel=await bacaMapel(db,lembagaId,kelas.id,mapelId);
  const siswa=await bacaSiswa(db,lembagaId,kelas.id);
  const sel=new Map((await bacaSel(db,lembagaId,mapel.map(m=>m.id))).map(s=>[kunciSel(s.penilaianId,s.siswaId),s]));
  return {lembaga:l,bahasa:l.bahasa,mapel,siswa,hitung:(siswaId:string,m:MapelBaca)=>hitungNilai(skemaHitung(kelas,m),p=>sel.get(kunciSel(p,siswaId)))};
}

export interface MapelDraf extends MapelRapor {
  /** The teacher's own text is used instead of the template. */
  sendiri:boolean;
  /** Their text mentions a number that is not (or no longer) in the grades. */
  periksa:boolean;
  kosong:number;
}
export interface Draf { siswaId:string; muridId:string|null; isi:IsiRapor; mapel:MapelDraf[]; }

async function susun(db:Queryable,lembagaId:string,kelas:KelasRow):Promise<{draf:Draf[];bobotSalah:string[]}> {
  const b=await bahan(db,lembagaId,kelas);
  const catatan=await bacaCatatan(db,lembagaId,kelas.id);
  const sendiri=new Map((await db.query<{siswa_id:string;mapel_id:string;teks:string}>(`SELECT d.siswa_id,d.mapel_id,d.teks FROM deskripsi_rapor d JOIN siswa_nilai s ON s.lembaga_id=d.lembaga_id AND s.id=d.siswa_id
    WHERE d.lembaga_id=$1 AND s.kelas_id=$2`,[lembagaId,kelas.id])).rows.map(d=>[`${d.siswa_id}:${d.mapel_id}`,d.teks]));
  const satu=(s:SiswaBaca):Draf=>{
    const mapel=b.mapel.map((m):MapelDraf=>{
      const h=b.hitung(s.id,m),teks=sendiri.get(`${s.id}:${m.id}`);
      return {mapelId:m.id,nama:m.nama,kkm:m.kkm,akhir:h.akhir,predikat:h.predikat,tuntas:h.tuntas,deskripsi:teks??deskripsiTemplat(s.nama,m.nama,m.kkm,h,b.bahasa),
        sendiri:teks!==undefined,periksa:teks!==undefined&&!deskripsiCocok(teks,faktaDeskripsi(s.nama,m.nama,m.kkm,h)),kosong:h.kosong};
    });
    const c=catatan.get(s.id)??catatanKosong(s.id);
    return {siswaId:s.id,muridId:s.muridId,mapel,isi:{format:1,bahasa:b.bahasa,sekolah:kelas.sekolah??b.lembaga.nama,kota:b.lembaga.kota,
      kelas:{nama:kelas.nama,tahunAjaran:kelas.tahunAjaran,semester:kelas.semester,tingkat:kelas.tingkat,waliKelas:kelas.waliKelas},
      siswa:{nama:s.nama,nis:s.nis,nisn:s.nisn},ambang:kelas.ambang,
      mapel:mapel.map(({sendiri:_s,periksa:_p,kosong:_k,...m})=>m),lengkap:mapel.length>0&&mapel.every(m=>m.akhir!==null),
      sikap:{predikat:c.sikapPredikat,deskripsi:c.sikapDeskripsi},hadir:{sakit:c.sakit,izin:c.izin,alpa:c.alpa},ekskul:c.ekskul,catatan:c.catatan}};
  };
  return {draf:b.siswa.map(satu),bobotSalah:b.mapel.filter(m=>totalBobot(m.komponen)!==100).map(m=>m.nama)};
}

interface Terbit { id:string; siswaId:string; muridId:string|null; revisi:number; isi:IsiRapor; diterbitkanPada:Date; /** When it was taken off the parent page. */ ditarikPada:Date|null; }
const KOLOM_TERBIT=`r.id,r.siswa_id AS "siswaId",r.murid_id AS "muridId",r.revisi,r.isi,r.diterbitkan_pada AS "diterbitkanPada",
  (SELECT min(d.pada) FROM rapor_ditarik d WHERE d.siswa_id=r.siswa_id AND d.sampai_revisi>=r.revisi) AS "ditarikPada"`;
/** What a parent page may show: the latest revision, unless it was withdrawn. */
const TAMPIL=`NOT EXISTS (SELECT 1 FROM rapor b WHERE b.siswa_id=r.siswa_id AND b.revisi>r.revisi)
  AND NOT EXISTS (SELECT 1 FROM rapor_ditarik d WHERE d.siswa_id=r.siswa_id AND d.sampai_revisi>=r.revisi)`;
async function terbitTerakhir(db:Queryable,lembagaId:string,kelasId:string):Promise<Map<string,Terbit>> {
  const r=await db.query<Terbit>(`SELECT DISTINCT ON (r.siswa_id) ${KOLOM_TERBIT}
    FROM rapor r JOIN siswa_nilai s ON s.lembaga_id=r.lembaga_id AND s.id=r.siswa_id
    WHERE r.lembaga_id=$1 AND s.kelas_id=$2 AND s.keluar_pada IS NULL ORDER BY r.siswa_id,r.revisi DESC`,[lembagaId,kelasId]);
  return new Map(r.rows.map(x=>[x.siswaId,x]));
}

/** The latest revision says this already, for the same murid's guardian. A withdrawn one has to be published again to be seen. */
const sudahTerbit=(t:Terbit,d:Draf)=>!t.ditarikPada&&t.muridId===d.muridId&&samaIsi(t.isi,d.isi);

/** The whole class as it would be published now, and how that compares with what is published. */
export async function drafRapor(ctx:Ctx,kelasId:string) {
  const kelas=await bacaKelas(ctx,ctx.db,kelasId);
  const [{draf,bobotSalah},terbit]=await Promise.all([susun(ctx.db,ctx.lembagaId,kelas),terbitTerakhir(ctx.db,ctx.lembagaId,kelasId)]);
  return {bobotSalah,siswa:draf.map(d=>{
    const t=terbit.get(d.siswaId);
    return {...d,terbit:t?{id:t.id,revisi:t.revisi,diterbitkanPada:t.diterbitkanPada,ditarikPada:t.ditarikPada,berubah:!sudahTerbit(t,d),
      // Published for another murid than the one linked now: that guardian still sees it.
      tautanLain:t.muridId!==d.muridId}:null};
  })};
}

/**
 * Freezes the reports. Refused while a subject's weights do not total 100, and while grades are
 * missing unless the caller accepts that. A student whose report did not change gets no new revision.
 * A withdrawn report stays withdrawn unless the caller names that student in `terbitUlang`.
 */
export async function terbitkan(ctx:Ctx,kelasId:string,input:z.infer<typeof terbitInput>) {
  await bacaKelas(ctx,ctx.db,kelasId);
  wajibPengelola(ctx);
  return withTransaction(ctx.db,async tx=>{
    const kelas=await kunciKelas(ctx,tx,kelasId);
    const {draf,bobotSalah}=await susun(tx,ctx.lembagaId,kelas);
    const pilih=input.siswaIds?new Set(input.siswaIds):null;
    if(pilih&&[...pilih].some(id=>!draf.some(d=>d.siswaId===id)))throw notFound();
    const dipilih=draf.filter(d=>!pilih||pilih.has(d.siswaId)),ulang=new Set(input.terbitUlang);
    if([...ulang].some(id=>!dipilih.some(d=>d.siswaId===id)))throw notFound();
    if(!dipilih.length||!dipilih[0]!.mapel.length)throw new AppError(409,'KELAS_KOSONG');
    const lama=await terbitTerakhir(tx,ctx.lembagaId,kelasId);
    const daftar=dipilih.filter(d=>!lama.get(d.siswaId)?.ditarikPada||ulang.has(d.siswaId)),ditarik=dipilih.length-daftar.length;
    if(bobotSalah.length)throw new AppError(409,'BOBOT_BELUM_100',{mapel:bobotSalah});
    const kurang=daftar.filter(d=>!d.isi.lengkap).length;
    if(kurang&&!input.izinkanBelumLengkap)throw new AppError(409,'NILAI_BELUM_LENGKAP',{siswa:kurang});
    const baru=daftar.filter(d=>{const l=lama.get(d.siswaId);return !l||!sudahTerbit(l,d);}),terbit=baru.length;
    const masuk=terbit?(await tx.query<{id:string;siswa_id:string;revisi:number;murid_id:string|null}>(`INSERT INTO rapor(lembaga_id,siswa_id,revisi,isi,murid_id,diterbitkan_oleh,diterbitkan_pada)
      SELECT $1,x.siswa_id,x.revisi,x.isi::jsonb,x.murid_id,$2,$3 FROM unnest($4::uuid[],$5::int[],$6::text[],$7::uuid[]) AS x(siswa_id,revisi,isi,murid_id)
      RETURNING id,siswa_id,revisi,murid_id`,
      [ctx.lembagaId,ctx.penggunaId,ctx.now(),baru.map(d=>d.siswaId),baru.map(d=>(lama.get(d.siswaId)?.revisi??0)+1),baru.map(d=>JSON.stringify(d.isi)),baru.map(d=>d.muridId)])).rows:[];
    // Published for another murid than before: whoever keeps the earlier child's card has to hear that it is gone.
    const diganti=baru.flatMap(d=>{const l=lama.get(d.siswaId);return l&&!l.ditarikPada&&l.muridId!==d.muridId?[l]:[];});
    await catatPeristiwa(tx,ctx.lembagaId,'report_card.withdrawn',diganti.map(l=>({report_card_id:l.id,class_id:kelasId,roster_id:l.siswaId,student_id:l.muridId})),ctx.now());
    await catatPeristiwa(tx,ctx.lembagaId,'report_card.published',masuk.map(x=>({report_card_id:x.id,revision:x.revisi,class_id:kelasId,roster_id:x.siswa_id,student_id:x.murid_id})),ctx.now());
    await tx.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'nilai.rapor_terbit',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({kelasId,terbit,tetap:daftar.length-terbit,ditarik,belumLengkap:kurang})]);
    return {terbit,tetap:daftar.length-terbit,/** skipped, because withdrawn */ ditarik};
  });
}

/** Off the parent page, also for a student who has left the roster and in an archived class. Nothing is deleted. */
export async function tarikRapor(ctx:Ctx,siswaId:string) {
  return withTransaction(ctx.db,async tx=>{
    await kunciKelas(ctx,tx,await kelasSiswa(tx,ctx.lembagaId,siswaId),{struktur:true,arsipBoleh:true});
    return {ditarik:await catatDitarik(ctx,tx,siswaId,'tarik')};
  });
}

// ---------- Published reports ----------
/** The class of a student, also after they left the roster. */
async function kelasSiswa(db:Queryable,lembagaId:string,siswaId:string):Promise<string> {
  const r=await db.query<{id:string}>('SELECT kelas_id AS id FROM siswa_nilai WHERE lembaga_id=$1 AND id=$2',[lembagaId,siswaId]);
  if(!r.rows[0])throw notFound();
  return r.rows[0].id;
}

/** The latest published report of every student on the roster, in roster order, for printing. Withdrawn ones are left out. */
export async function cetakKelas(ctx:Ctx,kelasId:string) {
  await bacaKelas(ctx,ctx.db,kelasId);
  const [siswa,t]=await Promise.all([bacaSiswa(ctx.db,ctx.lembagaId,kelasId),terbitTerakhir(ctx.db,ctx.lembagaId,kelasId)]);
  return siswa.flatMap(s=>{const r=t.get(s.id);return r&&!r.ditarikPada?r:[];});
}

/** Every student who was ever published in this class, also withdrawn ones and those who left: a fixed order to page through. */
export async function pernahTerbit(ctx:Ctx,kelasId:string):Promise<string[]> {
  await bacaKelas(ctx,ctx.db,kelasId);
  return (await ctx.db.query<{id:string}>(`SELECT s.id FROM siswa_nilai s WHERE s.lembaga_id=$1 AND s.kelas_id=$2 AND EXISTS (SELECT 1 FROM rapor r WHERE r.siswa_id=s.id)`,[ctx.lembagaId,kelasId])).rows.map(r=>r.id);
}

export async function revisiSiswa(ctx:Ctx,siswaId:string) {
  await bacaKelas(ctx,ctx.db,await kelasSiswa(ctx.db,ctx.lembagaId,siswaId));
  return (await ctx.db.query(`SELECT r.id,r.revisi,r.diterbitkan_pada AS "diterbitkanPada",p.nama AS oleh,
      (SELECT min(d.pada) FROM rapor_ditarik d WHERE d.siswa_id=r.siswa_id AND d.sampai_revisi>=r.revisi) AS "ditarikPada" FROM rapor r LEFT JOIN pengguna p ON p.id=r.diterbitkan_oleh
    WHERE r.lembaga_id=$1 AND r.siswa_id=$2 ORDER BY r.revisi DESC`,[ctx.lembagaId,siswaId])).rows;
}

/** One revision, also of a student who has left the roster since. */
export async function satuRapor(ctx:Ctx,id:string) {
  const r=(await ctx.db.query<Terbit&{kelasId:string;terbaru:boolean}>(`SELECT ${KOLOM_TERBIT},s.kelas_id AS "kelasId",
      NOT EXISTS (SELECT 1 FROM rapor b WHERE b.siswa_id=r.siswa_id AND b.revisi>r.revisi) AS terbaru
    FROM rapor r JOIN siswa_nilai s ON s.lembaga_id=r.lembaga_id AND s.id=r.siswa_id WHERE r.lembaga_id=$1 AND r.id=$2`,[ctx.lembagaId,id])).rows[0];
  if(!r)throw notFound();
  await bacaKelas(ctx,ctx.db,r.kelasId);
  return r;
}

// ---------- Parent page ----------
/** The parent page's list: what was published for these murid and is still the latest, not withdrawn version. */
export async function raporUntukMurid(db:Queryable,lembagaId:string,muridIds:string[]) {
  if(!muridIds.length)return [];
  return (await db.query<{muridId:string;id:string;kelas:string;tahunAjaran:string;semester:1|2;diterbitkanPada:Date}>(`SELECT r.murid_id AS "muridId",r.id,r.isi->'kelas'->>'nama' AS kelas,
      r.isi->'kelas'->>'tahunAjaran' AS "tahunAjaran",(r.isi->'kelas'->>'semester')::int AS semester,r.diterbitkan_pada AS "diterbitkanPada"
    FROM rapor r WHERE r.lembaga_id=$1 AND r.murid_id=ANY($2::uuid[]) AND ${TAMPIL} ORDER BY 4 DESC,5 DESC,6 DESC,r.id`,[lembagaId,muridIds])).rows;
}

/** One report for the guardian of the murid it was published for. */
export async function raporPortal(db:Db,token:string,id:string,now:Date,opsi:OpsiLogo={}) {
  const w=await waliDariToken(db,token);
  const r=(await db.query<Pick<Terbit,'id'|'revisi'|'isi'|'diterbitkanPada'>>(`SELECT r.id,r.revisi,r.isi,r.diterbitkan_pada AS "diterbitkanPada"
    FROM rapor r JOIN murid m ON m.lembaga_id=r.lembaga_id AND m.id=r.murid_id
    WHERE r.lembaga_id=$1 AND r.id=$2 AND m.wali_id=$3 AND ${TAMPIL}`,[w.lembagaId,id,w.id])).rows[0];
  if(!r)throw notFound();
  return {...r,bahasa:w.bahasa,logo:await versiLogoTampil(db,w.lembagaId,now,opsi)};
}

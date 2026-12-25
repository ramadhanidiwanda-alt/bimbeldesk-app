/*
 * How a final grade comes about (decision 0007). One pure function, no I/O and no imports: the API
 * uses it for reports and the web for the live final column, so both always show the same number.
 *
 * All arithmetic is on exact fractions. In binary floating point a result that is exactly 80.5 can
 * come out as 80.49999999999999 and round the wrong way, which on a report card is a wrong grade.
 *
 * An empty grade is never a zero, and a missing part is never made up for by the others: the final
 * grade stays null until every counting assessment has a grade and the weights total 100.
 */

export type AturanRemedial='maks_kkm'|'penuh';
export type Predikat='A'|'B'|'C'|'D';
export interface Ambang { a:number; b:number; c:number; }
export interface PenilaianHitung { id:string; nama:string; maks:number; }
export interface KomponenHitung { id:string; nama:string; bobot:number; dihitung:boolean; penilaian:PenilaianHitung[]; }
export interface SkemaHitung { kkm:number; ambang:Ambang; aturanRemedial:AturanRemedial; komponen:KomponenHitung[]; }
export interface SelNilai { nilai:number|null; remedial:number|null; }

export interface HasilButir extends PenilaianHitung, SelNilai {
  /** The grade that counts, on the 0 to 100 scale, after the remedial rule; null = empty. */
  dipakai:number|null;
}
export interface HasilKomponen {
  id:string; nama:string; bobot:number; dihitung:boolean;
  /** Assessments with a grade, out of all in the component. */
  terisi:number; jumlah:number;
  /** Average of the grades there are (0 to 100). Provisional while terisi < jumlah. */
  rata:number|null;
  /** What the component adds to the final grade; null while incomplete or when it does not count. */
  poin:number|null;
  butir:HasilButir[];
}
export interface HasilNilai {
  /** Rounded half up to a whole number; null while incomplete. */
  akhir:number|null;
  /** The weighted result before rounding, cut to two decimals so that it never seems to round differently from `akhir`. */
  mentah:number|null;
  predikat:Predikat|null;
  tuntas:boolean|null;
  lengkap:boolean;
  /** Counting assessments without a grade, plus counting components without any assessment. */
  kosong:number;
  /** Total weight of the counting components; a final grade needs exactly 100. */
  totalBobot:number;
  /** Why there is no final grade. */
  alasan:'bobot'|'kosong'|null;
  komponen:HasilKomponen[];
}

// ---------- Exact fractions ----------
interface Pecahan { p:bigint; q:bigint; }
const fpb=(a:bigint,b:bigint):bigint=>{while(b){[a,b]=[b,a%b];}return a<0n?-a:a;};
const pecahan=(p:bigint,q:bigint):Pecahan=>{const g=fpb(p,q)||1n;return {p:p/g,q:q/g};};
/** Grades, maximums and weights have at most two decimals, so this is exact. */
const dari=(n:number):Pecahan=>pecahan(BigInt(Math.round(n*100)),100n);
const tambah=(a:Pecahan,b:Pecahan)=>pecahan(a.p*b.q+b.p*a.q,a.q*b.q);
const kali=(a:Pecahan,b:Pecahan)=>pecahan(a.p*b.p,a.q*b.q);
const bagi=(a:Pecahan,b:Pecahan)=>pecahan(a.p*b.q,a.q*b.p);
const kurangDari=(a:Pecahan,b:Pecahan)=>a.p*b.q<b.p*a.q;
const NOL:Pecahan={p:0n,q:1n},SERATUS:Pecahan={p:100n,q:1n};
/** Half up, for values that are never negative. */
function bulat(a:Pecahan,desimal:0|2):number {
  const skala=desimal===2?100n:1n;
  return Number((2n*a.p*skala+a.q)/(2n*a.q))/Number(skala);
}

export function predikatDari(akhir:number,a:Ambang):Predikat {
  return akhir>=a.a?'A':akhir>=a.b?'B':akhir>=a.c?'C':'D';
}

/** Total weight of the counting components, exact. */
export const totalBobot=(komponen:ReadonlyArray<{bobot:number;dihitung:boolean}>):number=>
  komponen.reduce((s,k)=>s+(k.dihitung?Math.round(k.bobot*100):0),0)/100;

function dipakai(p:PenilaianHitung,s:SelNilai,kkm:Pecahan,aturan:AturanRemedial):Pecahan|null {
  if(s.nilai===null)return null;
  const persen=(n:number)=>bagi(kali(dari(n),SERATUS),dari(p.maks));
  const asli=persen(s.nilai);
  if(s.remedial===null)return asli;
  let ulang=persen(s.remedial);
  if(aturan==='maks_kkm'&&kurangDari(kkm,ulang))ulang=kkm;
  return kurangDari(asli,ulang)?ulang:asli;
}

/** One student's result for one subject, with every step, so the UI can show how it came about. */
export function hitungNilai(skema:SkemaHitung,sel:(penilaianId:string)=>SelNilai|undefined):HasilNilai {
  const kkm=dari(skema.kkm);
  let jumlah=NOL,kosong=0;
  const komponen=skema.komponen.map((k):HasilKomponen=>{
    let isi=NOL,terisi=0;
    const butir=k.penilaian.map((p):HasilButir=>{
      const s=sel(p.id)??{nilai:null,remedial:null};
      const n=dipakai(p,s,kkm,skema.aturanRemedial);
      if(n){isi=tambah(isi,n);terisi++;}
      return {id:p.id,nama:p.nama,maks:p.maks,nilai:s.nilai,remedial:s.remedial,dipakai:n&&bulat(n,2)};
    });
    const rata=terisi?bagi(isi,{p:BigInt(terisi),q:1n}):null;
    const penuh=rata!==null&&terisi===butir.length;
    let poin:Pecahan|null=null;
    if(k.dihitung){
      if(penuh){poin=bagi(kali(rata,dari(k.bobot)),SERATUS);jumlah=tambah(jumlah,poin);}
      else kosong+=butir.length?butir.length-terisi:1;
    }
    return {id:k.id,nama:k.nama,bobot:k.bobot,dihitung:k.dihitung,terisi,jumlah:butir.length,rata:rata&&bulat(rata,2),poin:poin&&bulat(poin,2),butir};
  });
  const total=totalBobot(skema.komponen);
  const alasan=total!==100?'bobot':kosong>0?'kosong':null;
  const akhir=alasan?null:bulat(jumlah,0);
  return {akhir,mentah:alasan?null:Number(jumlah.p*100n/jumlah.q)/100,predikat:akhir===null?null:predikatDari(akhir,skema.ambang),
    tuntas:akhir===null?null:akhir>=skema.kkm,lengkap:alasan===null,kosong,totalBobot:total,alasan,komponen};
}

// ---------- Reading what a teacher types or pastes ----------

/** '' = empty; '80,5' and '80.5' are both accepted. undefined = not a grade (up to 2 decimals, 0..maks). */
export function bacaAngka(teks:string,maks:number):number|null|undefined {
  const t=teks.trim();
  if(t===''||t==='-')return null;
  if(!/^\d{1,4}([.,]\d{1,2})?$/.test(t))return undefined;
  const n=Number(t.replace(',','.'));
  return n<=maks?n:undefined;
}

/** A block copied from a spreadsheet: rows by line, cells by tab. A final empty line is not a row. */
export function bacaTempel(teks:string):string[][] {
  return teks.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(b=>b.split('\t').map(s=>s.trim()));
}

export interface BarisNama { nama:string; nis:string|null; nisn:string|null; }
export interface DaftarNama { nama:BarisNama[]; /** heading rows left out */ judul:string[]; /** a first row that may be a heading; the caller asks and passes the answer */ tanya:string|null; }
const JUDUL_NAMA=new Set(['nama','name','namasiswa','namamurid','namalengkap','namapesertadidik','namestudent','studentname','fullname']);
const KATA_JUDUL=new Set(['no','nomor','nama','name','names','nis','nisn','siswa','murid','santri','peserta','student','students','daftar','list','kelas','class','absen']);
/**
 * Names pasted from a list or a spreadsheet. Leading numbering ("1.", "2)", a number column) is
 * dropped; in a row with several cells the first one with letters is the name, and digit cells
 * after the numbering are NIS and NISN (ten digits).
 *
 * The heading of a copied table ("No, Nama, NIS") is not a student. When a first row only looks
 * like one (a word such as "daftar", no number while all others have one, a real heading below
 * it), it is asked about; `jawaban` holds the answers so far, true for "a heading".
 */
export function bacaDaftarNama(teks:string,jawaban:readonly boolean[]=[]):DaftarNama {
  let baris=bacaTempel(teks).map(b=>b.map(s=>s.replace(/\s+/g,' ').trim())).filter(b=>b.some(Boolean));
  const judul:string[]=[],antre=[...jawaban];
  let tanya:string|null=null;
  const resmi=(b:string[])=>b.some(s=>JUDUL_NAMA.has(kunciNama(s).replaceAll(' ','')));
  const bernomor=(b:string[])=>b.some(s=>/^\d+[.)]?$|^\d{1,3}\s*[.)-]?\s+\S|^\d{1,3}[.)]/.test(s));
  while(baris.length){
    const [b,...sisa]=baris as [string[],...string[][]];
    if(!resmi(b)){
      const ragu=sisa.length>0&&(b.some(s=>kunciNama(s).split(' ').some(k=>KATA_JUDUL.has(k)))||sisa.slice(0,3).some(resmi)||(sisa.length>1&&!bernomor(b)&&sisa.every(bernomor)));
      if(!ragu)break;
      const jawab=antre.shift();
      if(jawab===undefined){tanya=b.filter(Boolean).join(', ');break;}
      if(!jawab)break;
    }
    judul.push(b.filter(Boolean).join(', '));baris=sisa;
  }
  const nama=baris.flatMap((isi):BarisNama[]=>{
    const k=isi.findIndex(s=>/\p{L}/u.test(s));
    if(k<0)return [];
    const n=isi[k]!.replace(/^\d{1,3}\s*[.)-]?\s+|^\d{1,3}[.)]\s*/,'').trim().slice(0,120);
    if(!n)return [];
    const angka=isi.filter((s,j)=>j!==k&&/^\d{3,20}$/.test(s)),nisn=angka.find(s=>s.length===10)??null;
    return [{nama:n,nis:angka.find(s=>s!==nisn)??null,nisn}];
  });
  return {nama,judul,tanya};
}

/** For matching a name in a file to the roster: case, accents, punctuation and spacing do not count. */
export const kunciNama=(s:string):string=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

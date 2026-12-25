import { hitungNilai } from '../../shared/src/nilai.js';
import type { Bahasa } from './bahasa.js';
import type { Ctx } from './context.js';
import { hariIniLembaga } from './paket.js';
import { bacaKelas,bacaMapel,bacaSel,bacaSiswa,kunciSel,skemaHitung,type KelasRow,type MapelBaca,type SiswaBaca,type Sel as SelNilai } from './nilai.js';
import { buatXlsx,namaKolom,Rumus,type Lembar,type Sel } from './xlsx.js';

/*
 * A class as an Excel workbook, one sheet per subject, with live formulas: the teacher can follow
 * how each average, final grade and predicate comes about, and change a grade to see what happens.
 * Formulas are built from cell references and numbers only; names a user typed are always text.
 *
 * Rows 2 to 4 hold what the formulas need: the maximum of each assessment, the weight of each
 * component and the passing grade. Students start at row 5.
 */
const TEKS={
  id:{no:'No',nama:'Nama',nis:'NIS',maks:'Nilai maksimal',bobot:'Bobot (%)',kkm:'Batas tuntas',remedial:'Remedial',dipakai:'Dipakai (0-100)',rata:'Rata-rata',tidakDihitung:'tidak dihitung',akhir:'Nilai akhir',predikat:'Predikat'},
  en:{no:'No',nama:'Name',nis:'NIS',maks:'Maximum grade',bobot:'Weight (%)',kkm:'Passing grade',remedial:'Remedial',dipakai:'Used (0-100)',rata:'Average',tidakDihitung:'not counted',akhir:'Final grade',predikat:'Predicate'},
} as const;
const AWAL=5;

export function lembarNilai(kelas:KelasRow,m:MapelBaca,siswa:SiswaBaca[],sel:Map<string,SelNilai>,bahasa:Bahasa):Lembar {
  const t=TEKS[bahasa];
  const hasil=siswa.map(s=>hitungNilai(skemaHitung(kelas,m),p=>sel.get(kunciSel(p,s.id))));
  const kolom:string[]=[t.no,t.nama,t.nis],maks:Sel[]=[null,t.maks,null],bobot:Sel[]=[null,t.bobot,null],kkm:Sel[]=[null,t.kkm,m.kkm];
  const baris:Sel[][]=siswa.map((s,i)=>[i+1,s.nama,s.nis]);
  const tambah=(judul:string,a:Sel,b:Sel,isi:(i:number,r:number)=>Sel):string=>{
    const k=namaKolom(kolom.length);
    kolom.push(judul);maks.push(a);bobot.push(b);kkm.push(null);
    baris.forEach((x,i)=>x.push(isi(i,AWAL+i)));
    return k;
  };
  const rata:string[]=[];
  for(const [ki,k] of m.komponen.entries()){
    // One term per assessment, on the 0 to 100 scale, and the cell that says whether it is filled.
    const suku:Array<{isi:(r:number)=>string;nilai:(r:number)=>string}>=[];
    for(const [pi,p] of k.penilaian.entries()){
      const butir=(i:number)=>hasil[i]!.komponen[ki]!.butir[pi]!;
      const a=tambah(`${k.nama}: ${p.nama}`,p.maks,null,i=>butir(i).nilai);
      if(!siswa.some((_,i)=>butir(i).remedial!==null)){suku.push({nilai:r=>`${a}${r}/${a}$2*100`,isi:r=>`${a}${r}`});continue;}
      const b=tambah(`${k.nama}: ${p.nama}: ${t.remedial}`,p.maks,null,i=>butir(i).remedial);
      const ulang=(r:number)=>kelas.aturanRemedial==='maks_kkm'?`MIN(${b}${r}/${b}$2*100,$C$4)`:`${b}${r}/${b}$2*100`;
      const c=tambah(`${k.nama}: ${p.nama}: ${t.dipakai}`,null,null,(i,r)=>new Rumus(`IF(${a}${r}="","",IF(${b}${r}="",${a}${r}/${a}$2*100,MAX(${a}${r}/${a}$2*100,${ulang(r)})))`,butir(i).dipakai??''));
      suku.push({nilai:r=>`${c}${r}`,isi:r=>`${c}${r}`});
    }
    const kol=tambah(`${k.nama}: ${t.rata}`,null,k.dihitung?k.bobot:t.tidakDihitung,(i,r)=>{
      const h=hasil[i]!.komponen[ki]!;
      // Empty while any grade is missing: never an average of only the grades there are.
      return suku.length?new Rumus(`IF(COUNT(${suku.map(s=>s.isi(r)).join(',')})<${suku.length},"",(${suku.map(s=>s.nilai(r)).join('+')})/${suku.length})`,h.terisi===h.jumlah?h.rata??'':''):null;
    });
    if(k.dihitung)rata.push(kol);
  }
  if(rata.length){
    // The inner ROUND removes binary noise, so 80.5 stored as 80.49999999999999 still becomes 81.
    const akhir=tambah(t.akhir,null,new Rumus(rata.map(k=>`${k}3`).join('+'),hasil[0]?.totalBobot??0),(i,r)=>new Rumus(
      `IF(OR(COUNT(${rata.map(k=>`${k}${r}`).join(',')})<${rata.length},ROUND(${namaKolom(kolom.length-1)}$3,2)<>100),"",ROUND(ROUND((${rata.map(k=>`${k}${r}*${k}$3`).join('+')})/100,8),0))`,hasil[i]!.akhir??''));
    tambah(t.predikat,null,null,(i,r)=>new Rumus(`IF(${akhir}${r}="","",IF(${akhir}${r}>=${kelas.ambang.a},"A",IF(${akhir}${r}>=${kelas.ambang.b},"B",IF(${akhir}${r}>=${kelas.ambang.c},"C","D"))))`,hasil[i]!.predikat??''));
  }
  return {nama:m.nama,kolom,baris:[maks,bobot,kkm,...baris]};
}

export async function eksporKelas(ctx:Ctx,kelasId:string):Promise<{nama:string;isi:Buffer}> {
  const kelas=await bacaKelas(ctx,ctx.db,kelasId);
  const bahasa=(await ctx.db.query<{b:Bahasa}>('SELECT bahasa AS b FROM pengguna WHERE id=$1',[ctx.penggunaId])).rows[0]?.b??'en';
  const [mapel,siswa]=await Promise.all([bacaMapel(ctx.db,ctx.lembagaId,kelasId),bacaSiswa(ctx.db,ctx.lembagaId,kelasId)]);
  const sel=new Map((await bacaSel(ctx.db,ctx.lembagaId,mapel.map(m=>m.id))).map(s=>[kunciSel(s.penilaianId,s.siswaId),s]));
  const t=TEKS[bahasa];
  const lembar=mapel.length?mapel.map(m=>lembarNilai(kelas,m,siswa,sel,bahasa)):[{nama:kelas.nama,kolom:[t.no,t.nama,t.nis],baris:siswa.map((s,i)=>[i+1,s.nama,s.nis])}];
  await ctx.db.query(`INSERT INTO audit_log(lembaga_id,pengguna_id,aksi,data) VALUES ($1,$2,'nilai.diekspor',$3)`,[ctx.lembagaId,ctx.penggunaId,JSON.stringify({kelasId})]);
  const slug=`${kelas.nama}-${kelas.tahunAjaran}-${kelas.semester}`.normalize('NFKD').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase().slice(0,60)||'kelas';
  return {nama:`nilai-${slug}-${hariIniLembaga(ctx)}.xlsx`,isi:buatXlsx(lembar)};
}

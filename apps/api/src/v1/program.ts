import { z } from 'zod';
import * as murid from '../../../../packages/modules/src/murid.js';
import * as paket from '../../../../packages/modules/src/paket.js';
import { ALASAN_DISKON,dariAlasanDiskon,STATUS_PAKET,statusPaketApi,TIPE_PROGRAM,tipeProgram } from '../../../../packages/modules/src/kosakata-api.js';
import { Benar,daftar,Id,keMasukan,potong,queryDaftar,Rupiah,rute,skema,Tanggal,urutTetap } from './kerangka.js';

const Program=skema('Program',{id:Id,name:z.string(),type:z.enum(TIPE_PROGRAM).describe('package: a number of sessions; monthly: a fee every month'),
  sessions:z.number().int().nullable(),valid_days:z.number().int().nullable(),price:Rupiah,active:z.boolean()});
const keProgram=(p:any)=>({id:p.id,name:p.nama,type:tipeProgram(p.tipe),sessions:p.jumlahPertemuan,valid_days:p.masaBerlakuHari,price:p.harga,active:p.aktif});

const Package=skema('Package',{id:Id,student_id:Id,program_id:Id,name:z.string(),type:z.enum(TIPE_PROGRAM),status:z.enum(STATUS_PAKET),
  total_sessions:z.number().int().nullable(),remaining_sessions:z.number().int().nullable(),price:Rupiah,starts_on:Tanggal,
  expires_on:Tanggal.nullable().describe('Including the days the package was paused'),paused_since:Tanggal.nullable(),renewal_of:Id.nullable()},
  'What a student bought: a number of sessions, or a monthly enrolment.');
const kePackage=(p:paket.RingkasPaket)=>({id:p.id,student_id:p.muridId,program_id:p.programId,name:p.nama,type:tipeProgram(p.tipe),status:statusPaketApi(p.status),total_sessions:p.totalPertemuan,
  remaining_sessions:p.sisa,price:p.harga,starts_on:p.mulai,expires_on:p.kedaluwarsaEfektif,paused_since:p.dibekukanSejak,renewal_of:p.perpanjanganDari});
const PackageBought=skema('PackageBought',{package:Package,invoice:z.object({id:Id,number:z.string()}).nullable()});
const dibeli=async(ctx:Parameters<typeof paket.detailPaket>[0],b:{id:string;tagihanId:string|null;nomorTagihan:string|null})=>
  ({package:kePackage(await paket.detailPaket(ctx,b.id)),invoice:b.tagihanId?{id:b.tagihanId,number:b.nomorTagihan!}:null});

export const Diskon=z.object({amount:z.number().int().min(0).max(1_000_000_000).optional().describe('Rupiah'),percent:z.number().min(0).max(100).optional(),
  reason:z.enum(ALASAN_DISKON).optional(),note:z.string().trim().max(120).optional().describe('Printed on the invoice')}).strict()
  .refine(v=>!(v.amount&&v.percent),{message:'Send either amount or percent',path:['percent']}).describe('Send amount or percent');
export const keDiskon=(d:z.output<typeof Diskon>|undefined)=>d?{diskon:d.amount??0,...(d.percent!==undefined?{diskonPersen:d.percent}:{}),...(d.note?{catatanDiskon:d.note}:{}),...(d.reason?{jenisDiskon:dariAlasanDiskon[d.reason]}:{})}:{};

const nama=z.string().trim().min(1).max(120),harga=z.number().int().min(0).max(1_000_000_000).describe('Rupiah');
const aksi=(kata:'pause'|'resume',ringkas:string,galat:string[],fn:typeof paket.bekukanPaket)=>rute({metode:'POST',jalur:`/packages/{id}/${kata}`,cakupan:'packages:write',nama:`${kata}Package`,kelompok:'Packages',
  ringkas,galat,status:200,respons:Package,jalankan:async({ctx,id})=>kePackage(await fn(ctx,id))});

export const ruteProgram=[
  rute({metode:'GET',jalur:'/programs',cakupan:'programs:read',nama:'listPrograms',kelompok:'Programs',ringkas:'List programs',query:queryDaftar({active:Benar.optional()}),respons:daftar(Program),
    jalankan:async({ctx,query:q})=>potong(urutTetap(await murid.daftarProgram(ctx) as any[]),q,p=>p.id,keProgram,p=>q.active===undefined||p.aktif===q.active)}),
  rute({metode:'GET',jalur:'/programs/{id}',cakupan:'programs:read',nama:'getProgram',kelompok:'Programs',ringkas:'One program',respons:Program,
    jalankan:async({ctx,id})=>keProgram(await murid.detailProgram(ctx,id))}),
  rute({metode:'POST',jalur:'/programs',cakupan:'programs:write',nama:'createProgram',kelompok:'Programs',ringkas:'Add a program',
    keterangan:'A package needs sessions and valid_days; a monthly program has neither.',
    body:z.object({type:z.enum(['package','monthly']),name:nama,price:harga,sessions:z.number().int().min(1).max(365).optional(),valid_days:z.number().int().min(1).max(730).optional()}).strict()
      .refine(v=>v.type==='monthly'?v.sessions===undefined&&v.valid_days===undefined:v.sessions!==undefined&&v.valid_days!==undefined,{message:'sessions and valid_days belong to a package, and only there',path:['sessions']}),
    respons:Program,
    jalankan:async({ctx,body:{type,...b}})=>keProgram(await murid.detailProgram(ctx,(await murid.buatProgram(ctx,keMasukan(murid.programInput,b,
      {name:'nama',price:'harga',sessions:'jumlahPertemuan',valid_days:'masaBerlakuHari'},{tipe:type==='package'?'paket':'spp'}))).id))}),
  rute({metode:'PATCH',jalur:'/programs/{id}',cakupan:'programs:write',nama:'updateProgram',kelompok:'Programs',ringkas:'Change a program',
    keterangan:'Packages already bought keep their own name and price.',body:z.object({name:nama.optional(),price:harga.optional(),active:z.boolean().optional()}).strict(),respons:Program,
    jalankan:async({ctx,id,body})=>{await murid.ubahProgram(ctx,id,keMasukan(murid.ubahProgramInput,body,{name:'nama',price:'harga',active:'aktif'}));return keProgram(await murid.detailProgram(ctx,id));}}),

  rute({metode:'GET',jalur:'/packages',cakupan:'packages:read',nama:'listPackages',kelompok:'Packages',ringkas:'List packages bought by students',
    query:queryDaftar({student_id:Id.optional(),program_id:Id.optional(),status:z.enum(STATUS_PAKET).optional()}),respons:daftar(Package),
    jalankan:async({ctx,query:q})=>potong(await paket.daftarPaketMurid(ctx,q.student_id??null),q,p=>p.id,kePackage,
      p=>(!q.program_id||p.programId===q.program_id)&&(!q.status||statusPaketApi(p.status)===q.status))}),
  rute({metode:'GET',jalur:'/packages/{id}',cakupan:'packages:read',nama:'getPackage',kelompok:'Packages',ringkas:'One package',respons:Package,
    jalankan:async({ctx,id})=>kePackage(await paket.detailPaket(ctx,id))}),
  rute({metode:'POST',jalur:'/packages',cakupan:'packages:write',nama:'createPackage',kelompok:'Packages',ringkas:'Sell a program to a student',
    keterangan:'A session package is invoiced at once unless create_invoice is false; with automatic WhatsApp on, the guardian receives that invoice. A monthly program is invoiced each month, not here.',galat:['program_inactive','already_enrolled','discount_exceeds_amount'],
    body:z.object({student_id:Id,program_id:Id,starts_on:Tanggal.optional().describe('Today when left out'),create_invoice:z.boolean().default(true),discount:Diskon.optional()}).strict(),respons:PackageBought,
    jalankan:async({ctx,body:{discount,...b}})=>dibeli(ctx,await paket.beliPaket(ctx,keMasukan(paket.beliPaketInput,b,{student_id:'muridId',program_id:'programId',starts_on:'mulai',create_invoice:'buatTagihan',discount:'diskon'},
      discount?{diskon:keDiskon(discount)}:{})))}),
  rute({metode:'POST',jalur:'/packages/{id}/renew',cakupan:'packages:write',nama:'renewPackage',kelompok:'Packages',ringkas:'Renew a session package',
    keterangan:'A new package of the same program at today\'s price, invoiced like a new one unless create_invoice is false. A package can be renewed once.',galat:['not_a_session_package','package_cancelled','program_inactive','already_exists','discount_exceeds_amount'],
    body:z.object({create_invoice:z.boolean().default(true),discount:Diskon.optional()}).strict(),respons:PackageBought,
    jalankan:async({ctx,id,body})=>{const i=keMasukan(paket.perpanjangInput,{create_invoice:body.create_invoice},{create_invoice:'buatTagihan',discount:'diskon'},body.discount?{diskon:keDiskon(body.discount)}:{});
      return dibeli(ctx,await paket.perpanjangPaket(ctx,id,i.buatTagihan,i.diskon));}}),
  aksi('pause','Pause a package: its days stop counting',['package_cannot_be_paused','package_already_paused'],paket.bekukanPaket),
  aksi('resume','Resume a paused package',['package_not_paused'],paket.lanjutkanPaket),
];

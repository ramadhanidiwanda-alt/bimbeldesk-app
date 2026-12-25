import { z } from 'zod';
import { withTransaction,type Db,type Queryable } from '../../database/src/client.js';
import { GowaError,type WhatsappGateway } from '../../whatsapp/src/gowa.js';
import { instanLokal,jamLokal,tambahHari,tanggalLokal,tanggalPanjang,selisihHari,namaPeriode,type ZonaWaktu } from '../../shared/src/time.js';
import { bahasaOwner,bahasaWaliLembaga,type Bahasa } from './bahasa.js';
import { rupiah } from '../../shared/src/money.js';
import { normalizeMsisdn } from '../../shared/src/msisdn.js';
import { AppError,notFound } from './errors.js';
import { wajibPengelola,type Ctx } from './context.js';
import { bacaPaket } from './paket.js';
import { bacaTagihan } from './tagihan.js';
import { wujudkanSesi } from './jadwal.js';
import { tautanPortal } from './murid.js';
import { hasilDibagikanSejak } from './tryout.js';
import { paketEfektifPemilik,waOtomatisSejak } from './hak.js';
import { paramUlangTahun,syaratUlangTahun } from './ulang-tahun.js';

/*
 * A WhatsApp message = a function of (facts, time). `kumpulkanCalon` computes the messages
 * that SHOULD exist right now. The scheduler inserts those that don't exist yet (unique key
 * per trigger+object). The sender, just before sending, recomputes the same candidates:
 * a key that no longer exists -> cancel; changed text/number ->
 * use the latest. So there is never stale text, an old number, or
 * a reminder for something already done. `unknown` is never retried.
 * See decision 0002.
 */

export const PEMICU=['jadwal_besok','sisa_sedikit','paket_habis','kedaluwarsa_dekat','tagihan_terbit','jatuh_tempo','pembayaran','laporan','ringkasan_owner','tutor_belum_catat','uji','tautan_masuk','tryout',
  'kegiatan','ulang_tahun','perpanjangan','cicilan_jatuh_tempo'] as const;
export type Pemicu=typeof PEMICU[number];

type TeksBawaan=Record<Pemicu,string>;
/** Default templates per language. Variable names ({nama_wali}, etc.) are the same in all languages. */
export const TEMPLAT_BAWAAN:Record<Bahasa,TeksBawaan>={
  id:{
    jadwal_besok:'Halo {nama_wali}, pengingat les besok {tanggal}:\n{daftar}\n\n{nama_lembaga}',
    sisa_sedikit:'Halo {nama_wali}, paket {nama_paket} untuk {nama_murid} tinggal {sisa} pertemuan lagi. Detail & konfirmasi perpanjangan: {link}\n\n{nama_lembaga}',
    paket_habis:'Halo {nama_wali}, paket {nama_paket} untuk {nama_murid} sudah habis. Untuk melanjutkan les, silakan konfirmasi perpanjangan di {link}\n\n{nama_lembaga}',
    kedaluwarsa_dekat:'Halo {nama_wali}, paket {nama_paket} untuk {nama_murid} berlaku sampai {kedaluwarsa} dan masih tersisa {sisa} pertemuan. Yuk dijadwalkan. Detail: {link}\n\n{nama_lembaga}',
    tagihan_terbit:'Halo {nama_wali}, tagihan {nomor} untuk {nama_murid}: {deskripsi} sebesar {nominal}, jatuh tempo {jatuh_tempo}. Detail: {link}\n\n{nama_lembaga}',
    jatuh_tempo:'Halo {nama_wali}, mengingatkan tagihan {nomor} ({deskripsi}) untuk {nama_murid}, sisa {sisa_tagihan}, jatuh tempo {jatuh_tempo}. Abaikan bila sudah membayar. Detail: {link}\n\n{nama_lembaga}',
    pembayaran:'Terima kasih {nama_wali}, pembayaran {nominal} untuk {deskripsi} ({nama_murid}) sudah kami terima. Kuitansi: {link}\n\n{nama_lembaga}',
    laporan:'Halo {nama_wali}, laporan belajar {nama_murid} bulan {periode} sudah tersedia: {link}\n\n{nama_lembaga}',
    ringkasan_owner:'Ringkasan {tanggal} — {nama_lembaga}\n{ringkasan}',
    tutor_belum_catat:'Halo {nama_tutor}, absen sesi hari ini belum lengkap:\n{daftar}\nMohon dicatat sebelum pukul 21.00 supaya kuota paket dan laporan orang tua tetap benar.\n\n{nama_lembaga}',
    uji:'Pesan uji dari {nama_lembaga}. Bila pesan ini sampai, pengingat otomatis sudah siap.',
    // Fixed text, built in tautan-masuk.ts. Not an editable template.
    tautan_masuk:'',
    tryout:'Halo {nama_wali}, hasil tryout {judul} untuk {nama_murid}: nilai {nilai}, peringkat {peringkat} dari {jumlah_peserta} peserta. Detail: {link}\n\n{nama_lembaga}',
    kegiatan:'Halo {nama_wali}, catatan kegiatan hari ini untuk {nama_murid} ({judul}) sudah ada. Lihat catatan dan fotonya di {link}\n\n{nama_lembaga}',
    ulang_tahun:'Halo {nama_wali}, selamat ulang tahun untuk {nama_murid}! Semoga sehat selalu, makin semangat belajar, dan semua cita-citanya tercapai.\n\nSalam hangat,\n{nama_lembaga}',
    perpanjangan:'Halo {nama_wali}, paket les {nama_murid} sudah kami siapkan untuk diperpanjang. Tagihan {nomor}: {deskripsi} sebesar {nominal}, jatuh tempo {jatuh_tempo}. Detail dan pembayaran: {link}\n\n{nama_lembaga}',
    cicilan_jatuh_tempo:'Halo {nama_wali}, mengingatkan cicilan ke-{cicilan_ke} tagihan {nomor} ({deskripsi}) untuk {nama_murid} sebesar {nominal_cicilan}, jatuh tempo {jatuh_tempo_cicilan}. Abaikan bila sudah membayar. Detail: {link}\n\n{nama_lembaga}',
  },
  en:{
    jadwal_besok:'Hello {nama_wali}, a reminder of tomorrow\'s sessions, {tanggal}:\n{daftar}\n\n{nama_lembaga}',
    sisa_sedikit:'Hello {nama_wali}, the {nama_paket} package for {nama_murid} has only {sisa} sessions left. Details & renewal confirmation: {link}\n\n{nama_lembaga}',
    paket_habis:'Hello {nama_wali}, the {nama_paket} package for {nama_murid} has run out. To keep the sessions going, please confirm the renewal at {link}\n\n{nama_lembaga}',
    kedaluwarsa_dekat:'Hello {nama_wali}, the {nama_paket} package for {nama_murid} is valid until {kedaluwarsa} and still has {sisa} sessions left. Let\'s schedule them. Details: {link}\n\n{nama_lembaga}',
    tagihan_terbit:'Hello {nama_wali}, invoice {nomor} for {nama_murid}: {deskripsi} for {nominal}, due {jatuh_tempo}. Details: {link}\n\n{nama_lembaga}',
    jatuh_tempo:'Hello {nama_wali}, a reminder about invoice {nomor} ({deskripsi}) for {nama_murid}, balance {sisa_tagihan}, due {jatuh_tempo}. Please ignore this if you have already paid. Details: {link}\n\n{nama_lembaga}',
    pembayaran:'Thank you {nama_wali}, we have received your payment of {nominal} for {deskripsi} ({nama_murid}). Receipt: {link}\n\n{nama_lembaga}',
    laporan:'Hello {nama_wali}, the learning report for {nama_murid} for {periode} is ready: {link}\n\n{nama_lembaga}',
    ringkasan_owner:'Summary for {tanggal} — {nama_lembaga}\n{ringkasan}',
    tutor_belum_catat:'Hello {nama_tutor}, attendance for today\'s sessions is not complete yet:\n{daftar}\nPlease record it before 9 PM so package balances and parent reports stay accurate.\n\n{nama_lembaga}',
    uji:'Test message from {nama_lembaga}. If you received this, automatic reminders are ready.',
    tautan_masuk:'',
    tryout:'Hello {nama_wali}, {nama_murid}\'s result for the {judul} tryout: score {nilai}, rank {peringkat} of {jumlah_peserta}. Details: {link}\n\n{nama_lembaga}',
    kegiatan:'Hello {nama_wali}, today\'s activity note for {nama_murid} ({judul}) is ready. See the note and photos at {link}\n\n{nama_lembaga}',
    ulang_tahun:'Hello {nama_wali}, happy birthday to {nama_murid}! We wish them good health, joy in learning, and every dream come true.\n\nWarm regards,\n{nama_lembaga}',
    perpanjangan:'Hello {nama_wali}, {nama_murid}\'s package is ready to be renewed. Invoice {nomor}: {deskripsi} for {nominal}, due {jatuh_tempo}. Details and payment: {link}\n\n{nama_lembaga}',
    cicilan_jatuh_tempo:'Hello {nama_wali}, a reminder about instalment {cicilan_ke} of invoice {nomor} ({deskripsi}) for {nama_murid}: {nominal_cicilan}, due {jatuh_tempo_cicilan}. Please ignore this if you have already paid. Details: {link}\n\n{nama_lembaga}',
  },
};

/** Triggers with no facts to recompute and no template: test message and sign-in link. */
const PEMICU_TETAP=new Set<Pemicu>(['uji','tautan_masuk']);
/** Triggers whose template managers may edit. */
const PEMICU_BERTEMPLAT=PEMICU.filter(p=>!PEMICU_TETAP.has(p));

/** Triggers that go to guardians: subject to quiet hours 20:00–07:00 in the institution's time. */
const KE_WALI=new Set<Pemicu>(['jadwal_besok','sisa_sedikit','paket_habis','kedaluwarsa_dekat','tagihan_terbit','jatuh_tempo','pembayaran','laporan','tryout',
  'kegiatan','ulang_tahun','perpanjangan','cicilan_jatuh_tempo']);
/**
 * Triggers that start switched OFF in every institution until a manager turns them on (a template
 * with no row otherwise counts as on). New optional guardian messages belong here, so an
 * institution that silenced its guardians (see AGENTS.md, test data) is never surprised.
 * 'perpanjangan' is only queued by a staff tap; while it is off that tap gives a wa.me link to send
 * from the staff's own phone instead (migration 0028 also writes rows for institutions that existed then).
 */
const MATI_BAWAAN=new Set<Pemicu>(['kegiatan','ulang_tahun','perpanjangan','cicilan_jatuh_tempo']);
/** Activity notice waits this long after the note was first written, so the tutor can finish adding photos. */
const JEDA_KEGIATAN_MENIT=15;
/** Default language of a trigger: guardian -> the institution's guardian language; staff -> the recipient's language. */
const bahasaPemicu=(p:Pemicu,wali:Bahasa,staf:Bahasa)=>KE_WALI.has(p)?wali:staf;
const JAM_TENANG_MULAI=20,JAM_TENANG_SELESAI=7;
const BATAS_HARIAN=250;
const JEDA_MIN_DETIK=20,JEDA_MAX_DETIK=60;
/** Default send deadline; events older than this also no longer trigger a message. */
const KEDALUWARSA_JAM=36;
const BARU=(t:Date|null|undefined,now:Date)=>!!t&&now.getTime()-t.getTime()<=KEDALUWARSA_JAM*3600_000;
const MAKS_PERCOBAAN=5;

function jamMenitLokal(now:Date,zona:ZonaWaktu):string {
  const offset={'Asia/Jakarta':7,'Asia/Makassar':8,'Asia/Jayapura':9}[zona];
  return new Date(now.getTime()+offset*3600_000).toISOString().slice(11,16);
}

/** A sign-in link token must not be readable by other managers through the outbox (an admin could take over the account). The database masking is done by a trigger (migration 0007); this is the second layer for display. */
const POLA_TOKEN_TAUTAN=/\/atur-sandi\/[A-Za-z0-9_-]+/g;
export const samarkanTautan=(teks:string)=>teks.replace(POLA_TOKEN_TAUTAN,'/atur-sandi/(disembunyikan)');

export function render(teks:string,vars:Record<string,string|number>):string {
  return teks.replace(/\{([a-z_]+)\}/g,(m,k:string)=>k in vars?String(vars[k]):m).trim();
}

export const deviceIdUntuk=(lembagaId:string)=>`l-${lembagaId.replace(/-/g,'').slice(0,24)}`;

interface Lembaga { id:string; nama:string; zona:ZonaWaktu; kontak:string|null; demo:boolean; terhubungPertama:Date; bahasaWali:Bahasa; }

/** Institution template. `teks` null = not yet changed by a manager: use the default text for the language. */
async function templat(db:Queryable,lembagaId:string):Promise<Record<string,{teks:string|null;aktif:boolean}>> {
  const r=await db.query<{pemicu:string;teks:string|null;aktif:boolean}>('SELECT pemicu,teks,aktif FROM templat_pesan WHERE lembaga_id=$1',[lembagaId]);
  const out:Record<string,{teks:string|null;aktif:boolean}>={};
  for(const p of PEMICU)out[p]={teks:null,aktif:!MATI_BAWAAN.has(p)};
  for(const row of r.rows)out[row.pemicu]={teks:row.teks,aktif:row.aktif};
  return out;
}

/** Text written by a manager stays as written (a single text, in their chosen language); otherwise the default in `bahasa`. */
const teksTemplat=(t:{teks:string|null},pemicu:Pemicu,bahasa:Bahasa)=>t.teks??TEMPLAT_BAWAAN[bahasa][pemicu];

type TagihanLengkap=Awaited<ReturnType<typeof bacaTagihan>>[number];
/** Invoice template variables; used by the scheduler and the manual reminder so the text is identical. */
function varsTagihan(namaLembaga:string,t:TagihanLengkap,link:string,bahasa:Bahasa):Record<string,string|number> {
  return {nama_lembaga:namaLembaga,nama_wali:t.waliNama,nama_murid:t.muridNama,nomor:t.nomor,deskripsi:t.deskripsi,nominal:rupiah(t.netto),
    sisa_tagihan:rupiah(t.sisa),jatuh_tempo:tanggalPanjang(t.jatuhTempo,bahasa),link};
}

interface Calon { kunci:string; pemicu:Pemicu; objekId:string|null; waliId:string|null; tujuan:string; vars:Record<string,string|number>; kirimSetelah:Date; batasKirim?:Date; teks?:string; bahasa?:Bahasa; }

/**
 * All messages that should exist for this institution at time `now`, already
 * rendered with the active template. Triggers whose template is switched off don't appear.
 * Events (invoice issued, quota mutation, payment, report) are only counted
 * if they happened after the number connected AND within the last 36 hours, so that
 * a worker that was down for a long time, a reconnected number, or a template
 * switched back on doesn't flood guardians with old messages.
 */
export async function kumpulkanCalon(db:Queryable,l:Lembaga,now:Date,publicAppUrl:string):Promise<Calon[]> {
  const hariIni=tanggalLokal(now,l.zona);
  const jam=jamLokal(now,l.zona);
  const sejak=l.terhubungPertama;
  const tpl=await templat(db,l.id);
  const bw=l.bahasaWali;
  const bo=await bahasaOwner(db,l.id);
  const calon:Calon[]=[];
  const dasar={nama_lembaga:l.nama};
  const portal=(token:string)=>tautanPortal(publicAppUrl,token);

  // 1. Tomorrow's schedule — sent from 18:00, at the latest 20:00 (quiet hours).
  //    Past that it is cancelled: a "tomorrow" reminder must not arrive on the day of the lesson.
  if(jam>=18&&jam<20){
    const besok=tambahHari(hariIni,1);
    await wujudkanSesi(db,l.id,besok);
    const r=await db.query<{wali_id:string;wali:string;msisdn:string;baris:string[]}>(`SELECT w.id AS wali_id,w.nama AS wali,w.msisdn,
        array_agg(m.nama||': '||s.judul||$3::text||to_char(s.jam_mulai,'HH24:MI') ORDER BY s.jam_mulai) AS baris
      FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id AND m.aktif
      JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
      WHERE s.lembaga_id=$1 AND s.tanggal=$2 AND s.dibatalkan_pada IS NULL GROUP BY w.id`,[l.id,besok,bw==='en'?' at ':' pukul ']);
    for(const row of r.rows)calon.push({kunci:`jadwal_besok:${row.wali_id}:${besok}`,pemicu:'jadwal_besok',objekId:null,waliId:row.wali_id,tujuan:row.msisdn,
      vars:{...dasar,nama_wali:row.wali,tanggal:tanggalPanjang(besok,bw),daftar:row.baris.map(b=>`• ${b}`).join('\n')},
      kirimSetelah:instanLokal(hariIni,'18:00',l.zona),batasKirim:instanLokal(hariIni,'20:00',l.zona)});
  }

  // 2–4. Package card: few sessions left, used up, expires in 7 days.
  const paket=(await bacaPaket(db,l.id,hariIni,{})).filter(p=>p.tipe==='paket');
  if(paket.length){
    const info=await db.query<{id:string;murid:string;wali_id:string;wali:string;msisdn:string;token:string;terakhir:Date|null;aktif:boolean}>(`SELECT p.id,m.nama AS murid,w.id AS wali_id,w.nama AS wali,w.msisdn,w.token_portal AS token,m.aktif,
        (SELECT max(q.dibuat_pada) FROM mutasi_kuota q WHERE q.paket_id=p.id) AS terakhir
      FROM paket_murid p JOIN murid m ON m.lembaga_id=p.lembaga_id AND m.id=p.murid_id JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
      WHERE p.lembaga_id=$1 AND p.tipe='paket' AND p.dibatalkan_pada IS NULL`,[l.id]);
    const byId=new Map(info.rows.map(r=>[r.id,r]));
    const adaPenerus=new Set(paket.filter(p=>p.perpanjanganDari&&p.status!=='batal').map(p=>p.perpanjanganDari));
    for(const p of paket){
      const i=byId.get(p.id);
      if(!i||!i.aktif||adaPenerus.has(p.id))continue;
      const vars={...dasar,nama_wali:i.wali,nama_murid:i.murid,nama_paket:p.nama,sisa:p.sisa??0,link:portal(i.token),
        kedaluwarsa:p.kedaluwarsaEfektif?tanggalPanjang(p.kedaluwarsaEfektif,bw):'-'};
      const baru=!!i.terakhir&&i.terakhir>=sejak&&BARU(i.terakhir,now);
      if(p.status==='aktif'&&(p.sisa===1||p.sisa===2)&&baru)
        calon.push({kunci:`sisa_sedikit:${p.id}:${p.sisa}`,pemicu:'sisa_sedikit',objekId:p.id,waliId:i.wali_id,tujuan:i.msisdn,vars,kirimSetelah:now});
      if(p.status==='habis'&&baru)
        calon.push({kunci:`paket_habis:${p.id}`,pemicu:'paket_habis',objekId:p.id,waliId:i.wali_id,tujuan:i.msisdn,vars,kirimSetelah:now});
      if(p.status==='aktif'&&p.kedaluwarsaEfektif&&selisihHari(hariIni,p.kedaluwarsaEfektif)===7&&jam>=9)
        calon.push({kunci:`kedaluwarsa_dekat:${p.id}:${p.kedaluwarsaEfektif}`,pemicu:'kedaluwarsa_dekat',objekId:p.id,waliId:i.wali_id,tujuan:i.msisdn,vars,
          kirimSetelah:now,batasKirim:instanLokal(hariIni,'20:00',l.zona)});
    }
  }

  // 5–6. Invoice issued and due-date reminders (D-3, D0, D+3, D+7).
  const tagihan=(await bacaTagihan(db,l.id,hariIni)).filter(t=>t.status==='belum_bayar'||t.status==='sebagian');
  if(tagihan.length){
    const tok=await db.query<{id:string;token_portal:string}>('SELECT id,token_portal FROM wali WHERE lembaga_id=$1',[l.id]);
    const token=new Map(tok.rows.map(r=>[r.id,r.token_portal]));
    const awalHari=instanLokal(hariIni,'00:00',l.zona);
    const man=await db.query<{kunci:string;objek_id:string;status:string}>(`SELECT kunci,objek_id,status FROM kiriman_wa WHERE lembaga_id=$1 AND pemicu='jatuh_tempo' AND kunci LIKE 'ingat:%'
      AND (status IN ('antre','mengirim') OR (status IN ('terkirim','tidak_pasti') AND COALESCE(dikirim_pada,dibuat_pada)>=$2))`,[l.id,awalHari]);
    // manual = a manual reminder still queued (remains relevant); sudahManual = a manual reminder is queued/sending/sent today,
    // so the automatic due-date reminder for that invoice isn't created (no two identical messages on the same day).
    const manual=new Map<string,string[]>();
    const sudahManual=new Set<string>();
    for(const r of man.rows){
      sudahManual.add(r.objek_id);
      if(r.status==='antre')manual.set(r.objek_id,[...(manual.get(r.objek_id)??[]),r.kunci]);
    }
    // Renewal messages queued by a staff tap (kirimPerpanjangan): a queued one stays relevant while its invoice is open,
    // and any that wasn't cancelled replaces the generic "invoice issued" message for that invoice (one message, not two).
    const perp=await db.query<{kunci:string;objek_id:string;status:string}>(`SELECT kunci,objek_id,status FROM kiriman_wa WHERE lembaga_id=$1 AND pemicu='perpanjangan'
      AND status NOT IN ('batal','gagal')`,[l.id]);
    const perpanjangan=new Map(perp.rows.map(r=>[r.objek_id,r]));
    const cicilanAktif=!!tpl.cicilan_jatuh_tempo?.aktif;
    for(const t of tagihan){
      const w=t;
      const vars=varsTagihan(l.nama,t,portal(token.get(w.waliId)??''),bw);
      // A manual reminder (ingatkanTagihan) still queued stays "relevant" as long as its invoice is open.
      for(const kunci of manual.get(t.id)??[])calon.push({kunci,pemicu:'jatuh_tempo',objekId:t.id,waliId:w.waliId,tujuan:w.waliMsisdn,vars,kirimSetelah:now});
      const p=perpanjangan.get(t.id);
      if(p?.status==='antre')calon.push({kunci:p.kunci,pemicu:'perpanjangan',objekId:t.id,waliId:w.waliId,tujuan:w.waliMsisdn,vars,kirimSetelah:now});
      if(!p&&w.dibuatPada>=sejak&&BARU(w.dibuatPada,now))calon.push({kunci:`tagihan_terbit:${t.id}`,pemicu:'tagihan_terbit',objekId:t.id,waliId:w.waliId,tujuan:w.waliMsisdn,vars,kirimSetelah:now});
      // Instalment plan with its reminder switched on: remind about the next instalment instead of the whole invoice.
      const c=t.cicilanBerikut;
      // With a plan, the whole-invoice reminder (invoice due date, full amount) would contradict the
      // portal and finance page, which follow the next instalment: only the instalment reminder may go.
      if(c){
        if(!cicilanAktif)continue;
        const o=selisihHari(c.jatuhTempo,hariIni);
        if(!sudahManual.has(t.id)&&[-3,0,3,7].includes(o)&&jam>=9&&!(o<=0&&w.dibuatPada>=new Date(now.getTime()-24*3600_000)))
          calon.push({kunci:`cicilan_jatuh_tempo:${t.id}:${c.ke}:${o}`,pemicu:'cicilan_jatuh_tempo',objekId:t.id,waliId:w.waliId,tujuan:w.waliMsisdn,
            vars:{...vars,cicilan_ke:c.ke,nominal_cicilan:rupiah(c.sisa),jatuh_tempo_cicilan:tanggalPanjang(c.jatuhTempo,bw)},
            kirimSetelah:now,batasKirim:instanLokal(hariIni,'20:00',l.zona)});
        continue;
      }
      const offset=selisihHari(t.jatuhTempo,hariIni);
      if(!sudahManual.has(t.id)&&[-3,0,3,7].includes(offset)&&jam>=9&&!(offset<=0&&w.dibuatPada>=new Date(now.getTime()-24*3600_000)))
        calon.push({kunci:`jatuh_tempo:${t.id}:${offset}`,pemicu:'jatuh_tempo',objekId:t.id,waliId:w.waliId,tujuan:w.waliMsisdn,vars,
          kirimSetelah:now,batasKirim:instanLokal(hariIni,'20:00',l.zona)});
    }
  }

  // 7. Payment recorded -> receipt.
  const bayar=await db.query<{id:string;jumlah:number;deskripsi:string;murid:string;wali_id:string;wali:string;msisdn:string;token:string}>(`SELECT b.id,b.jumlah,t.deskripsi,m.nama AS murid,
      w.id AS wali_id,w.nama AS wali,w.msisdn,w.token_portal AS token
    FROM pembayaran b JOIN tagihan t ON t.lembaga_id=b.lembaga_id AND t.id=b.tagihan_id JOIN murid m ON m.lembaga_id=t.lembaga_id AND m.id=t.murid_id
    JOIN wali w ON w.lembaga_id=t.lembaga_id AND w.id=t.wali_id
    WHERE b.lembaga_id=$1 AND b.dibatalkan_pada IS NULL AND b.dibuat_pada>=$2 AND b.dibuat_pada>=$3`,[l.id,sejak,new Date(now.getTime()-KEDALUWARSA_JAM*3600_000)]);
  for(const b of bayar.rows)calon.push({kunci:`pembayaran:${b.id}`,pemicu:'pembayaran',objekId:b.id,waliId:b.wali_id,tujuan:b.msisdn,
    vars:{...dasar,nama_wali:b.wali,nama_murid:b.murid,deskripsi:b.deskripsi,nominal:rupiah(b.jumlah),link:`${portal(b.token)}/kuitansi/${b.id}`},kirimSetelah:now});

  // 8. Monthly report that was just approved.
  const lap=await db.query<{id:string;periode:string;murid:string;wali_id:string;wali:string;msisdn:string;token:string}>(`SELECT l.id,l.periode,m.nama AS murid,
      w.id AS wali_id,w.nama AS wali,w.msisdn,w.token_portal AS token
    FROM laporan_bulanan l JOIN murid m ON m.lembaga_id=l.lembaga_id AND m.id=l.murid_id JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
    WHERE l.lembaga_id=$1 AND l.status='disetujui' AND l.disetujui_pada>=$2 AND l.disetujui_pada>=$3`,[l.id,sejak,new Date(now.getTime()-KEDALUWARSA_JAM*3600_000)]);
  for(const x of lap.rows)calon.push({kunci:`laporan:${x.id}`,pemicu:'laporan',objekId:x.id,waliId:x.wali_id,tujuan:x.msisdn,
    vars:{...dasar,nama_wali:x.wali,nama_murid:x.murid,periode:namaPeriode(x.periode,bw),link:`${portal(x.token)}/laporan/${x.id}`},kirimSetelah:now});

  // 8b. Tryout results shared with guardians: one message per finished participant.
  const batasLama=new Date(now.getTime()-KEDALUWARSA_JAM*3600_000);
  const hasilTo=await hasilDibagikanSejak(db,l.id,sejak>batasLama?sejak:batasLama,now);
  if(hasilTo.length){
    const w=await db.query<{murid_id:string;murid:string;wali_id:string;wali:string;msisdn:string;token:string}>(`SELECT m.id AS murid_id,m.nama AS murid,
        w.id AS wali_id,w.nama AS wali,w.msisdn,w.token_portal AS token
      FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id WHERE m.lembaga_id=$1 AND m.id=ANY($2::uuid[])`,[l.id,[...new Set(hasilTo.map(h=>h.muridId))]]);
    for(const h of hasilTo){
      const x=w.rows.find(r=>r.murid_id===h.muridId);
      if(!x)continue;
      calon.push({kunci:`tryout:${h.pesertaId}`,pemicu:'tryout',objekId:h.pesertaId,waliId:x.wali_id,tujuan:x.msisdn,
        vars:{...dasar,nama_wali:x.wali,nama_murid:x.murid,judul:h.judul,nilai:h.nilai,peringkat:h.peringkat,jumlah_peserta:h.jumlahPeserta,link:portal(x.token)},kirimSetelah:now});
    }
  }

  // 8c. Session activity note (and photos) written for a session the child attended: one notice per
  //     guardian per session (siblings combined), a little after the note was first written.
  const keg=await db.query<{sesi_id:string;judul:string;dibuat_pada:Date;wali_id:string;wali:string;msisdn:string;token:string;murid:string[]}>(`SELECT ks.sesi_id,s.judul,ks.dibuat_pada,
      w.id AS wali_id,w.nama AS wali,w.msisdn,w.token_portal AS token,array_agg(m.nama ORDER BY m.nama) AS murid
    FROM kegiatan_sesi ks JOIN sesi s ON s.lembaga_id=ks.lembaga_id AND s.id=ks.sesi_id AND s.dibatalkan_pada IS NULL
    JOIN kehadiran k ON k.lembaga_id=s.lembaga_id AND k.sesi_id=s.id AND k.status='hadir'
    JOIN murid m ON m.lembaga_id=k.lembaga_id AND m.id=k.murid_id AND m.aktif JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
    WHERE ks.lembaga_id=$1 AND ks.dibuat_pada>=$2 AND ks.dibuat_pada>=$3
      AND (ks.catatan IS NOT NULL OR EXISTS (SELECT 1 FROM foto_kegiatan f WHERE f.lembaga_id=ks.lembaga_id AND f.sesi_id=ks.sesi_id))
    GROUP BY ks.sesi_id,s.judul,ks.dibuat_pada,w.id`,[l.id,sejak,batasLama]);
  for(const x of keg.rows)calon.push({kunci:`kegiatan:${x.sesi_id}:${x.wali_id}`,pemicu:'kegiatan',objekId:x.sesi_id,waliId:x.wali_id,tujuan:x.msisdn,
    vars:{...dasar,nama_wali:x.wali,nama_murid:x.murid.join(bw==='en'?' and ':' dan '),judul:x.judul,link:portal(x.token)},
    kirimSetelah:new Date(x.dibuat_pada.getTime()+JEDA_KEGIATAN_MENIT*60_000)});

  // 8d. Birthday greeting, once per student per year (the year is in the key), from 08:00 to 20:00 local time.
  if(jam>=8&&jam<20){
    const ultah=await db.query<{id:string;nama:string;tanggal_lahir:string;wali_id:string;wali:string;msisdn:string}>(`SELECT m.id,m.nama,m.tanggal_lahir,
        w.id AS wali_id,w.nama AS wali,w.msisdn
      FROM murid m JOIN wali w ON w.lembaga_id=m.lembaga_id AND w.id=m.wali_id
      WHERE m.lembaga_id=$1 AND m.aktif AND m.tanggal_lahir IS NOT NULL AND m.tanggal_lahir<$4::date AND ${syaratUlangTahun('m.tanggal_lahir',2)}`,
      [l.id,...paramUlangTahun(hariIni),hariIni]);
    for(const m of ultah.rows)calon.push({kunci:`ulang_tahun:${m.id}:${hariIni.slice(0,4)}`,pemicu:'ulang_tahun',objekId:m.id,waliId:m.wali_id,tujuan:m.msisdn,
      vars:{...dasar,nama_wali:m.wali,nama_murid:m.nama},
      kirimSetelah:instanLokal(hariIni,'08:00',l.zona),batasKirim:instanLokal(hariIni,'20:00',l.zona)});
  }

  // 10. Instructor reminder (tutor, or owner/admin who also teaches): today's
  //     sessions that have ended but whose attendance is incomplete, 19:00–21:00, to their
  //     personal number (if filled in). Not to guardians, so no quiet hours.
  if(jam>=19&&jam<21){
    await wujudkanSesi(db,l.id,hariIni);
    const r=await db.query<{tutor_id:string;nama:string;msisdn:string;baris:string[];bahasa:Bahasa}>(`SELECT p.id AS tutor_id,p.nama,p.msisdn,
        array_agg(DISTINCT s.judul||CASE WHEN p.bahasa='en' THEN ' at ' ELSE ' pukul ' END||to_char(s.jam_mulai,'HH24:MI')) AS baris,p.bahasa
      FROM sesi s JOIN keanggotaan k ON k.lembaga_id=s.lembaga_id AND k.pengguna_id=s.tutor_id AND k.aktif
      JOIN pengguna p ON p.id=s.tutor_id AND p.msisdn IS NOT NULL
      JOIN sesi_murid sm ON sm.sesi_id=s.id JOIN murid m ON m.lembaga_id=sm.lembaga_id AND m.id=sm.murid_id AND m.aktif
      WHERE s.lembaga_id=$1 AND s.tanggal=$2 AND s.dibatalkan_pada IS NULL
        -- Only sessions that have ended: a 20:30 session can't be marked at 19:00.
        AND s.jam_mulai+make_interval(mins=>s.durasi_menit)<=$3::time
        AND NOT EXISTS (SELECT 1 FROM kehadiran h WHERE h.sesi_id=s.id AND h.murid_id=sm.murid_id)
      GROUP BY p.id,p.bahasa`,[l.id,hariIni,jamMenitLokal(now,l.zona)]);
    for(const t of r.rows)calon.push({kunci:`tutor_belum_catat:${t.tutor_id}:${hariIni}`,pemicu:'tutor_belum_catat',objekId:null,waliId:null,tujuan:t.msisdn,
      vars:{...dasar,nama_tutor:t.nama,daftar:t.baris.sort().map(b=>`• ${b}`).join('\n')},bahasa:t.bahasa,kirimSetelah:now,batasKirim:instanLokal(hariIni,'21:00',l.zona)});
  }

  // 9. Owner's daily summary, 20:00 to the owner's contact number.
  if(jam>=20&&l.kontak){
    const ringkas=await ringkasanHarian(db,l.id,hariIni,bo);
    calon.push({kunci:`ringkasan_owner:${hariIni}`,pemicu:'ringkasan_owner',objekId:null,waliId:null,tujuan:l.kontak,
      vars:{...dasar,tanggal:tanggalPanjang(hariIni,bo),ringkasan:ringkas},bahasa:bo,kirimSetelah:now,batasKirim:instanLokal(hariIni,'23:59',l.zona)});
  }

  const hasil:Calon[]=[];
  for(const c of calon){
    const t=tpl[c.pemicu];
    if(!t?.aktif)continue;
    const bahasa=c.bahasa??bahasaPemicu(c.pemicu,bw,bo);
    hasil.push({...c,bahasa,teks:render(teksTemplat(t,c.pemicu,bahasa),c.vars).slice(0,1500),batasKirim:c.batasKirim??new Date(c.kirimSetelah.getTime()+KEDALUWARSA_JAM*3600_000)});
  }
  return hasil;
}

/** One scheduler round for one institution. Returns the number of new messages. */
export async function jadwalkanPesan(db:Db,l:Lembaga,now:Date,publicAppUrl:string):Promise<number> {
  let dibuat=0;
  for(const c of await kumpulkanCalon(db,l,now,publicAppUrl)){
    const r=await db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,objek_id,wali_id,tujuan,teks,kirim_setelah,batas_kirim,dibuat_pada) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (lembaga_id,kunci) DO NOTHING`,[l.id,c.kunci,c.pemicu,c.objekId,c.waliId,c.tujuan,c.teks,c.kirimSetelah,c.batasKirim,now]);
    dibuat+=r.rowCount??0;
  }
  return dibuat;
}

async function ringkasanHarian(db:Queryable,lembagaId:string,hariIni:string,bahasa:Bahasa):Promise<string> {
  const r=await db.query<{sesi:number;belum:number}>(`SELECT count(DISTINCT s.id)::int AS sesi,
      count(*) FILTER (WHERE k.id IS NULL)::int AS belum
    FROM sesi s JOIN sesi_murid sm ON sm.sesi_id=s.id LEFT JOIN kehadiran k ON k.sesi_id=s.id AND k.murid_id=sm.murid_id
    WHERE s.lembaga_id=$1 AND s.tanggal=$2 AND s.dibatalkan_pada IS NULL`,[lembagaId,hariIni]);
  const t=(await bacaTagihan(db,lembagaId,hariIni)).filter(x=>x.status==='belum_bayar'||x.status==='sebagian');
  const p=(await bacaPaket(db,lembagaId,hariIni,{})).filter(x=>x.tipe==='paket'&&(x.status==='habis'||(x.status==='aktif'&&(x.sisa??0)<=2)));
  const s=r.rows[0]!;
  const piutang=rupiah(t.reduce((a,x)=>a+x.sisa,0));
  if(bahasa==='en')return [`• Sessions today: ${s.sesi}${s.belum?` (${s.belum} attendance not recorded)`:''}`,
    `• Unpaid invoices: ${piutang} from ${t.length} invoice${t.length===1?'':'s'}`,
    `• Packages finished/almost finished: ${p.length}`].join('\n');
  return [`• Sesi hari ini: ${s.sesi}${s.belum?` (${s.belum} absen belum dicatat)`:''}`,
    `• Piutang terbuka: ${piutang} dari ${t.length} tagihan`,
    `• Paket habis/hampir habis: ${p.length}`].join('\n');
}

export type GatewayUntuk=(lembaga:{id:string;demo:boolean})=>WhatsappGateway|null;

/**
 * One sender round: at most one message per device per round,
 * with a random 20–60 second gap between messages and a daily limit per device.
 * The device row is locked during the claim, so two workers can't violate
 * the gap or the daily limit together.
 */
export async function kirimAntrean(db:Db,gatewayUntuk:GatewayUntuk,now:Date,rand:()=>number=Math.random,publicAppUrl='http://localhost:5173'):Promise<{terkirim:number;batal:number;gagal:number}> {
  const hasil={terkirim:0,batal:0,gagal:0};
  // A send stuck in 'mengirim' (process died midway) is never retried.
  await db.query(`UPDATE kiriman_wa SET status='tidak_pasti',alasan='PROSES_TERPUTUS' WHERE status='mengirim' AND mulai_kirim_pada<$1`,[new Date(now.getTime()-10*60_000)]);
  await db.query(`UPDATE kiriman_wa SET status='batal',alasan='KEDALUWARSA' WHERE status='antre' AND batas_kirim<$1`,[now]);
  const perangkat=await db.query<{lembaga_id:string;device_id:string;nama:string;zona:ZonaWaktu;kontak:string|null;demo:boolean;terhubung_pertama_pada:Date;bahasa_wali:Bahasa}>(
    `SELECT p.lembaga_id,p.device_id,l.nama,l.zona_waktu AS zona,l.kontak_msisdn AS kontak,l.demo,l.bahasa_wali,p.terhubung_pertama_pada
     FROM perangkat_wa p JOIN lembaga l ON l.id=p.lembaga_id WHERE p.status='terhubung' AND p.terhubung_pertama_pada IS NOT NULL`);
  for(const d of perangkat.rows){
    const gateway=gatewayUntuk({id:d.lembaga_id,demo:d.demo});
    if(!gateway)continue;
    const lembaga:Lembaga={id:d.lembaga_id,nama:d.nama,zona:d.zona,kontak:d.kontak,demo:d.demo,terhubungPertama:d.terhubung_pertama_pada,bahasaWali:d.bahasa_wali};
    const hariIni=tanggalLokal(now,d.zona);
    const tenang=(()=>{const j=jamLokal(now,d.zona);return j>=JAM_TENANG_MULAI||j<JAM_TENANG_SELESAI;})();
    const awalHari=instanLokal(hariIni,'00:00',d.zona);
    // One problematic institution must not stop sending for other institutions.
    try {
    const ambil=await withTransaction(db,async tx=>{
      // Device lock: one sender per number at a time.
      const p=await tx.query<{terakhir_kirim:Date|null;jeda_berikut_detik:number}>(
        `SELECT terakhir_kirim,jeda_berikut_detik FROM perangkat_wa WHERE lembaga_id=$1 AND status='terhubung' FOR UPDATE SKIP LOCKED`,[d.lembaga_id]);
      const row=p.rows[0];
      if(!row)return null;
      if(row.terakhir_kirim&&now.getTime()-row.terakhir_kirim.getTime()<row.jeda_berikut_detik*1000)return null;
      // The daily limit counts everything that may have arrived, except what a manager sent manually.
      const n=(await tx.query<{n:number}>(`SELECT count(*)::int AS n FROM kiriman_wa WHERE lembaga_id=$1 AND status IN ('terkirim','tidak_pasti','mengirim')
        AND alasan IS DISTINCT FROM 'MANUAL' AND COALESCE(dikirim_pada,mulai_kirim_pada)>=$2`,[d.lembaga_id,awalHari])).rows[0]!.n;
      if(n>=BATAS_HARIAN)return null;
      const r=await tx.query<{id:string;pemicu:Pemicu;kunci:string;objek_id:string|null;wali_id:string|null;tujuan:string;teks:string;percobaan:number}>(
        `SELECT id,pemicu,kunci,objek_id,wali_id,tujuan,teks,percobaan FROM kiriman_wa
         WHERE lembaga_id=$1 AND status='antre' AND kirim_setelah<=$2 AND ($3::boolean=false OR wali_id IS NULL)
         ORDER BY (pemicu='tautan_masuk') DESC,kirim_setelah,dibuat_pada LIMIT 1 FOR UPDATE SKIP LOCKED`,[d.lembaga_id,now,tenang]);
      const k=r.rows[0];
      if(!k)return null;
      // Sign-in link: not recomputed, but its message may only go out while the link
      // is still valid (not used, cancelled, or expired) and its member is still active.
      // Text and number were frozen when queued. This row has no guardian, so quiet hours don't apply.
      if(k.pemicu==='tautan_masuk'){
        const masihBerlaku=await tx.query(`SELECT 1 FROM tautan_masuk t JOIN keanggotaan a ON a.lembaga_id=t.lembaga_id AND a.pengguna_id=t.pengguna_id AND a.aktif
          WHERE t.lembaga_id=$1 AND t.id=$2 AND t.dipakai_pada IS NULL AND t.dibatalkan_pada IS NULL AND t.kedaluwarsa_pada>$3`,[d.lembaga_id,k.objek_id,now]);
        if(!masihBerlaku.rowCount){
          await tx.query(`UPDATE kiriman_wa SET status='batal',alasan='TIDAK_RELEVAN_LAGI' WHERE id=$1`,[k.id]);
          return {k,batal:true};
        }
      }
      // Recompute from the facts NOW (test messages and sign-in links have no facts).
      else if(k.pemicu!=='uji'){
        // In the same claim transaction: one connection, doesn't exhaust the pool.
        const semua=await kumpulkanCalon(tx,lembaga,now,publicAppUrl);
        // Also cancel ALL of this institution's queued messages that are no longer relevant, not one per round.
        await tx.query(`UPDATE kiriman_wa SET status='batal',alasan='TIDAK_RELEVAN_LAGI' WHERE lembaga_id=$1 AND status='antre' AND pemicu NOT IN ('uji','tautan_masuk')
          AND id<>$2 AND NOT (kunci=ANY($3::text[]))`,[d.lembaga_id,k.id,semua.map(c=>c.kunci)]);
        const kini=semua.find(c=>c.kunci===k.kunci);
        if(!kini||kini.waliId!==k.wali_id){
          await tx.query(`UPDATE kiriman_wa SET status='batal',alasan='TIDAK_RELEVAN_LAGI' WHERE id=$1`,[k.id]);
          return {k,batal:true};
        }
        k.teks=kini.teks!;k.tujuan=kini.tujuan;
      }
      const jeda=Math.round(JEDA_MIN_DETIK+rand()*(JEDA_MAX_DETIK-JEDA_MIN_DETIK));
      await tx.query(`UPDATE kiriman_wa SET status='mengirim',mulai_kirim_pada=$2,percobaan=percobaan+1,teks=$3,tujuan=$4 WHERE id=$1`,[k.id,now,k.teks,k.tujuan]);
      await tx.query('UPDATE perangkat_wa SET terakhir_kirim=$2,jeda_berikut_detik=$3 WHERE lembaga_id=$1',[d.lembaga_id,now,jeda]);
      return {k,batal:false};
    });
    if(!ambil)continue;
    if(ambil.batal){hasil.batal++;continue;}
    const k=ambil.k;
    try {
      const {messageId}=await gateway.kirim(d.device_id,k.tujuan,k.teks);
      await db.query(`UPDATE kiriman_wa SET status='terkirim',message_id=$2,dikirim_pada=$3,alasan=NULL WHERE id=$1`,[k.id,messageId,now]);
      await db.query('UPDATE perangkat_wa SET gagal_beruntun=0 WHERE lembaga_id=$1',[d.lembaga_id]);
      hasil.terkirim++;
    } catch(error) {
      const e=error instanceof GowaError?error:new GowaError('GOWA_SEND_OUTCOME_UNKNOWN','unknown');
      const tingkatPerangkat=e.outcome==='rejected'&&/_(401|403)$/.test(e.code);
      if(tingkatPerangkat){
        // A device error, not a message error: put it back in the queue and count the consecutive ones.
        await db.query(`UPDATE kiriman_wa SET status='antre',alasan=$2 WHERE id=$1`,[k.id,e.code]);
        const g=await db.query<{gagal_beruntun:number}>('UPDATE perangkat_wa SET gagal_beruntun=gagal_beruntun+1 WHERE lembaga_id=$1 RETURNING gagal_beruntun',[d.lembaga_id]);
        if((g.rows[0]?.gagal_beruntun??0)>=3)await tandaiTerputus(db,d.lembaga_id,now);
        else await periksaPerangkat(db,gateway,d.lembaga_id,d.device_id,now);
      } else if(e.outcome==='not_sent'&&k.percobaan+1<MAKS_PERCOBAAN){
        await db.query(`UPDATE kiriman_wa SET status='antre',alasan=$2,kirim_setelah=$3 WHERE id=$1`,[k.id,e.code,new Date(now.getTime()+5*60_000)]);
      } else {
        await db.query(`UPDATE kiriman_wa SET status=$2,alasan=$3 WHERE id=$1`,[k.id,e.outcome==='unknown'?'tidak_pasti':'gagal',e.code]);
        hasil.gagal++;
      }
    }
    } catch(error){console.error('pengirim',d.lembaga_id,error);}
  }
  return hasil;
}

async function tandaiTerputus(db:Queryable,lembagaId:string,now:Date) {
  await db.query(`UPDATE perangkat_wa SET status='terputus',terputus_sejak=COALESCE(terputus_sejak,$2),diubah_pada=$2 WHERE lembaga_id=$1 AND status='terhubung'`,[lembagaId,now]);
}

/** Syncs the device status with the gateway. */
export async function periksaPerangkat(db:Queryable,gateway:WhatsappGateway,lembagaId:string,deviceId:string,now:Date) {
  let masuk:boolean;
  try {masuk=(await gateway.status(deviceId)).masuk;}
  catch {await db.query('UPDATE perangkat_wa SET terakhir_dicek=$2 WHERE lembaga_id=$1',[lembagaId,now]);return;}
  await db.query(`UPDATE perangkat_wa SET terakhir_dicek=$2,diubah_pada=$2,
      status=CASE WHEN status='dilepas' THEN status WHEN $3 THEN 'terhubung' WHEN status='menunggu_qr' THEN status ELSE 'terputus' END,
      gagal_beruntun=CASE WHEN $3 AND status<>'terhubung' THEN 0 ELSE gagal_beruntun END,
      terhubung_pertama_pada=CASE WHEN $3 THEN COALESCE(terhubung_pertama_pada,$2) ELSE terhubung_pertama_pada END,
      terputus_sejak=CASE WHEN $3 THEN NULL WHEN status='terhubung' THEN $2 ELSE terputus_sejak END
    WHERE lembaga_id=$1`,[lembagaId,now,masuk]);
}

/**
 * Scheduler for all institutions that have ever connected a number.
 *
 * Billing on (`berbayar`): automatic messages are a plan feature (BATAS_PAKET[..].waOtomatis,
 * hak.ts), judged per institution by its owner's plan, cached per owner for the round.
 *   - Without it, nothing new is queued for that institution: this function is the only place
 *     automatic messages are created. Messages queued before the plan dropped stay in the queue
 *     and are sent: the sender recomputes candidates without this gate (from the number's own
 *     baseline), so they stay relevant. Sign-in links, test messages and manual reminders are
 *     queued elsewhere, by a person's action, and are not gated.
 *   - With it, the event baseline is the later of the number's first connection and the start
 *     of the account's unbroken run of grants (waOtomatisSejak). So when Pro comes back, events
 *     from the gap (invoices, payments, quota changes, reports, tryout results) are not turned
 *     into messages afterwards; only what happens from then on is. Time-of-day reminders
 *     (tomorrow's schedule, due dates, owner summary) are about today and resume the same day.
 * Demo institutions are never gated (their WhatsApp is fake).
 */
export async function jadwalkanSemua(db:Db,now:Date,publicAppUrl:string,opsi:{berbayar?:boolean}={}):Promise<number> {
  const r=await db.query<{id:string;nama:string;zona:ZonaWaktu;kontak:string|null;demo:boolean;terhubung_pertama_pada:Date;bahasa_wali:Bahasa;pemilik:string|null}>(
    `SELECT l.id,l.nama,l.zona_waktu AS zona,l.kontak_msisdn AS kontak,l.demo,l.bahasa_wali,p.terhubung_pertama_pada,
       (SELECT k.pengguna_id FROM keanggotaan k WHERE k.lembaga_id=l.id AND k.peran='owner') AS pemilik
     FROM lembaga l JOIN perangkat_wa p ON p.lembaga_id=l.id
     WHERE p.terhubung_pertama_pada IS NOT NULL AND p.status<>'dilepas'`);
  // Owner account -> since when automatic WhatsApp has run without a break (null: not on this plan).
  const hak=new Map<string,Date|null>();
  const sejakPemilik=async(pemilik:string):Promise<Date|null>=>{
    if(!hak.has(pemilik)){
      const p=await paketEfektifPemilik(db,pemilik,now);
      hak.set(pemilik,p.batas.waOtomatis?(await waOtomatisSejak(db,pemilik,now))??new Date(0):null);
    }
    return hak.get(pemilik)!;
  };
  let n=0;
  for(const l of r.rows){
    try {
      let terhubungPertama=l.terhubung_pertama_pada;
      if(opsi.berbayar&&!l.demo){
        const sejak=l.pemilik?await sejakPemilik(l.pemilik):null;
        if(!sejak)continue;
        if(sejak>terhubungPertama)terhubungPertama=sejak;
      }
      n+=await jadwalkanPesan(db,{id:l.id,nama:l.nama,zona:l.zona,kontak:l.kontak,demo:l.demo,terhubungPertama,bahasaWali:l.bahasa_wali},now,publicAppUrl);
    }
    catch(error){console.error('penjadwal',l.id,error);}
  }
  return n;
}

// ---------- Dashboard API ----------

export async function statusWa(ctx:Ctx,gateway:WhatsappGateway|null) {
  wajibPengelola(ctx);
  const p=await ctx.db.query<{device_id:string;status:string;terhubung_pertama_pada:Date|null;terputus_sejak:Date|null}>(
    'SELECT device_id,status,terhubung_pertama_pada,terputus_sejak FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId]);
  let row=p.rows[0];
  // While waiting for the QR, the dashboard calls this repeatedly: ask the gateway whether it has signed in.
  // A 'terputus' number is only checked again after a manager presses Connect
  // (which returns it to menunggu_qr) — including ones disconnected by consecutive rejections.
  if(row&&gateway&&row.status==='menunggu_qr'){
    await periksaPerangkat(ctx.db,gateway,ctx.lembagaId,row.device_id,ctx.now());
    row=(await ctx.db.query('SELECT device_id,status,terhubung_pertama_pada,terputus_sejak FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0];
  }
  const hitung=await ctx.db.query(`SELECT status,count(*)::int AS n FROM kiriman_wa WHERE lembaga_id=$1 AND dibuat_pada>now()-interval '30 days' GROUP BY status`,[ctx.lembagaId]);
  return {tersedia:!!gateway,status:row?.status??'belum',terhubungSejak:row?.terhubung_pertama_pada??null,terputusSejak:row?.terputus_sejak??null,
    ringkas:Object.fromEntries(hitung.rows.map((r:any)=>[r.status,r.n]))};
}

export async function sambungkan(ctx:Ctx,gateway:WhatsappGateway|null) {
  wajibPengelola(ctx);
  if(!gateway)throw new AppError(503,'WHATSAPP_BELUM_TERSEDIA');
  const deviceId=deviceIdUntuk(ctx.lembagaId);
  // Reconnecting after being released: the "since" baseline starts again from zero,
  // so events during the released period aren't sent all at once.
  await ctx.db.query(`INSERT INTO perangkat_wa(lembaga_id,device_id,status) VALUES ($1,$2,'menunggu_qr')
    ON CONFLICT (lembaga_id) DO UPDATE SET status=CASE WHEN perangkat_wa.status='terhubung' THEN 'terhubung' ELSE 'menunggu_qr' END,
      terhubung_pertama_pada=CASE WHEN perangkat_wa.status='dilepas' THEN NULL ELSE perangkat_wa.terhubung_pertama_pada END,
      gagal_beruntun=0,diubah_pada=now()`,[ctx.lembagaId,deviceId]);
  const qr=await gateway.loginQr(deviceId).catch(e=>{throw e instanceof GowaError?new AppError(502,'WHATSAPP_GATEWAY_GAGAL'):e;});
  return {qrLink:qr.qrLink,berlakuDetik:qr.berlakuDetik};
}

export async function lepaskan(ctx:Ctx,gateway:WhatsappGateway|null) {
  wajibPengelola(ctx);
  const p=await ctx.db.query<{device_id:string}>('SELECT device_id FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId]);
  if(!p.rows[0])throw notFound();
  if(gateway)await gateway.logout(p.rows[0].device_id).catch(()=>{});
  await ctx.db.query(`UPDATE perangkat_wa SET status='dilepas',diubah_pada=now() WHERE lembaga_id=$1`,[ctx.lembagaId]);
  await ctx.db.query(`UPDATE kiriman_wa SET status='batal',alasan='NOMOR_DILEPAS' WHERE lembaga_id=$1 AND status='antre'`,[ctx.lembagaId]);
  return {ok:true};
}

export async function daftarTemplat(ctx:Ctx) {
  wajibPengelola(ctx);
  const t=await templat(ctx.db,ctx.lembagaId);
  const wali=await bahasaWaliLembaga(ctx.db,ctx.lembagaId),owner=await bahasaOwner(ctx.db,ctx.lembagaId);
  // `bawaan` and unchanged texts follow the guardian language (triggers to guardians) or the owner language (triggers to staff).
  return PEMICU_BERTEMPLAT.map(p=>{
    const bahasa=bahasaPemicu(p,wali,owner);
    return {pemicu:p,teks:teksTemplat(t[p]!,p,bahasa),aktif:t[p]!.aktif,bawaan:TEMPLAT_BAWAAN[bahasa][p],bahasa};
  });
}

export const templatInput=z.object({
  pemicu:z.enum(PEMICU).refine(p=>!PEMICU_TETAP.has(p)),
  /** null = go back to the default text in the current language. */
  teks:z.string().trim().min(1).max(1000).nullable().optional(),
  aktif:z.boolean().optional(),
}).strict();

export async function ubahTemplat(ctx:Ctx,input:z.infer<typeof templatInput>) {
  wajibPengelola(ctx);
  // A first row keeps the trigger's default state unless the manager switches it: editing the text of a
  // message that is off by default (MATI_BAWAAN) must not switch it on.
  await ctx.db.query(`INSERT INTO templat_pesan(lembaga_id,pemicu,teks,aktif) VALUES ($1,$2,$3,$4)
    ON CONFLICT (lembaga_id,pemicu) DO UPDATE SET teks=CASE WHEN $5::boolean THEN $3 ELSE templat_pesan.teks END,aktif=COALESCE($6,templat_pesan.aktif)`,
    [ctx.lembagaId,input.pemicu,input.teks??null,input.aktif??!MATI_BAWAAN.has(input.pemicu as Pemicu),input.teks!==undefined,input.aktif??null]);
  return daftarTemplat(ctx);
}

export const kotakKeluarQuery=z.object({status:z.enum(['antre','mengirim','terkirim','gagal','tidak_pasti','batal']).optional()}).strict();

export async function kotakKeluar(ctx:Ctx,q:z.infer<typeof kotakKeluarQuery>) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT k.id,k.pemicu,k.tujuan,k.teks,k.status,k.alasan,k.kirim_setelah AS "kirimSetelah",k.dikirim_pada AS "dikirimPada",
      k.dibuat_pada AS "dibuatPada",w.nama AS "waliNama"
    FROM kiriman_wa k LEFT JOIN wali w ON w.lembaga_id=k.lembaga_id AND w.id=k.wali_id
    WHERE k.lembaga_id=$1 AND ($2::text IS NULL OR k.status=$2) ORDER BY k.dibuat_pada DESC LIMIT 200`,[ctx.lembagaId,q.status??null]);
  return r.rows.map((k:any)=>k.pemicu==='tautan_masuk'?{...k,teks:samarkanTautan(k.teks),tautanManual:null}:{...k,tautanManual:`https://wa.me/${k.tujuan}?text=${encodeURIComponent(k.teks)}`});
}

export async function detailKiriman(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`SELECT id,pemicu,tujuan,teks,status,alasan,percobaan,kirim_setelah AS "kirimSetelah",dikirim_pada AS "dikirimPada",dibuat_pada AS "dibuatPada"
    FROM kiriman_wa WHERE lembaga_id=$1 AND id=$2`,[ctx.lembagaId,id]);
  const k=r.rows[0];
  if(!k)throw notFound();
  if(k.pemicu==='tautan_masuk')return {...k,teks:samarkanTautan(k.teks),tautanManual:null};
  return {...k,tautanManual:`https://wa.me/${k.tujuan}?text=${encodeURIComponent(k.teks)}`};
}

export async function batalkanKiriman(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`UPDATE kiriman_wa SET status='batal',alasan='DIBATALKAN_PENGELOLA' WHERE lembaga_id=$1 AND id=$2 AND status='antre' RETURNING id`,[ctx.lembagaId,id]);
  if(!r.rowCount){await detailKiriman(ctx,id);throw new AppError(409,'KIRIMAN_TIDAK_DI_ANTREAN');}
  return {ok:true};
}

/** A manager already sent it themselves via a wa.me link: mark it so it isn't sent again. */
export async function tandaiTerkirimManual(ctx:Ctx,id:string) {
  wajibPengelola(ctx);
  const r=await ctx.db.query(`UPDATE kiriman_wa SET status='terkirim',alasan='MANUAL',dikirim_pada=now() WHERE lembaga_id=$1 AND id=$2 AND status IN ('antre','gagal','tidak_pasti','batal') RETURNING id`,[ctx.lembagaId,id]);
  if(!r.rowCount){await detailKiriman(ctx,id);throw new AppError(409,'KIRIMAN_SUDAH_TERKIRIM');}
  return {ok:true};
}

export const ujiInput=z.object({msisdn:z.string().optional()}).strict();

/**
 * Test message to the owner's contact number or to a registered guardian — not an
 * arbitrary number (decision 0002: registered guardians only), at most 5 per day.
 */
export async function kirimUji(ctx:Ctx,input:z.infer<typeof ujiInput>) {
  wajibPengelola(ctx);
  const l=await ctx.db.query<{nama:string;kontak_msisdn:string|null}>('SELECT nama,kontak_msisdn FROM lembaga WHERE id=$1',[ctx.lembagaId]);
  const tujuan=input.msisdn?normalizeMsisdn(input.msisdn):l.rows[0]!.kontak_msisdn;
  if(!tujuan)throw new AppError(400,'NOMOR_TIDAK_VALID');
  if(tujuan!==l.rows[0]!.kontak_msisdn){
    const w=await ctx.db.query('SELECT 1 FROM wali WHERE lembaga_id=$1 AND msisdn=$2',[ctx.lembagaId,tujuan]);
    if(!w.rowCount)throw new AppError(400,'NOMOR_BUKAN_KONTAK_ATAU_WALI');
  }
  // A registered guardian gets the institution's guardian language; the owner's own contact number gets the owner's language.
  const bahasaUji=tujuan===l.rows[0]!.kontak_msisdn?await bahasaOwner(ctx.db,ctx.lembagaId):await bahasaWaliLembaga(ctx.db,ctx.lembagaId);
  const hari=await ctx.db.query<{n:number}>(`SELECT count(*)::int AS n FROM kiriman_wa WHERE lembaga_id=$1 AND pemicu='uji' AND dibuat_pada>$2`,
    [ctx.lembagaId,new Date(ctx.now().getTime()-24*3600_000)]);
  if(hari.rows[0]!.n>=5)throw new AppError(429,'BATAS_PESAN_UJI');
  const p=await ctx.db.query('SELECT status FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId]);
  if(p.rows[0]?.status!=='terhubung')throw new AppError(409,'WHATSAPP_BELUM_TERHUBUNG');
  const r=await ctx.db.query<{id:string}>(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,tujuan,teks,kirim_setelah,dibuat_pada,batas_kirim) VALUES ($1,$2,'uji',$3,$4,$5,$5,$5::timestamptz+interval '1 hour') RETURNING id`,
    [ctx.lembagaId,`uji:${ctx.now().toISOString()}:${Math.random().toString(36).slice(2,8)}`,tujuan,render(TEMPLAT_BAWAAN[bahasaUji].uji,{nama_lembaga:l.rows[0]!.nama}),ctx.now()]);
  return {id:r.rows[0]!.id};
}

// ---------- Manual invoice reminders (bulk action "Remind via WA") ----------

export const ingatkanInput=z.object({ids:z.array(z.uuid()).min(1).max(100)}).strict();
export type AlasanLewati='TIDAK_DITEMUKAN'|'SUDAH_LUNAS'|'BATAL'|'TANPA_NOMOR'|'SUDAH_DIINGATKAN_HARI_INI'|'WA_TIDAK_AKTIF';

/**
 * Queues due-date reminders for the selected open invoices. The message
 * uses the same 'jatuh_tempo' template (and variables) as the scheduler,
 * through the kiriman_wa table, so the gap between messages, quiet hours 20:00-07:00, and
 * the daily limit are still enforced by kirimAntrean. Idempotency key `ingat:<tagihan>:<local date>`.
 *
 * WA_TIDAK_AKTIF = the message would never be sent: the gateway is unavailable, the number
 * is not (or no longer) 'terhubung' (disconnected, waiting for QR, released), or the
 * 'jatuh_tempo' template is switched off. The scheduler also only works for connected devices,
 * and the queue cancels itself after the send deadline, so there is no point piling up.
 * SUDAH_DIINGATKAN_HARI_INI also applies if the automatic due-date reminder for
 * that invoice was already created today (not cancelled/failed), or a manual reminder today
 * was ever created (including ones later cancelled, via the key).
 * Send deadline: 20:00 today; if 20:00 has already passed, 20:00 tomorrow (sent in the morning, after quiet hours).
 */
export async function ingatkanTagihan(ctx:Ctx,input:z.infer<typeof ingatkanInput>,gatewayTersedia:boolean,publicAppUrl:string) {
  wajibPengelola(ctx);
  const sekarang=ctx.now();
  const hariIni=tanggalLokal(sekarang,ctx.zona);
  const ids=[...new Set(input.ids)];
  const ada=new Map((await bacaTagihan(ctx.db,ctx.lembagaId,hariIni,{ids})).map(t=>[t.id,t]));
  const perangkat=(await ctx.db.query<{status:string}>('SELECT status FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0];
  const tpl=(await templat(ctx.db,ctx.lembagaId)).jatuh_tempo!;
  const bahasa=await bahasaWaliLembaga(ctx.db,ctx.lembagaId);
  const waAktif=gatewayTersedia&&perangkat?.status==='terhubung'&&tpl.aktif;
  const nama=(await ctx.db.query<{nama:string}>('SELECT nama FROM lembaga WHERE id=$1',[ctx.lembagaId])).rows[0]!.nama;
  const awalHari=instanLokal(hariIni,'00:00',ctx.zona);
  // Already reminded = a jatuh_tempo send for that invoice that is still queued/sending (any date, so a click at 21:00 then 00:30
  // doesn't duplicate), or one already sent since the start of the local day.
  const sudah=new Set((await ctx.db.query<{objek_id:string}>(`SELECT DISTINCT objek_id FROM kiriman_wa WHERE lembaga_id=$1 AND pemicu='jatuh_tempo' AND objek_id=ANY($2::uuid[])
    AND (status IN ('antre','mengirim') OR (status IN ('terkirim','tidak_pasti') AND COALESCE(dikirim_pada,dibuat_pada)>=$3))`,[ctx.lembagaId,ids,awalHari])).rows.map(r=>r.objek_id));
  const token=new Map((await ctx.db.query<{id:string;token_portal:string}>('SELECT id,token_portal FROM wali WHERE lembaga_id=$1',[ctx.lembagaId])).rows.map(r=>[r.id,r.token_portal]));
  const batas=instanLokal(jamLokal(sekarang,ctx.zona)<20?hariIni:tambahHari(hariIni,1),'20:00',ctx.zona);
  const dilewati:Array<{id:string;alasan:AlasanLewati}>=[];
  let diantrekan=0;
  for(const id of ids){
    const t=ada.get(id);
    if(!t){dilewati.push({id,alasan:'TIDAK_DITEMUKAN'});continue;}
    if(t.status==='batal'){dilewati.push({id,alasan:'BATAL'});continue;}
    if(t.status==='lunas'){dilewati.push({id,alasan:'SUDAH_LUNAS'});continue;}
    if(!t.waliMsisdn){dilewati.push({id,alasan:'TANPA_NOMOR'});continue;}
    if(!waAktif){dilewati.push({id,alasan:'WA_TIDAK_AKTIF'});continue;}
    if(sudah.has(id)){dilewati.push({id,alasan:'SUDAH_DIINGATKAN_HARI_INI'});continue;}
    const teks=render(teksTemplat(tpl,'jatuh_tempo',bahasa),varsTagihan(nama,t,tautanPortal(publicAppUrl,token.get(t.waliId)??''),bahasa)).slice(0,1500);
    const r=await ctx.db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,objek_id,wali_id,tujuan,teks,kirim_setelah,batas_kirim,dibuat_pada)
      VALUES ($1,$2,'jatuh_tempo',$3,$4,$5,$6,$7,$8,$7) ON CONFLICT (lembaga_id,kunci) DO NOTHING`,
      [ctx.lembagaId,`ingat:${id}:${hariIni}`,id,t.waliId,t.waliMsisdn,teks,sekarang,batas]);
    if(r.rowCount)diantrekan++;else dilewati.push({id,alasan:'SUDAH_DIINGATKAN_HARI_INI'});
  }
  return {diantrekan,dilewati};
}

// ---------- Renewal invoice to the guardian (one-tap renewal) ----------

export type HasilKirimPerpanjangan={cara:'antre'}|{cara:'manual';tujuan:string|null;teks:string};

/**
 * Sends a renewal invoice to the guardian after staff renewed a package with one tap. Queued
 * through GoWA when the number is connected and the 'perpanjangan' template is switched on
 * (it starts off); otherwise the text comes back for staff to send from their own phone (wa.me).
 * A person's action, like the manual invoice reminder, so not gated by the plan. Idempotency key
 * `perpanjangan:<invoice>`; while queued it replaces the generic "invoice issued" message.
 */
export async function kirimPerpanjangan(ctx:Ctx,tagihanId:string,gatewayTersedia:boolean,publicAppUrl:string):Promise<HasilKirimPerpanjangan> {
  wajibPengelola(ctx);
  const sekarang=ctx.now();
  const hariIni=tanggalLokal(sekarang,ctx.zona);
  const [t]=await bacaTagihan(ctx.db,ctx.lembagaId,hariIni,{id:tagihanId});
  if(!t)throw notFound();
  const tpl=(await templat(ctx.db,ctx.lembagaId)).perpanjangan!;
  const bahasa=await bahasaWaliLembaga(ctx.db,ctx.lembagaId);
  const nama=(await ctx.db.query<{nama:string}>('SELECT nama FROM lembaga WHERE id=$1',[ctx.lembagaId])).rows[0]!.nama;
  const token=(await ctx.db.query<{token_portal:string}>('SELECT token_portal FROM wali WHERE lembaga_id=$1 AND id=$2',[ctx.lembagaId,t.waliId])).rows[0]?.token_portal??'';
  const teks=render(teksTemplat(tpl,'perpanjangan',bahasa),varsTagihan(nama,t,tautanPortal(publicAppUrl,token),bahasa)).slice(0,1500);
  const perangkat=(await ctx.db.query<{status:string}>('SELECT status FROM perangkat_wa WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0];
  const terbuka=t.status==='belum_bayar'||t.status==='sebagian';
  if(terbuka&&t.waliMsisdn&&gatewayTersedia&&perangkat?.status==='terhubung'&&tpl.aktif){
    await ctx.db.query(`INSERT INTO kiriman_wa(lembaga_id,kunci,pemicu,objek_id,wali_id,tujuan,teks,kirim_setelah,batas_kirim,dibuat_pada)
      VALUES ($1,$2,'perpanjangan',$3,$4,$5,$6,$7,$8,$7) ON CONFLICT (lembaga_id,kunci) DO NOTHING`,
      [ctx.lembagaId,`perpanjangan:${t.id}`,t.id,t.waliId,t.waliMsisdn,teks,sekarang,new Date(sekarang.getTime()+KEDALUWARSA_JAM*3600_000)]);
    return {cara:'antre'};
  }
  return {cara:'manual',tujuan:t.waliMsisdn||null,teks};
}

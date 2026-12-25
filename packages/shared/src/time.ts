// All times are stored in UTC. "Today", "tomorrow at 18:00", and quiet hours
// are computed in the institution's time zone: a teacher in Makassar must not receive
// a schedule reminder an hour early just because the server is in Jakarta.
export const ZONA_WAKTU=['Asia/Jakarta','Asia/Makassar','Asia/Jayapura'] as const;
export type ZonaWaktu=typeof ZONA_WAKTU[number];

const OFFSET_JAM:Record<ZonaWaktu,number>={'Asia/Jakarta':7,'Asia/Makassar':8,'Asia/Jayapura':9};

/** Local date (YYYY-MM-DD) of an instant. Indonesia doesn't use DST. */
export function tanggalLokal(instan:Date,zona:ZonaWaktu):string {
  return new Date(instan.getTime()+OFFSET_JAM[zona]*3600_000).toISOString().slice(0,10);
}

/** Local hour 0–23 of an instant. */
export function jamLokal(instan:Date,zona:ZonaWaktu):number {
  return new Date(instan.getTime()+OFFSET_JAM[zona]*3600_000).getUTCHours();
}

/** UTC instant for a local date + local hour:minute. */
export function instanLokal(tanggal:string,jam:string,zona:ZonaWaktu):Date {
  const [h,m]=jam.split(':').map(Number);
  const base=Date.parse(`${tanggal}T00:00:00Z`);
  return new Date(base+((h??0)-OFFSET_JAM[zona])*3600_000+(m??0)*60_000);
}

export function tambahHari(tanggal:string,hari:number):string {
  return new Date(Date.parse(`${tanggal}T00:00:00Z`)+hari*86400_000).toISOString().slice(0,10);
}

export function selisihHari(dari:string,ke:string):number {
  return Math.round((Date.parse(`${ke}T00:00:00Z`)-Date.parse(`${dari}T00:00:00Z`))/86400_000);
}

/** 1 = Monday … 7 = Sunday (ISO). */
export function hariIso(tanggal:string):number {
  const d=new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  return d===0?7:d;
}

export function periodeDari(tanggal:string):string { return tanggal.slice(0,7); }

export function periodeSebelumnya(periode:string):string {
  const [y,m]=periode.split('-').map(Number) as [number,number];
  return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`;
}

/** [start, end] dates in a YYYY-MM period, end inclusive. */
export function rentangPeriode(periode:string):[string,string] {
  const [y,m]=periode.split('-').map(Number) as [number,number];
  const akhir=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
  return [`${periode}-01`,akhir];
}

export const tanggalPattern=/^\d{4}-\d{2}-\d{2}$/;
export const periodePattern=/^\d{4}-(0[1-9]|1[0-2])$/;
export const jamPattern=/^([01]\d|2[0-3]):[0-5]\d$/;

const BULAN=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const BULAN_EN=['January','February','March','April','May','June','July','August','September','October','November','December'];
/** Language of server-generated text: 'id' Indonesian, 'en' English. */
export type BahasaTeks='id'|'en';
export function namaPeriode(periode:string,bahasa:BahasaTeks='id'):string {
  const [y,m]=periode.split('-').map(Number) as [number,number];
  return `${(bahasa==='en'?BULAN_EN:BULAN)[m-1]} ${y}`;
}
/** "9 Desember 2026" (id) or "9 December 2026" (en). */
export function tanggalPanjang(tanggal:string,bahasa:BahasaTeks='id'):string {
  const [y,m,d]=tanggal.split('-').map(Number) as [number,number,number];
  return `${d} ${(bahasa==='en'?BULAN_EN:BULAN)[m-1]} ${y}`;
}
export const tanggalPanjangEn=(tanggal:string)=>tanggalPanjang(tanggal,'en');
export const namaPeriodeEn=(periode:string)=>namaPeriode(periode,'en');
const HARI=['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'];
export function namaHari(iso:number):string { return HARI[iso-1]??''; }

/** A YYYY-MM-DD that really exists in the calendar (2026-02-30 is rejected). */
export function tanggalSah(s:string):boolean {
  if(!tanggalPattern.test(s))return false;
  const t=Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t)&&new Date(t).toISOString().slice(0,10)===s;
}

import { crc32,deflateRawSync } from 'node:zlib';
import { namaLembar } from '../../shared/src/lembar.js';

/*
 * A minimal .xlsx writer: enough for a data export that Excel, LibreOffice and Google Sheets open.
 * An .xlsx file is a zip of a few XML files (Office Open XML, SpreadsheetML). Node has deflate and
 * CRC-32 in zlib but no zip writer, so the zip container is written here (no ZIP64: an export over
 * 4 GB is out of scope). Strings are written inline (no shared-strings table) and never as formulas,
 * so a cell that starts with "=" stays text. The only formulas are Rumus cells, which code builds from
 * cell references and numbers; text a user typed must never be put into one.
 */
/** A live formula (without "=") and its current result, shown by viewers that do not calculate. */
export class Rumus { constructor(readonly rumus:string,readonly hasil:number|string) {} }
export type Sel=string|number|boolean|null|undefined|Rumus;
export interface Lembar { nama:string; kolom:string[]; baris:Sel[][]; }

const xml=(s:string)=>s
  // Characters XML 1.0 does not allow at all.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g,'')
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

/** 0 -> A, 26 -> AA. */
export const namaKolom=(i:number)=>{let s='';for(let n=i+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+((n-1)%26))+s;return s;};

function sel(v:Sel,ref:string,gaya?:number):string {
  const s=gaya?` s="${gaya}"`:'';
  if(v===null||v===undefined||v==='')return '';
  if(v instanceof Rumus)return `<c r="${ref}"${typeof v.hasil==='string'?' t="str"':''}${s}><f>${xml(v.rumus)}</f><v>${xml(String(v.hasil))}</v></c>`;
  if(typeof v==='number'&&Number.isFinite(v))return `<c r="${ref}"${s}><v>${v}</v></c>`;
  if(typeof v==='boolean')return `<c r="${ref}" t="b"${s}><v>${v?1:0}</v></c>`;
  return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
}

function lembarXml(l:Lembar):string {
  const baris=[l.kolom,...l.baris].map((b,r)=>`<row r="${r+1}">${b.map((v,c)=>sel(v,`${namaKolom(c)}${r+1}`,r===0?1:undefined)).join('')}</row>`);
  const lebar=l.kolom.map((k,c)=>{
    const maks=Math.max(k.length,...l.baris.slice(0,200).map(b=>{const v=b[c];return String((v instanceof Rumus?v.hasil:v)??'').length;}));
    return `<col min="${c+1}" max="${c+1}" width="${Math.min(60,Math.max(8,maks+2))}" customWidth="1"/>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    +`<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    +(lebar?`<cols>${lebar}</cols>`:'')+`<sheetData>${baris.join('')}</sheetData></worksheet>`;
}

export function buatXlsx(lembar:Lembar[]):Buffer {
  const dipakai=new Set<string>();
  const nama=lembar.map(l=>namaLembar(l.nama,dipakai));
  const berkas:Array<[string,string]>=[
    ['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      +`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      +`<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      +`<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      +lembar.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      +`</Types>`],
    ['_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      +`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      +`<sheets>${nama.map((n,i)=>`<sheet name="${xml(n)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      +lembar.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')
      +`<Relationship Id="rId${lembar.length+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    // Style 0 = normal, 1 = bold (the header row).
    ['xl/styles.xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      +`<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
      +`<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>`
      +`<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>`
      +`<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
      +`<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>`
      +`</styleSheet>`],
    ...lembar.map((l,i)=>[`xl/worksheets/sheet${i+1}.xml`,lembarXml(l)] as [string,string]),
  ];
  return zip(berkas.map(([n,isi])=>[n,Buffer.from(isi,'utf8')]));
}

/** A zip archive (deflate, no ZIP64) of the given files. */
export function zip(berkas:Array<[string,Buffer]>):Buffer {
  const lokal:Buffer[]=[],pusat:Buffer[]=[];
  let offset=0;
  // DOS date/time fixed at 1 January 2026 00:00: the content, not the clock, decides the bytes.
  const waktu=0,tanggal=((2026-1980)<<9)|(1<<5)|1;
  for(const [nama,isi] of berkas){
    const n=Buffer.from(nama,'utf8');
    const data=deflateRawSync(isi);
    const crc=crc32(isi)>>>0;
    const h=Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x0800,6);h.writeUInt16LE(8,8);
    h.writeUInt16LE(waktu,10);h.writeUInt16LE(tanggal,12);h.writeUInt32LE(crc,14);
    h.writeUInt32LE(data.length,18);h.writeUInt32LE(isi.length,22);h.writeUInt16LE(n.length,26);h.writeUInt16LE(0,28);
    lokal.push(h,n,data);
    const c=Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x0800,8);c.writeUInt16LE(8,10);
    c.writeUInt16LE(waktu,12);c.writeUInt16LE(tanggal,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(isi.length,24);
    c.writeUInt16LE(n.length,28);c.writeUInt16LE(0,30);c.writeUInt16LE(0,32);c.writeUInt16LE(0,34);c.writeUInt16LE(0,36);c.writeUInt32LE(0,38);c.writeUInt32LE(offset,42);
    pusat.push(c,n);
    offset+=30+n.length+data.length;
  }
  const ukuranPusat=pusat.reduce((a,b)=>a+b.length,0);
  const akhir=Buffer.alloc(22);
  akhir.writeUInt32LE(0x06054b50,0);akhir.writeUInt16LE(0,4);akhir.writeUInt16LE(0,6);akhir.writeUInt16LE(berkas.length,8);akhir.writeUInt16LE(berkas.length,10);
  akhir.writeUInt32LE(ukuranPusat,12);akhir.writeUInt32LE(offset,16);akhir.writeUInt16LE(0,20);
  return Buffer.concat([...lokal,...pusat,akhir]);
}

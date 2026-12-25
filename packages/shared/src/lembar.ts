/*
 * Names of worksheets. The export (packages/modules/src/xlsx.ts) writes them and the web's import
 * looks for them, so both must cut and clean a name in the same way. No imports, like nilai.ts.
 */

/** A name Excel accepts: at most 31 characters, none of []:*?/\, no apostrophe at either end, and not the reserved "History". */
export function namaLembarDasar(nama:string):string {
  const n=nama.replace(/[[\]:*?/\\]/g,' ').replace(/^[\s']+/,'').slice(0,31).replace(/[\s']+$/,'')||'Sheet';
  return n.toLowerCase()==='history'?`${n} 1`:n;
}

/** The same, made unique within one workbook (upper and lower case are the same to Excel). */
export function namaLembar(nama:string,dipakai:Set<string>):string {
  const dasar=namaLembarDasar(nama);
  let n=dasar;
  for(let i=2;dipakai.has(n.toLowerCase());i++)n=`${dasar.slice(0,28)} ${i}`;
  dipakai.add(n.toLowerCase());
  return n;
}

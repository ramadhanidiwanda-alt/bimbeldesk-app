/*
 * From a file to text cells, and which sheet belongs to a subject. No DOM, tested in tests/impor-nilai.test.ts.
 */
import { namaLembarDasar } from '../../../../../packages/shared/src/lembar.js';
import { kunciNama } from './hitung.js';

/** CSV with quoted cells (separators, line breaks and doubled quotes inside them). */
export function bacaCsv(isi: string): string[][] {
  let teks = isi.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  // Excel in Indonesian writes semicolons, because the comma is the decimal sign. Some files say it in a first line.
  const sep = /^sep=(.)\n/i.exec(teks);
  if (sep) teks = teks.slice(sep[0].length);
  const tanpaKutip = teks.replace(/"(?:[^"]|"")*"/g, '').split('\n')[0]!;
  const pemisah = sep?.[1] ?? [';', '\t', ','].find(p => tanpaKutip.includes(p)) ?? ',';
  const hasil: string[][] = [];
  let baris: string[] = [], sel = '', kutip = false, terkutip = false;
  const tutupSel = () => { baris.push(sel.trim()); sel = ''; terkutip = false; };
  for (let i = 0; i < teks.length; i++) {
    const h = teks[i]!;
    if (kutip) { if (h !== '"') sel += h; else if (teks[i + 1] === '"') { sel += '"'; i++; } else kutip = false; }
    else if (h === '"' && !terkutip && !sel.trim()) { kutip = terkutip = true; sel = ''; }
    else if (h === pemisah) tutupSel();
    else if (h === '\n') { tutupSel(); hasil.push(baris); baris = []; }
    else sel += h;
  }
  if (sel || baris.length) { tutupSel(); hasil.push(baris); }
  return hasil;
}

const dariUtf8 = new TextDecoder(), keUtf8 = new TextEncoder();
const atribut = (a: string, nama: string) => new RegExp(`\\b${nama}="([^"]*)"`).exec(a)?.[1];
/**
 * A cell that shows 85% is stored as 0.85, and the reader we use hands out only that number. So in the
 * unzipped workbook percent cells become the text "85%". Null when there are none.
 */
export function tulisPersen(berkas: Record<string, Uint8Array>): Record<string, Uint8Array> | null {
  const gaya = berkas['xl/styles.xml'] && dariUtf8.decode(berkas['xl/styles.xml']);
  if (!gaya) return null;
  const persen = new Set(['9', '10']); // built in: 0% and 0.00%
  for (const [, a] of gaya.matchAll(/<(?:\w+:)?numFmt\b([^>]*)>/g)) if ((atribut(a!, 'formatCode') ?? '').replace(/&quot;.*?&quot;|\\./g, '').includes('%')) persen.add(atribut(a!, 'numFmtId')!);
  const xf = /<((?:\w+:)?)cellXfs\b[^>]*>([\s\S]*?)<\/\1cellXfs>/.exec(gaya)?.[2] ?? '';
  const gayaPersen = new Set([...xf.matchAll(/<(?:\w+:)?xf\b([^>]*)>/g)].flatMap(([, a], i) => (persen.has(atribut(a!, 'numFmtId') ?? '') ? [String(i)] : [])));
  if (!gayaPersen.size) return null;
  let ada = false;
  const hasil = { ...berkas };
  for (const nama of Object.keys(berkas).filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n))) {
    const lama = dariUtf8.decode(berkas[nama]!);
    const baru = lama.replace(/<((?:\w+:)?)c\b([^>]*[^/>])>([\s\S]*?)<\/\1c>/g, (utuh, awalan: string, a: string, isi: string) => {
      if (!gayaPersen.has(atribut(a, 's') ?? '') || (atribut(a, 't') ?? 'n') !== 'n') return utuh;
      const v = Number(/<(?:\w+:)?v>([^<]*)</.exec(isi)?.[1] ?? NaN);
      return Number.isFinite(v) ? `<${awalan}c r="${atribut(a, 'r')}" t="str"><${awalan}v>${Number((v * 100).toFixed(4))}%</${awalan}v></${awalan}c>` : utuh;
    });
    if (baru !== lama) { ada = true; hasil[nama] = keUtf8.encode(baru); }
  }
  return ada ? hasil : null;
}

/**
 * The sheet of a subject in a workbook with one sheet per subject. Excel allows 31 characters, so
 * names are compared the way our export writes them. Null when no sheet or more than one could be
 * it, or when another subject of the class is cut to the same name: then the teacher chooses.
 */
export function lembarUntuk(lembar: string[], mapel: string, semuaMapel: string[]): number | null {
  const kunci = (s: string) => kunciNama(namaLembarDasar(s)), k = kunci(mapel);
  if (semuaMapel.filter(m => kunci(m) === k).length > 1) return null;
  const cocok = lembar.flatMap((n, i) => (kunci(n) === k ? [i] : []));
  return cocok.length === 1 ? cocok[0]! : null;
}

// Shared pattern components: date pickers, tables, fields, charts, confirmations.
export const pola = {
  tanggal: {
    pilih: 'Pick a date', hariIni: 'Today', tutup: 'Close', batal: 'Cancel', terapkan: 'Apply', sampai: 'to',
    cepat: { tujuh: 'Last 7 days', tigaPuluh: 'Last 30 days', bulanIni: 'This month', bulanLalu: 'Last month' },
    berjalan: ' (current)', bulan: 'Month',
    jam: 'Hour', menit: 'Minute', jamLabel: (label: string) => `${label}, hour`, menitLabel: (label: string) => `${label}, minute`,
  },
  tabel: {
    pilihSemua: 'Select all on this page', pilihBaris: 'Select row', pilih: 'Select', hapusCari: 'Clear search',
    aksiTerpilih: 'Actions for selected rows', dipilih: (n: number) => `${n} selected`, batalPilih: 'Clear selection',
    tidakAdaHasil: (kata: string) => `No results for "${kata}".`, belumAdaData: 'No data yet.',
    rentang: (a: number, b: number, total: number) => `${a} to ${b} of ${total}`, sebelumnya: 'Previous page', berikutnya: 'Next page',
    ekspor: 'Export CSV', eksporN: (n: number) => `Export CSV (${n})`,
    urutNaik: (k: string) => `Sort by ${k}, ascending`, urutTurun: (k: string) => `Sort by ${k}, descending`,
    kolom: 'Columns', kolomTampil: 'Show columns', kosongNilai: '(empty)', cariOpsi: 'Search options', tidakAdaOpsi: 'No options.',
    hapusPilihan: 'Clear', terapkan: 'Apply', dari: 'From', sampai: 'To', hapusSaring: (k: string) => `Remove filter ${k}`,
    saringAktif: 'Active filters', resetSaring: 'Reset filters', cocokDari: (n: number, total: number) => `${n} of ${total} rows`,
    tidakCocok: 'No rows match these filters.', barisPerHalaman: 'Rows per page', pertama: 'First page', terakhir: 'Last page',
    bukanAngka: 'Enter numbers only, e.g. 500.000 or 2,5.',
    halamanKe: (a: number, b: number) => `${a} / ${b}`,
  },
  pilih: { placeholder: 'Choose...', cari: 'Search...', kosong: 'Nothing found.', dipilih: (n: number) => `${n} selected`, hapus: (label: string) => `Remove ${label}` },
  nomorWa: { periksa: 'Check again: Indonesian mobile numbers start with 08.' },
  memuatGrafik: 'Loading chart', memuatTabel: 'Loading table',
  cincin: (label: string, persen: number) => `${label}: ${persen} percent`,
  barSisa: (sisa: number, total: number) => `${sisa} of ${total} sessions left`,
};

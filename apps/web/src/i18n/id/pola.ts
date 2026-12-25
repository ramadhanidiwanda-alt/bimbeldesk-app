import type { Kamus } from '../en';

export const pola: Kamus['pola'] = {
  tanggal: {
    pilih: 'Pilih tanggal', hariIni: 'Hari ini', tutup: 'Tutup', batal: 'Batal', terapkan: 'Terapkan', sampai: 'sampai',
    cepat: { tujuh: '7 hari terakhir', tigaPuluh: '30 hari terakhir', bulanIni: 'Bulan ini', bulanLalu: 'Bulan lalu' },
    berjalan: ' (berjalan)', bulan: 'Bulan',
    jam: 'Jam', menit: 'Menit', jamLabel: label => `${label}, jam`, menitLabel: label => `${label}, menit`,
  },
  tabel: {
    pilihSemua: 'Pilih semua di halaman ini', pilihBaris: 'Pilih baris', pilih: 'Pilih', hapusCari: 'Hapus pencarian',
    aksiTerpilih: 'Aksi untuk baris terpilih', dipilih: n => `${n} dipilih`, batalPilih: 'Batal pilih',
    tidakAdaHasil: kata => `Tidak ada hasil untuk "${kata}".`, belumAdaData: 'Belum ada data.',
    rentang: (a, b, total) => `${a} sampai ${b} dari ${total}`, sebelumnya: 'Halaman sebelumnya', berikutnya: 'Halaman berikutnya',
    ekspor: 'Ekspor CSV', eksporN: n => `Ekspor CSV (${n})`,
    urutNaik: k => `Urutkan menurut ${k}, naik`, urutTurun: k => `Urutkan menurut ${k}, turun`,
    kolom: 'Kolom', kolomTampil: 'Tampilkan kolom', kosongNilai: '(kosong)', cariOpsi: 'Cari pilihan', tidakAdaOpsi: 'Tidak ada pilihan.',
    hapusPilihan: 'Hapus', terapkan: 'Terapkan', dari: 'Dari', sampai: 'Sampai', hapusSaring: k => `Hapus filter ${k}`,
    saringAktif: 'Filter aktif', resetSaring: 'Reset filter', cocokDari: (n, total) => `${n} dari ${total} baris`,
    tidakCocok: 'Tidak ada baris yang cocok dengan filter ini.', barisPerHalaman: 'Baris per halaman', pertama: 'Halaman pertama', terakhir: 'Halaman terakhir',
    bukanAngka: 'Isi dengan angka saja, mis. 500.000 atau 2,5.',
    halamanKe: (a, b) => `${a} / ${b}`,
  },
  pilih: { placeholder: 'Pilih...', cari: 'Cari...', kosong: 'Tidak ditemukan.', dipilih: n => `${n} dipilih`, hapus: label => `Hapus ${label}` },
  nomorWa: { periksa: 'Periksa lagi: nomor HP Indonesia diawali 08.' },
  memuatGrafik: 'Memuat grafik', memuatTabel: 'Memuat tabel',
  cincin: (label, persen) => `${label}: ${persen} persen`,
  barSisa: (sisa, total) => `sisa ${sisa} dari ${total} pertemuan`,
};

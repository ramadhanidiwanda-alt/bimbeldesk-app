import type { Kamus } from '../en';

export const portal: Kamus['portal'] = {
  judulHalaman: 'Halaman wali',
  kop: { label: 'Halaman wali murid', lembagaBawaan: 'Les' },
  sapaan: { halo: 'Halo, ', akhir: '. Halaman ini khusus untuk Anda, mohon tidak dibagikan.' },
  galat: {
    tidakBerlaku: 'Tautan ini sudah tidak berlaku', tidakBerlakuKet: 'Mungkin tautannya sudah diganti. Minta tautan baru ke pengajar Anda.',
    terlaluSering: 'Terlalu sering dibuka, coba beberapa menit lagi.',
    lain: 'Halaman belum bisa dibuka. Coba lagi sebentar lagi.',
    offline: 'Tidak bisa terhubung. Cek sambungan internet Anda, lalu coba lagi.',
  },
  belumAdaMurid: { judul: 'Belum ada murid', ket: 'Belum ada murid yang terhubung ke halaman ini. Tanyakan ke pengajar Anda.' },
  paket: {
    spp: 'SPP bulanan', sisaAwal: 'Sisa', dari: 'dari', pertemuan: 'pertemuan', labelSisa: 'Sisa pertemuan',
    berlakuSampai: 'Berlaku sampai ', perpanjangDikirim: 'Permintaan perpanjang sudah dikirim.', pengajarHubungi: 'Pengajar akan menghubungi Anda.',
    mintaJudul: 'Minta perpanjang paket?', mintaPesan: 'Bu/Pak pengajar akan menghubungi Anda. Pembayaran tetap lewat transfer biasa.',
    mintaYa: 'Ya, minta perpanjang', mintaTidak: 'Tidak jadi', minta: 'Minta perpanjang',
    kosong: 'Belum ada paket atau SPP.',
  },
  jadwal: { judul: 'Jadwal 2 minggu', kosong: 'Belum ada jadwal dalam 2 minggu ke depan.', pukul: (tanggal, jam) => `${tanggal}, pukul ${jam}`, libur: 'Libur' },
  riwayat: { judul: 'Riwayat singkat', kosong: 'Belum ada pertemuan tercatat.' },
  laporanDaftar: { judul: 'Laporan belajar', lihat: 'Lihat', item: bulan => `Laporan ${bulan}` },
  tryout: {
    judul: 'Hasil tryout', nilai: 'Nilai', dari100: 'dari 100',
    peringkat: (p, n) => `Peringkat ${p} dari ${n}`, selesai: tanggal => `Dikerjakan ${tanggal}`,
  },
  tagihan: {
    judul: 'Tagihan', kosong: 'Tidak ada tagihan yang belum dibayar.', jatuhTempo: ', jatuh tempo ', caraBayar: 'Cara bayar',
    caraBayarKet: 'Transfer ke rekening dari pengajar. Setelah dicatat, kuitansi dikirim lewat WhatsApp.', lunas: 'Sudah lunas',
    hargaAwal: 'Harga', jenisDiskon: { saudara: 'Diskon saudara', promo: 'Promo', beasiswa: 'Beasiswa', lain: 'Diskon' },
    cicilan: 'Cicilan', cicilanKe: n => `Cicilan ke-${n}`, jatuhTempoPendek: 'jatuh tempo ',
  },
  kuitansi: { judul: 'Kuitansi', kosong: 'Belum ada pembayaran tercatat.', pembayaran: 'Pembayaran', dibayar: 'Dibayar ' },
  diperbarui: 'Diperbarui ',
  laporan: {
    judulHalaman: bulan => `Laporan ${bulan}`, judul: bulan => `Laporan ${bulan}`, belajar: 'Laporan belajar',
    evaluasi: 'Evaluasi', kehadiran: 'Kehadiran', kehadiranBulan: bulan => `Kehadiran bulan ${bulan}`,
    hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', tidakDatang: 'Tidak datang', belumAda: 'Belum ada pertemuan tercatat.', semua: 'Semua pertemuan: ',
    pertemuan: 'Pertemuan', pertemuanBulan: bulan => `Pertemuan bulan ${bulan}`, belumAdaBulan: 'Belum ada pertemuan bulan ini.',
    hasil: { paham: 'Paham', perlu_latihan: 'Perlu latihan', belum: 'Belum' },
    disetujui: 'Disetujui ', cetak: 'Cetak halaman ini',
  },
  kuitansiHalaman: {
    judulHalaman: nomor => `Kuitansi ${nomor}`, judul: 'Kuitansi', label: nomor => `Kuitansi ${nomor}`,
    lunas: 'Lunas', dibatalkan: 'Dibatalkan', dibatalkanPada: 'Pembayaran ini dibatalkan pada ', tidakBerlaku: '. Kuitansi ini tidak berlaku.',
    jumlahDibayar: 'Jumlah dibayar', nomor: 'Nomor', tanggalBayar: 'Tanggal bayar', murid: 'Murid', untuk: 'Untuk',
    totalDibayar: 'Total sudah dibayar', sisaTagihan: 'Sisa tagihan', cetak: 'Cetak kuitansi', bagikan: 'Bagikan', disalin: 'Tautan disalin',
    salinTeks: 'Salin teks ini',
    teksBagikan: (nomor, lembaga, deskripsi, jumlah, tanggal) => `Kuitansi ${nomor} dari ${lembaga}: ${deskripsi}, ${jumlah}, dibayar ${tanggal}.`,
  },
};

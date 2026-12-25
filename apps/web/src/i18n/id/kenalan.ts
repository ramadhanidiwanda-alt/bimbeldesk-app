import type { Kamus } from '../en';

export const kenalan: Kamus['kenalan'] = {
  judulHalaman: 'Tentang lembaga Anda',
  ket: 'Tiga langkah singkat, sekitar 30 detik. Jawaban Anda membantu kami membuat fitur yang dibutuhkan pengajar seperti Anda.',
  langkahN: (n, total) => `Langkah ${n} dari ${total}`,
  opsional: 'Boleh dikosongkan',
  kembali: 'Kembali', lanjut: 'Lanjut', selesai: 'Selesai', lewati: 'Lewati dulu',
  langkah: [
    { judul: 'Tentang pengajaran Anda', ket: 'Siapa yang Anda ajar dan berapa banyak.' },
    { judul: 'Cara kerja Anda sekarang', ket: 'Boleh dikosongkan, tapi membantu kami fokus pada yang paling berguna.' },
    { judul: 'Tetap terhubung', ket: 'Satu pilihan terakhir, boleh dilewati.' },
  ],
  jenjang: {
    label: 'Jenjang apa saja yang Anda ajar?', petunjuk: 'Pilih semua yang sesuai.', galat: 'Pilih minimal satu jenjang.',
    pilihan: { tk: 'TK', sd: 'SD', smp: 'SMP', sma: 'SMA', utbk: 'Persiapan UTBK', bahasa: 'Bahasa', lainnya: 'Lainnya' },
  },
  jumlahMurid: {
    label: 'Berapa murid yang aktif saat ini?', galat: 'Pilih salah satu.',
    pilihan: { lt10: 'Kurang dari 10', '10-30': '10 sampai 30', '31-100': '31 sampai 100', gt100: 'Lebih dari 100' },
  },
  kota: { label: 'Kota', petunjuk: 'Boleh dikosongkan.' },
  alat: {
    label: 'Sekarang Anda mencatat pakai apa?', petunjuk: 'Pilih semua yang sesuai.',
    pilihan: { buku: 'Buku catatan', excel: 'Excel atau Google Sheets', grup_wa: 'Grup WhatsApp', aplikasi_lain: 'Aplikasi lain', belum_ada: 'Belum ada' },
  },
  kebutuhan: {
    label: 'Apa yang paling perlu dibantu?', petunjuk: 'Pilih semua yang sesuai.',
    pilihan: { tagihan: 'Tagihan dan pembayaran', jadwal: 'Jadwal', absen: 'Absensi', tryout: 'Tryout dan ujian', laporan_wali: 'Laporan ke wali murid', honor: 'Honor pengajar' },
  },
  sumber: {
    label: 'Dari mana Anda tahu BimbelDesk?',
    pilihan: { teman: 'Teman atau rekan', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', google: 'Pencarian Google', grup_guru: 'Grup guru', lainnya: 'Lainnya' },
    lainnya: 'Sebutkan dari mana', lainnyaGalat: 'Tulis beberapa kata.',
  },
  kontak: {
    izin: 'Kirimi saya tips dan penawaran dari BimbelDesk lewat WhatsApp atau email.',
    rincian: 'Kami hanya memakainya untuk mengirim tips dan kabar sesekali tentang BimbelDesk. Anda bisa mencabutnya kapan saja di pengaturan. Ini tidak wajib untuk memakai aplikasi, dan jika tidak dicentang tidak ada yang berubah.',
    nomorWa: 'Nomor WhatsApp', petunjukWa: 'Disimpan sebagai nomor kontak lembaga untuk pesan akun, seperti ringkasan harian. Tips dan penawaran hanya dikirim jika Anda mencentang kotak di atas.',
  },
};

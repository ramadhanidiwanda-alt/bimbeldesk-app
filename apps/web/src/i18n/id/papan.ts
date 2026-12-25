import type { Kamus } from '../en';

export const papan: Kamus['papan'] = {
  daftar: {
    judul: 'Papan tulis', ket: 'Tulis di atas soal pakai pena, jari, atau mouse. Murid ikut melihat langsung dari satu tautan.',
    baru: 'Papan baru', kosong: 'Belum ada papan', kosongKet: 'Buat papan kosong, atau buka tryout lalu pilih "Bahas di papan".',
    halaman: n => `${n} halaman`, diubah: t => `Diubah ${t}`, dariTryout: 'Dari tryout',
    hapus: 'Hapus', hapusTanya: 'Hapus papan ini? Tautannya tidak bisa dibuka lagi dan coretannya hilang.', dihapus: 'Papan dihapus',
    judulBaru: 'Papan baru', judulLabel: 'Judul', judulContoh: 'misalnya Pecahan, kelas 7A', buat: 'Buat', aksiLain: 'Aksi lain',
  },
  alat: {
    pena: 'Pena', stabilo: 'Stabilo', penghapus: 'Penghapus', warna: 'Warna', tebal: 'Ketebalan',
    tipis: 'Tipis', sedang: 'Sedang', tebalBesar: 'Tebal',
    warnaNama: { hitam: 'Hitam', merah: 'Merah', biru: 'Biru', hijau: 'Hijau', oranye: 'Oranye' },
    urungkan: 'Urungkan', bersihkan: 'Bersihkan halaman', bersihkanTanya: 'Hapus semua coretan di halaman ini? Murid langsung melihat halaman kosong.',
    sebelumnya: 'Halaman sebelumnya', berikutnya: 'Halaman berikutnya', tambahHalaman: 'Tambah halaman kosong',
    halamanKe: (ke, dari) => `${ke} / ${dari}`,
    bagikan: 'Bagikan ke murid', salinTautan: 'Salin tautan', tersalin: 'Tautan disalin', bagikanWa: 'Kirim lewat WhatsApp',
    bagikanKet: 'Murid membuka tautan ini di HP atau laptop. Mereka melihat tulisan Anda secara langsung, tanpa akun.',
    pesanWa: (judul, tautan) => `Papan tulis "${judul}": ${tautan}`,
    penonton: n => `${n} menonton`, layarPenuh: 'Layar penuh', kembali: 'Papan tulis',
    tersambung: 'Langsung', terputus: 'Menyambung ulang...', belumTerkirim: 'Menyimpan...',
    jariTerkunci: 'Pena terdeteksi: jari tidak lagi mencoret, jadi telapak tangan boleh menempel di layar.',
  },
  halaman: { kosong: 'Halaman kosong', soal: n => `Soal ${n}` },
  murid: {
    judulHalaman: 'Papan tulis', menunggu: 'Menunggu guru...', tersambung: 'Langsung', terputus: 'Koneksi terputus. Menyambung ulang...',
    ditutup: 'Papan ini sudah selesai.', ditutupKet: 'Guru sudah menghapusnya. Minta tautan baru ke guru bila perlu.',
    ikuti: 'Ikuti guru', halamanKe: (ke, dari) => `Halaman ${ke} dari ${dari}`,
  },
  bahasTryout: 'Bahas di papan', bahasSoal: 'Bahas soal ini di papan',
};

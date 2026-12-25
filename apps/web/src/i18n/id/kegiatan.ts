import type { Kamus } from '../en';

export const kegiatan: Kamus['kegiatan'] = {
  absen: {
    judul: 'Kegiatan kelas',
    ket: 'Catatan singkat dan paling banyak 3 foto. Wali dari murid yang hadir bisa melihatnya di halaman wali.',
    catatan: 'Kelas hari ini belajar apa?',
    catatanPetunjuk: 'Misalnya: latihan pecahan dengan potongan kertas. Boleh kosong.',
    simpan: 'Simpan catatan',
    tersimpan: 'Catatan kegiatan tersimpan.',
    foto: 'Foto',
    fotoN: (n, maks) => `${n} dari ${maks}`,
    tambahFoto: 'Tambah foto',
    fotoDitambah: 'Foto ditambahkan.',
    hapusFoto: 'Hapus foto',
    hapusJudul: 'Hapus foto ini?',
    hapusPesan: 'Wali tidak akan melihatnya lagi.',
    yaHapus: 'Hapus',
    fotoDihapus: 'Foto dihapus.',
    fotoKe: n => `Foto kegiatan ${n}`,
    belumBisa: 'Catatan dan foto bisa ditambahkan setelah sesi dimulai.',
    galatGambar: {
      bukanGambar: 'Pilih foto (JPG, PNG, atau WebP).',
      gagalBaca: 'Foto ini tidak bisa dibaca. Coba foto lain.',
      terlaluBesar: 'Foto ini masih terlalu besar setelah diperkecil. Coba foto lain.',
    },
  },
  portal: {
    judul: 'Kegiatan',
    fotoKe: n => `Foto kegiatan ${n}`,
  },
  ulangTahun: {
    label: 'Tanggal lahir (boleh kosong)',
    petunjuk: 'Dipakai untuk ucapan ulang tahun.',
    hapus: 'Kosongkan',
    judul: 'Ulang tahun hari ini',
    umur: n => `Hari ini berumur ${n} tahun`,
  },
};

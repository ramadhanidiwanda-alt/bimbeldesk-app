import type { Kamus } from '../en';

export const kartuHasil: Kamus['kartuHasil'] = {
  tombol: 'Kartu hasil',
  tombolLabel: (nama: string) => `Kartu hasil ${nama}`,
  judul: 'Kartu hasil',
  ket: 'Gambar hasil ini untuk disimpan atau dikirim ke keluarga. Hanya berisi nama dan nilai murid ini.',
  membuat: 'Sedang membuat gambar',
  gagal: 'Gambar belum bisa dibuat. Silakan coba lagi.',
  coba: 'Coba lagi',
  unduh: 'Unduh',
  bagikan: 'Bagikan ke WhatsApp',
  sudahDiunduh: 'Gambar sudah diunduh. Lampirkan gambar itu di obrolan WhatsApp yang baru terbuka.',
  alt: (nama: string, nilai: number) => `Kartu hasil: ${nama}, nilai ${nilai} dari 100`,
  kepala: 'HASIL TRYOUT',
  nilai: 'Nilai',
  dari100: 'dari 100',
  peringkat: (p: number, n: number) => `Peringkat ${p} dari ${n}`,
  benar: (b: number, n: number) => `${b} dari ${n} soal benar`,
  ucapan: (nilai: number) => (nilai >= 85 ? 'Hebat sekali, pertahankan!' : nilai >= 70 ? 'Bagus, terus semangat belajar!' : 'Terus berlatih, pasti bisa!'),
  dibuatDengan: 'Dibuat dengan BimbelDesk',
  pesan: (judul: string, lembaga: string, nilai: number) => `Hasil tryout "${judul}" di ${lembaga}: nilai ${nilai} dari 100.`,
  berkas: 'hasil-tryout',
};

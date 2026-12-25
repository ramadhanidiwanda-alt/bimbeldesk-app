// Shareable tryout result card (a picture for families). The picture's text follows the card's language
// (the institution's parent language on staff pages); the dialog around it follows the viewer's language.
export const kartuHasil = {
  tombol: 'Result card',
  tombolLabel: (nama: string) => `Result card for ${nama}`,
  judul: 'Result card',
  ket: 'A picture of this result to save or send to family. It shows only this student\'s name and score.',
  membuat: 'Making the picture',
  gagal: 'The picture could not be made. Please try again.',
  coba: 'Try again',
  unduh: 'Download',
  bagikan: 'Share to WhatsApp',
  sudahDiunduh: 'The picture has been downloaded. Attach it in the WhatsApp chat that just opened.',
  alt: (nama: string, nilai: number) => `Result card: ${nama}, score ${nilai} out of 100`,
  // Text on the picture
  kepala: 'TRYOUT RESULT',
  nilai: 'Score',
  dari100: 'out of 100',
  peringkat: (p: number, n: number) => `Rank ${p} of ${n}`,
  benar: (b: number, n: number) => `${b} of ${n} correct`,
  ucapan: (nilai: number): string => (nilai >= 85 ? 'Excellent work, keep it up!' : nilai >= 70 ? 'Great effort, well done!' : 'Good effort, keep practising!'),
  dibuatDengan: 'Made with BimbelDesk',
  pesan: (judul: string, lembaga: string, nilai: number) => `Tryout result "${judul}" at ${lembaga}: score ${nilai} out of 100.`,
  berkas: 'tryout-result',
};

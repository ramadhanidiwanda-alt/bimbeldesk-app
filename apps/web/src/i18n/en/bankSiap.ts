// Ready-made question bank: starter questions per level and subject that owners copy into their own bank or a tryout.
const jamak = (n: number, satu: string, banyak: string) => `${n} ${n === 1 ? satu : banyak}`;

export const bankSiap = {
  tombol: 'Ready-made questions',
  judul: 'Ready-made question bank',
  ket: 'Original sample questions with answer keys and explanations, by level and subject. Copy the ones you want into your own bank, then edit them as you like.',
  ketTryout: 'Sample questions with answer keys and explanations. The ones you add are also saved in your question bank.',
  tabSaya: 'My bank',
  tabSiap: 'Ready-made',
  jenjang: 'Level',
  mapel: 'Subject',
  topik: 'Topic',
  cari: 'Search question text',
  semua: 'All',
  diBank: 'In your bank',
  pilihSoal: (n: number) => `Select question ${n}`,
  pilihSemua: 'Select all shown',
  dipilih: (n: number) => `${n} selected`,
  salin: (n: number) => (n ? `Copy ${jamak(n, 'question', 'questions')} to my bank` : 'Copy to my bank'),
  salinToast: (baru: number, ada: number) => `${jamak(baru, 'question', 'questions')} copied to your bank${ada ? `, ${ada} already there` : ''}`,
  kosongCari: 'No questions match this filter.',
  jumlah: (n: number) => jamak(n, 'question', 'questions'),
  kunci: (huruf: string) => `Key ${huruf}`,
  pembahasan: 'Explanation',
  kosongAjak: 'Start from ready-made questions',
};

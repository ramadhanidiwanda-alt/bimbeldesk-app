// Whiteboards: the tutor writes over blank pages or tryout questions, students follow from a link.
// Every key here must also exist in ../id/papan.ts.
export const papan = {
  daftar: {
    judul: 'Whiteboards', ket: 'Write over questions with a pen, finger or mouse. Students follow live from one link.',
    baru: 'New whiteboard', kosong: 'No whiteboards yet', kosongKet: 'Start a blank whiteboard, or open a tryout and choose "Discuss on whiteboard".',
    halaman: (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`, diubah: (t: string) => `Changed ${t}`, dariTryout: 'From a tryout',
    hapus: 'Delete', hapusTanya: 'Delete this whiteboard? Its link stops working and the writing is gone.', dihapus: 'Whiteboard deleted',
    judulBaru: 'New whiteboard', judulLabel: 'Title', judulContoh: 'e.g. Fractions, class 7A', buat: 'Create', aksiLain: 'More actions',
  },
  alat: {
    pena: 'Pen', stabilo: 'Highlighter', penghapus: 'Eraser', warna: 'Colour', tebal: 'Thickness',
    tipis: 'Thin', sedang: 'Medium', tebalBesar: 'Thick',
    warnaNama: { hitam: 'Black', merah: 'Red', biru: 'Blue', hijau: 'Green', oranye: 'Orange' } as Record<string, string>,
    urungkan: 'Undo', bersihkan: 'Clear page', bersihkanTanya: 'Clear all writing on this page? Students see the page empty at once.',
    sebelumnya: 'Previous page', berikutnya: 'Next page', tambahHalaman: 'Add a blank page',
    halamanKe: (ke: number, dari: number) => `${ke} / ${dari}`,
    bagikan: 'Share with students', salinTautan: 'Copy link', tersalin: 'Link copied', bagikanWa: 'Send via WhatsApp',
    bagikanKet: 'Students open this link on a phone or laptop. They see what you write, live, without an account.',
    pesanWa: (judul: string, tautan: string) => `Whiteboard "${judul}": ${tautan}`,
    penonton: (n: number) => `${n} watching`, layarPenuh: 'Full screen', kembali: 'Whiteboards',
    tersambung: 'Live', terputus: 'Reconnecting...', belumTerkirim: 'Saving...',
    jariTerkunci: 'Pen detected: fingers no longer draw, so your palm can rest on the screen.',
  },
  halaman: { kosong: 'Blank page', soal: (n: number) => `Question ${n}` },
  murid: {
    judulHalaman: 'Whiteboard', menunggu: 'Waiting for the teacher...', tersambung: 'Live', terputus: 'Connection lost. Reconnecting...',
    ditutup: 'This whiteboard has ended.', ditutupKet: 'The teacher deleted it. Ask them for a new link if you need one.',
    ikuti: 'Follow the teacher', halamanKe: (ke: number, dari: number) => `Page ${ke} of ${dari}`,
  },
  bahasTryout: 'Discuss on whiteboard', bahasSoal: 'Discuss this question on the whiteboard',
};

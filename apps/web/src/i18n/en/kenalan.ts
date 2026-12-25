// Post-signup onboarding wizard (/kenalan): a short profile of the centre, three steps.
export const kenalan = {
  judulHalaman: 'About your centre',
  ket: 'Three quick steps, about 30 seconds. It helps us build what tutors like you need.',
  langkahN: (n: number, total: number) => `Step ${n} of ${total}`,
  opsional: 'Optional',
  kembali: 'Back', lanjut: 'Next', selesai: 'Finish', lewati: 'Skip for now',
  langkah: [
    { judul: 'About your teaching', ket: 'Who you teach and how many.' },
    { judul: 'How you work now', ket: 'Optional, but it helps us focus on what helps most.' },
    { judul: 'Stay in touch', ket: 'One last, optional choice.' },
  ],
  jenjang: {
    label: 'Which levels do you teach?', petunjuk: 'Pick all that apply.', galat: 'Pick at least one level.',
    pilihan: { tk: 'Kindergarten', sd: 'Primary school', smp: 'Junior high', sma: 'Senior high', utbk: 'University entrance prep', bahasa: 'Languages', lainnya: 'Other' },
  },
  jumlahMurid: {
    label: 'How many students are active now?', galat: 'Choose a range.',
    pilihan: { lt10: 'Fewer than 10', '10-30': '10 to 30', '31-100': '31 to 100', gt100: 'More than 100' },
  },
  kota: { label: 'City', petunjuk: 'Optional.' },
  alat: {
    label: 'What do you use today to keep records?', petunjuk: 'Pick all that apply.',
    pilihan: { buku: 'Notebook', excel: 'Excel or Google Sheets', grup_wa: 'WhatsApp groups', aplikasi_lain: 'Another app', belum_ada: 'Nothing yet' },
  },
  kebutuhan: {
    label: 'What do you need most help with?', petunjuk: 'Pick all that apply.',
    pilihan: { tagihan: 'Invoices and payments', jadwal: 'Schedules', absen: 'Attendance', tryout: 'Tryouts and exams', laporan_wali: 'Reports to parents', honor: 'Tutor fees' },
  },
  sumber: {
    label: 'How did you hear about BimbelDesk?',
    pilihan: { teman: 'A friend or colleague', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', google: 'Google search', grup_guru: 'A teachers group', lainnya: 'Other' },
    lainnya: 'Tell us where', lainnyaGalat: 'Write a few words.',
  },
  kontak: {
    izin: 'Send me tips and offers from BimbelDesk by WhatsApp or email.',
    rincian: 'We only use this to send occasional tips and news about BimbelDesk. You can withdraw it at any time in settings. It is not required to use the app, and leaving it unchecked changes nothing.',
    nomorWa: 'WhatsApp number', petunjukWa: 'Saved as your centre\'s contact number for account messages, such as the daily summary. Tips and offers are sent only if you tick the box above.',
  },
};

// Finance page: one month of the centre's money, derived from invoices, payments, packages, SPP and tutor fees.
// Every key here must also exist in ../id/keuangan.ts.
const murid = (n: number) => (n === 1 ? 'student' : 'students');
const paket = (n: number) => (n === 1 ? 'package' : 'packages');
const tagihan = (n: number) => (n === 1 ? 'invoice' : 'invoices');

export const keuangan = {
  judul: 'Finance',
  ket: 'How the centre is doing this month, from the invoices, payments and fees you already record.',
  hanyaPengelola: 'Only the owner or an admin can see the finance page.',
  stat: {
    masuk: 'Money in', masukKet: (tunai: string, transfer: string) => `Cash ${tunai} · Transfer and online ${transfer}`,
    ditagih: 'Billed this month', ditagihKet: (n: number) => `${n} ${tagihan(n)} issued`,
    belum: 'Not yet paid', belumKet: (persen: number | null) => (persen == null ? 'No invoices this month' : `${persen}% of this month's invoices paid`),
    diskon: 'Discounts given', diskonKet: (n: number) => (n === 0 ? 'No discounts' : `On ${n} ${tagihan(n)}`),
  },
  tren: {
    judul: 'Last 6 months', ket: 'Money in compared with what was billed and paid to tutors, per month.',
    masuk: 'Money in', ditagih: 'Billed', honor: 'Tutor fees',
    banding: (persen: number, bulan: string) => `${persen > 0 ? '+' : ''}${persen}% vs ${bulan}`,
    sama: (bulan: string) => `Same as ${bulan}`,
    aria: (isi: string) => `Six-month trend: ${isi}`,
  },
  metode: {
    judul: 'How parents paid', ket: 'Money received this month by payment method.', kosong: 'No payments this month.',
    aria: (isi: string) => `Payment methods: ${isi}`,
  },
  program: {
    judul: 'Income by program', ket: 'Money received this month, by the program it was paid for.',
    kosong: 'No money received in this month yet.',
    murid: (n: number) => `${n} ${murid(n)}`,
    jenis: { paket: 'Session package', spp: 'Monthly fee (SPP)', pendaftaran: 'Registration', buku: 'Books', lain: 'Other' } as Record<string, string>,
    tanpaProgram: (jenis: string) => `${jenis} (no program)`,
    lainnya: (n: number) => `${n} other ${n === 1 ? 'item' : 'items'}`,
    total: 'total',
    aria: (isi: string) => `Income by program: ${isi}`,
  },
  spp: {
    judul: (bulan: string) => `SPP for ${bulan}`, ket: 'Students on a monthly fee and whether they have paid.',
    kosong: 'No students on a monthly fee (SPP) program.',
    lunasDari: (lunas: number, total: number) => `${lunas} of ${total} paid`,
    terkumpul: 'Collected', sisa: 'Outstanding',
    rincian: (sebagian: number, belum: number, belumTerbit: number) =>
      [sebagian && `${sebagian} partly paid`, belum && `${belum} unpaid`, belumTerbit && `${belumTerbit} not billed yet`].filter(Boolean).join(' · ') || 'Everyone has paid',
    belumTerbit: 'Not billed yet',
    belumTerbitKet: 'Issue this month\'s SPP on the Money page.',
    keUang: 'Go to Money',
    lainnya: (n: number) => `and ${n} more`,
  },
  honor: {
    judul: 'After tutor fees', ket: 'Money in minus this month\'s tutor fees. Other costs are not recorded here, so this is not profit.',
    masuk: 'Money in', honor: 'Tutor fees', sisa: 'Left after fees',
    status: (dibayar: string, belum: string) => `Paid ${dibayar} · Not yet paid ${belum}`,
    lihat: 'View tutor fees',
    tanpaHonor: 'No tutor fees this month.',
  },
  perkiraan: {
    judul: 'Next 30 days', ket: (sampai: string) => `Counted from today until ${sampai}, whichever month is selected above.`,
    perpanjangan: 'Possible renewals', perpanjanganKet: (n: number) => `${n} ${paket(n)} ending soon or just ended, not renewed`,
    sppDepan: (bulan: string) => `SPP for ${bulan}`, sppDepanKet: (n: number) => `${n} ${murid(n)} enrolled`,
    sisaSesi: (n: number) => (n <= 0 ? 'Used up' : `${n} ${n === 1 ? 'session' : 'sessions'} left`),
    berakhir: (tgl: string) => `valid until ${tgl}`,
    kosong: 'No packages ending soon.',
    lainnya: (n: number) => `and ${n} more`,
  },
  menu: { judul: 'Finance', ket: 'Money in, SPP, fees and renewals per month' },
};

import type { Kamus } from '../en';

export const keuangan: Kamus['keuangan'] = {
  judul: 'Keuangan',
  ket: 'Kondisi uang bimbel bulan ini, dari tagihan, pembayaran, dan honor yang sudah dicatat.',
  hanyaPengelola: 'Hanya owner atau admin yang bisa melihat halaman keuangan.',
  stat: {
    masuk: 'Uang masuk', masukKet: (tunai: string, transfer: string) => `Tunai ${tunai} · Transfer dan online ${transfer}`,
    ditagih: 'Ditagih bulan ini', ditagihKet: (n: number) => `${n} tagihan terbit`,
    belum: 'Belum dibayar', belumKet: (persen: number | null) => (persen == null ? 'Belum ada tagihan bulan ini' : `${persen}% tagihan bulan ini sudah dibayar`),
    diskon: 'Diskon diberikan', diskonKet: (n: number) => (n === 0 ? 'Tidak ada diskon' : `Pada ${n} tagihan`),
  },
  tren: {
    judul: '6 bulan terakhir', ket: 'Uang masuk dibanding yang ditagih dan honor tutor, per bulan.',
    masuk: 'Uang masuk', ditagih: 'Ditagih', honor: 'Honor tutor',
    banding: (persen: number, bulan: string) => `${persen > 0 ? '+' : ''}${persen}% dibanding ${bulan}`,
    sama: (bulan: string) => `Sama dengan ${bulan}`,
    aria: (isi: string) => `Tren enam bulan: ${isi}`,
  },
  metode: {
    judul: 'Cara wali membayar', ket: 'Uang yang diterima bulan ini menurut cara bayar.', kosong: 'Belum ada pembayaran bulan ini.',
    aria: (isi: string) => `Cara bayar: ${isi}`,
  },
  program: {
    judul: 'Pemasukan per program', ket: 'Uang yang diterima bulan ini, menurut program yang dibayar.',
    kosong: 'Belum ada uang masuk di bulan ini.',
    murid: (n: number) => `${n} murid`,
    jenis: { paket: 'Paket pertemuan', spp: 'SPP bulanan', pendaftaran: 'Pendaftaran', buku: 'Buku', lain: 'Lainnya' } as Record<string, string>,
    tanpaProgram: (jenis: string) => `${jenis} (tanpa program)`,
    lainnya: (n: number) => `${n} lainnya`,
    total: 'total',
    aria: (isi: string) => `Pemasukan per program: ${isi}`,
  },
  spp: {
    judul: (bulan: string) => `SPP ${bulan}`, ket: 'Murid program SPP dan status pembayarannya.',
    kosong: 'Belum ada murid di program SPP.',
    lunasDari: (lunas: number, total: number) => `${lunas} dari ${total} lunas`,
    terkumpul: 'Terkumpul', sisa: 'Belum masuk',
    rincian: (sebagian: number, belum: number, belumTerbit: number) =>
      [sebagian && `${sebagian} bayar sebagian`, belum && `${belum} belum bayar`, belumTerbit && `${belumTerbit} belum ditagih`].filter(Boolean).join(' · ') || 'Semua sudah lunas',
    belumTerbit: 'Belum ditagih',
    belumTerbitKet: 'Terbitkan SPP bulan ini di halaman Uang.',
    keUang: 'Ke halaman Uang',
    lainnya: (n: number) => `dan ${n} lainnya`,
  },
  honor: {
    judul: 'Setelah honor tutor', ket: 'Uang masuk dikurangi honor tutor bulan ini. Biaya lain tidak dicatat di sini, jadi ini bukan laba.',
    masuk: 'Uang masuk', honor: 'Honor tutor', sisa: 'Sisa setelah honor',
    status: (dibayar: string, belum: string) => `Sudah dibayar ${dibayar} · Belum ${belum}`,
    lihat: 'Lihat honor tutor',
    tanpaHonor: 'Tidak ada honor tutor bulan ini.',
  },
  perkiraan: {
    judul: '30 hari ke depan', ket: (sampai: string) => `Dihitung dari hari ini sampai ${sampai}, apa pun bulan yang dipilih di atas.`,
    perpanjangan: 'Potensi perpanjangan', perpanjanganKet: (n: number) => `${n} paket akan atau baru habis, belum diperpanjang`,
    sppDepan: (bulan: string) => `SPP ${bulan}`, sppDepanKet: (n: number) => `${n} murid terdaftar`,
    sisaSesi: (n: number) => (n <= 0 ? 'Habis' : `Sisa ${n} pertemuan`),
    berakhir: (tgl: string) => `berlaku sampai ${tgl}`,
    kosong: 'Tidak ada paket yang akan habis.',
    lainnya: (n: number) => `dan ${n} lainnya`,
  },
  menu: { judul: 'Keuangan', ket: 'Uang masuk, SPP, honor, dan perpanjangan per bulan' },
};

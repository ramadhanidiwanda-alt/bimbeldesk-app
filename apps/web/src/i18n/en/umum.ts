// Common words, statuses and date names shared by every screen.
/** Every status the app shows by name; each language must translate all of them. */
export type KunciStatus = 'aktif' | 'lunas' | 'terkirim' | 'disetujui' | 'terhubung' | 'hadir' | 'belum_bayar' | 'sebagian' | 'antre' | 'draf' | 'dibekukan'
  | 'izin' | 'sakit' | 'tidak_pasti' | 'menunggu_qr' | 'mengirim' | 'habis' | 'kedaluwarsa' | 'gagal' | 'terputus' | 'terlambat' | 'alpa' | 'izin_mendadak'
  | 'batal' | 'belum_mulai' | 'dilepas' | 'belum';

export const umum = {
  produk: 'BimbelDesk',
  judulHalaman: (judul: string) => `${judul} · BimbelDesk`,
  memuat: 'Loading',
  cobaLagi: 'Try again',
  belumAdaData: 'No data yet',
  kembali: 'Back',
  batal: 'Cancel',
  tutup: 'Close',
  simpan: 'Save',
  urungkan: 'Undo',
  yakin: 'Are you sure?',
  konfirmasi: 'Confirm',
  hariIni: 'Today',
  bahasa: 'Language',
  sisaDari: (sisa: number, total: number) => `${sisa} of ${total} sessions left`,
  status: {
    aktif: 'Active', lunas: 'Paid', terkirim: 'Sent', disetujui: 'Approved', terhubung: 'Connected', hadir: 'Present',
    belum_bayar: 'Unpaid', sebagian: 'Partly paid', antre: 'Queued', draf: 'Draft', dibekukan: 'Paused',
    izin: 'Excused', sakit: 'Sick', tidak_pasti: 'Uncertain', menunggu_qr: 'Waiting for scan', mengirim: 'Sending',
    habis: 'Used up', kedaluwarsa: 'Expired', gagal: 'Failed', terputus: 'Disconnected', terlambat: 'Overdue',
    alpa: 'Absent', izin_mendadak: 'Late notice',
    batal: 'Cancelled', belum_mulai: 'Not started', dilepas: 'Released', belum: 'Not yet',
  } satisfies Record<KunciStatus, string> as Record<KunciStatus, string>,
  bulanPendek: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  bulanPanjang: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  hari: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  hariPendek: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  /** "9 Dec 2026" */
  tanggal: (d: number, bulan: string, y: number) => `${d} ${bulan} ${y}`,
  /** "December 2026" */
  bulanTahun: (bulan: string, y: number) => `${bulan} ${y}`,
  zonaSingkat: { 'Asia/Jakarta': 'WIB', 'Asia/Makassar': 'WITA', 'Asia/Jayapura': 'WIT' } as Record<string, string>,
  waktuLalu: {
    baruSaja: 'just now',
    menit: (n: number) => `${n} min ago`,
    jam: (n: number) => `${n} h ago`,
    hari: (n: number) => (n === 1 ? 'yesterday' : `${n} days ago`),
  },
};

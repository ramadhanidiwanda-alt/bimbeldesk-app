import type { Kamus } from '../en';

export const kunciAi: Kamus['kunciAi'] = {
  bagian: { label: 'Kunci AI sendiri', ket: 'Boleh dilewati. Fitur AI bisa memakai akun Anda sendiri di perusahaan AI.' },
  apa: {
    judul: 'Apa ini?',
    p: 'Biasanya AI di BimbelDesk memakai akun kami dan bisa memotong kredit AI. Bila Anda punya akun sendiri di perusahaan AI, simpan kuncinya di sini. Fitur AI lalu memakai akun Anda.',
    li: [
      'Kredit AI dan jatah gratis bulanan di BimbelDesk tidak terpakai.',
      'Perusahaan AI menagih Anda langsung dengan harganya sendiri. Atur batas belanja di akun Anda di sana.',
      'Perusahaan itu menerima teks yang kami kirim: isi soal dan topik, dan untuk laporan bulanan nama depan murid, kehadiran, materi, nilai, dan catatan sesi. Nomor telepon dan email di catatan dibuang dulu.',
      'Bila kunci Anda bermasalah, kami memberi tahu. Kami tidak pernah beralih ke kredit AI tanpa izin.',
    ],
    kunci: 'Kunci adalah kode rahasia yang panjang, seperti kata sandi untuk aplikasi. Anda membuatnya di situs perusahaan AI, lalu menempelkannya di sini. Kami menyimpannya dalam bentuk tersandi dan hanya menampilkan empat karakter terakhir.',
  },
  ambilKunci: nama => `Buat kunci di ${nama}`,
  anthropicWorkspace: 'Pakai kunci untuk satu workspace: saat membuatnya, isi Scope dengan sebuah workspace, bukan seluruh organisasi. Kunci untuk seluruh organisasi akan ditolak.',
  form: {
    judulBaru: 'Tambah kunci', judulGanti: 'Ganti atau ubah', penyedia: 'Perusahaan AI', kunci: 'Kunci',
    kunciKet: 'Tempel kunci secara utuh. Setelah disimpan, kunci tidak ditampilkan lagi.', kunciTetap: empat => `Kosongkan untuk tetap memakai kunci yang berakhiran ${empat}.`,
    model: 'Model', modelKet: 'Nama model AI, persis seperti ditulis perusahaannya. Ketik sendiri, atau ambil daftarnya dengan kunci Anda.',
    saran: 'Contoh', ambilDaftar: 'Ambil daftar model', daftarAda: n => `${n} model ditemukan. Mulai mengetik untuk memilih.`, daftarKosong: 'Tidak ada model untuk kunci ini. Ketik saja namanya.',
    uji: 'Tes koneksi', simpan: 'Simpan kunci', simpanUbah: 'Simpan perubahan', batal: 'Batal',
    kunciSalah: 'Periksa kuncinya: minimal 16 karakter, tanpa spasi.', modelSalah: 'Isi nama model, tanpa spasi.',
  },
  tersimpan: {
    judulMati: 'Kunci Anda tersimpan, tetapi tidak dipakai', ketMati: 'Kunci AI sendiri sedang dimatikan di pihak kami. Anda bisa menghapus kuncinya di sini.',
    judul: 'Kunci Anda sedang dipakai', ket: 'Semua fitur AI di lembaga ini memakai kunci ini.', penyedia: 'Perusahaan AI', model: 'Model', kunci: 'Kunci', berakhir: empat => `berakhiran ${empat}`,
    diubah: 'Disimpan', bulanIni: 'Pemakaian bulan ini', ganti: 'Ganti atau ubah', hapus: 'Hapus kunci',
    hapusJudul: 'Hapus kunci AI Anda?', hapusPesan: 'Kuncinya kami hapus. Fitur AI kembali memakai AI BimbelDesk, dengan jatah gratis dan kreditnya. Di perusahaan AI, kunci itu tetap aktif sampai Anda menghapusnya di sana.', hapusYa: 'Hapus kunci',
  },
  ujiBerhasil: 'Tersambung. Kunci dan modelnya berfungsi.', disimpan: 'Kunci AI disimpan', dihapus: 'Kunci AI dihapus',
  masalah: 'Pemakaian terakhir kunci ini gagal.',
  dipakai: nama => `Memakai kunci AI milik lembaga Anda (${nama}). Kredit AI tidak terpotong.`,
  spandukPeriksa: 'Perusahaan AI Anda tidak menerima permintaan terakhir, jadi AI tidak menulis apa-apa saat itu.',
  spanduk: 'Kunci AI Anda bermasalah, jadi AI belum bisa dipakai dan draf laporan baru memakai teks standar.', perbaiki: 'Periksa kunci',
  laporan: {
    kredit: 'Paragraf evaluasi yang ditulis AI memakai 1 kredit AI per laporan. Tanpa kredit, dipakai teks standar.',
    bimbeldesk: 'Paragraf evaluasi ditulis oleh AI BimbelDesk.',
    gagal: 'Kunci AI milik lembaga Anda bermasalah, jadi draf baru memakai teks standar.',
    gagalSementara: 'Pemakaian terakhir kunci AI milik lembaga Anda gagal, jadi sebagian draf mungkin memakai teks standar.',
    ulangSementara: 'Biasanya ini hilang sendiri. Buat draf lagi nanti supaya ditulis AI.',
    ulang: 'Setelah kuncinya berfungsi, buat draf lagi supaya ditulis AI.', mintaPemilik: 'Minta pemilik lembaga memeriksanya di Pengaturan.',
  },
};

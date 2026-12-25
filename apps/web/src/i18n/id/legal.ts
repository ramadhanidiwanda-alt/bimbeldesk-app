import type { Kamus } from '../en';

export const legal: Kamus['legal'] = {
  placeholder: { usaha: '[nama usaha dan alamat diisi pemilik]', kontak: '[kontak pemilik diisi pemilik]' },
  bahasaCatatan: 'Halaman wali dan pesan ke wali bisa memakai bahasa yang berbeda dari aplikasi. Setiap lembaga memilih bahasa untuk walinya, dan wali dapat menggantinya di perangkatnya sendiri.',
  privasi: {
    judulHalaman: 'Kebijakan privasi', judul: 'Kebijakan privasi', ket: 'Berlaku untuk aplikasi BimbelDesk. Ditulis dengan bahasa sehari-hari supaya mudah dibaca.',
    siapa: { h: 'Siapa yang mengelola data', p: ['Aplikasi ini dijalankan oleh ', ', selanjutnya disebut kami. Anda (guru les atau pemilik bimbel) adalah pengelola data murid di lembaga Anda. Kami menyimpan dan mengamankannya untuk Anda.'] },
    data: {
      h: 'Data apa yang kami simpan',
      li: [
        'Akun Anda: nama, email, kata sandi (disimpan dalam bentuk acak yang tidak bisa dibaca), nomor WhatsApp bila diisi.',
        'Murid dan wali: nama murid, nama wali, nomor WhatsApp wali, program atau paket yang diikuti.',
        'Kegiatan les: jadwal, absen, catatan sesi, dan laporan bulanan.',
        'Uang: tagihan, pembayaran yang Anda catat, dan foto bukti bayar bila Anda mengunggahnya. Bila Anda menyalakan bayar online: nomor pesanan, jumlah, cara bayar, dan status dari Midtrans, serta kunci Midtrans Anda dalam bentuk terenkripsi.',
        'Pesan WhatsApp: isi dan status pesan yang dikirim lewat aplikasi ini.',
      ],
      p: 'Data murid adalah data anak-anak. Kami tidak meminta data yang tidak dibutuhkan, seperti alamat rumah atau nomor identitas.',
    },
    untuk: { h: 'Untuk apa data dipakai', p: 'Hanya untuk menjalankan layanan yang Anda minta: mencatat absen, menghitung tagihan, membuat kuitansi dan laporan, dan mengirim pesan ke wali. Dasar hukumnya adalah pelaksanaan perjanjian dengan Anda sesuai Undang-Undang Pelindungan Data Pribadi (UU PDP). Kami tidak menjual data dan tidak memakainya untuk iklan.' },
    wa: { h: 'WhatsApp', p: 'Pesan ke wali dikirim dari nomor WhatsApp lembaga Anda sendiri, lewat gerbang tidak resmi (bukan WhatsApp Business API resmi). Artinya ada risiko WhatsApp membatasi atau memblokir nomor tersebut. Kami mengatur kecepatan kirim agar wajar, tetapi tidak bisa menjamin nomor Anda aman. Kami menyarankan memakai nomor khusus lembaga dan hanya mengirim ke wali yang sudah setuju dihubungi.' },
    ai: { h: 'Fitur AI', p: 'Saat Anda memakai fitur AI, kami mengirim teks yang dibutuhkan ke perusahaan yang menjalankan model AI. Untuk membuat soal tryout, yang dikirim adalah isi soal dan topik, tanpa data murid. Untuk paragraf di laporan bulanan, yang dikirim adalah nama depan murid, jenjang, kehadiran, materi, nilai, dan catatan sesi, setelah nomor telepon dan alamat email dibuang. Biasanya teks ini dikirim ke penyedia AI yang kami pakai. Bila pemilik menyimpan kunci AI milik lembaga sendiri, teks dikirim ke perusahaan yang dipilih pemilik (OpenAI, Anthropic, OpenRouter, atau Satupod), menurut perjanjian pemilik dengan perusahaan itu. Kunci tersebut kami simpan dalam bentuk tersandi, hanya dipakai untuk fitur ini, dan dihapus saat pemilik menghapusnya.' },
    bayar: { h: 'Pembayaran', p: 'Kami tidak pernah memegang uang les. Wali membayar langsung kepada Anda lalu Anda menandainya lunas, atau, bila Anda menghubungkan akun Midtrans Anda sendiri, wali membayar online dan uangnya langsung masuk ke akun itu. Wali lalu membayar di halaman Midtrans, sesuai kebijakan privasi Midtrans. Yang kami kirim ke Midtrans adalah nomor tagihan dan jumlahnya, bukan nama murid atau wali. Kami tidak pernah melihat atau menyimpan nomor kartu atau rekening.' },
    portal: { h: 'Portal wali', p: 'Wali dapat membuka tautan pribadi untuk melihat absen, tagihan, dan kuitansi anaknya. Siapa pun yang memegang tautan itu bisa melihat isinya, jadi kirimkan hanya ke wali yang bersangkutan. Anda bisa mengganti tautan bila perlu.' },
    simpan: { h: 'Berapa lama disimpan', p: 'Selama akun Anda aktif. Akun demo dihapus otomatis setelah 24 jam. Bila Anda meminta penghapusan, data dihapus dari sistem kami, kecuali yang wajib kami simpan menurut hukum.' },
    hak: { h: 'Hak Anda', p: ['Anda dapat meminta salinan data, perbaikan, atau penghapusan data lembaga Anda dan data wali serta murid di dalamnya. Kirim permintaan lewat email atau WhatsApp ke ', '. Kami berusaha menjawab dalam 14 hari.'] },
    aman: { h: 'Keamanan', p: 'Sambungan memakai HTTPS. Setiap lembaga hanya bisa melihat datanya sendiri. Meski begitu tidak ada sistem yang bebas risiko sepenuhnya. Bila terjadi kebocoran yang menyangkut data Anda, kami akan memberi tahu Anda secepatnya.' },
    ubah: { h: 'Perubahan', p: ['Bila kebijakan ini berubah, kami akan memberi tahu di aplikasi. Lihat juga ', '.'], tautan: 'Syarat penggunaan' },
  },
  syarat: {
    judulHalaman: 'Syarat penggunaan', judul: 'Syarat penggunaan', ket: 'Aturan pakai BimbelDesk, ditulis sesederhana mungkin.',
    penyedia: { h: 'Penyedia layanan', p: ['Layanan ini disediakan oleh ', ', selanjutnya disebut kami.'] },
    sediakan: { h: 'Apa yang kami sediakan', p: 'Alat bantu administrasi untuk guru les dan bimbel: jadwal, absen, tagihan, kuitansi, laporan, dan pesan WhatsApp ke wali murid. Aplikasi ini masih dikembangkan, jadi fitur bisa berubah.' },
    tanggungJawab: {
      h: 'Tanggung jawab Anda',
      li: [
        'Isi data dengan benar dan jaga kerahasiaan kata sandi.',
        'Pastikan wali murid setuju dihubungi lewat WhatsApp dan datanya dicatat di aplikasi ini.',
        'Periksa tagihan, absen, dan pesan sebelum dikirim. Anda yang bertanggung jawab atas isinya.',
        'Jangan memakai aplikasi untuk spam, penipuan, atau hal yang melanggar hukum.',
      ],
    },
    bayar: { h: 'Pembayaran', p: 'Kami tidak pernah menerima atau memegang pembayaran dari wali. Pembayaran diterima langsung oleh Anda, atau oleh akun Midtrans Anda sendiri bila dihubungkan. Pembayaran manual dicatat oleh Anda; pembayaran online dicatat setelah Midtrans mengonfirmasinya. Perjanjian dengan Midtrans, biayanya, pengembalian dana, dan sengketa adalah urusan Anda, Midtrans, dan wali. Periksa daftar "Perlu ditinjau" untuk pembayaran online yang tidak cocok dengan tagihan. Kami tidak bertanggung jawab atas selisih antara catatan di aplikasi dan uang yang sebenarnya diterima.' },
    wa: { h: 'WhatsApp dan risikonya', p: 'Pesan dikirim dari nomor WhatsApp lembaga Anda lewat gerbang tidak resmi. WhatsApp dapat membatasi atau memblokir nomor yang dipakai dengan cara ini. Risiko itu Anda tanggung. Kami tidak menjamin pesan selalu sampai, dan kami tidak mengirim ulang pesan yang statusnya belum pasti supaya wali tidak menerima pesan ganda.' },
    tersedia: { h: 'Ketersediaan', p: 'Kami berusaha agar layanan selalu berjalan, tetapi bisa ada gangguan atau perawatan. Simpan catatan penting Anda sendiri. Anda bisa meminta salinan data kapan saja.' },
    henti: { h: 'Menghentikan layanan', p: 'Anda boleh berhenti kapan saja dan meminta data dihapus. Kami dapat menghentikan akun yang melanggar syarat ini setelah memberi tahu Anda.' },
    batas: { h: 'Batas tanggung jawab', p: 'Layanan diberikan apa adanya. Sejauh diizinkan hukum, kami tidak bertanggung jawab atas kerugian tidak langsung, seperti nomor WhatsApp yang diblokir atau wali yang tidak menerima pesan.' },
    pribadi: { h: 'Data pribadi', p: ['Cara kami menangani data dijelaskan di ', '.'], tautan: 'Kebijakan privasi' },
    kontak: { h: 'Kontak', p: ['Pertanyaan atau permintaan: ', '.'] },
  },
};

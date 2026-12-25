/*
 * The words of the public API: our internal codes in the English terms promised to customers. Used by
 * /api/v1 (apps/api/src/v1) and by webhook payloads. An internal code without a translation comes out as
 * the catch-all, never as the raw code, so a new internal value cannot leak into the contract unnoticed.
 */
const terjemah=<A extends string,L extends string>(peta:Record<A,string>&Record<string,L>,lain:L)=>(v:string):L=>(peta as Record<string,L>)[v]??lain;
const balik=<K extends string,V extends string>(peta:Record<K,V>)=>Object.fromEntries(Object.entries(peta).map(([k,v])=>[v,k])) as Record<V,K>;

const HADIR={hadir:'present',izin:'excused',izin_mendadak:'excused_late',sakit:'sick',alpa:'absent'} as const;
export const STATUS_HADIR=['present','excused','excused_late','sick','absent','other'] as const;
export const statusHadir=terjemah<keyof typeof HADIR,typeof STATUS_HADIR[number]>(HADIR,'other');
export const dariStatusHadir=balik(HADIR);

const CAPAIAN={paham:'understood',perlu_latihan:'needs_practice',belum:'not_yet'} as const;
export const HASIL_BELAJAR=['understood','needs_practice','not_yet','other'] as const;
export const hasilBelajar=terjemah<keyof typeof CAPAIAN,typeof HASIL_BELAJAR[number]>(CAPAIAN,'other');
export const dariHasilBelajar=balik(CAPAIAN);

const METODE={tunai:'cash',transfer:'transfer',online:'online',lain:'other'} as const;
export const METODE_BAYAR=['cash','transfer','online','other'] as const;
/** What a caller may record by hand: an online payment is only ever written by the gateway (decision 0009). */
export const METODE_CATAT=['cash','transfer','other'] as const;
export const metodeBayar=terjemah<keyof typeof METODE,typeof METODE_BAYAR[number]>(METODE,'other');
export const dariMetodeBayar=balik(METODE);

const JENIS={paket:'package',spp:'monthly',pendaftaran:'registration',buku:'books',lain:'other'} as const;
export const JENIS_TAGIHAN=['package','monthly','registration','books','other'] as const;
export const jenisTagihan=terjemah<keyof typeof JENIS,typeof JENIS_TAGIHAN[number]>(JENIS,'other');
export const dariJenisTagihan=balik(JENIS);

const STATUS={belum_bayar:'unpaid',sebagian:'partial',lunas:'paid',batal:'cancelled'} as const;
export const STATUS_TAGIHAN=['unpaid','partial','paid','cancelled','other'] as const;
export const statusTagihanApi=terjemah<keyof typeof STATUS,typeof STATUS_TAGIHAN[number]>(STATUS,'other');

const DISKON={saudara:'sibling',promo:'promo',beasiswa:'scholarship',lain:'other'} as const;
export const ALASAN_DISKON=['sibling','promo','scholarship','other'] as const;
export const alasanDiskon=terjemah<keyof typeof DISKON,typeof ALASAN_DISKON[number]>(DISKON,'other');
export const dariAlasanDiskon=balik(DISKON);

const PAKET={aktif:'active',belum_mulai:'not_started',dibekukan:'paused',habis:'used_up',kedaluwarsa:'expired',batal:'cancelled'} as const;
export const STATUS_PAKET=['active','not_started','paused','used_up','expired','cancelled','other'] as const;
export const statusPaketApi=terjemah<keyof typeof PAKET,typeof STATUS_PAKET[number]>(PAKET,'other');

const TIPE={paket:'package',spp:'monthly'} as const;
export const TIPE_PROGRAM=['package','monthly','other'] as const;
export const tipeProgram=terjemah<keyof typeof TIPE,typeof TIPE_PROGRAM[number]>(TIPE,'other');

const LAPORAN={draf:'draft',disetujui:'approved'} as const;
export const STATUS_LAPORAN=['draft','approved','other'] as const;
export const statusLaporanApi=terjemah<keyof typeof LAPORAN,typeof STATUS_LAPORAN[number]>(LAPORAN,'other');

const TRYOUT={draf:'draft',dibuka:'open',ditutup:'closed'} as const;
export const STATUS_TRYOUT=['draft','open','closed','other'] as const;
export const statusTryoutApi=terjemah<keyof typeof TRYOUT,typeof STATUS_TRYOUT[number]>(TRYOUT,'other');

const REMEDIAL={maks_kkm:'capped',penuh:'full'} as const;
export const ATURAN_REMEDIAL=['capped','full','other'] as const;
export const aturanRemedial=terjemah<keyof typeof REMEDIAL,typeof ATURAN_REMEDIAL[number]>(REMEDIAL,'other');

const BELUM={bobot:'weights_not_100',kosong:'missing_scores'} as const;
export const ALASAN_BELUM=['weights_not_100','missing_scores','other'] as const;
export const alasanBelum=terjemah<keyof typeof BELUM,typeof ALASAN_BELUM[number]>(BELUM,'other');

export const ALASAN_STOP={graduated:'lulus',moved:'pindah',cost:'biaya',schedule:'jadwal',results:'hasil',other:'lainnya'} as const;

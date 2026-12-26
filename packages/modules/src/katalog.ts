import { BATAS_PAKET } from './hak.js';

/*
 * What BimbelDesk sells (decision 0006): one Pro plan, the founders' lifetime seat, and AI credit
 * packs. Everything here is behind BILLING_ENABLED. Payments go through Midtrans Snap when its keys
 * are set, otherwise through WhatsApp or email to the team and a manual transfer that the operator
 * confirms with scripts/paket.ts.
 *
 * Prices, seats and the lifetime bonus are set here.
 *
 * Prices are whole rupiah, tax included, and the same for every payment method (charging the
 * buyer Midtrans' fee is not allowed by Bank Indonesia's rules). A price is frozen into the order
 * when it is created, so changing a number here never changes an order already made.
 */

export type JenisProduk='pro'|'seumur_hidup'|'kredit';

export interface Produk {
  id:IdProduk;
  jenis:JenisProduk;
  /** Rupiah. */
  harga:number;
  /** Pro: months added per purchase. */
  bulan?:number;
  /** Credit packs: credits added; the lifetime seat: one-off bonus credits. */
  kredit?:number;
}

export const ID_PRODUK=['pro_bulanan','pro_tahunan','seumur_hidup','kredit_kecil','kredit_sedang','kredit_besar'] as const;
export type IdProduk=typeof ID_PRODUK[number];

export const KATALOG:Readonly<Record<IdProduk,Produk>>={
  pro_bulanan:{id:'pro_bulanan',jenis:'pro',harga:49_000,bulan:1},
  // Twelve months for the price of ten.
  pro_tahunan:{id:'pro_tahunan',jenis:'pro',harga:490_000,bulan:12},
  seumur_hidup:{id:'seumur_hidup',jenis:'seumur_hidup',harga:499_000,kredit:100},
  kredit_kecil:{id:'kredit_kecil',jenis:'kredit',harga:15_000,kredit:100},
  kredit_sedang:{id:'kredit_sedang',jenis:'kredit',harga:49_000,kredit:350},
  kredit_besar:{id:'kredit_besar',jenis:'kredit',harga:99_000,kredit:800},
};

/** Founders' lifetime seats for sale in total. */
export const KURSI_SEUMUR_HIDUP=100;

/** Institutions a free owner account may own while billing is on. Every plan's limits: BATAS_PAKET in hak.ts. */
export const LEMBAGA_GRATIS=BATAS_PAKET.gratis.lembaga;

/**
 * Pro-only features that are not built yet. The pricing page lists them as "coming soon";
 * nothing in the code gates them. The own logo is built (logo.ts, gated by BatasPaket.premium) and is listed as a
 * plan row instead.
 */
export const FITUR_SEGERA=['dukungan','domain','etalase'] as const;

/** Pro-only features that are built and gated by BatasPaket.premium (with billing off everyone has them). */
export const FITUR_PRO=['ekspor'] as const;

export const produk=(id:string):Produk|null=>(ID_PRODUK as readonly string[]).includes(id)?KATALOG[id as IdProduk]:null;

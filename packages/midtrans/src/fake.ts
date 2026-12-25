import { randomBytes } from 'node:crypto';
import { hostSnap,MidtransError,tandaTangan,verifikasiNotifikasi,type MidtransConfig,type MidtransGateway,type StatusRemote } from './client.js';

/** In-memory Midtrans for tests and local development: no network. */
export class FakeMidtrans implements MidtransGateway {
  constructor(readonly serverKey='SB-Mid-server-FAKEFAKEFAKE',readonly clientKey='SB-Mid-client-FAKEFAKEFAKE',readonly produksi=false){this.signatureKey=serverKey;}
  /** Signs this account's notifications; separate from the server key once either was renewed. */
  signatureKey:string;
  /** Server keys revoked in the dashboard, while others of the same account still work. */
  readonly dicabut=new Set<string>();
  /** Server keys without "Snap Checkout: Write": they read a status, but may not open a payment page. */
  readonly tanpaSnap=new Set<string>();
  /** Every Snap request received, in order. */
  readonly dibuat:Array<{permintaan:Record<string,unknown>;urlNotifikasi?:string}>=[];
  /** The status API's answer per order id; absent = Midtrans has no transaction (null). */
  readonly statusPesanan=new Map<string,StatusRemote>();
  panggilanStatus=0;
  gagalBuat=false;
  /** The status API does not answer. */
  gagalStatus=false;
  /** The key is refused everywhere (rotated in the dashboard, or of the other mode). */
  kunciDitolak=false;

  /** This account as a caller with these keys sees it: a revoked key, or one used in the other mode, is refused. */
  untuk(c:MidtransConfig):MidtransGateway {
    const ditolak=()=>c.produksi!==this.produksi||this.dicabut.has(c.serverKey);
    const jaga=()=>{if(ditolak())throw new MidtransError(503,'MIDTRANS_KUNCI_DITOLAK');};
    return {produksi:c.produksi,clientKey:c.clientKey,verifikasi:body=>verifikasiNotifikasi(body,c.signatureKey??c.serverKey),
      buatTransaksi:async(p,o)=>{jaga();if(this.tanpaSnap.has(c.serverKey))throw new MidtransError(503,'MIDTRANS_KUNCI_DITOLAK');return this.buatTransaksi(p,o);},status:async id=>{jaga();return this.status(id);},
      cekKunci:async()=>await this.cekKunci()&&!ditolak()};
  }

  verifikasi(body:unknown){return verifikasiNotifikasi(body,this.signatureKey);}
  async buatTransaksi(permintaan:Record<string,unknown>,opsi:{urlNotifikasi?:string}={}){
    if(this.gagalBuat)throw new MidtransError(503,'MIDTRANS_GAGAL_MEMBUAT');
    this.dibuat.push({permintaan,...opsi});
    const token=randomBytes(12).toString('hex');
    return {token,redirectUrl:`${hostSnap(this.produksi)}/snap/v4/redirection/${token}`};
  }
  async status(orderId:string){this.panggilanStatus++;if(this.kunciDitolak)throw new MidtransError(503,'MIDTRANS_KUNCI_DITOLAK');if(this.gagalStatus)throw new MidtransError(503,'MIDTRANS_TIDAK_TERHUBUNG');return this.statusPesanan.get(orderId)??null;}

  async cekKunci(){if(this.gagalStatus)throw new MidtransError(503,'MIDTRANS_TIDAK_TERHUBUNG');return !this.kunciDitolak;}

  /** Sets what the status API says about an order (as Midtrans would after a payment attempt). */
  atur(orderId:string,transaction_status:string,grossAmount:number|string,lain:Partial<StatusRemote>={}){
    const gross=typeof grossAmount==='number'?`${grossAmount}.00`:grossAmount;
    const kode=transaction_status==='settlement'||transaction_status==='capture'?'200':transaction_status==='pending'?'201':'202';
    this.statusPesanan.set(orderId,{order_id:orderId,transaction_id:`trx-${orderId.slice(-8)}`,status_code:kode,gross_amount:gross,transaction_status,
      payment_type:'qris',transaction_time:'2026-12-09 10:00:00',fraud_status:undefined,...lain});
  }
  /** A notification body as Midtrans would POST it, correctly signed unless `kunci` says otherwise. */
  notifikasi(orderId:string,transaction_status:string,grossAmount:number|string,kunci=this.signatureKey){
    const gross=typeof grossAmount==='number'?`${grossAmount}.00`:grossAmount;
    const status_code=transaction_status==='settlement'||transaction_status==='capture'?'200':transaction_status==='pending'?'201':'202';
    return {order_id:orderId,status_code,gross_amount:gross,transaction_status,transaction_id:`trx-${orderId.slice(-8)}`,payment_type:'qris',
      signature_key:tandaTangan(orderId,status_code,gross,kunci)};
  }
}

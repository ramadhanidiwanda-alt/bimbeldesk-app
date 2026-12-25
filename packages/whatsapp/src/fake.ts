import { GowaError,type QrLogin,type StatusPerangkat,type WhatsappGateway } from './gowa.js';
import { msisdnPattern } from '../../shared/src/msisdn.js';

/**
 * Fake WhatsApp for local machines, tests, and the public demo. Never
 * touches the network. A device "signs in" as soon as its QR is requested, so the
 * connect-number flow can be tried without a phone.
 */
export class FakeWhatsapp implements WhatsappGateway {
  readonly terkirim:Array<{deviceId:string;msisdn:string;teks:string;messageId:string}>=[];
  private readonly masuk=new Set<string>();
  /** Set by tests to force a specific outcome on the next send. */
  gagalBerikutnya:GowaError['outcome']|null=null;
  private seq=0;
  /**
   * For the demo: the API and worker are separate processes, each with its own fake,
   * so the "signed in" state can't be shared through memory. The demo is always treated as signed in.
   */
  constructor(private readonly opsi:{selaluMasuk?:boolean}={}) {}
  private masukKah(d:string){return this.opsi.selaluMasuk===true||this.masuk.has(d);}

  async kirim(deviceId:string,msisdn:string,teks:string) {
    if(!msisdnPattern.test(msisdn))throw new GowaError('GOWA_RECIPIENT_INVALID','rejected');
    if(!this.masukKah(deviceId))throw new GowaError('GOWA_REJECTED_401','rejected');
    if(this.gagalBerikutnya){const o=this.gagalBerikutnya;this.gagalBerikutnya=null;throw new GowaError(`FAKE_${o.toUpperCase()}`,o);}
    const messageId=`fake-${++this.seq}`;
    this.terkirim.push({deviceId,msisdn,teks,messageId});
    return {messageId};
  }
  async status(deviceId:string):Promise<StatusPerangkat> { const m=this.masukKah(deviceId);return {terhubung:m,masuk:m}; }
  async loginQr(deviceId:string):Promise<QrLogin> {
    this.masuk.add(deviceId);
    return {qrLink:'data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="#eee"/><text x="80" y="85" font-size="14" text-anchor="middle">QR tiruan</text></svg>'),berlakuDetik:60};
  }
  async logout(deviceId:string) { this.masuk.delete(deviceId); }
  /** For tests: drop the session as if the phone logged out. */
  putuskan(deviceId:string) { this.masuk.delete(deviceId); }
}

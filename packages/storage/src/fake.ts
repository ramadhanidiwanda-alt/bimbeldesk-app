import type { PenyimpananObjek } from './r2.js';

/** In-memory object storage for tests and the screenshot server. */
export class MemoriObjek implements PenyimpananObjek {
  readonly objek=new Map<string,{isi:Buffer;mime:string}>();
  /** Set to make the next calls fail, to test what happens when R2 is down. */
  gagal=false;
  async simpan(kunci:string,isi:Buffer,mime:string) {
    if(this.gagal)throw new Error('R2 tiruan sedang gagal');
    this.objek.set(kunci,{isi:Buffer.from(isi),mime});
  }
  async ambil(kunci:string) {
    if(this.gagal)throw new Error('R2 tiruan sedang gagal');
    return this.objek.get(kunci)?.isi??null;
  }
  async hapus(kunci:string) {
    if(this.gagal)throw new Error('R2 tiruan sedang gagal');
    this.objek.delete(kunci);
  }
}

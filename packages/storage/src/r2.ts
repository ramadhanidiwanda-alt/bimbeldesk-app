import { createHash,createHmac } from 'node:crypto';

/*
 * Object storage for media that would otherwise grow the database: Cloudflare R2 through its
 * S3-compatible API. Only the three calls the app needs (put, get, delete), signed with AWS
 * Signature Version 4 by hand so no SDK is pulled in. Buckets are private: objects are always
 * read back through the API, which keeps the existing access checks (staff session or the
 * parent's own portal token).
 */
export interface PenyimpananObjek {
  simpan(kunci:string,isi:Buffer,mime:string):Promise<void>;
  /** The object's bytes, or null when it does not exist. */
  ambil(kunci:string):Promise<Buffer|null>;
  /** Deleting an object that is already gone is not an error. */
  hapus(kunci:string):Promise<void>;
}

export interface KonfigurasiR2 { accountId:string; accessKeyId:string; secretAccessKey:string; bucket:string; timeoutMs?:number }

/** Object keys the app writes: letters, digits, slash, dot, dash and underscore only. */
export const KUNCI_SAH=/^[A-Za-z0-9][A-Za-z0-9/._-]{0,199}$/;

/**
 * R2 settings from the environment; null when none is set (media stays in the database).
 * `bucketVar` names the bucket variable (R2_BUCKET_MEDIA, R2_BUCKET_BACKUP). Half a configuration
 * is an error, so a typo does not silently keep everything in the database.
 */
export function bacaKonfigurasiR2(env:NodeJS.ProcessEnv,bucketVar:string):KonfigurasiR2|null {
  const nilai={accountId:env.R2_ACCOUNT_ID?.trim(),accessKeyId:env.R2_ACCESS_KEY_ID?.trim(),secretAccessKey:env.R2_SECRET_ACCESS_KEY?.trim(),bucket:env[bucketVar]?.trim()};
  const terisi=Object.values(nilai).filter(Boolean).length;
  if(terisi===0)return null;
  if(!nilai.bucket&&nilai.accountId&&nilai.accessKeyId&&nilai.secretAccessKey)return null;
  if(terisi<4)throw new Error(`R2 belum lengkap: isi R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY dan ${bucketVar}`);
  return {accountId:nilai.accountId!,accessKeyId:nilai.accessKeyId!,secretAccessKey:nilai.secretAccessKey!,bucket:nilai.bucket!,timeoutMs:Number(env.R2_TIMEOUT_MS)>0?Number(env.R2_TIMEOUT_MS):15000};
}

const sha256=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const hmac=(kunci:string|Buffer,data:string)=>createHmac('sha256',kunci).update(data).digest();

/** Authorization headers for one S3 request (AWS Signature Version 4, region "auto"). Exported for tests. */
export function tandaTangan(k:{accessKeyId:string;secretAccessKey:string},metode:string,host:string,jalur:string,isi:Buffer,waktu:Date) {
  const amzDate=waktu.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const tanggal=amzDate.slice(0,8);
  const hashIsi=sha256(isi);
  const kepala=`host:${host}\nx-amz-content-sha256:${hashIsi}\nx-amz-date:${amzDate}\n`;
  const ditandai='host;x-amz-content-sha256;x-amz-date';
  const permintaan=[metode,jalur,'',kepala,ditandai,hashIsi].join('\n');
  const lingkup=`${tanggal}/auto/s3/aws4_request`;
  const teks=['AWS4-HMAC-SHA256',amzDate,lingkup,sha256(permintaan)].join('\n');
  const kunciTanda=hmac(hmac(hmac(hmac(`AWS4${k.secretAccessKey}`,tanggal),'auto'),'s3'),'aws4_request');
  const tanda=createHmac('sha256',kunciTanda).update(teks).digest('hex');
  return {
    'x-amz-date':amzDate,'x-amz-content-sha256':hashIsi,
    authorization:`AWS4-HMAC-SHA256 Credential=${k.accessKeyId}/${lingkup}, SignedHeaders=${ditandai}, Signature=${tanda}`,
  };
}

export class R2Client implements PenyimpananObjek {
  private readonly host:string;
  constructor(private readonly k:KonfigurasiR2,private readonly now:()=>Date=()=>new Date()) {
    this.host=`${k.accountId}.r2.cloudflarestorage.com`;
  }

  private async kirim(metode:'PUT'|'GET'|'DELETE',kunci:string,isi:Buffer=Buffer.alloc(0),mime?:string) {
    if(!KUNCI_SAH.test(kunci)||kunci.includes('..'))throw new Error('kunci objek tidak sah');
    const jalur=`/${encodeURIComponent(this.k.bucket)}/${kunci.split('/').map(encodeURIComponent).join('/')}`;
    const kepala=tandaTangan(this.k,metode,this.host,jalur,isi,this.now());
    const res=await fetch(`https://${this.host}${jalur}`,{method:metode,
      headers:{...kepala,...(mime?{'content-type':mime}:{})},
      ...(metode==='PUT'?{body:new Uint8Array(isi)}:{}),
      signal:AbortSignal.timeout(this.k.timeoutMs??15000)});
    return res;
  }

  async simpan(kunci:string,isi:Buffer,mime:string) {
    const res=await this.kirim('PUT',kunci,isi,mime);
    if(!res.ok)throw new Error(`R2 PUT ${res.status}`);
    await res.arrayBuffer();
  }

  async ambil(kunci:string) {
    const res=await this.kirim('GET',kunci);
    if(res.status===404){await res.arrayBuffer();return null;}
    if(!res.ok)throw new Error(`R2 GET ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async hapus(kunci:string) {
    const res=await this.kirim('DELETE',kunci);
    await res.arrayBuffer();
    if(!res.ok&&res.status!==404)throw new Error(`R2 DELETE ${res.status}`);
  }
}

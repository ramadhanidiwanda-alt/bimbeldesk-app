// Uploads stdin to the R2 backup bucket (R2_BUCKET_BACKUP) under the key given as the first argument.
// deploy/backup.sh runs it inside the api container, which already has the R2_* settings, so the host
// needs no extra tool and the keys never leave deploy/.env:
//   docker compose ... exec -T api node_modules/.bin/tsx scripts/r2-unggah.ts db/bimbeldesk-<stamp>.dump < file
import { R2Client,bacaKonfigurasiR2 } from '../packages/storage/src/r2.js';

const kunci=process.argv[2];
if(!kunci)throw new Error('pakai: r2-unggah.ts <kunci>');
const k=bacaKonfigurasiR2(process.env,'R2_BUCKET_BACKUP');
if(!k){console.log('R2 backup tidak diatur: dilewati');process.exit(0);}
const potong:Buffer[]=[];
for await(const c of process.stdin)potong.push(c as Buffer);
const isi=Buffer.concat(potong);
if(isi.length===0)throw new Error('berkas kosong');
// Generous timeout: dumps grow over time.
await new R2Client({...k,timeoutMs:Math.max(k.timeoutMs??0,300_000)}).simpan(kunci,isi,'application/octet-stream');
console.log(`diunggah ke R2 ${k.bucket}/${kunci} (${isi.length} byte)`);

import { readdir,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createDb,type Db } from './client.js';

const dir=fileURLToPath(new URL('../migrations/',import.meta.url));

/** Runs numbered SQL files that aren't recorded yet, each in its own transaction. */
export async function migrate(db:Db):Promise<string[]> {
  const files=(await readdir(dir)).filter(f=>f.endsWith('.sql')).sort();
  const salah=files.filter(f=>!/^\d{4}_.+\.sql$/.test(f));
  if(salah.length)throw new Error(`Nama berkas migrasi tidak sah: ${salah.join(', ')}`);
  const client=await db.connect();
  const applied:string[]=[];
  try {
    // One process at a time, even when the API and worker start together on an
    // empty database — the lock is taken before the migration log table is created.
    await client.query('SELECT pg_advisory_lock(7210001)');
    await client.query(`CREATE TABLE IF NOT EXISTS skema_migrasi (nama text PRIMARY KEY, dijalankan_pada timestamptz NOT NULL DEFAULT now())`);
    const done=new Set((await client.query<{nama:string}>('SELECT nama FROM skema_migrasi')).rows.map(r=>r.nama));
    for(const file of files){
      if(done.has(file))continue;
      const sql=await readFile(dir+file,'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO skema_migrasi(nama) VALUES ($1)',[file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(7210001)').catch(()=>{});
    client.release();
  }
  return applied;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const url=process.env.DATABASE_URL;
  if(!url){console.error('DATABASE_URL wajib');process.exit(1);}
  const db=createDb(url);
  migrate(db).then(a=>{console.log(a.length?`Diterapkan: ${a.join(', ')}`:'Tidak ada migrasi baru');return db.end();})
    .catch(async e=>{console.error(e);await db.end();process.exit(1);});
}

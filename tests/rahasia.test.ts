import { test,after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { freshDb,testApi,daftarLembaga,ctxOf } from './helpers.js';
import { Brankas,brankasDariEnv,bukaRahasia,hapusRahasia,infoRahasia,simpanRahasia } from '../packages/modules/src/rahasia.js';

const db=await freshDb();
const {app,clock}=testApi(db);
await app.ready();
after(()=>db.end());
const brankas=new Brankas(randomBytes(32));
const RAHASIA='sk-very-secret-value-9876';

test('a stored secret opens again, and neither the row nor the audit log holds it in clear', async()=>{
  const ctx=await ctxOf(db,await daftarLembaga(app),clock.now);
  await simpanRahasia(ctx,brankas,'ai',{nilai:{apiKey:RAHASIA},petunjuk:RAHASIA,pengaturan:{penyedia:'openai'}});
  assert.deepEqual(await bukaRahasia(db,brankas,ctx.lembagaId,'ai'),{nilai:{apiKey:RAHASIA},pengaturan:{penyedia:'openai'},diubahPada:clock.now()});
  assert.equal((await infoRahasia(db,ctx.lembagaId,'ai'))!.petunjuk,'9876');
  const mentah=(await db.query<{sandi:Buffer}>('SELECT sandi FROM rahasia_lembaga WHERE lembaga_id=$1',[ctx.lembagaId])).rows[0]!.sandi;
  assert.ok(!mentah.toString('latin1').includes('secret'));
  assert.ok(!JSON.stringify((await db.query('SELECT data FROM audit_log WHERE lembaga_id=$1',[ctx.lembagaId])).rows).includes('secret'));
  await hapusRahasia(ctx,'ai');
  assert.equal(await bukaRahasia(db,brankas,ctx.lembagaId,'ai'),null);
});

test('a ciphertext copied to another institution, or read with another key, does not open', async()=>{
  const a=await ctxOf(db,await daftarLembaga(app),clock.now),b=await ctxOf(db,await daftarLembaga(app),clock.now);
  await simpanRahasia(a,brankas,'ai',{nilai:RAHASIA,petunjuk:RAHASIA,pengaturan:{}});
  await db.query(`INSERT INTO rahasia_lembaga(lembaga_id,jenis,sandi,petunjuk) SELECT $2,jenis,sandi,petunjuk FROM rahasia_lembaga WHERE lembaga_id=$1`,[a.lembagaId,b.lembagaId]);
  await assert.rejects(bukaRahasia(db,brankas,b.lembagaId,'ai'),/RAHASIA_TIDAK_TERBACA/);
  await assert.rejects(bukaRahasia(db,new Brankas(randomBytes(32)),a.lembagaId,'ai'),/RAHASIA_TIDAK_TERBACA/);
});

test('only the owner stores secrets, never in a demo, and not without a vault key', async()=>{
  const ctx=await ctxOf(db,await daftarLembaga(app),clock.now);
  const o={nilai:RAHASIA,petunjuk:RAHASIA,pengaturan:{}};
  await assert.rejects(simpanRahasia({...ctx,peran:'admin'},brankas,'ai',o));
  await assert.rejects(simpanRahasia({...ctx,demo:true},brankas,'ai',o),/TIDAK_DI_DEMO/);
  await assert.rejects(simpanRahasia(ctx,null,'ai',o),/BRANKAS_MATI/);
});

test('SECRETS_KEY: unset is off, malformed refuses to start', ()=>{
  assert.equal(brankasDariEnv({}),null);
  assert.ok(brankasDariEnv({SECRETS_KEY:randomBytes(32).toString('base64')}));
  assert.throws(()=>brankasDariEnv({SECRETS_KEY:'pendek'}));
});

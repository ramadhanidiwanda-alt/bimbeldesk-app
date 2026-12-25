// Server for e2e tests (Playwright): a separate database that is emptied every time the server starts,
// fake WhatsApp (never sends to real numbers), a loose per-IP limit because a single
// test run creates many accounts from one IP. Serves the web build like production.
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import fastifyStatic from '@fastify/static';
import { createDb } from '../packages/database/src/client.js';
import { migrate } from '../packages/database/src/migrate.js';
import { FakeWhatsapp } from '../packages/whatsapp/src/fake.js';
import { createApi } from '../apps/api/src/server.js';
import { opsiStatis } from '../apps/api/src/statis.js';
import { Brankas } from '../packages/modules/src/rahasia.js';
import { FakeMidtrans } from '../packages/midtrans/src/fake.js';

const url = process.env.E2E_DATABASE_URL ?? 'postgres://lesadmin:lesadmin_dev_only@127.0.0.1:55432/lesadmin_e2e';
if (!/lesadmin_e2e/.test(url)) throw new Error('E2E_DATABASE_URL harus menunjuk database e2e (nama memuat lesadmin_e2e): isinya dihapus.');
const port = Number(process.env.E2E_PORT ?? 3300);
const asal = `http://127.0.0.1:${port}`;

const db = createDb(url);
await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await migrate(db);

const wa = new FakeWhatsapp({ selaluMasuk: true });
// Institutions' own Midtrans accounts: a fake gateway, so no key or request leaves this process.
// In sandbox mode every payment page counts as paid at once, so the owner's test payment can finish.
const midtransNyata = new FakeMidtrans(undefined, undefined, true), midtransUji = new FakeMidtrans();
const buatUji = midtransUji.buatTransaksi.bind(midtransUji);
midtransUji.buatTransaksi = async (permintaan, opsi) => {
  const rinci = permintaan.transaction_details as { order_id: string; gross_amount: number };
  midtransUji.atur(rinci.order_id, 'settlement', rinci.gross_amount);
  return buatUji(permintaan, opsi);
};
/** Stands in for every AI provider (own keys): a key that contains "refused" gets a 401, and nothing leaves this machine. */
const penyediaAi = async (alamat: string, init: RequestInit) => {
  if (new Headers(init.headers).get('authorization')?.includes('refused')) return Response.json({ error: { code: 'invalid_api_key', message: 'Incorrect API key provided' } }, { status: 401 });
  if (new URL(alamat).pathname.endsWith('/models')) return Response.json({ data: [{ id: 'model-uji-1' }, { id: 'model-uji-2' }] });
  return Response.json({ choices: [{ message: { content: JSON.stringify({ pembahasan: 'Ditulis dengan kunci sendiri.' }) } }] });
};
const app = createApi({
  gatewayLembaga: c => (c.produksi ? midtransNyata : midtransUji).untuk(c),
  db, whatsapp: wa, demoWhatsapp: wa,
  appOrigins: [asal, `http://localhost:${port}`], publicAppUrl: asal, cookieSecure: false, batasPerIp: 100_000,
  // Own AI keys: a vault that lives as long as this server, and no network.
  brankas: new Brankas(randomBytes(32)), aiTransport: penyediaAi,
  // Webhooks never leave this machine: an address with "rusak" in it answers 500, any other 200.
  kirimWebhook: async url => ({ status: url.includes('rusak') ? 500 : 200 }),
  // A canned AI writer, so the question dialogs can be exercised without a real model or API key.
  penulisSoal: async () => JSON.stringify({
    soal: [
      { teks: 'Hasil dari 3/4 + 1/8 adalah ...', opsi: ['7/8', '4/12', '1/2', '5/8', '1'], kunci: 'A', pembahasan: 'Samakan penyebut: 6/8 + 1/8 = 7/8.' },
      { teks: 'Bentuk desimal dari 2/5 adalah ...', opsi: ['0,25', '0,4', '0,5', '2,5', '0,04'], kunci: 'B', pembahasan: '2/5 = 4/10 = 0,4.' },
    ],
    pembahasan: 'Samakan penyebut lebih dulu, lalu jumlahkan pembilangnya.',
  }),
});

const webDist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
if (!existsSync(webDist)) throw new Error('apps/web/dist belum ada: jalankan npm run web:build dulu.');
await app.register(fastifyStatic, opsiStatis(webDist));
app.setNotFoundHandler((request, reply) => request.url.startsWith('/api/') || request.url.startsWith('/assets/')
  ? reply.code(404).send({ error: 'TIDAK_DITEMUKAN' }) : reply.sendFile('index.html'));

await app.listen({ port, host: '127.0.0.1' });
console.log(`Server e2e di ${asal}`);

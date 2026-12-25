// GowaClient behaviour against GoWA v9.8 responses, verified directly (9 Dec 2026):
// the device slot must be created via POST /devices; GET /devices/{id} for an unknown id
// answers 500 "not found"; /app/status for an unknown device answers 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GowaClient } from '../packages/whatsapp/src/gowa.js';

type Jawab = { status: number; body: string; type?: string };
function palsu(peta: (method: string, path: string) => Jawab) {
  const log: string[] = [];
  const fetchPalsu = (async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    log.push(`${method} ${url.pathname}`);
    const j = peta(method, url.pathname);
    return new Response(j.body, { status: j.status, headers: { 'content-type': j.type ?? 'application/json' } });
  }) as typeof fetch;
  const client = new GowaClient({ baseUrl: 'http://127.0.0.1:3000', username: 'u', password: 'p', timeoutMs: 2000 }, { fetch: fetchPalsu });
  return { client, log };
}
const DEV = 'l-0123456789abcdef01234567';
const LOGIN = JSON.stringify({ code: 'SUCCESS', results: { qr_link: 'http://127.0.0.1:3000/statics/qrcode/x.png', qr_duration: 30 } });

test('loginQr creates the device slot if missing, then fetches the QR as a data URL', async () => {
  const { client, log } = palsu((m, p) => {
    if (m === 'GET' && p === `/devices/${DEV}`) return { status: 500, body: JSON.stringify({ code: 'INTERNAL_SERVER_ERROR', message: `device ${DEV} not found` }) };
    if (m === 'POST' && p === '/devices') return { status: 200, body: JSON.stringify({ code: 'SUCCESS', message: 'Device added' }) };
    if (p === '/app/login') return { status: 200, body: LOGIN };
    if (p === '/statics/qrcode/x.png') return { status: 200, body: 'PNG', type: 'image/png' };
    return { status: 599, body: '' };
  });
  const qr = await client.loginQr(DEV);
  assert.match(qr.qrLink, /^data:image\/png;base64,/);
  assert.equal(qr.berlakuDetik, 30);
  assert.deepEqual(log, [`GET /devices/${DEV}`, 'POST /devices', 'GET /app/login', 'GET /statics/qrcode/x.png']);
});

test('loginQr does not recreate an existing slot', async () => {
  const { client, log } = palsu((m, p) => {
    if (m === 'GET' && p === `/devices/${DEV}`) return { status: 200, body: JSON.stringify({ code: 'SUCCESS' }) };
    if (p === '/app/login') return { status: 200, body: LOGIN };
    if (p === '/statics/qrcode/x.png') return { status: 200, body: 'PNG', type: 'image/png' };
    return { status: 599, body: '' };
  });
  await client.loginQr(DEV);
  assert.ok(!log.includes('POST /devices'));
});

test('status of a device not yet created (404) means not connected, not an error', async () => {
  const { client } = palsu(() => ({ status: 404, body: JSON.stringify({ code: 'DEVICE_NOT_FOUND' }) }));
  assert.deepEqual(await client.status(DEV), { terhubung: false, masuk: false });
});

test('other errors while checking the device slot are not swallowed', async () => {
  const { client } = palsu((m, p) => (m === 'GET' && p === `/devices/${DEV}`) ? { status: 503, body: 'down' } : { status: 599, body: '' });
  await assert.rejects(client.loginQr(DEV), /GOWA_DEVICE_503/);
});

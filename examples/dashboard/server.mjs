// A small dashboard on BimbelDesk data. No packages to install: Node 20 or newer is enough.
//
// The browser never sees the API key. It asks this server for four fixed things (READS below); this server
// adds the key, asks BimbelDesk, and passes on only the fields the page shows.
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const KEY = process.env.BIMBELDESK_KEY ?? '';
const API = (process.env.BIMBELDESK_URL ?? 'https://app.bimbeldesk.com').replace(/\/+$/, '') + '/api/v1';
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 4000);
const PASSWORD = process.env.DASHBOARD_PASSWORD ?? '';
const LOCAL = ['127.0.0.1', 'localhost', '::1'].includes(HOST);

const stop = text => { console.error(text); process.exit(1); };
if (!/^bd_live_[0-9a-f]{48}$/.test(KEY)) stop('Set BIMBELDESK_KEY to a key from Settings, API & webhooks. See README.md.');
// This page shows the data of children. Outside this computer it must not be open to everyone, and nothing
// here limits guessing, so a password is a long one, also on this computer: it may sit behind a tunnel.
if (!LOCAL && !PASSWORD) stop('HOST opens the dashboard to other computers. Set DASHBOARD_PASSWORD (12 characters or more) first.');
if (PASSWORD && PASSWORD.length < 12) stop('DASHBOARD_PASSWORD needs 12 characters or more.');

/** Everything the page may ask for. To show more, add a line here and give the key the scope it needs. */
const READS = {
  '/data/students': { path: '/students?active=true&limit=100', pick: s => ({ name: s.name, grade: s.grade_level, guardian: s.guardian.name }) },
  '/data/sessions': { path: '/sessions?limit=100', pick: s => ({ title: s.title, time: s.start_time, minutes: s.duration_minutes, tutor: s.tutor.name, cancelled: s.cancelled, students: s.students.length, recorded: s.recorded_count }) },
  '/data/invoices': { path: '/invoices?status=open&limit=100', pick: i => ({ number: i.number, student: i.student.name, what: i.description, balance: i.balance, due: i.due_date, daysOverdue: i.days_overdue }) },
  '/data/attendance': { path: '/attendance?limit=20', pick: a => ({ student: a.student.name, session: a.session_title, date: a.date, status: a.status }) },
};
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };

// One answer is kept for 30 seconds, so many open tabs do not use up the limit of 120 requests per minute.
const kept = new Map();
async function read(url) {
  const old = kept.get(url);
  if (old && old.until > Date.now()) return old.answer;
  const answer = ask(READS[url]);
  kept.set(url, { until: Date.now() + 30_000, answer });
  const { status } = await answer;
  if (status !== 200) kept.delete(url);
  return answer;
}
async function ask({ path, pick }) {
  try {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${KEY}` }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    const body = await res.json();
    if (!res.ok) {
      // The code and request id help you find the cause. The key itself is never printed.
      console.error(`${path}: ${res.status} ${body?.error?.code} (${body?.error?.request_id})`);
      return { status: 502, body: { error: body?.error?.code ?? 'unknown', scope: body?.error?.details?.required } };
    }
    return { status: 200, body: { data: body.data.map(pick), more: body.next_cursor !== null } };
  } catch (e) {
    console.error(`${path}: no answer from ${API} (${e.cause?.code ?? e.name})`);
    return { status: 502, body: { error: 'unreachable' } };
  }
}

/**
 * Marks a proxy leaves on a request. A proxy (nginx, Caddy, Cloudflare Tunnel, ngrok) reaches this server from this
 * very computer, so "only on this computer" no longer means "only me": everyone who finds the address could read
 * the page. Without a password such requests are refused. This is a safety net and not a lock: a proxy may leave
 * these headers out (nginx does, unless told to add them). Behind any proxy, set DASHBOARD_PASSWORD.
 */
const throughProxy = headers => Object.keys(headers).some(name => name === 'forwarded' || name === 'via' || name === 'x-real-ip' || name.startsWith('x-forwarded-') || name.startsWith('cf-'));

const digest = text => createHash('sha256').update(text).digest();
const signedIn = header => {
  const given = Buffer.from((header ?? '').replace(/^Basic /, ''), 'base64').toString('utf8');
  return timingSafeEqual(digest(given.slice(given.indexOf(':') + 1)), digest(PASSWORD));
};

const server = createServer(async (req, res) => {
  const send = (status, body, type = 'application/json; charset=utf-8', extra = {}) => res.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'", ...extra,
  }).end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  try {
    if (!PASSWORD && throughProxy(req.headers)) {
      console.error('Refused a request that came through a proxy. Set DASHBOARD_PASSWORD to use the dashboard behind one.');
      return send(403, { error: 'password_needed_behind_a_proxy' });
    }
    // On this computer only: another website cannot reach the page through a host name of its own.
    if (LOCAL && !PASSWORD && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'wrong_host' });
    if (PASSWORD && !signedIn(req.headers.authorization)) return send(401, 'Password needed', 'text/plain', { 'WWW-Authenticate': 'Basic realm="Dashboard"' });
    if (req.method !== 'GET') return send(405, { error: 'read_only' });
    const { pathname } = new URL(req.url, 'http://x');
    if (Object.hasOwn(READS, pathname)) { const a = await read(pathname); return send(a.status, a.body); }
    if (Object.hasOwn(FILES, pathname)) { const [name, type] = FILES[pathname]; return send(200, await readFile(new URL(`public/${name}`, import.meta.url)), type); }
    return send(404, { error: 'not_found' });
  } catch (e) { console.error(e); if (!res.headersSent) send(500, { error: 'internal' }); }
});
server.listen(PORT, HOST, () => console.log(`Dashboard: http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}`));

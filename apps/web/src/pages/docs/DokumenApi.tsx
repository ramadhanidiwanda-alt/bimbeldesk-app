// Public API documentation (/docs/api). The reference is drawn from the server's own OpenAPI document.
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, GraduationCap, ShieldAlert } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { BlokKode } from '@/components/pola/Kode';
import { Data, useData } from '../../ui';
import { PilihBahasa } from '../auth/AuthLayout';

interface Skema { type?: string | string[]; enum?: string[]; format?: string; properties?: Record<string, Skema>; required?: string[]; items?: Skema; anyOf?: Skema[]; description?: string }
interface Operasi { operationId: string; tags: string[]; summary: string; 'x-scope'?: string; 'x-error-codes'?: string[]; parameters?: { name: string; in: string; required?: boolean }[]; requestBody?: { content: { 'application/json': { schema: Skema } } } }
interface OpenApi { paths: Record<string, Record<string, Operasi>> }

const contoh = (dasar: string) => ({
  curl: `curl "${dasar}/students?active=true&limit=10" \\
  -H "Authorization: Bearer $BIMBELDESK_KEY"`,
  js: `const res = await fetch("${dasar}/students?active=true", {
  headers: { Authorization: \`Bearer \${process.env.BIMBELDESK_KEY}\` },
});
const body = await res.json();
if (!res.ok) throw new Error(\`\${body.error.code}: \${body.error.message}\`);
for (const student of body.data) console.log(student.name);`,
  jawab: `{
  "data": [
    {
      "id": "0b7c1f0e-6a55-4c0e-9f1b-0d6a3f0c9a11",
      "name": "Budi",
      "grade_level": "SMP 8",
      "school": null,
      "birth_date": null,
      "active": true,
      "guardian": { "id": "5a2f7d1c-1d0b-4b64-8f0e-2f7f1f1f8b22", "name": "Ibu Budi" },
      "created_at": "2026-12-01T03:00:00.000Z",
      "updated_at": "2026-12-09T03:00:00.000Z"
    }
  ],
  "next_cursor": null
}`,
  catat: `curl -X POST "${dasar}/payments" \\
  -H "Authorization: Bearer $BIMBELDESK_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: 7d3f6c1e-payment-0042" \\
  -d '{"invoice_id":"<invoice id>","amount":150000,"method":"transfer"}'`,
  catatJs: `const res = await fetch("${dasar}/payments", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.BIMBELDESK_KEY}\`,
    "Content-Type": "application/json",
    "Idempotency-Key": crypto.randomUUID(), // keep this value for a retry
  },
  body: JSON.stringify({ invoice_id: invoiceId, amount: 150000, method: "transfer" }),
});`,
});
const GALAT = `{
  "error": {
    "code": "missing_scope",
    "message": "This key may not do this: it needs the scope payments:write.",
    "details": { "required": "payments:write" },
    "request_id": "c1c7a1de-52c8-4a43-8a0c-6f4f5b6f9d10"
  }
}`;
const PERISTIWA = `POST /your/address
BimbelDesk-Event: payment.recorded
BimbelDesk-Event-Id: 9f0f5a0c-7f5e-4f0e-8d42-3f3a0c1b7e55
BimbelDesk-Signature: t=1796785200,v1=5257a869e7...

{
  "id": "9f0f5a0c-7f5e-4f0e-8d42-3f3a0c1b7e55",
  "type": "payment.recorded",
  "created_at": "2026-12-09T03:00:00.000Z",
  "institution_id": "...",
  "data": {
    "payment_id": "...",
    "number": "KW-202612-0042",
    "invoice_id": "...",
    "student_id": "...",
    "amount": 150000,
    "method": "transfer",
    "paid_on": "2026-12-09",
    "invoice_balance": 0
  }
}`;
const TANDA_TANGAN = `import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

function isFromBimbelDesk(header, rawBody, secret) {
  const parts = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!parts) return false;
  const age = Math.abs(Date.now() / 1000 - Number(parts[1]));
  if (age > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${parts[1]}.\${rawBody}\`).digest();
  return timingSafeEqual(expected, Buffer.from(parts[2], "hex"));
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString("utf8"); // before JSON.parse
  if (!isFromBimbelDesk(req.headers["bimbeldesk-signature"], rawBody, process.env.WEBHOOK_SECRET)) {
    return res.writeHead(401).end();
  }
  res.writeHead(204).end(); // answer first, work after
  const event = JSON.parse(rawBody);
  console.log(event.type, event.id, event.data);
}).listen(3000);`;

const BAGIAN = ['mulai', 'auth', 'daftar', 'galat', 'batas', 'webhook', 'rujukan'] as const;
const PERISTIWA_DOCS = ['student.created', 'attendance.recorded', 'invoice.created', 'invoice.cancelled', 'payment.recorded', 'payment.cancelled', 'report.approved', 'report_card.published', 'report_card.withdrawn'];

function Bab({ id, judul, children }: { id: string; judul: string; children: ReactNode }) {
  return <section id={id} aria-labelledby={`h-${id}`} className="grid min-w-0 scroll-mt-20 border-t pt-8 first:border-t-0 first:pt-0"><h2 id={`h-${id}`} className="text-xl font-semibold tracking-tight">{judul}</h2>{children}</section>;
}
const P = ({ children }: { children: ReactNode }) => <p className="mt-3 max-w-[68ch] text-base leading-7 text-foreground/85">{children}</p>;
const Kata = ({ children }: { children: ReactNode }) => <code className="font-mono text-sm break-words">{children}</code>;

/** Two columns that stay readable on a phone: a definition list, not a table. */
function Pasangan({ kiri, kanan, baris }: { kiri: string; kanan: string; baris: [ReactNode, ReactNode][] }) {
  return <dl className="my-4 grid divide-y rounded-lg border">
    <div aria-hidden className="hidden gap-4 px-4 py-2 text-sm font-medium text-muted-foreground sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"><span>{kiri}</span><span>{kanan}</span></div>
    {baris.map(([a, b], i) => <div key={i} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4"><dt className="min-w-0 font-medium">{a}</dt><dd className="min-w-0 text-foreground/85">{b}</dd></div>)}
  </dl>;
}

const jenisSkema = (s: Skema): string => s.enum ? s.enum.join(' | ') : s.anyOf ? s.anyOf.map(jenisSkema).join(' | ') : s.type === 'array' ? `${jenisSkema(s.items ?? {})}[]` : s.format && typeof s.type === 'string' && s.type === 'string' ? s.format : Array.isArray(s.type) ? s.type.join(' | ') : s.type ?? 'any';

function Rujukan() {
  const x = useT().apiPublik, r = x.docs.rujukan;
  const dok = useData<OpenApi>('/api/v1/openapi.json');
  return <Data hasil={dok}>{d => {
    const semua = Object.entries(d.paths).flatMap(([jalur, m]) => Object.entries(m).map(([metode, o]) => ({ jalur, metode: metode.toUpperCase(), o })));
    // Grouped by scope area, whose name exists in both languages; requests any key may make come first.
    const kelompok = [...new Set(semua.map(s => s.o['x-scope']?.split(':')[0] ?? ''))];
    return <div className="mt-4 grid gap-6">{kelompok.map(a => <div key={a} className="grid gap-2">
      <h3 className="text-base font-semibold">{a ? x.area[a] ?? a : r.lembaga}</h3>
      <ul className="grid divide-y rounded-lg border">{semua.filter(s => (s.o['x-scope']?.split(':')[0] ?? '') === a).map(({ jalur, metode, o }) => {
        const saring = (o.parameters ?? []).filter(p => p.in === 'query').map(p => p.name), isi = o.requestBody?.content['application/json'].schema;
        return <li key={o.operationId} className="grid gap-1.5 px-4 py-3 text-sm">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge variant="outline" className={cn('w-14 justify-center font-mono', metode === 'GET' ? 'bg-secondary text-secondary-foreground' : 'bg-warning-soft text-warning')}>{metode}</Badge><code className="min-w-0 font-mono break-all">{jalur}</code></span>
          <span className="font-medium">{x.docs.rute[o.operationId] ?? o.summary}</span>
          <span className="text-muted-foreground">{r.cakupan}: <Kata>{o['x-scope'] ?? r.tanpaCakupan}</Kata></span>
          {saring.length > 0 && <span className="text-muted-foreground">{r.saring}: <Kata>{saring.join(', ')}</Kata></span>}
          {isi?.properties && <span className="text-muted-foreground">{r.isian}: {Object.entries(isi.properties).map(([n, s], i) => <span key={n}>{i > 0 && ', '}<Kata>{n}</Kata> ({jenisSkema(s)}{isi.required?.includes(n) ? `, ${r.wajib}` : ''})</span>)}</span>}
          {!!o['x-error-codes']?.length && <span className="text-muted-foreground">{r.kode}: <Kata>{o['x-error-codes'].join(', ')}</Kata></span>}
        </li>;
      })}</ul>
    </div>)}</div>;
  }}</Data>;
}

export default function DokumenApi() {
  const t = useT();
  const x = t.apiPublik, d = x.docs;
  const dasar = `${location.origin}/api/v1`;
  const k = contoh(dasar);
  useEffect(() => { document.title = t.umum.judulHalaman(d.judul); }, [t, d.judul]);
  const daftarIsi = <ul className="grid gap-0.5">{BAGIAN.map(b => <li key={b}><a href={`#${b}`} className="flex min-h-11 items-center rounded-md px-2 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:min-h-9">{d.bagian[b]}</a></li>)}</ul>;
  return <div className="min-h-dvh bg-background">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/pengaturan?bagian=api" className="inline-flex min-h-11 items-center gap-1 rounded-md pr-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><ChevronLeft aria-hidden className="size-4" />{d.kembali}</Link>
        <span className="hidden items-center gap-2 text-sm font-semibold sm:inline-flex"><span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground"><GraduationCap aria-hidden className="size-4" /></span>BimbelDesk</span>
        <PilihBahasa />
      </div>
    </header>
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-8 px-4 py-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12 lg:py-12">
      <nav aria-label={d.isi} className="hidden content-start gap-2 lg:sticky lg:top-6 lg:grid lg:self-start">{daftarIsi}</nav>
      <main className="grid min-w-0 content-start gap-8">
        <header className="grid gap-2"><h1 className="text-3xl font-semibold tracking-tight text-balance">{d.judul}</h1><p className="text-base text-muted-foreground">{d.ket}</p></header>
        <details className="rounded-lg border px-2 lg:hidden"><summary className="flex min-h-11 cursor-pointer items-center rounded-md px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">{d.isi}</summary><nav aria-label={d.isi}>{daftarIsi}</nav></details>

        <Bab id="mulai" judul={d.bagian.mulai}>
          <ol className="mt-3 grid max-w-[68ch] list-decimal gap-2 pl-5 text-base leading-7 text-foreground/85"><li>{d.mulai.satu}</li><li>{d.mulai.dua}</li><li>{d.mulai.tiga}</li></ol>
          <BlokKode judul="curl" kode={k.curl} /><BlokKode judul="JSON" kode={k.jawab} /><P>{d.mulai.lalu}</P><BlokKode judul="JavaScript" kode={k.js} />
          <P>{d.mulai.spek}: <a href="/api/v1/openapi.json" className="font-medium text-primary underline underline-offset-4 break-all">{dasar}/openapi.json</a></P>
        </Bab>
        <Bab id="auth" judul={d.bagian.auth}>
          <P>{d.auth.p1}</P><BlokKode judul="HTTP" kode="Authorization: Bearer bd_live_..." />
          <Alert className="my-2"><ShieldAlert /><AlertTitle>{d.auth.browserJudul}</AlertTitle><AlertDescription>{d.auth.browser}</AlertDescription></Alert>
          <P>{d.auth.p2}</P>
          <h3 className="mt-6 text-base font-semibold">{d.auth.tulisJudul}</h3>
          <Pasangan kiri={d.rujukan.cakupan} kanan={d.auth.tulisKet} baris={Object.entries(x.areaTulis).map(([a, k]) => [<Kata>{a}:write</Kata>, k])} />
          <P>{d.auth.p3}</P>
        </Bab>
        <Bab id="daftar" judul={d.bagian.daftar}><P>{d.daftar.p1}</P><P>{d.daftar.p2}</P><P>{d.daftar.p3}</P><P>{d.daftar.p4}</P><BlokKode judul="curl, POST /payments" kode={k.catat} /><BlokKode judul="JavaScript, POST /payments" kode={k.catatJs} />
          <h3 className="mt-6 text-base font-semibold">{d.daftar.nilaiJudul}</h3><P>{d.daftar.nilai1}</P><P>{d.daftar.nilai2}</P><P>{d.daftar.nilai3}</P></Bab>
        <Bab id="galat" judul={d.bagian.galat}><P>{d.galat.p1}</P><BlokKode judul="JSON, 403" kode={GALAT} />
          <Pasangan kiri={d.galat.kode} kanan={d.galat.arti} baris={d.galat.daftar.map(([s, c, a]) => [<span className="flex gap-3"><span className="tabular text-muted-foreground">{s}</span><Kata>{c}</Kata></span>, a])} /></Bab>
        <Bab id="batas" judul={d.bagian.batas}><P>{d.batas.p1}</P><P>{d.batas.p2}</P></Bab>
        <Bab id="webhook" judul={d.bagian.webhook}><P>{d.webhook.p1}</P><Pasangan kiri={d.webhook.peristiwa} kanan={d.webhook.kapan} baris={PERISTIWA_DOCS.map(p => [<Kata>{p}</Kata>, x.peristiwa[p]])} />
          <BlokKode judul="HTTP" kode={PERISTIWA} /><P>{d.webhook.p2}</P><P>{d.webhook.p3}</P>
          <h3 className="mt-6 text-base font-semibold">{d.webhook.cekJudul}</h3><P>{d.webhook.p4}</P><BlokKode judul="JavaScript, Node 20" kode={TANDA_TANGAN} /><P>{d.webhook.p5}</P></Bab>
        <Bab id="rujukan" judul={d.bagian.rujukan}><P>{d.rujukan.ket} {d.rujukan.ketNama}</P><P>{d.rujukan.dasar} <Kata>{dasar}</Kata></P><Rujukan /></Bab>
      </main>
    </div>
  </div>;
}

# BimbelDesk documentation

## Start here

- [Run it yourself](self-hosting.md) — Docker, settings, backups, updates

## Public API

- For customers: the page `/docs/api` in the web app, and the OpenAPI document at `/api/v1/openapi.json`
- Adding a resource: the comment at the top of [`apps/api/src/v1/kerangka.ts`](../apps/api/src/v1/kerangka.ts)
- A starter that keeps the key on a server: [`examples/dashboard`](../examples/dashboard/README.md)

## Decisions

Decisions that bind the design. Changing one means changing the product.

- [0001 — No payment gateway](decisions/0001-tanpa-payment-gateway.md)
- [0002 — WhatsApp through GoWA, one device per institution](decisions/0002-whatsapp-lewat-gowa.md)
- [0003 — Append-only facts and the minimal stack](decisions/0003-fakta-append-only-dan-stack.md)
- [0004 — Branches are separate institutions; one account can belong to several](decisions/0004-cabang-sebagai-lembaga.md)
- [0005 — Better Auth for sessions, plus sign-in with Google](decisions/0005-better-auth-dan-google.md)
- [0006 — Plans, credits and billing](decisions/0006-model-bisnis.md)
- [0007 — Grades and report cards for school teachers](decisions/0007-nilai-dan-rapor.md)
- [0008 — A public API, and the institution's own AI key](decisions/0008-api-terbuka-dan-kunci-ai.md)
- [0009 — Parents pay through the institution's own payment gateway account](decisions/0009-gateway-milik-lembaga.md)

The repository is in English; the product UI is multi-language (app default English, parent-facing default Indonesian). See the Language section of [AGENTS.md](../AGENTS.md).

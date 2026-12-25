# 0006 — Plans, credits and billing

Status: accepted, 10 December 2026.

This is about the hosted service at bimbeldesk.com. **When you host BimbelDesk yourself, leave
`BILLING_ENABLED` unset:** there are then no plans, no limits on students or team members, and nothing to buy.

## Decision

- The core of the app is free. People pay for what has a running cost: AI, storage, upkeep and support.
- One Pro plan, and a one-off lifetime seat in a limited number. No further tiers.
- What a plan allows is in `packages/modules/src/hak.ts`; products and prices are in `packages/modules/src/katalog.ts`.

## Rules

- Everything paid sits behind `BILLING_ENABLED`, off by default.
- Entitlements belong to the owner's account, not to one institution, and are append-only facts (`hak_paket`).
- AI credit is an append-only ledger (`mutasi_kredit`). The balance is always the sum of its rows. A mistake is
  fixed with a correcting row, never by editing.
- A credit is taken when an AI call starts, under a lock per institution, and given back when the call fails.
- Payments go through Midtrans Snap, or by bank transfer confirmed by the operator (`scripts/paket.ts`). A
  notification only counts after its signature checks out and Midtrans' status API confirms it.
- When a limit is reached or Pro ends, nothing is deleted or locked. Only adding beyond the plan and automatic
  WhatsApp stop. Pro has a grace period of three days.
- Sign-up opens to everyone only with email verification and bot protection in place.

Money that parents pay to an institution is a separate matter: see [0001](0001-tanpa-payment-gateway.md) and
[0009](0009-gateway-milik-lembaga.md).

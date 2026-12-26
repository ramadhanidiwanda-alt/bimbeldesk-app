# 0006: Plans and AI credit are optional

Status: accepted, 10 December 2026.

The code can sell plans and AI credit, for whoever runs BimbelDesk for others. This is off unless
`BILLING_ENABLED=true`. When it is off, no plan limits apply, every feature is available and the plan and
checkout pages are hidden. AI then has only its daily limit per institution.

When it is on:

- a plan belongs to the owner's account and covers the institutions that account owns;
- entitlements and credit are append-only facts, corrected with a new row; an order's status changes;
- AI credit is taken when a use is reserved and given back when the call fails;
- payments go through the operator's own Midtrans account, or are confirmed by hand without one.

Plans are in `packages/modules/src/katalog.ts`, their limits in `hak.ts` and credit in `kredit.ts`.
These payments are separate from what parents pay an institution
([0009](0009-gateway-milik-lembaga.md)).

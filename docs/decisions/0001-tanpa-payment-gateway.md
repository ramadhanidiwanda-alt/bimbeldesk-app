# 0001 — No payment gateway inside the product

Status: accepted, 9 December 2026 (owner decision). Amended on 25 December 2026 by
[0009](0009-gateway-milik-lembaga.md): an institution may connect its own gateway account. We still
never hold or forward the money.

## Decision

The product does **not** collect or hold students' parents' (wali murid) money on
behalf of an institution (lembaga): no dynamic QRIS/VA, automatic reconciliation, or
wallet. Billing means invoices, reminders, and manually recording payment (cash/transfer
+ photo of the proof).

## Reasoning

Holding or forwarding third-party funds brings payment-system licensing
obligations that are too heavy for this stage. The product's core value (quota,
reminders, reports) stays intact without it.

## Consequences

- The USP must not depend on "money arrives automatically".
- An institution's subscription payments to us also do not use an in-app balance.
- If this is reconsidered later, start from the institution's own payment link
  (funds do not pass through us), and write a new decision.

# 0009 — Parents pay through the institution's own payment gateway account

Status: accepted, 25 December 2026, by the owner. Amends [0001](0001-tanpa-payment-gateway.md).

## Decision

An institution may connect **its own Midtrans account**. Parents then pay an invoice online and the money
goes to that account. BimbelDesk never holds, forwards or splits it, so the reasoning in 0001 stands.
Recording cash and transfers by hand stays, and stays the default.

## Rules

- The institution's keys live in the vault (decision 0008). They are never mixed with our own Midtrans
  account, which is only for payments to BimbelDesk (decision 0006).
- A notification is only a hint: check its signature with that institution's key, then ask Midtrans'
  status API, and act on that answer.
  A wrong signature on an order we know makes us ask too, at a limited rate: the body is ignored.
- Since 28 October 2026 Midtrans signs with a separate
  [Signature Secret Key](https://docs.midtrans.com/docs/access-keys). It is stored next to the other keys
  and is optional while it still equals the server key.
- Sandbox money is not money. With sandbox keys parents see no button; the owner can only run a test
  payment from Settings, which has no invoice and never becomes a payment, a receipt, a message or a
  figure. The mode is stored on each attempt and a table constraint enforces this.
- After a key change an attempt is checked with its own keys first, then with the new ones of the same
  mode. "No such order" from the new ones means unknown, because it may be another account.
- A payment is recorded once per order, however often Midtrans notifies us.
- Money that does not fit (already paid by hand, invoice cancelled, amount differs, reversed later) is
  never dropped and never forced in: it is shown to the institution as "needs review". While such an item
  is open the invoice cannot be paid online again; once it is handled, it can.
  Recording it afterwards needs Midtrans to confirm the money at that moment; when no key can ask, the
  institution records it by hand. When Midtrans confirms such a payment later, it is not recorded a second
  time: the institution is asked whether it is already there.
- Saving keys only proves that they can read a payment status. When Midtrans refuses to open a payment
  page, Settings says so until a page opens again.
- Refunds happen in the institution's Midtrans dashboard.
- With billing on, available on the lifetime seat and Pro. Demo institutions use a fake gateway.
- Xendit comes later, behind the same interface.

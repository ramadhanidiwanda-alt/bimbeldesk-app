-- Selling without Midtrans (owner, 10 December 2026). Until Midtrans keys are configured, a buyer
-- orders through WhatsApp or email to the BimbelDesk team, transfers the money, and the operator
-- grants what was bought with scripts/paket.ts.
--
--   pesanan.metode      'midtrans' (Snap, reconciled with Midtrans' status API) or 'manual' (a
--                       transfer the operator confirms). The Midtrans webhook, the return page and
--                       the worker's sweep only ever touch 'midtrans' orders.
--   pesanan.referensi   the short code a manual buyer quotes in their message and transfer note
--                       ("BD-7K3QX9"), so the operator can match the money to the order.
--   pesanan.dikonfirmasi_oleh / catatan_konfirmasi
--                       who confirmed a manual order as paid, and their note (bank, date...).
--   hak_paket.dicatat_oleh / referensi
--                       who recorded a grant by hand, and an optional reference (a transfer id)
--                       that makes running the same grant twice grant once.

ALTER TABLE pesanan
  ADD COLUMN metode text NOT NULL DEFAULT 'midtrans' CHECK (metode IN ('midtrans','manual')),
  ADD COLUMN referensi text CHECK (referensi IS NULL OR referensi ~ '^BD-[0-9A-Z]{6}$'),
  ADD COLUMN dikonfirmasi_oleh text CHECK (dikonfirmasi_oleh IS NULL OR length(dikonfirmasi_oleh) BETWEEN 1 AND 120),
  ADD COLUMN catatan_konfirmasi text CHECK (catatan_konfirmasi IS NULL OR length(catatan_konfirmasi) BETWEEN 1 AND 300),
  ADD CONSTRAINT pesanan_referensi_manual CHECK ((metode = 'manual') = (referensi IS NOT NULL));
CREATE UNIQUE INDEX pesanan_referensi_uq ON pesanan(referensi) WHERE referensi IS NOT NULL;
CREATE INDEX pesanan_manual ON pesanan(status, dibuat_pada DESC) WHERE metode = 'manual';

ALTER TABLE hak_paket
  ADD COLUMN dicatat_oleh text CHECK (dicatat_oleh IS NULL OR length(dicatat_oleh) BETWEEN 1 AND 120),
  ADD COLUMN referensi text CHECK (referensi IS NULL OR length(referensi) BETWEEN 1 AND 120);
CREATE UNIQUE INDEX hak_paket_referensi_uq ON hak_paket(referensi) WHERE referensi IS NOT NULL;

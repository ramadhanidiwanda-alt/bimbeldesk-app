-- Money comes in more smoothly: discount types, instalment plans, renewal messages.
--
-- 1. Discount type. An invoice already carries one discount (diskon, catatan_diskon), set when it
--    is issued and never edited (decision 0003). The type says why: a sibling discount, a promo or
--    a scholarship. Old invoices keep NULL (shown as a plain discount). A discount on an invoice
--    that already exists is given by cancelling it and issuing a replacement (tagihan.ts), never
--    by editing the row.
ALTER TABLE tagihan ADD COLUMN jenis_diskon text
  CHECK (jenis_diskon IS NULL OR jenis_diskon IN ('saudara','promo','beasiswa','lain'));
ALTER TABLE tagihan ADD CONSTRAINT tagihan_jenis_diskon_butuh_diskon CHECK (jenis_diskon IS NULL OR diskon > 0);
-- The invoice a replacement was issued for (giving a discount after the fact).
ALTER TABLE tagihan ADD COLUMN pengganti_dari uuid;
ALTER TABLE tagihan ADD CONSTRAINT tagihan_pengganti_dari_fk FOREIGN KEY (lembaga_id, pengganti_dari) REFERENCES tagihan(lembaga_id, id);

-- 2. Instalment plan (cicilan). A plan is an agreement about WHEN the balance will be paid, not
--    money: payments stay in `pembayaran` and are allocated to instalments in order (derived,
--    never stored). A plan is replaced by cancelling its rows (dibatalkan_pada) and inserting a
--    new set, so the history of what was agreed stays readable. The amounts of one live plan add
--    up to the invoice's net amount at the time it was made; the module checks this.
CREATE TABLE cicilan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tagihan_id uuid NOT NULL,
  ke int NOT NULL CHECK (ke BETWEEN 1 AND 12),
  jatuh_tempo date NOT NULL,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  dibuat_oleh uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  dibatalkan_pada timestamptz,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, tagihan_id) REFERENCES tagihan(lembaga_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX cicilan_satu_rencana ON cicilan(tagihan_id, ke) WHERE dibatalkan_pada IS NULL;
CREATE INDEX cicilan_lembaga ON cicilan(lembaga_id, jatuh_tempo) WHERE dibatalkan_pada IS NULL;

-- 3. New guardian messages: 'perpanjangan' (sent when staff renew a package with one tap) and
--    'cicilan_jatuh_tempo' (automatic instalment reminder). Both start switched OFF by default in
--    code (whatsapp.ts, MATI_BAWAAN); these rows make that explicit for institutions that exist
--    today, so a later change of the code default can never switch them on unnoticed.
INSERT INTO templat_pesan(lembaga_id, pemicu, teks, aktif)
SELECT l.id, p.pemicu, NULL, false
FROM lembaga l CROSS JOIN (VALUES ('perpanjangan'), ('cicilan_jatuh_tempo')) AS p(pemicu)
ON CONFLICT (lembaga_id, pemicu) DO NOTHING;

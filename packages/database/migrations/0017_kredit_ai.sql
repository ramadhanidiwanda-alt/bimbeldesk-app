-- Credits for AI (decision 0006 §2). Each institution has a small free allowance of AI uses
-- per calendar month; above it, each use costs credits bought by manual transfer and recorded
-- by the platform operator (scripts/kredit.ts) or bought through checkout. All of it is off
-- unless BILLING_ENABLED=true; the tables exist either way.
--
-- The credit balance is never stored: it is SUM(jumlah) over the append-only ledger
-- mutasi_kredit (decision 0003). The free allowance needs no ledger rows: it is derived from
-- pemakaian_ai (free uses this month that did not fail).

-- pemakaian_ai gains the monthly report paragraph, whether the use was free, and an explicit
-- failure flag. Until now `berhasil = false` meant both "still running" and "failed"; a failed
-- use must not count against the free allowance, while one still running must.
ALTER TABLE pemakaian_ai DROP CONSTRAINT pemakaian_ai_jenis_check;
ALTER TABLE pemakaian_ai ADD CONSTRAINT pemakaian_ai_jenis_check CHECK (jenis IN ('buat','rapikan','pembahasan','laporan'));
ALTER TABLE pemakaian_ai ADD COLUMN gratis boolean NOT NULL DEFAULT true;
ALTER TABLE pemakaian_ai ADD COLUMN gagal boolean NOT NULL DEFAULT false;
-- Every row written before this migration has finished: the ones not marked successful failed.
UPDATE pemakaian_ai SET gagal = true WHERE NOT berhasil;
ALTER TABLE pemakaian_ai ADD CONSTRAINT pemakaian_ai_satu_hasil CHECK (NOT (berhasil AND gagal));
ALTER TABLE pemakaian_ai ADD CONSTRAINT pemakaian_ai_lembaga_id_uq UNIQUE (lembaga_id, id);

CREATE TABLE mutasi_kredit (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  -- Signed whole credits: positive adds to the balance, negative takes from it.
  jumlah int NOT NULL CHECK (jumlah <> 0 AND jumlah BETWEEN -10000000 AND 10000000),
  -- beli: bought through checkout (referensi = the payment order id).
  -- tambah_manual: a manual transfer confirmed by the operator (scripts/kredit.ts).
  -- pemakaian: an AI use paid with credit. pengembalian: that use failed, its credit comes back.
  -- koreksi: operator correction, either sign, reason required.
  jenis text NOT NULL CHECK (jenis IN ('beli','tambah_manual','pemakaian','pengembalian','koreksi')),
  pemakaian_id bigint,
  -- External reference (payment order id, transfer reference). Recorded at most once.
  referensi text CHECK (referensi IS NULL OR length(referensi) BETWEEN 1 AND 120),
  -- Transfer note or the reason for a correction, as the operator typed it.
  catatan text CHECK (catatan IS NULL OR length(catatan) BETWEEN 1 AND 300),
  -- Who recorded it (the operator's name or the payment provider; not an app user).
  dicatat_oleh text CHECK (dicatat_oleh IS NULL OR length(dicatat_oleh) BETWEEN 1 AND 80),
  pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, pemakaian_id) REFERENCES pemakaian_ai(lembaga_id, id) ON DELETE CASCADE,
  CHECK (jenis <> 'beli' OR (jumlah > 0 AND pemakaian_id IS NULL AND referensi IS NOT NULL)),
  CHECK (jenis <> 'tambah_manual' OR (jumlah > 0 AND pemakaian_id IS NULL AND catatan IS NOT NULL AND dicatat_oleh IS NOT NULL)),
  CHECK (jenis <> 'koreksi' OR (pemakaian_id IS NULL AND catatan IS NOT NULL)),
  CHECK (jenis <> 'pemakaian' OR (jumlah < 0 AND pemakaian_id IS NOT NULL)),
  CHECK (jenis <> 'pengembalian' OR (jumlah > 0 AND pemakaian_id IS NOT NULL))
);
CREATE INDEX mutasi_kredit_lembaga ON mutasi_kredit(lembaga_id, pada DESC, id DESC);
-- One charge and at most one refund per AI use.
CREATE UNIQUE INDEX mutasi_kredit_satu_per_pemakaian ON mutasi_kredit(pemakaian_id, jenis) WHERE pemakaian_id IS NOT NULL;
-- A payment or transfer reference is credited once, whatever retries or webhooks repeat it.
CREATE UNIQUE INDEX mutasi_kredit_referensi_uq ON mutasi_kredit(referensi) WHERE referensi IS NOT NULL;

CREATE TRIGGER mutasi_kredit_append_only BEFORE UPDATE OR DELETE ON mutasi_kredit
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER mutasi_kredit_no_truncate BEFORE TRUNCATE ON mutasi_kredit EXECUTE FUNCTION tolak_truncate();

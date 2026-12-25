-- Secrets an institution hands to us: its own AI key and its own payment gateway keys
-- (decisions 0008 and 0009). Only ciphertext is stored (AES-256-GCM, packages/modules/src/rahasia.ts);
-- the key lives in the environment (SECRETS_KEY), so a database dump alone reveals nothing.
CREATE TABLE rahasia_lembaga (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  jenis text NOT NULL CHECK (jenis IN ('ai','midtrans')),
  sandi bytea NOT NULL,
  -- What Settings may show: the last characters of the secret, never more.
  petunjuk text NOT NULL CHECK (length(petunjuk) <= 8),
  -- Not secret: provider, model, sandbox or production...
  pengaturan jsonb NOT NULL DEFAULT '{}',
  diubah_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lembaga_id, jenis)
);

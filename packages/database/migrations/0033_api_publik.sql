-- The public API (decision 0008): keys, idempotent writes, and webhooks.
--
--   kunci_api         a key made by the owner. Only its SHA-256 is stored. Whether it works is decided on every
--                     request (not revoked, not expired, its maker is still the active owner, the plan allows it).
--   idempotensi_api   the first answer to a write that carried an Idempotency-Key, saved in the same
--                     transaction as the write itself. Kept for a day, then removed by the worker.
--   webhook           an endpoint of the institution. The signing secret is ciphertext (rahasia.ts).
--   peristiwa_webhook the outbox: an event is written in the transaction of the fact it reports, and only
--                     when an active endpoint wants it.
--   kiriman_webhook   one delivery of one event to one endpoint; also the delivery log. The answer's body
--                     is never stored: the log must not become a way to read other servers.

CREATE TABLE kunci_api (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 80),
  -- The first characters of the key, so the owner can recognise it.
  awalan text NOT NULL CHECK (length(awalan) <= 16),
  hash text NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  -- "area:read" or "area:write"; the list of areas lives in code (kunci-api.ts).
  cakupan text[] NOT NULL CHECK (cardinality(cakupan) BETWEEN 1 AND 100),
  dibuat_oleh uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  kedaluwarsa_pada timestamptz,
  -- Written at most once every few minutes.
  terakhir_dipakai_pada timestamptz,
  dicabut_pada timestamptz
);
CREATE INDEX kunci_api_lembaga ON kunci_api(lembaga_id, dibuat_pada DESC);

CREATE TABLE idempotensi_api (
  kunci_id uuid NOT NULL REFERENCES kunci_api(id) ON DELETE CASCADE,
  kunci text NOT NULL CHECK (length(kunci) BETWEEN 1 AND 200),
  -- SHA-256 of method, path and body: the same key with another request is refused.
  sidik text NOT NULL CHECK (sidik ~ '^[0-9a-f]{64}$'),
  status int NOT NULL,
  -- text, not jsonb: a replay is the same bytes.
  isi text NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kunci_id, kunci)
);
CREATE INDEX idempotensi_api_umur ON idempotensi_api(dibuat_pada);

CREATE TABLE webhook (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  peristiwa text[] NOT NULL CHECK (cardinality(peristiwa) BETWEEN 1 AND 50),
  sandi bytea NOT NULL,
  aktif boolean NOT NULL DEFAULT true,
  -- Set when we paused it ourselves after a long failure; NULL when the owner switched it off.
  dijeda_pada timestamptz,
  -- The run of failures since the last success.
  gagal_sejak timestamptz,
  gagal_beruntun int NOT NULL DEFAULT 0,
  dibuat_oleh uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id)
);

CREATE TABLE peristiwa_webhook (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  jenis text NOT NULL CHECK (length(jenis) <= 60),
  data jsonb NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id)
);
CREATE INDEX peristiwa_webhook_umur ON peristiwa_webhook(dibuat_pada);

CREATE TABLE kiriman_webhook (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  webhook_id uuid NOT NULL,
  peristiwa_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'antre' CHECK (status IN ('antre','terkirim','gagal','batal')),
  percobaan int NOT NULL DEFAULT 0,
  -- Also the lease: taking a delivery moves this forward, so a worker that dies midway leaves it to be tried again.
  kirim_setelah timestamptz NOT NULL,
  -- The last attempt.
  dicoba_pada timestamptz,
  kode_http int,
  galat text CHECK (galat IS NULL OR length(galat) <= 60),
  durasi_ms int,
  -- Sent again by hand from the delivery log.
  ulang boolean NOT NULL DEFAULT false,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, webhook_id) REFERENCES webhook(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, peristiwa_id) REFERENCES peristiwa_webhook(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX kiriman_webhook_antre ON kiriman_webhook(kirim_setelah) WHERE status = 'antre';
CREATE INDEX kiriman_webhook_log ON kiriman_webhook(webhook_id, dibuat_pada DESC);
CREATE INDEX kiriman_webhook_peristiwa ON kiriman_webhook(peristiwa_id);

-- "Updated since" for students and guardians, so a customer's copy can be kept in step. A trigger, because
-- several modules write these tables. Rows that exist today count as last changed when they were made.
ALTER TABLE murid ADD COLUMN diubah_pada timestamptz;
ALTER TABLE wali ADD COLUMN diubah_pada timestamptz;
UPDATE murid SET diubah_pada=dibuat_pada;
UPDATE wali SET diubah_pada=dibuat_pada;
ALTER TABLE murid ALTER COLUMN diubah_pada SET DEFAULT now(), ALTER COLUMN diubah_pada SET NOT NULL;
ALTER TABLE wali ALTER COLUMN diubah_pada SET DEFAULT now(), ALTER COLUMN diubah_pada SET NOT NULL;
CREATE FUNCTION catat_diubah() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.diubah_pada := now(); RETURN NEW; END $$;
CREATE TRIGGER murid_diubah BEFORE UPDATE ON murid FOR EACH ROW EXECUTE FUNCTION catat_diubah();
CREATE TRIGGER wali_diubah BEFORE UPDATE ON wali FOR EACH ROW EXECUTE FUNCTION catat_diubah();

-- What the API shows of a guardian includes its students, and of a student the guardian's name. A change there
-- counts as a change of the row that shows it, or a copy kept with updated_since would miss it.
CREATE FUNCTION catat_murid_wali() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE wali SET diubah_pada=now() WHERE lembaga_id=NEW.lembaga_id AND id=NEW.wali_id;
  IF TG_OP='UPDATE' THEN UPDATE wali SET diubah_pada=now() WHERE lembaga_id=OLD.lembaga_id AND id=OLD.wali_id AND id<>NEW.wali_id; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER murid_wali_masuk AFTER INSERT ON murid FOR EACH ROW EXECUTE FUNCTION catat_murid_wali();
CREATE TRIGGER murid_wali_pindah AFTER UPDATE OF wali_id ON murid FOR EACH ROW WHEN (OLD.wali_id IS DISTINCT FROM NEW.wali_id) EXECUTE FUNCTION catat_murid_wali();
CREATE FUNCTION catat_nama_wali() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN UPDATE murid SET diubah_pada=now() WHERE lembaga_id=NEW.lembaga_id AND wali_id=NEW.id; RETURN NULL; END $$;
CREATE TRIGGER wali_nama_diubah AFTER UPDATE OF nama ON wali FOR EACH ROW WHEN (OLD.nama IS DISTINCT FROM NEW.nama) EXECUTE FUNCTION catat_nama_wali();

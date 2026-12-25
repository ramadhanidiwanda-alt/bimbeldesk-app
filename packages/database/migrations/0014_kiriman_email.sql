-- Outgoing email queue, sent through Mailketing by the worker. Same shape and states as
-- kiriman_wa: the subject and body are frozen when queued (what is recorded is what is sent),
-- and an 'unknown' send outcome (tidak_pasti) is never retried.
-- pengirim picks the sender address: support (accounts, general notices),
-- finance (invoices, payments) or promo (marketing).

CREATE TABLE kiriman_email (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL for mail that belongs to no institution (for example a platform notice).
  lembaga_id uuid REFERENCES lembaga(id) ON DELETE CASCADE,
  pengguna_id uuid REFERENCES pengguna(id) ON DELETE CASCADE,
  -- Idempotency key: the same mail is never queued twice.
  kunci text NOT NULL UNIQUE,
  pemicu text NOT NULL,
  objek_id uuid,
  pengirim text NOT NULL CHECK (pengirim IN ('support','finance','promo')),
  tujuan text NOT NULL CHECK (tujuan = lower(tujuan) AND length(tujuan) BETWEEN 3 AND 254 AND tujuan LIKE '%_@_%'),
  subjek text NOT NULL CHECK (length(subjek) BETWEEN 1 AND 998 AND subjek !~ '[\r\n]'),
  html text NOT NULL CHECK (length(html) BETWEEN 1 AND 300000),
  status text NOT NULL DEFAULT 'antre' CHECK (status IN ('antre','mengirim','terkirim','gagal','tidak_pasti','batal')),
  alasan text,
  kirim_setelah timestamptz NOT NULL DEFAULT now(),
  -- Past this point the mail is cancelled, not sent late.
  batas_kirim timestamptz NOT NULL,
  percobaan int NOT NULL DEFAULT 0,
  message_id text,
  mulai_kirim_pada timestamptz,
  dikirim_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kiriman_email_antre ON kiriman_email(kirim_setelah) WHERE status = 'antre';
-- Per-address limit for sign-in link mail.
CREATE INDEX kiriman_email_tautan_tujuan ON kiriman_email(tujuan, dibuat_pada) WHERE pemicu = 'tautan_masuk';

-- A raw sign-in token may only stay in a row that is still going to be sent (antre, mengirim).
-- Every row that leaves those states is masked, whatever the path.
CREATE FUNCTION samarkan_tautan_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status NOT IN ('antre','mengirim') THEN
    NEW.html := regexp_replace(NEW.html, '/atur-sandi/[A-Za-z0-9_-]+', '/atur-sandi/(disembunyikan)', 'g');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kiriman_email_samarkan BEFORE INSERT OR UPDATE ON kiriman_email
  FOR EACH ROW EXECUTE FUNCTION samarkan_tautan_email();

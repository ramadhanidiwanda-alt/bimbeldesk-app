-- Email verification (decision 0006, before open sign-up). The link carries a Better Auth token
-- (a signed JWT, valid 1 hour) in /api/auth/verify-email?token=…; like the password-reset link,
-- the raw token may only stay in a mail that is still going to be sent.
CREATE OR REPLACE FUNCTION samarkan_tautan_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status NOT IN ('antre','mengirim') THEN
    NEW.html := regexp_replace(NEW.html, '/atur-sandi/[A-Za-z0-9_-]+', '/atur-sandi/(disembunyikan)', 'g');
    NEW.html := regexp_replace(NEW.html, 'verify-email\?token=[A-Za-z0-9_.-]+', 'verify-email?token=(disembunyikan)', 'g');
  END IF;
  RETURN NEW;
END $$;

-- Per-address limit for verification mail.
CREATE INDEX kiriman_email_verifikasi_tujuan ON kiriman_email(tujuan, dibuat_pada) WHERE pemicu = 'verifikasi_email';

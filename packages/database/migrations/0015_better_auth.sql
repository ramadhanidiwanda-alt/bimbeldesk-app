-- Better Auth takes over sessions and sign-in providers (decision 0005). Better Auth's four
-- models are mapped onto these tables in apps/api/src/better-auth.ts:
--   user         -> pengguna (existing)
--   session      -> sesi_login (re-created: Better Auth keys a session by id and looks it up by token)
--   account      -> akun_masuk (password and Google sign-in, one row per way of signing in)
--   verification -> verifikasi_masuk (short-lived OAuth state)

ALTER TABLE pengguna ADD COLUMN email_terverifikasi boolean NOT NULL DEFAULT false;
ALTER TABLE pengguna ADD COLUMN foto text CHECK (foto IS NULL OR length(foto) <= 2048);
ALTER TABLE pengguna ADD COLUMN diubah_pada timestamptz NOT NULL DEFAULT now();

CREATE TABLE akun_masuk (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  -- 'credential' (email and password) or 'google'.
  penyedia text NOT NULL,
  -- The provider's id for this person; for 'credential' it is the pengguna id.
  id_akun text NOT NULL,
  -- scrypt hash, only for 'credential'.
  sandi text,
  -- Google's tokens are never kept (see the account hooks): the columns exist because the model has them.
  token_akses text,
  token_segar text,
  token_id text,
  token_akses_kedaluwarsa timestamptz,
  token_segar_kedaluwarsa timestamptz,
  cakupan text,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (penyedia, id_akun)
);
CREATE INDEX akun_masuk_pengguna ON akun_masuk(pengguna_id);
CREATE UNIQUE INDEX akun_masuk_satu_sandi ON akun_masuk(pengguna_id) WHERE penyedia = 'credential';

-- Every existing password moves over unchanged; the scrypt format stays ours (hashSandi).
INSERT INTO akun_masuk(pengguna_id, penyedia, id_akun, sandi, dibuat_pada, diubah_pada)
  SELECT id, 'credential', id::text, hash_sandi, dibuat_pada, now() FROM pengguna;
ALTER TABLE pengguna DROP COLUMN hash_sandi;

-- Old sessions only kept a hash of their token and cannot be carried over: everyone signs in again once.
DROP TABLE sesi_login;
CREATE TABLE sesi_login (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  -- The institution open in this session. NULL only for a new account that has not created its
  -- institution yet (signed up with Google): such a session reaches nothing but /api/auth/lengkapi.
  lembaga_id uuid,
  kedaluwarsa_pada timestamptz NOT NULL,
  alamat_ip text,
  agen_pengguna text,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, pengguna_id) REFERENCES keanggotaan(lembaga_id, pengguna_id) ON DELETE CASCADE
);
CREATE INDEX sesi_login_pengguna ON sesi_login(pengguna_id);
CREATE INDEX sesi_login_lembaga ON sesi_login(lembaga_id, pengguna_id);
CREATE INDEX sesi_login_kedaluwarsa ON sesi_login(kedaluwarsa_pada);

CREATE TABLE verifikasi_masuk (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengenal text NOT NULL,
  nilai text NOT NULL,
  kedaluwarsa_pada timestamptz NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifikasi_masuk_pengenal ON verifikasi_masuk(pengenal);
CREATE INDEX verifikasi_masuk_kedaluwarsa ON verifikasi_masuk(kedaluwarsa_pada);

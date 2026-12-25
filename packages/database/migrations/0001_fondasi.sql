-- Fondasi: lembaga, pengguna, peran, sesi login, jejak audit.

CREATE TABLE lembaga (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL CHECK (length(nama) BETWEEN 2 AND 120),
  kota text CHECK (kota IS NULL OR length(kota) <= 80),
  mode text NOT NULL CHECK (mode IN ('privat','bimbel')),
  zona_waktu text NOT NULL DEFAULT 'Asia/Jakarta' CHECK (zona_waktu IN ('Asia/Jakarta','Asia/Makassar','Asia/Jayapura')),
  -- Efek tiap status kehadiran terhadap kuota paket (bilangan positif = dipotong).
  -- izin_mendadak = izin yang dilapor terlambat (aturan lembaga), bawaan memotong seperti alpa.
  aturan_kuota jsonb NOT NULL DEFAULT '{"hadir":1,"alpa":1,"izin":0,"izin_mendadak":1,"sakit":0}',
  -- Nomor pribadi owner untuk ringkasan harian; bukan nomor pengirim.
  kontak_msisdn text CHECK (kontak_msisdn IS NULL OR kontak_msisdn ~ '^628[0-9]{7,11}$'),
  demo boolean NOT NULL DEFAULT false,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pengguna (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(email) AND length(email) <= 254),
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 120),
  hash_sandi text NOT NULL,
  -- Nomor WhatsApp pribadi (tutor: pengingat mencatat sesi). Opsional.
  msisdn text CHECK (msisdn IS NULL OR msisdn ~ '^628[0-9]{7,11}$'),
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pengguna_email_uq ON pengguna(email);

-- Satu pengguna = satu lembaga di MVP. Tabel terpisah supaya peran dan tarif
-- tutor tidak menempel di identitas login.
CREATE TABLE keanggotaan (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  peran text NOT NULL CHECK (peran IN ('owner','admin','tutor')),
  tarif_sesi bigint NOT NULL DEFAULT 0 CHECK (tarif_sesi >= 0),
  aktif boolean NOT NULL DEFAULT true,
  PRIMARY KEY (lembaga_id, pengguna_id)
);
CREATE UNIQUE INDEX keanggotaan_satu_lembaga ON keanggotaan(pengguna_id);
CREATE UNIQUE INDEX keanggotaan_satu_owner ON keanggotaan(lembaga_id) WHERE peran = 'owner';

CREATE TABLE sesi_login (
  token_hash text PRIMARY KEY,
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  kedaluwarsa_pada timestamptz NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sesi_login_pengguna ON sesi_login(pengguna_id);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  lembaga_id uuid REFERENCES lembaga(id) ON DELETE CASCADE,
  pengguna_id uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  aksi text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_lembaga ON audit_log(lembaga_id, pada DESC);

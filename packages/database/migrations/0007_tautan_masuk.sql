-- Tautan masuk lewat WhatsApp: undangan anggota baru dan atur ulang kata sandi.
-- Token mentah tidak pernah disimpan; hanya hash sha256-nya. Sekali pakai.

CREATE TABLE tautan_masuk (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  pengguna_id uuid NOT NULL,
  tujuan text NOT NULL CHECK (tujuan IN ('undangan','atur_ulang')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  kedaluwarsa_pada timestamptz NOT NULL,
  dipakai_pada timestamptz,
  dibatalkan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL,
  FOREIGN KEY (lembaga_id, pengguna_id) REFERENCES keanggotaan(lembaga_id, pengguna_id) ON DELETE CASCADE
);
CREATE INDEX tautan_masuk_pengguna ON tautan_masuk(lembaga_id, pengguna_id);

-- Kapan pengguna pertama kali masuk. Sesi dihapus saat keluar, jadi tabel
-- sesi_login tidak cukup untuk membedakan undangan dari atur ulang.
ALTER TABLE pengguna ADD COLUMN pernah_masuk_pada timestamptz;
-- Pengguna lama sandinya sudah ditetapkan: dianggap sudah pernah masuk.
UPDATE pengguna p SET pernah_masuk_pada = COALESCE((SELECT min(s.dibuat_pada) FROM sesi_login s WHERE s.pengguna_id = p.id), p.dibuat_pada);

-- Batas pesan tautan masuk per nomor tujuan (lintas lembaga).
CREATE INDEX kiriman_wa_tautan_tujuan ON kiriman_wa(tujuan, dibuat_pada) WHERE pemicu = 'tautan_masuk';

-- Token mentah hanya boleh ada di baris yang masih akan dikirim (antre, mengirim).
-- Setiap baris tautan_masuk yang keluar dari keduanya otomatis disamarkan, apa pun jalannya
-- (terkirim, gagal, tidak pasti, batal oleh siapa pun, kedaluwarsa, ditandai manual).
CREATE FUNCTION samarkan_tautan_masuk() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pemicu = 'tautan_masuk' AND NEW.status NOT IN ('antre','mengirim') THEN
    NEW.teks := regexp_replace(NEW.teks, '/atur-sandi/[A-Za-z0-9_-]+', '/atur-sandi/(disembunyikan)', 'g');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER kiriman_wa_samarkan BEFORE INSERT OR UPDATE ON kiriman_wa
  FOR EACH ROW EXECUTE FUNCTION samarkan_tautan_masuk();

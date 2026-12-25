-- Tagihan dan pembayaran manual (keputusan 0001: tanpa payment gateway).
-- Status tagihan TIDAK disimpan: netto (jumlah − diskon) dibanding pembayaran sah.

CREATE TABLE penomoran (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  jenis text NOT NULL,
  periode text NOT NULL,
  terakhir int NOT NULL,
  PRIMARY KEY (lembaga_id, jenis, periode)
);

CREATE TABLE tagihan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nomor text NOT NULL,
  murid_id uuid NOT NULL,
  wali_id uuid NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('paket','spp','pendaftaran','buku','lain')),
  paket_id uuid,
  periode text CHECK (periode IS NULL OR periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  deskripsi text NOT NULL CHECK (length(deskripsi) BETWEEN 1 AND 200),
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  diskon bigint NOT NULL DEFAULT 0 CHECK (diskon >= 0 AND diskon <= jumlah),
  catatan_diskon text CHECK (catatan_diskon IS NULL OR length(catatan_diskon) <= 120),
  jatuh_tempo date NOT NULL,
  dibatalkan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, nomor),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id),
  FOREIGN KEY (lembaga_id, wali_id) REFERENCES wali(lembaga_id, id),
  FOREIGN KEY (lembaga_id, paket_id) REFERENCES paket_murid(lembaga_id, id),
  CHECK (jenis NOT IN ('paket','spp') OR paket_id IS NOT NULL),
  CHECK (jenis <> 'spp' OR periode IS NOT NULL)
);
CREATE INDEX tagihan_murid ON tagihan(lembaga_id, murid_id);
CREATE INDEX tagihan_tempo ON tagihan(lembaga_id, jatuh_tempo) WHERE dibatalkan_pada IS NULL;
-- Satu tagihan sah per paket, dan satu per bulan per pendaftaran SPP.
CREATE UNIQUE INDEX tagihan_satu_per_paket ON tagihan(paket_id) WHERE jenis = 'paket' AND dibatalkan_pada IS NULL;
CREATE UNIQUE INDEX tagihan_satu_spp_per_bulan ON tagihan(paket_id, periode) WHERE jenis = 'spp' AND dibatalkan_pada IS NULL;

CREATE TABLE pembayaran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tagihan_id uuid NOT NULL,
  nomor text NOT NULL,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  metode text NOT NULL CHECK (metode IN ('tunai','transfer','lain')),
  dibayar_pada date NOT NULL,
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 200),
  -- Tanpa FK: ON DELETE SET NULL adalah UPDATE, yang ditolak trigger append-only.
  dicatat_oleh uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  -- Salah catat dibatalkan, tidak dihapus: kuitansi yang sudah terkirim tetap bisa ditelusuri.
  dibatalkan_pada timestamptz,
  alasan_batal text CHECK (alasan_batal IS NULL OR length(alasan_batal) <= 200),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, nomor),
  FOREIGN KEY (lembaga_id, tagihan_id) REFERENCES tagihan(lembaga_id, id) ON DELETE CASCADE,
  CHECK ((dibatalkan_pada IS NULL) = (alasan_batal IS NULL))
);
CREATE INDEX pembayaran_tagihan ON pembayaran(tagihan_id);

CREATE FUNCTION tolak_ubah_pembayaran() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('les.hapus_lembaga', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'FAKTA_APPEND_ONLY: DELETE pada pembayaran tidak diizinkan';
  END IF;
  -- Satu-satunya perubahan sah: membatalkan pembayaran yang belum batal.
  -- Hanya dua kolom yang boleh berubah, dan waktu batal harus "sekarang".
  IF OLD.dibatalkan_pada IS NULL AND NEW.dibatalkan_pada IS NOT NULL
     AND NEW.dibatalkan_pada BETWEEN now() - interval '1 minute' AND now() + interval '1 minute'
     AND to_jsonb(NEW) - 'dibatalkan_pada' - 'alasan_batal' = to_jsonb(OLD) - 'dibatalkan_pada' - 'alasan_batal' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'FAKTA_APPEND_ONLY: UPDATE pada pembayaran tidak diizinkan';
END $$;
CREATE TRIGGER pembayaran_append_only BEFORE UPDATE OR DELETE ON pembayaran
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_pembayaran();
-- Foto bukti transfer. Ditulis sekali, tidak diubah; "ganti foto" = baris baru
-- (yang terbaru dipakai), jadi riwayatnya utuh. Maksimal 5 per pembayaran.
-- Disimpan di database (bytea, maksimal 2 MB) supaya ikut backup yang sama.
CREATE TABLE bukti_pembayaran (
  id bigserial PRIMARY KEY,
  pembayaran_id uuid NOT NULL,
  lembaga_id uuid NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  isi bytea NOT NULL CHECK (octet_length(isi) BETWEEN 1 AND 2097152),
  diunggah_oleh uuid,
  diunggah_pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, pembayaran_id) REFERENCES pembayaran(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX bukti_pembayaran_pembayaran ON bukti_pembayaran(pembayaran_id, id DESC);
CREATE TRIGGER bukti_pembayaran_append_only BEFORE UPDATE OR DELETE ON bukti_pembayaran
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();

CREATE TRIGGER pembayaran_no_truncate BEFORE TRUNCATE ON pembayaran EXECUTE FUNCTION tolak_truncate();

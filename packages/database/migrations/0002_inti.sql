-- Inti: wali, murid, program, kartu paket (ledger kuota), jadwal, sesi, kehadiran, catatan.
--
-- Setiap tabel bisnis membawa lembaga_id, dan setiap rujukan antar-tabel memakai
-- kunci gabungan (lembaga_id, id). Dengan begitu database sendiri menolak murid
-- lembaga A yang menunjuk wali lembaga B, walau kode aplikasi keliru.

ALTER TABLE keanggotaan ADD CONSTRAINT keanggotaan_lembaga_pengguna_uq UNIQUE (lembaga_id, pengguna_id);

CREATE TABLE wali (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 120),
  msisdn text NOT NULL CHECK (msisdn ~ '^628[0-9]{7,11}$'),
  hubungan text CHECK (hubungan IS NULL OR length(hubungan) <= 40),
  -- Token portal wali (lihat keputusan 0003 §4). Diputar ulang = tautan lama mati.
  token_portal text NOT NULL UNIQUE CHECK (token_portal ~ '^[A-Za-z0-9_-]{22,64}$'),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, msisdn)
);

CREATE TABLE murid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  wali_id uuid NOT NULL,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 120),
  jenjang text CHECK (jenjang IS NULL OR length(jenjang) <= 40),
  sekolah text CHECK (sekolah IS NULL OR length(sekolah) <= 120),
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 2000),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, wali_id) REFERENCES wali(lembaga_id, id)
);
CREATE INDEX murid_wali ON murid(lembaga_id, wali_id);

CREATE TABLE program (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 120),
  tipe text NOT NULL CHECK (tipe IN ('paket','spp')),
  jumlah_pertemuan int CHECK (jumlah_pertemuan BETWEEN 1 AND 365),
  masa_berlaku_hari int CHECK (masa_berlaku_hari BETWEEN 1 AND 730),
  harga bigint NOT NULL CHECK (harga >= 0),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  CHECK ((tipe='paket' AND jumlah_pertemuan IS NOT NULL AND masa_berlaku_hari IS NOT NULL)
      OR (tipe='spp' AND jumlah_pertemuan IS NULL AND masa_berlaku_hari IS NULL))
);

-- Paket yang dibeli seorang murid. Nama, jumlah, dan harga disalin dari program
-- saat dibeli: mengubah program tidak mengubah paket yang sudah berjalan.
CREATE TABLE paket_murid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  murid_id uuid NOT NULL,
  program_id uuid NOT NULL,
  tipe text NOT NULL CHECK (tipe IN ('paket','spp')),
  nama text NOT NULL,
  total_pertemuan int,
  harga bigint NOT NULL CHECK (harga >= 0),
  mulai date NOT NULL,
  kedaluwarsa date,
  perpanjangan_dari uuid,
  perpanjang_diminta_pada timestamptz,
  dibatalkan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, id, murid_id),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id),
  FOREIGN KEY (lembaga_id, program_id) REFERENCES program(lembaga_id, id),
  FOREIGN KEY (lembaga_id, perpanjangan_dari) REFERENCES paket_murid(lembaga_id, id),
  CHECK ((tipe='paket' AND total_pertemuan IS NOT NULL AND kedaluwarsa IS NOT NULL AND kedaluwarsa >= mulai)
      OR (tipe='spp' AND total_pertemuan IS NULL AND kedaluwarsa IS NULL))
);
CREATE INDEX paket_murid_murid ON paket_murid(lembaga_id, murid_id);
-- Satu pendaftaran SPP aktif per murid per program; satu perpanjangan aktif per paket.
CREATE UNIQUE INDEX paket_murid_satu_spp ON paket_murid(murid_id, program_id) WHERE tipe = 'spp' AND dibatalkan_pada IS NULL;
CREATE UNIQUE INDEX paket_murid_satu_perpanjangan ON paket_murid(perpanjangan_dari) WHERE dibatalkan_pada IS NULL;

CREATE TABLE paket_beku (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  paket_id uuid NOT NULL,
  mulai date NOT NULL,
  selesai date CHECK (selesai IS NULL OR selesai >= mulai),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, paket_id) REFERENCES paket_murid(lembaga_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX paket_beku_satu_terbuka ON paket_beku(paket_id) WHERE selesai IS NULL;

CREATE TABLE jadwal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  tutor_id uuid NOT NULL,
  judul text NOT NULL CHECK (length(judul) BETWEEN 1 AND 120),
  hari smallint NOT NULL CHECK (hari BETWEEN 1 AND 7),
  jam_mulai time NOT NULL,
  durasi_menit int NOT NULL CHECK (durasi_menit BETWEEN 15 AND 480),
  berlaku_mulai date NOT NULL,
  berlaku_sampai date CHECK (berlaku_sampai IS NULL OR berlaku_sampai >= berlaku_mulai),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, tutor_id) REFERENCES keanggotaan(lembaga_id, pengguna_id)
);

CREATE TABLE jadwal_murid (
  lembaga_id uuid NOT NULL,
  jadwal_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  PRIMARY KEY (jadwal_id, murid_id),
  FOREIGN KEY (lembaga_id, jadwal_id) REFERENCES jadwal(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id)
);

-- Sesi = satu pertemuan pada satu tanggal. Dibuat dari jadwal saat pertama kali
-- dibutuhkan (layar Hari Ini, pengingat H-1), atau langsung untuk sesi tambahan.
CREATE TABLE sesi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  jadwal_id uuid,
  tutor_id uuid NOT NULL,
  judul text NOT NULL,
  tanggal date NOT NULL,
  jam_mulai time NOT NULL,
  durasi_menit int NOT NULL CHECK (durasi_menit BETWEEN 15 AND 480),
  pengganti boolean NOT NULL DEFAULT false,
  dibatalkan_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (jadwal_id, tanggal),
  FOREIGN KEY (lembaga_id, jadwal_id) REFERENCES jadwal(lembaga_id, id) ON DELETE SET NULL (jadwal_id),
  FOREIGN KEY (lembaga_id, tutor_id) REFERENCES keanggotaan(lembaga_id, pengguna_id)
);
CREATE INDEX sesi_tanggal ON sesi(lembaga_id, tanggal);

CREATE TABLE sesi_murid (
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  PRIMARY KEY (sesi_id, murid_id),
  UNIQUE (lembaga_id, sesi_id, murid_id),
  FOREIGN KEY (lembaga_id, sesi_id) REFERENCES sesi(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id)
);

CREATE TABLE kehadiran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  paket_id uuid,
  status text NOT NULL CHECK (status IN ('hadir','izin','izin_mendadak','sakit','alpa')),
  dicatat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dicatat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (sesi_id, murid_id),
  FOREIGN KEY (lembaga_id, sesi_id, murid_id) REFERENCES sesi_murid(lembaga_id, sesi_id, murid_id) ON DELETE CASCADE,
  -- Paket yang dipotong harus milik murid yang sama.
  FOREIGN KEY (lembaga_id, paket_id, murid_id) REFERENCES paket_murid(lembaga_id, id, murid_id)
);

CREATE TABLE catatan_sesi (
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  materi text CHECK (materi IS NULL OR length(materi) <= 500),
  capaian text CHECK (capaian IS NULL OR capaian IN ('paham','perlu_latihan','belum')),
  nilai smallint CHECK (nilai IS NULL OR nilai BETWEEN 0 AND 100),
  pr text CHECK (pr IS NULL OR length(pr) <= 500),
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 1000),
  dicatat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sesi_id, murid_id),
  FOREIGN KEY (lembaga_id, sesi_id, murid_id) REFERENCES sesi_murid(lembaga_id, sesi_id, murid_id) ON DELETE CASCADE
);

-- Ledger kuota. Append-only: sisa = SUM(delta). Lihat keputusan 0003.
CREATE TABLE mutasi_kuota (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL,
  paket_id uuid NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('beli','sesi','koreksi')),
  delta int NOT NULL,
  kehadiran_id uuid,
  alasan text CHECK (alasan IS NULL OR length(alasan) <= 300),
  -- Tanpa FK: ON DELETE SET NULL adalah UPDATE, yang ditolak trigger append-only.
  dibuat_oleh uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, paket_id) REFERENCES paket_murid(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, kehadiran_id) REFERENCES kehadiran(lembaga_id, id) ON DELETE CASCADE,
  CHECK (jenis <> 'beli' OR (delta > 0 AND kehadiran_id IS NULL)),
  CHECK (jenis <> 'sesi' OR (kehadiran_id IS NOT NULL AND delta <> 0)),
  CHECK (jenis <> 'koreksi' OR (alasan IS NOT NULL AND delta <> 0))
);
CREATE INDEX mutasi_kuota_paket ON mutasi_kuota(paket_id);
CREATE UNIQUE INDEX mutasi_kuota_satu_beli ON mutasi_kuota(paket_id) WHERE jenis='beli';

-- Fakta tidak diubah. DELETE hanya boleh lewat penghapusan lembaga (demo yang
-- kedaluwarsa, penutupan akun), yang menyalakan les.hapus_lembaga di transaksinya.
CREATE FUNCTION tolak_ubah_fakta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('les.hapus_lembaga', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'FAKTA_APPEND_ONLY: % pada % tidak diizinkan', TG_OP, TG_TABLE_NAME;
END $$;
CREATE TRIGGER mutasi_kuota_append_only BEFORE UPDATE OR DELETE ON mutasi_kuota
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE FUNCTION tolak_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'FAKTA_APPEND_ONLY: TRUNCATE pada % tidak diizinkan', TG_TABLE_NAME; END $$;
CREATE TRIGGER mutasi_kuota_no_truncate BEFORE TRUNCATE ON mutasi_kuota EXECUTE FUNCTION tolak_truncate();

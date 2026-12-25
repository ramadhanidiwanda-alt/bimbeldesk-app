-- Laporan bulanan ke orang tua dan honor tutor.

-- Bila menyala, draf laporan yang tidak ditinjau 48 jam disetujui otomatis.
ALTER TABLE lembaga ADD COLUMN laporan_otomatis boolean NOT NULL DEFAULT false;

CREATE TABLE laporan_bulanan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  murid_id uuid NOT NULL,
  periode text NOT NULL CHECK (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status text NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','disetujui')),
  -- Fakta bulan itu, dibekukan saat draf dibuat ulang terakhir / disetujui.
  data jsonb NOT NULL,
  evaluasi text NOT NULL CHECK (length(evaluasi) <= 3000),
  sumber_evaluasi text NOT NULL CHECK (sumber_evaluasi IN ('ai','templat','manual')),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  disetujui_oleh uuid,
  disetujui_pada timestamptz,
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, murid_id, periode),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id),
  CHECK ((status = 'disetujui') = (disetujui_pada IS NOT NULL))
);

CREATE TABLE pembayaran_honor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tutor_id uuid NOT NULL,
  periode text NOT NULL CHECK (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- Angka dibekukan saat ditandai dibayar: koreksi absen sesudahnya tidak mengubah slip.
  jumlah_sesi int NOT NULL CHECK (jumlah_sesi >= 0),
  tarif bigint NOT NULL CHECK (tarif >= 0),
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  dibayar_pada date NOT NULL,
  dicatat_oleh uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, tutor_id, periode),
  FOREIGN KEY (lembaga_id, tutor_id) REFERENCES keanggotaan(lembaga_id, pengguna_id)
);

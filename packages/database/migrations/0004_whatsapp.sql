-- WhatsApp otomatis lewat GoWA (keputusan 0002). Antrean = tabel ini, diambil
-- worker dengan FOR UPDATE SKIP LOCKED (keputusan 0003, tanpa Valkey).

CREATE TABLE perangkat_wa (
  lembaga_id uuid PRIMARY KEY REFERENCES lembaga(id) ON DELETE CASCADE,
  device_id text NOT NULL UNIQUE CHECK (device_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  status text NOT NULL CHECK (status IN ('menunggu_qr','terhubung','terputus','dilepas')),
  -- Pesan hanya dibuat untuk kejadian SETELAH nomor tersambung (lagi). Diulang
  -- dari nol setiap kali nomor disambungkan ulang setelah dilepas, supaya
  -- menyambungkan nomor tidak memicu banjir pesan lama.
  terhubung_pertama_pada timestamptz,
  terputus_sejak timestamptz,
  terakhir_dicek timestamptz,
  terakhir_kirim timestamptz,
  jeda_berikut_detik int NOT NULL DEFAULT 0,
  -- Penolakan 401/403 beruntun: setelah 3 kali perangkat dianggap terputus,
  -- walau gateway masih melaporkan masuk, supaya antrean tidak terkuras gagal.
  gagal_beruntun int NOT NULL DEFAULT 0,
  diubah_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE templat_pesan (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  pemicu text NOT NULL,
  teks text NOT NULL CHECK (length(teks) BETWEEN 1 AND 1000),
  aktif boolean NOT NULL DEFAULT true,
  PRIMARY KEY (lembaga_id, pemicu)
);

CREATE TABLE kiriman_wa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  -- Kunci idempoten: (pemicu, objek, tanggal/offset). Penjadwal boleh jalan
  -- berulang, terlambat, atau bersamaan; pesan yang sama tidak pernah dibuat dua kali.
  kunci text NOT NULL,
  pemicu text NOT NULL,
  objek_id uuid,
  wali_id uuid,
  tujuan text NOT NULL CHECK (tujuan ~ '^628[0-9]{7,11}$'),
  -- Teks dihitung ulang dari fakta sesaat sebelum dikirim, lalu dibekukan: yang tercatat = yang terkirim.
  teks text NOT NULL CHECK (length(teks) BETWEEN 1 AND 1500),
  status text NOT NULL DEFAULT 'antre' CHECK (status IN ('antre','mengirim','terkirim','gagal','tidak_pasti','batal')),
  alasan text,
  kirim_setelah timestamptz NOT NULL DEFAULT now(),
  -- Lewat dari ini pesan dibatalkan, bukan dikirim terlambat (mis. jadwal besok: 20.00 hari sebelumnya).
  batas_kirim timestamptz NOT NULL,
  percobaan int NOT NULL DEFAULT 0,
  message_id text,
  mulai_kirim_pada timestamptz,
  dikirim_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, kunci),
  FOREIGN KEY (lembaga_id, wali_id) REFERENCES wali(lembaga_id, id)
);
CREATE INDEX kiriman_wa_antre ON kiriman_wa(kirim_setelah) WHERE status = 'antre';
CREATE INDEX kiriman_wa_lembaga ON kiriman_wa(lembaga_id, dibuat_pada DESC);

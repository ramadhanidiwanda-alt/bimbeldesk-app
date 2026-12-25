-- Tryouts: multiple-choice tests that students take from a shared class link,
-- timed per section, scored and ranked automatically.
--
-- Questions live in a reusable bank (bank_soal). A tryout holds its own COPY
-- of each question (tryout_soal), so editing the bank never changes a tryout
-- that students have already taken. Scores are not stored: they are computed
-- from the answers, so correcting an answer key re-scores everyone at once.

CREATE TABLE bank_soal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  mapel text CHECK (mapel IS NULL OR length(mapel) <= 80),
  topik text CHECK (topik IS NULL OR length(topik) <= 120),
  jenjang text CHECK (jenjang IS NULL OR length(jenjang) <= 40),
  teks text NOT NULL CHECK (length(teks) BETWEEN 1 AND 4000),
  -- 2 to 5 options, in order A, B, C, D, E.
  opsi jsonb NOT NULL CHECK (jsonb_typeof(opsi) = 'array' AND jsonb_array_length(opsi) BETWEEN 2 AND 5),
  kunci smallint NOT NULL CHECK (kunci BETWEEN 0 AND 4),
  pembahasan text CHECK (pembahasan IS NULL OR length(pembahasan) <= 4000),
  sumber text NOT NULL CHECK (sumber IN ('manual','excel','ai')),
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diarsipkan_pada timestamptz,
  UNIQUE (lembaga_id, id),
  CHECK (kunci < jsonb_array_length(opsi))
);
CREATE INDEX bank_soal_lembaga ON bank_soal(lembaga_id, mapel, topik) WHERE diarsipkan_pada IS NULL;

CREATE TABLE tryout (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  judul text NOT NULL CHECK (length(judul) BETWEEN 1 AND 120),
  mapel text CHECK (mapel IS NULL OR length(mapel) <= 80),
  petunjuk text CHECK (petunjuk IS NULL OR length(petunjuk) <= 1000),
  status text NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','dibuka','ditutup')),
  -- The class link /t/<token>. Rotating it kills the old link.
  token text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  acak_soal boolean NOT NULL DEFAULT true,
  acak_opsi boolean NOT NULL DEFAULT false,
  -- When a student sees their score: right after finishing, after the tryout closes, or never.
  tampil_hasil text NOT NULL DEFAULT 'setelah_ditutup' CHECK (tampil_hasil IN ('langsung','setelah_ditutup','tidak')),
  tampil_pembahasan boolean NOT NULL DEFAULT true,
  -- Points per answer: UTBK-style tests use e.g. 4 / -1 / 0.
  poin_benar int NOT NULL DEFAULT 1 CHECK (poin_benar BETWEEN 1 AND 100),
  poin_salah int NOT NULL DEFAULT 0 CHECK (poin_salah BETWEEN -100 AND 0),
  poin_kosong int NOT NULL DEFAULT 0 CHECK (poin_kosong BETWEEN -100 AND 0),
  dibuka_pada timestamptz,
  ditutup_pada timestamptz,
  -- Results shared with guardians (portal + WhatsApp).
  hasil_dibagikan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id)
);
CREATE INDEX tryout_lembaga ON tryout(lembaga_id, dibuat_pada DESC);

-- Sections (subtests), taken in order, each with its own timer. A plain tryout has one.
CREATE TABLE tryout_bagian (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tryout_id uuid NOT NULL,
  urutan smallint NOT NULL CHECK (urutan BETWEEN 0 AND 19),
  judul text NOT NULL CHECK (length(judul) BETWEEN 1 AND 80),
  durasi_menit int NOT NULL CHECK (durasi_menit BETWEEN 1 AND 300),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, tryout_id, id),
  UNIQUE (tryout_id, urutan) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (lembaga_id, tryout_id) REFERENCES tryout(lembaga_id, id) ON DELETE CASCADE
);

CREATE TABLE tryout_soal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tryout_id uuid NOT NULL,
  bagian_id uuid NOT NULL,
  urutan int NOT NULL CHECK (urutan >= 0),
  asal_soal_id uuid,
  teks text NOT NULL CHECK (length(teks) BETWEEN 1 AND 4000),
  opsi jsonb NOT NULL CHECK (jsonb_typeof(opsi) = 'array' AND jsonb_array_length(opsi) BETWEEN 2 AND 5),
  kunci smallint NOT NULL CHECK (kunci BETWEEN 0 AND 4),
  pembahasan text CHECK (pembahasan IS NULL OR length(pembahasan) <= 4000),
  topik text CHECK (topik IS NULL OR length(topik) <= 120),
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, tryout_id, id),
  CHECK (kunci < jsonb_array_length(opsi)),
  FOREIGN KEY (lembaga_id, tryout_id, bagian_id) REFERENCES tryout_bagian(lembaga_id, tryout_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, asal_soal_id) REFERENCES bank_soal(lembaga_id, id) ON DELETE SET NULL (asal_soal_id)
);
CREATE INDEX tryout_soal_bagian ON tryout_soal(bagian_id, urutan);

CREATE TABLE tryout_peserta (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  tryout_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  -- sha256 of the key the student's browser holds after picking their name: one device per name
  -- until a teacher resets it. The raw key is never stored.
  kunci_hash text CHECK (kunci_hash IS NULL OR kunci_hash ~ '^[0-9a-f]{64}$'),
  mulai_pada timestamptz,
  -- Current section (index into tryout_bagian.urutan) and when it started.
  bagian_ke smallint NOT NULL DEFAULT 0,
  bagian_mulai_pada timestamptz,
  selesai_pada timestamptz,
  -- Question and option order for this student: {"soal":[id...],"opsi":{id:[original index...]}}.
  urutan jsonb,
  UNIQUE (lembaga_id, id),
  UNIQUE (lembaga_id, tryout_id, id),
  UNIQUE (tryout_id, murid_id),
  FOREIGN KEY (lembaga_id, tryout_id) REFERENCES tryout(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id),
  CHECK (selesai_pada IS NULL OR mulai_pada IS NOT NULL)
);
CREATE INDEX tryout_peserta_murid ON tryout_peserta(lembaga_id, murid_id);

CREATE TABLE tryout_jawaban (
  lembaga_id uuid NOT NULL,
  tryout_id uuid NOT NULL,
  peserta_id uuid NOT NULL,
  soal_id uuid NOT NULL,
  -- Original option index (not the shuffled position); NULL = answer cleared.
  pilihan smallint CHECK (pilihan IS NULL OR pilihan BETWEEN 0 AND 4),
  dijawab_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (peserta_id, soal_id),
  FOREIGN KEY (lembaga_id, tryout_id, peserta_id) REFERENCES tryout_peserta(lembaga_id, tryout_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, tryout_id, soal_id) REFERENCES tryout_soal(lembaga_id, tryout_id, id) ON DELETE CASCADE
);
CREATE INDEX tryout_jawaban_soal ON tryout_jawaban(soal_id);

-- One row per AI request, for the daily per-institution quota (the API key is shared).
CREATE TABLE pemakaian_ai (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  pengguna_id uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  jenis text NOT NULL CHECK (jenis IN ('buat','rapikan','pembahasan')),
  berhasil boolean NOT NULL,
  pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pemakaian_ai_lembaga ON pemakaian_ai(lembaga_id, pada);

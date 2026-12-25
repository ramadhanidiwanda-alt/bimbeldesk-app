-- Grades and report cards for school teachers (decision 0007).
-- A grade is a fact, typed once. Averages, weights, final grade, predicate and completeness are
-- derived in packages/shared/src/nilai.ts and never stored, except inside a published report card,
-- which is a frozen copy on purpose.

-- The institution signed up as a school teacher: the app opens on Grades and does not lead through
-- packages and invoices. A separate flag rather than a third `mode`, because `mode` decides team
-- and honorarium rules in many places and a teacher needs exactly those of 'privat'.
ALTER TABLE lembaga ADD COLUMN guru_sekolah boolean NOT NULL DEFAULT false;

CREATE TABLE kelas_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 80),
  -- '2026/2027'
  tahun_ajaran text NOT NULL CHECK (tahun_ajaran ~ '^\d{4}/\d{4}$'),
  semester smallint NOT NULL CHECK (semester IN (1,2)),
  tingkat text CHECK (length(tingkat) BETWEEN 1 AND 40),
  -- Printed on the report card: the school's name (empty = the institution's name) and who signs.
  sekolah text CHECK (length(sekolah) BETWEEN 1 AND 120),
  wali_kelas text CHECK (length(wali_kelas) BETWEEN 1 AND 120),
  -- Lowest final grade for A, B and C; below C is D.
  ambang_a smallint NOT NULL DEFAULT 90,
  ambang_b smallint NOT NULL DEFAULT 80,
  ambang_c smallint NOT NULL DEFAULT 70,
  -- maks_kkm: a remedial grade counts up to the passing grade. penuh: it counts in full.
  -- Either way it never makes a result worse, and both numbers are kept.
  aturan_remedial text NOT NULL DEFAULT 'maks_kkm' CHECK (aturan_remedial IN ('maks_kkm','penuh')),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  CHECK (ambang_c > 0 AND ambang_b > ambang_c AND ambang_a > ambang_b AND ambang_a <= 100),
  UNIQUE (lembaga_id, id)
);

-- Which tutors may work in the class. The owner and admins always may.
CREATE TABLE kelas_nilai_tutor (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  kelas_id uuid NOT NULL,
  pengguna_id uuid NOT NULL,
  PRIMARY KEY (kelas_id, pengguna_id),
  FOREIGN KEY (lembaga_id, kelas_id) REFERENCES kelas_nilai(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, pengguna_id) REFERENCES keanggotaan(lembaga_id, pengguna_id) ON DELETE CASCADE
);

-- The class's own roster: not `murid`, so no guardian or WhatsApp number is needed and it does not
-- count against the plan's student cap. Linking to a murid shows the report on the parent page.
CREATE TABLE siswa_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  kelas_id uuid NOT NULL,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 120),
  nis text CHECK (length(nis) BETWEEN 1 AND 30),
  nisn text CHECK (length(nisn) BETWEEN 1 AND 30),
  murid_id uuid,
  urutan int NOT NULL,
  -- Taken off the roster. A student with grades is kept, because the grades and reports are facts.
  keluar_pada timestamptz,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, kelas_id) REFERENCES kelas_nilai(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id)
);
CREATE INDEX siswa_nilai_kelas_idx ON siswa_nilai(kelas_id, urutan);
CREATE UNIQUE INDEX siswa_nilai_murid_uq ON siswa_nilai(kelas_id, murid_id) WHERE murid_id IS NOT NULL AND keluar_pada IS NULL;
CREATE INDEX siswa_nilai_murid_idx ON siswa_nilai(lembaga_id, murid_id) WHERE murid_id IS NOT NULL;

CREATE TABLE mapel_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  kelas_id uuid NOT NULL,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 80),
  -- Passing grade (KKM or KKTP), on the 0 to 100 scale.
  kkm numeric(5,2) NOT NULL CHECK (kkm BETWEEN 0 AND 100),
  urutan int NOT NULL,
  dihapus_pada timestamptz,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, kelas_id) REFERENCES kelas_nilai(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX mapel_nilai_kelas_idx ON mapel_nilai(kelas_id, urutan);

CREATE TABLE komponen_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  mapel_id uuid NOT NULL,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 60),
  bobot numeric(5,2) NOT NULL CHECK (bobot BETWEEN 0 AND 100),
  -- Counts towards the report. The weights of these must total 100 before publishing.
  dihitung boolean NOT NULL DEFAULT true,
  urutan int NOT NULL,
  dihapus_pada timestamptz,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, mapel_id) REFERENCES mapel_nilai(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX komponen_nilai_mapel_idx ON komponen_nilai(mapel_id, urutan);

CREATE TABLE penilaian (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  komponen_id uuid NOT NULL,
  nama text NOT NULL CHECK (length(nama) BETWEEN 1 AND 60),
  tanggal date,
  maks numeric(6,2) NOT NULL DEFAULT 100 CHECK (maks BETWEEN 1 AND 1000),
  -- Taken in from a tryout (graded 0 to 100).
  tryout_id uuid,
  urutan int NOT NULL,
  dihapus_pada timestamptz,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, komponen_id) REFERENCES komponen_nilai(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, tryout_id) REFERENCES tryout(lembaga_id, id) ON DELETE SET NULL (tryout_id)
);
CREATE INDEX penilaian_komponen_idx ON penilaian(komponen_id, urutan);

-- One cell of the grid. An empty grade is NULL (or no row), never zero. `versi` lets two people edit
-- the same class: a save names the version it saw and is refused when the cell moved on since.
CREATE TABLE nilai (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  penilaian_id uuid NOT NULL,
  siswa_id uuid NOT NULL,
  nilai numeric(6,2) CHECK (nilai >= 0),
  remedial numeric(6,2) CHECK (remedial >= 0),
  versi int NOT NULL DEFAULT 1,
  PRIMARY KEY (penilaian_id, siswa_id),
  CHECK (remedial IS NULL OR nilai IS NOT NULL),
  FOREIGN KEY (lembaga_id, penilaian_id) REFERENCES penilaian(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX nilai_siswa_idx ON nilai(siswa_id);

-- Who changed which grade, when, from what to what.
CREATE TABLE riwayat_nilai (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  penilaian_id uuid NOT NULL,
  siswa_id uuid NOT NULL,
  nilai_lama numeric(6,2), nilai_baru numeric(6,2),
  remedial_lama numeric(6,2), remedial_baru numeric(6,2),
  sumber text NOT NULL CHECK (sumber IN ('ketik','impor','tryout')),
  -- No foreign key: an account may be removed later and this row may not change. Name kept as text.
  pengguna_id uuid,
  pengguna_nama text,
  pada timestamptz NOT NULL,
  FOREIGN KEY (lembaga_id, penilaian_id) REFERENCES penilaian(lembaga_id, id),
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id)
);
CREATE INDEX riwayat_nilai_penilaian_idx ON riwayat_nilai(penilaian_id, id DESC);
CREATE INDEX riwayat_nilai_siswa_idx ON riwayat_nilai(siswa_id);
CREATE TRIGGER riwayat_nilai_append_only BEFORE UPDATE OR DELETE ON riwayat_nilai
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER riwayat_nilai_no_truncate BEFORE TRUNCATE ON riwayat_nilai EXECUTE FUNCTION tolak_truncate();

-- What the report card says besides grades: conduct, absences, extracurriculars, the homeroom note.
CREATE TABLE catatan_rapor (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  siswa_id uuid PRIMARY KEY,
  sikap_predikat text CHECK (sikap_predikat IN ('A','B','C','D')),
  sikap_deskripsi text CHECK (length(sikap_deskripsi) BETWEEN 1 AND 600),
  sakit smallint CHECK (sakit BETWEEN 0 AND 366),
  izin smallint CHECK (izin BETWEEN 0 AND 366),
  alpa smallint CHECK (alpa BETWEEN 0 AND 366),
  -- [{nama, keterangan}]
  ekskul jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(ekskul) = 'array'),
  catatan text CHECK (length(catatan) BETWEEN 1 AND 1000),
  versi int NOT NULL DEFAULT 1,
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id) ON DELETE CASCADE
);

-- A description the teacher wrote or accepted for one subject. No row: the template text is used.
CREATE TABLE deskripsi_rapor (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL,
  mapel_id uuid NOT NULL,
  teks text NOT NULL CHECK (length(teks) BETWEEN 1 AND 1000),
  PRIMARY KEY (siswa_id, mapel_id),
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, mapel_id) REFERENCES mapel_nilai(lembaga_id, id) ON DELETE CASCADE
);

-- Published report cards. `isi` is the whole printed content, frozen. A change is a new revision.
CREATE TABLE rapor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL,
  revisi int NOT NULL CHECK (revisi >= 1),
  isi jsonb NOT NULL,
  -- No foreign key, for the same reason as in riwayat_nilai.
  diterbitkan_oleh uuid,
  diterbitkan_pada timestamptz NOT NULL,
  UNIQUE (lembaga_id, id),
  UNIQUE (siswa_id, revisi),
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id)
);
CREATE TRIGGER rapor_append_only BEFORE UPDATE OR DELETE ON rapor
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER rapor_no_truncate BEFORE TRUNCATE ON rapor EXECUTE FUNCTION tolak_truncate();

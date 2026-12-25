-- Getting new students: a public institution page with a registration form (/b/<slug>),
-- public tryouts as a lead magnet, the list of prospective students (calon murid) and
-- guardian testimonials shown on the public page.
--
-- Prospects are personal data (UU PDP): only the child's name, grade, guardian name and
-- WhatsApp number, nothing else, and only the institution's owner and admins see them.

-- ---------- Public page ----------
-- Off until the owner switches it on; the slug is the address (/b/<slug>), unique across institutions.
ALTER TABLE lembaga
  ADD COLUMN halaman_aktif boolean NOT NULL DEFAULT false,
  ADD COLUMN halaman_slug text CHECK (halaman_slug IS NULL OR halaman_slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  ADD COLUMN halaman_deskripsi text CHECK (halaman_deskripsi IS NULL OR length(halaman_deskripsi) <= 1000),
  -- The public WhatsApp number for the contact button: not kontak_msisdn, which is the owner's private number.
  ADD COLUMN halaman_wa text CHECK (halaman_wa IS NULL OR halaman_wa ~ '^628[0-9]{7,11}$'),
  ADD COLUMN halaman_harga boolean NOT NULL DEFAULT false,
  ADD COLUMN halaman_jadwal boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT lembaga_halaman_perlu_slug CHECK (NOT halaman_aktif OR halaman_slug IS NOT NULL);
CREATE UNIQUE INDEX lembaga_halaman_slug_uq ON lembaga(halaman_slug);

-- ---------- Prospective students ----------
CREATE TABLE calon_murid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  nama_anak text NOT NULL CHECK (length(nama_anak) BETWEEN 1 AND 120),
  jenjang text CHECK (jenjang IS NULL OR length(jenjang) <= 40),
  nama_wali text CHECK (nama_wali IS NULL OR length(nama_wali) <= 120),
  msisdn text NOT NULL CHECK (msisdn ~ '^628[0-9]{7,11}$'),
  program_id uuid,
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 1000),
  -- Where the prospect came from: the public page, a public tryout, or typed in by staff.
  sumber text NOT NULL CHECK (sumber IN ('halaman','tryout','manual')),
  tryout_id uuid,
  status text NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','dihubungi','uji_coba','bergabung','tidak_lanjut')),
  -- The student made from this prospect ("Jadikan murid").
  murid_id uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, program_id) REFERENCES program(lembaga_id, id) ON DELETE SET NULL (program_id),
  FOREIGN KEY (lembaga_id, tryout_id) REFERENCES tryout(lembaga_id, id) ON DELETE SET NULL (tryout_id),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id) ON DELETE SET NULL (murid_id)
);
CREATE INDEX calon_murid_lembaga ON calon_murid(lembaga_id, dibuat_pada DESC);
CREATE INDEX calon_murid_msisdn ON calon_murid(lembaga_id, msisdn);

-- ---------- Public tryouts ----------
-- Anyone with the link registers (name, WhatsApp, grade) and becomes a prospect; their attempt
-- is a tryout_peserta row that points at the prospect instead of a student.
ALTER TABLE tryout ADD COLUMN terbuka_umum boolean NOT NULL DEFAULT false;
ALTER TABLE tryout_peserta
  ALTER COLUMN murid_id DROP NOT NULL,
  ADD COLUMN calon_murid_id uuid,
  ADD CONSTRAINT tryout_peserta_satu_orang CHECK ((murid_id IS NULL) <> (calon_murid_id IS NULL)),
  ADD CONSTRAINT tryout_peserta_calon_fk FOREIGN KEY (lembaga_id, calon_murid_id) REFERENCES calon_murid(lembaga_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT tryout_peserta_calon_uq UNIQUE (tryout_id, calon_murid_id);

-- ---------- Testimonials ----------
-- One per guardian, written in the parent portal. Hidden until the owner approves it; editing it
-- sends it back for approval.
CREATE TABLE testimoni (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  wali_id uuid NOT NULL,
  nama_tampil text NOT NULL CHECK (length(nama_tampil) BETWEEN 1 AND 60),
  isi text NOT NULL CHECK (length(isi) BETWEEN 10 AND 500),
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','tampil','disembunyikan')),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  UNIQUE (wali_id),
  FOREIGN KEY (lembaga_id, wali_id) REFERENCES wali(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX testimoni_lembaga ON testimoni(lembaga_id, status, diubah_pada DESC);

-- Session activity notes with photos, and students' birth dates.
--
-- kegiatan_sesi: one short class note per session, written by the tutor on the attendance
-- screen and shown to the parents of the children who took part (parent portal, "Activity").
-- dibuat_pada is when the activity was first written; the optional WhatsApp notice
-- ("today's activity note is ready") is counted from it.
--
-- foto_kegiatan: up to three photos per session, compressed in the browser. Stored in the
-- database (bytea, at most 1 MB) like question images (0010), so they share the same backup.
-- They are never served from a guessable public URL: staff read them with their session, and
-- parents only through their own portal token for a session their child took part in.
-- A wrong photo may be deleted; photos are not facts in the sense of decision 0003.

CREATE TABLE kegiatan_sesi (
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 1000),
  dicatat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sesi_id),
  UNIQUE (lembaga_id, sesi_id),
  FOREIGN KEY (lembaga_id, sesi_id) REFERENCES sesi(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX kegiatan_sesi_lembaga ON kegiatan_sesi(lembaga_id, dibuat_pada DESC);

CREATE TABLE foto_kegiatan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  isi bytea NOT NULL CHECK (octet_length(isi) BETWEEN 1 AND 1048576),
  diunggah_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  diunggah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, sesi_id) REFERENCES kegiatan_sesi(lembaga_id, sesi_id) ON DELETE CASCADE
);
CREATE INDEX foto_kegiatan_sesi ON foto_kegiatan(lembaga_id, sesi_id, diunggah_pada);

-- Optional birth date, for the birthday greeting and the "Birthdays today" card.
ALTER TABLE murid ADD COLUMN tanggal_lahir date
  CHECK (tanggal_lahir IS NULL OR tanggal_lahir BETWEEN DATE '1900-01-01' AND DATE '2100-12-31');

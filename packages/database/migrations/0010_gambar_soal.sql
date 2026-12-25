-- Question images. Referenced inline in question text, options or explanations as
-- [gambar:<uuid>]. Stored in the database (bytea, at most 1 MB) so they share the
-- same backup. Never edited or deleted: questions copied from the bank or from a
-- duplicated tryout keep pointing at the same image.
CREATE TABLE gambar_soal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  isi bytea NOT NULL CHECK (octet_length(isi) BETWEEN 1 AND 1048576),
  diunggah_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  diunggah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id)
);
CREATE INDEX gambar_soal_lembaga ON gambar_soal(lembaga_id, diunggah_pada);

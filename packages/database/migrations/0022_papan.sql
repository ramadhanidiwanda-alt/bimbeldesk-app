-- Whiteboards (papan): a tutor writes with a pen or finger over blank pages or over tryout
-- questions, and students follow live from a link (/p/<token>) without an account.
--
-- A board holds its own COPY of the questions it was made from (halaman), like a tryout holds
-- copies of bank questions: editing or deleting the tryout later never changes a board.
-- The strokes (coretan) are working state, not facts: the API keeps the live board in memory
-- and writes this row a moment after the last change, so a restart keeps what was drawn.
--
--   halaman        [{"jenis":"kosong"} | {"jenis":"soal","nomor":1,"teks":"...","opsi":["..",".."]}]
--   coretan        one array of strokes per page, same length as halaman
--   halaman_aktif  the page students currently see

CREATE TABLE papan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  judul text NOT NULL CHECK (length(judul) BETWEEN 1 AND 120),
  -- The student link /p/<token>.
  token text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  tryout_id uuid,
  halaman jsonb NOT NULL CHECK (jsonb_typeof(halaman) = 'array' AND jsonb_array_length(halaman) BETWEEN 1 AND 200),
  coretan jsonb NOT NULL CHECK (jsonb_typeof(coretan) = 'array'),
  halaman_aktif integer NOT NULL DEFAULT 0 CHECK (halaman_aktif >= 0),
  dibuat_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, tryout_id) REFERENCES tryout(lembaga_id, id) ON DELETE SET NULL (tryout_id)
);
CREATE INDEX papan_lembaga ON papan(lembaga_id, diubah_pada DESC);

-- Activity photos move to object storage (Cloudflare R2).
--
-- Photos grow far faster than everything else (several per session, every day), and keeping them
-- as bytea made the database and every daily dump grow with them. From now on a photo row holds
-- either its bytes (isi, the old way, and still the way when R2 is not configured, as in tests)
-- or the key of its object in the media bucket (kunci_r2), never both. The worker moves old rows
-- to R2 a few at a time. Photos are still served only through the API, with the same checks.
--
-- hapus_r2: objects to delete from R2. A trigger queues the key whenever a photo row disappears,
-- whatever the cause (deleting the photo, a session, a demo or a whole institution through
-- ON DELETE CASCADE), so no object is left behind. The worker drains it; deleting is idempotent.

ALTER TABLE foto_kegiatan ADD COLUMN kunci_r2 text
  CHECK (kunci_r2 IS NULL OR kunci_r2 ~ '^[A-Za-z0-9][A-Za-z0-9/._-]{0,199}$');
ALTER TABLE foto_kegiatan ALTER COLUMN isi DROP NOT NULL;
ALTER TABLE foto_kegiatan ADD CONSTRAINT foto_kegiatan_satu_tempat CHECK ((isi IS NULL) <> (kunci_r2 IS NULL));
CREATE INDEX foto_kegiatan_belum_r2 ON foto_kegiatan(diunggah_pada) WHERE kunci_r2 IS NULL;

CREATE TABLE hapus_r2 (
  kunci text PRIMARY KEY,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  percobaan int NOT NULL DEFAULT 0,
  galat text
);

CREATE FUNCTION antre_hapus_r2() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO hapus_r2(kunci) VALUES (OLD.kunci_r2) ON CONFLICT (kunci) DO NOTHING;
  RETURN OLD;
END $$;

CREATE TRIGGER foto_kegiatan_hapus_r2 AFTER DELETE ON foto_kegiatan
  FOR EACH ROW WHEN (OLD.kunci_r2 IS NOT NULL) EXECUTE FUNCTION antre_hapus_r2();

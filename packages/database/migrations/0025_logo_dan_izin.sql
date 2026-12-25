-- Two features for parents.
--
-- 1. The institution's own logo (a Pro extra, decision 0006). One current logo per institution,
--    stored in the database like question images (0010) so it shares the backup. Replacing it
--    writes a new `versi`, which is part of the image URL: browsers may cache an image forever
--    and still see a new logo at once. Only raster images: an SVG could carry script.
CREATE TABLE logo_lembaga (
  lembaga_id uuid PRIMARY KEY REFERENCES lembaga(id) ON DELETE CASCADE,
  versi uuid NOT NULL DEFAULT gen_random_uuid(),
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  isi bytea NOT NULL CHECK (octet_length(isi) BETWEEN 1 AND 524288),
  diunggah_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  diunggah_pada timestamptz NOT NULL DEFAULT now()
);

-- 2. A guardian asks, from the parent page, for their child to be excused from an upcoming
--    session ("izin tidak masuk"). The request is a fact of its own (decision 0003): it never
--    records attendance and never touches quota. Staff see it, record attendance themselves
--    (the attendance screen suggests "excused"), may offer a make-up session, then mark the
--    request handled. Only `ditangani_*` is ever written after the insert, once.
CREATE TABLE izin_wali (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  sesi_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  wali_id uuid NOT NULL,
  alasan text NOT NULL CHECK (length(alasan) BETWEEN 1 AND 300),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  ditangani_pada timestamptz,
  ditangani_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  UNIQUE (lembaga_id, id),
  UNIQUE (sesi_id, murid_id),
  -- The session row is kept by ubahJadwal while a request points at it (jadwal.ts); the cascade
  -- only runs when the whole institution is deleted.
  FOREIGN KEY (lembaga_id, sesi_id, murid_id) REFERENCES sesi_murid(lembaga_id, sesi_id, murid_id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, wali_id) REFERENCES wali(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX izin_wali_terbuka ON izin_wali(lembaga_id, dibuat_pada) WHERE ditangani_pada IS NULL;

CREATE FUNCTION jaga_izin_wali() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lembaga_id IS DISTINCT FROM OLD.lembaga_id OR NEW.sesi_id IS DISTINCT FROM OLD.sesi_id OR NEW.murid_id IS DISTINCT FROM OLD.murid_id
     OR NEW.wali_id IS DISTINCT FROM OLD.wali_id OR NEW.alasan IS DISTINCT FROM OLD.alasan OR NEW.dibuat_pada IS DISTINCT FROM OLD.dibuat_pada
     OR OLD.ditangani_pada IS NOT NULL THEN
    RAISE EXCEPTION 'izin_wali is append-only: only an open request may be marked handled';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER izin_wali_append_only BEFORE UPDATE ON izin_wali FOR EACH ROW EXECUTE FUNCTION jaga_izin_wali();

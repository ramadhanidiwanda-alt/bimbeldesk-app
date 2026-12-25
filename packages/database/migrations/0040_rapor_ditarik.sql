-- Whose parent page a published report card belongs to is part of what was published. It used to be
-- read from the roster's current link, so linking the row to another murid showed the previous
-- child's report to the new guardian.
ALTER TABLE rapor ADD COLUMN murid_id uuid;
ALTER TABLE rapor ADD FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id);
-- The one exception to append-only, for rows written before the column existed.
ALTER TABLE rapor DISABLE TRIGGER rapor_append_only;
UPDATE rapor r SET murid_id = s.murid_id FROM siswa_nilai s WHERE s.lembaga_id = r.lembaga_id AND s.id = r.siswa_id AND s.murid_id IS NOT NULL;
ALTER TABLE rapor ENABLE TRIGGER rapor_append_only;
CREATE INDEX rapor_murid_idx ON rapor(lembaga_id, murid_id) WHERE murid_id IS NOT NULL;

-- Taking a published report card back. A fact of its own, because `rapor` never changes: every
-- revision up to and including `sampai_revisi` is off the parent page. Publishing again makes a
-- higher revision, which is visible.
CREATE TABLE rapor_ditarik (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  siswa_id uuid NOT NULL,
  sampai_revisi int NOT NULL CHECK (sampai_revisi >= 1),
  -- tarik: withdrawn by hand. keluar: the student was taken off the roster.
  sebab text NOT NULL CHECK (sebab IN ('tarik','keluar')),
  -- No foreign key: an account may be removed later and this row may not change. Name kept as text.
  pengguna_id uuid,
  pengguna_nama text,
  pada timestamptz NOT NULL,
  UNIQUE (siswa_id, sampai_revisi),
  FOREIGN KEY (lembaga_id, siswa_id) REFERENCES siswa_nilai(lembaga_id, id)
);
CREATE TRIGGER rapor_ditarik_append_only BEFORE UPDATE OR DELETE ON rapor_ditarik
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER rapor_ditarik_no_truncate BEFORE TRUNCATE ON rapor_ditarik EXECUTE FUNCTION tolak_truncate();
-- Students taken off the roster before this rule: the same applies to them.
INSERT INTO rapor_ditarik(lembaga_id, siswa_id, sampai_revisi, sebab, pada)
  SELECT s.lembaga_id, s.id, max(r.revisi), 'keluar', s.keluar_pada FROM siswa_nilai s JOIN rapor r ON r.lembaga_id = s.lembaga_id AND r.siswa_id = s.id
  WHERE s.keluar_pada IS NOT NULL GROUP BY s.lembaga_id, s.id, s.keluar_pada;

-- The owner in control: national holidays, class capacity with a waiting list, and why students stop.
--
--   lembaga.libur_nasional   what generating sessions from weekly classes does on an Indonesian national
--                            holiday or cuti bersama (list in packages/modules/src/libur.ts):
--                            'tandai' = create the session and flag it, staff decide whether to cancel it;
--                            'lewati' = do not create it. Sessions that already exist are never touched.
--   jadwal.kapasitas         seats in a weekly class; NULL = no limit beyond the usual 40.
--   daftar_tunggu            students waiting for a seat in a weekly class. A row is closed (selesai_pada)
--                            when the student is moved in or taken off the list; it is never deleted.
--   murid_berhenti           append-only fact: a student was switched off, with an optional reason.
--                            The trends page counts students who stopped per month from it.

ALTER TABLE lembaga ADD COLUMN libur_nasional text NOT NULL DEFAULT 'tandai' CHECK (libur_nasional IN ('tandai','lewati'));

ALTER TABLE jadwal ADD COLUMN kapasitas int CHECK (kapasitas IS NULL OR kapasitas BETWEEN 1 AND 40);

CREATE TABLE daftar_tunggu (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  jadwal_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  dibuat_oleh uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  selesai_pada timestamptz,
  hasil text CHECK (hasil IS NULL OR hasil IN ('masuk','batal')),
  UNIQUE (lembaga_id, id),
  -- Composite keys cascade so deleting an institution (les.hapus_lembaga) needs no extra step.
  FOREIGN KEY (lembaga_id, jadwal_id) REFERENCES jadwal(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id) ON DELETE CASCADE,
  CHECK ((selesai_pada IS NULL) = (hasil IS NULL))
);
-- One open place per student per class.
CREATE UNIQUE INDEX daftar_tunggu_satu_terbuka ON daftar_tunggu(jadwal_id, murid_id) WHERE selesai_pada IS NULL;
CREATE INDEX daftar_tunggu_jadwal ON daftar_tunggu(lembaga_id, jadwal_id, dibuat_pada) WHERE selesai_pada IS NULL;

CREATE TABLE murid_berhenti (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  murid_id uuid NOT NULL,
  alasan text CHECK (alasan IS NULL OR alasan IN ('lulus','pindah','biaya','jadwal','hasil','lainnya')),
  catatan text CHECK (catatan IS NULL OR length(catatan) <= 300),
  dicatat_oleh uuid,
  dicatat_pada timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX murid_berhenti_lembaga ON murid_berhenti(lembaga_id, dicatat_pada);
CREATE TRIGGER murid_berhenti_append_only BEFORE UPDATE OR DELETE ON murid_berhenti
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER murid_berhenti_no_truncate BEFORE TRUNCATE ON murid_berhenti EXECUTE FUNCTION tolak_truncate();

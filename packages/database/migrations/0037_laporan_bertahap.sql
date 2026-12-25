-- Report drafts are written in slices of limited time, because one AI paragraph can take most of a minute.

-- Automatic drafts that are not finished. Drafts start on days 1-3 of the month; a row here is what lets
-- the worker finish them later, also after day 3. Deleted when every student has a draft.
CREATE TABLE laporan_tertunda (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  periode text NOT NULL CHECK (periode ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- The AI failed for a whole slice: the rest gets the standard text instead of waiting on it again.
  tanpa_ai boolean NOT NULL DEFAULT false,
  PRIMARY KEY (lembaga_id, periode)
);

-- Who is writing this student's draft right now, so that two runs never pay for the same paragraph.
-- A lease, not a database lock: a lock would hold a connection during the model call. A run that died
-- leaves its row behind; it no longer counts after `sampai`.
CREATE TABLE laporan_ditulis (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  murid_id uuid NOT NULL,
  periode text NOT NULL,
  penulis uuid NOT NULL,
  sampai timestamptz NOT NULL,
  PRIMARY KEY (lembaga_id, murid_id, periode),
  FOREIGN KEY (lembaga_id, murid_id) REFERENCES murid(lembaga_id, id) ON DELETE CASCADE
);

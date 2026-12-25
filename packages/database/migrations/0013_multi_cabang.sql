-- Multi-branch: one account may belong to several institutions (each branch is its own
-- institution). The session now records which institution is active, so switching branch
-- is an update of the session row and every request still runs against exactly one
-- institution (ctx.lembagaId). A second membership is only ever created by an owner for
-- a branch they own (see packages/modules/src/cabang.ts and tambahAnggota).

DROP INDEX keanggotaan_satu_lembaga;
CREATE INDEX keanggotaan_pengguna ON keanggotaan(pengguna_id);

-- Until now every user had exactly one membership: existing sessions keep working.
ALTER TABLE sesi_login ADD COLUMN lembaga_id uuid;
UPDATE sesi_login s SET lembaga_id = k.lembaga_id FROM keanggotaan k WHERE k.pengguna_id = s.pengguna_id;
DELETE FROM sesi_login WHERE lembaga_id IS NULL;
ALTER TABLE sesi_login ALTER COLUMN lembaga_id SET NOT NULL;
ALTER TABLE sesi_login ADD CONSTRAINT sesi_login_keanggotaan_fk
  FOREIGN KEY (lembaga_id, pengguna_id) REFERENCES keanggotaan(lembaga_id, pengguna_id) ON DELETE CASCADE;
CREATE INDEX sesi_login_lembaga ON sesi_login(lembaga_id, pengguna_id);

-- The branch opened at the next sign-in.
ALTER TABLE pengguna ADD COLUMN lembaga_terakhir_id uuid REFERENCES lembaga(id) ON DELETE SET NULL;

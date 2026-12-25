-- Ready-made question bank (bank siap pakai): a starter set of original sample questions per
-- level and subject, shipped with the app (packages/modules/src/bank-siap.ts), not stored per
-- institution. An owner copies the ones they want into their own bank_soal, where they become
-- ordinary questions they can edit or remove.
--
-- kode_siap records which starter question a bank row was copied from, so copying the same
-- question twice does not create a duplicate while the first copy is still in the bank.

ALTER TABLE bank_soal DROP CONSTRAINT bank_soal_sumber_check;
ALTER TABLE bank_soal ADD CONSTRAINT bank_soal_sumber_check CHECK (sumber IN ('manual','excel','ai','siap'));

ALTER TABLE bank_soal ADD COLUMN kode_siap text CHECK (kode_siap IS NULL OR kode_siap ~ '^[a-z0-9-]{3,40}$');
CREATE UNIQUE INDEX bank_soal_kode_siap ON bank_soal(lembaga_id, kode_siap) WHERE kode_siap IS NOT NULL AND diarsipkan_pada IS NULL;

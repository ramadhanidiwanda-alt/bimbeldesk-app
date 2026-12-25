-- A new kind of AI use: the description of one subject on a report card (rapor.ts, decision 0007).
-- Only the list of kinds changes: the four from 0017 stay, and what 0034 added to this table
-- (kunci_sendiri and pemakaian_ai_sendiri_bukan_gratis) is not touched.
ALTER TABLE pemakaian_ai DROP CONSTRAINT pemakaian_ai_jenis_check;
ALTER TABLE pemakaian_ai ADD CONSTRAINT pemakaian_ai_jenis_check CHECK (jenis IN ('buat','rapikan','pembahasan','laporan','rapor'));

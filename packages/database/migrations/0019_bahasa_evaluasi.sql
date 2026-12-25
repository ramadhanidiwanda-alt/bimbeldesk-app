-- The language an evaluation paragraph was written in. A new report draft reuses an AI paragraph
-- only when both its data and this language are unchanged, so a draft made again never pays for the
-- same paragraph twice (decision 0006, AI credits), while a change of the guardian language still
-- rewrites it. NULL for paragraphs written before this column: they are always rewritten once.
ALTER TABLE laporan_bulanan ADD COLUMN bahasa_evaluasi text CHECK (bahasa_evaluasi IS NULL OR bahasa_evaluasi IN ('en','id'));

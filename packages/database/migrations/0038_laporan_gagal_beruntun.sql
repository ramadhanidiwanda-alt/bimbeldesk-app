-- One failed paragraph used to put the rest of the month on the standard text. What is carried from one
-- slice to the next is now how many paragraphs failed in a row; any success sets it back to zero.
ALTER TABLE laporan_tertunda DROP COLUMN tanpa_ai;
ALTER TABLE laporan_tertunda ADD COLUMN gagal_beruntun int NOT NULL DEFAULT 0 CHECK (gagal_beruntun >= 0);

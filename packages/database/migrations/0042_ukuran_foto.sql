-- The size of each activity photo, so a plan's storage cap (hak.ts) can be counted without asking R2.
-- Photos already moved to R2 keep NULL (size unknown) and count as nothing.
ALTER TABLE foto_kegiatan ADD COLUMN ukuran int CHECK (ukuran > 0);
UPDATE foto_kegiatan SET ukuran=octet_length(isi) WHERE isi IS NOT NULL;

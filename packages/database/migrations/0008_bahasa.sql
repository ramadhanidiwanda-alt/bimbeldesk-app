-- Language: UI per user (default English), and the language for everything
-- facing guardians (portal, receipts, reports, WhatsApp messages to guardians) per institution
-- (default Indonesian).
ALTER TABLE pengguna ADD COLUMN bahasa text NOT NULL DEFAULT 'en' CHECK (bahasa IN ('en','id'));
ALTER TABLE lembaga ADD COLUMN bahasa_wali text NOT NULL DEFAULT 'id' CHECK (bahasa_wali IN ('en','id'));

-- Templates without custom text follow the language: NULL = use the default text of
-- the applicable language. Switching a template on/off no longer freezes its language.
ALTER TABLE templat_pesan ALTER COLUMN teks DROP NOT NULL;

-- The institution's own AI key (BYOK, decision 0008). The key itself is in rahasia_lembaga (0031).

-- A use on the institution's own key is recorded like any other, but it is neither free (it must not
-- count against the plan's monthly allowance) nor paid with credit.
ALTER TABLE pemakaian_ai ADD COLUMN kunci_sendiri boolean NOT NULL DEFAULT false;
ALTER TABLE pemakaian_ai ADD CONSTRAINT pemakaian_ai_sendiri_bukan_gratis CHECK (NOT (kunci_sendiri AND gratis));

-- The last use of this secret failed for this reason (one of our own codes, never the provider's text).
-- Cleared by the next use that works, or when the secret is saved again. The owner sees it as a notice,
-- because monthly reports are written by the worker with nobody watching.
ALTER TABLE rahasia_lembaga ADD COLUMN galat text CHECK (galat IS NULL OR galat ~ '^[A-Z_]{1,60}$');
ALTER TABLE rahasia_lembaga ADD COLUMN galat_pada timestamptz;
ALTER TABLE rahasia_lembaga ADD CONSTRAINT rahasia_lembaga_galat_berwaktu CHECK ((galat IS NULL) = (galat_pada IS NULL));

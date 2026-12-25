-- Midtrans refused to open a payment page with the keys in force (e.g. a server key without the permission
-- "Snap Checkout: Write"). Checking a key only reads a status, so this shows up at the first payment. Kept
-- for the owner's Settings; NULL again after the next page that opens, or with other keys.
ALTER TABLE gateway_lembaga
  ADD COLUMN halaman_ditolak_pada timestamptz,
  -- kunci = the key was refused (401/403); lain = any other answer than a page.
  ADD COLUMN halaman_ditolak_alasan text CHECK (halaman_ditolak_alasan IN ('kunci','lain')),
  ADD CHECK ((halaman_ditolak_pada IS NULL) = (halaman_ditolak_alasan IS NULL));

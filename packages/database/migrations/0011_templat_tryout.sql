-- The new 'tryout' guardian message starts switched off in every institution
-- that has switched off all of its other guardian messages. A template with no row
-- counts as on, so without this an institution that deliberately silenced guardians
-- (e.g. one holding fictional test data with numbers that may belong to real people)
-- would start messaging them as soon as someone shares tryout results.
INSERT INTO templat_pesan(lembaga_id, pemicu, teks, aktif)
SELECT l.id, 'tryout', NULL, false
FROM lembaga l
WHERE NOT EXISTS (
  SELECT 1 FROM unnest(ARRAY['jadwal_besok','sisa_sedikit','paket_habis','kedaluwarsa_dekat','tagihan_terbit','jatuh_tempo','pembayaran','laporan']) AS p(pemicu)
  WHERE NOT EXISTS (SELECT 1 FROM templat_pesan t WHERE t.lembaga_id = l.id AND t.pemicu = p.pemicu AND NOT t.aktif)
)
ON CONFLICT (lembaga_id, pemicu) DO NOTHING;

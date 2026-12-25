-- Midtrans could not be asked (or held the payment), and a person typed the money in by hand. When
-- Midtrans confirms the payment later, recording it as well would count the money twice, so it becomes
-- a question. The list of reasons only grows: every existing row stays valid.
ALTER TABLE tinjau_online
  DROP CONSTRAINT tinjau_online_alasan_check,
  ADD CONSTRAINT tinjau_online_alasan_check CHECK (alasan IN ('TAGIHAN_LUNAS','MELEBIHI_SISA','TAGIHAN_BATAL','JUMLAH_BEDA','DITAHAN',
    'DANA_KEMBALI','DANA_KEMBALI_SEBAGIAN','BERBALIK','TIDAK_TERPERIKSA','GAGAL_DICATAT','MUNGKIN_SUDAH_DICATAT'));

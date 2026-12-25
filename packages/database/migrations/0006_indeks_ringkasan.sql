-- Indeks untuk endpoint ringkasan (grafik, aktivitas murid, notifikasi, statistik WhatsApp).
CREATE INDEX IF NOT EXISTS kiriman_wa_kirim_setelah ON kiriman_wa(lembaga_id,kirim_setelah);
CREATE INDEX IF NOT EXISTS kiriman_wa_objek ON kiriman_wa(lembaga_id,objek_id);
CREATE INDEX IF NOT EXISTS kehadiran_murid_dicatat ON kehadiran(lembaga_id,murid_id,dicatat_pada DESC);
CREATE INDEX IF NOT EXISTS pembayaran_dibayar_pada ON pembayaran(lembaga_id,dibayar_pada);

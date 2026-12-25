-- Paying BimbelDesk (decision 0006, payments through Midtrans Snap per its §6 as amended on
-- 10 December 2026). All of it is off unless BILLING_ENABLED=true; the tables exist either way.
--
-- Three tables:
--   pesanan              one checkout: who, for which product and amount, and where it stands.
--                        Its status moves (a state machine, see langganan.ts); it is a process
--                        record, not a fact.
--   hak_paket            the facts that grant Pro or the lifetime seat, append-only. The current
--                        plan is derived from them (decision 0003), never stored.
--   notifikasi_midtrans  every verified notification Midtrans sent, append-only, as received.
--
-- Entitlements belong to the OWNER ACCOUNT (pengguna), not to one institution: 0006 sells the
-- lifetime seat to "one owner account", and Pro is what lets that account run more branches, which
-- are separate institutions (decision 0004). An institution's plan is its owner's plan.

CREATE TABLE pesanan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The owner who pays. A paying account is never deleted silently.
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE RESTRICT,
  -- The institution the owner was in when buying. Credit packs are credited to it; for Pro and
  -- the lifetime seat it is context only. Kept (NULL) if that institution is deleted later.
  lembaga_id uuid REFERENCES lembaga(id) ON DELETE SET NULL,
  produk text NOT NULL CHECK (produk IN ('pro_bulanan','pro_tahunan','seumur_hidup','kredit_kecil','kredit_sedang','kredit_besar')),
  -- Rupiah, frozen from the catalogue when the order is made.
  jumlah bigint NOT NULL CHECK (jumlah > 0 AND jumlah <= 100000000),
  -- Pro months or credits, frozen with the price.
  isi jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'menunggu'
    CHECK (status IN ('menunggu','dibayar','kedaluwarsa','dibatalkan','gagal','perlu_tinjau')),
  -- Why an order needs a person (paid but not fulfilled, amounts disagree, money reversed...).
  alasan_tinjau text CHECK (alasan_tinjau IS NULL OR length(alasan_tinjau) <= 80),
  snap_token text CHECK (snap_token IS NULL OR length(snap_token) <= 255),
  redirect_url text CHECK (redirect_url IS NULL OR length(redirect_url) <= 500),
  midtrans_transaksi_id text CHECK (midtrans_transaksi_id IS NULL OR length(midtrans_transaksi_id) <= 100),
  metode_bayar text CHECK (metode_bayar IS NULL OR length(metode_bayar) <= 40),
  -- Last transaction_status read from Midtrans' status API.
  status_midtrans text CHECK (status_midtrans IS NULL OR length(status_midtrans) <= 50),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  -- The Snap page stops taking payment at this time.
  kedaluwarsa_pada timestamptz NOT NULL,
  dibayar_pada timestamptz,
  -- Last time the status API was asked (throttles polling from the return page).
  dicek_pada timestamptz,
  diperbarui_pada timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'dibayar') = (dibayar_pada IS NOT NULL) OR status = 'perlu_tinjau'),
  CHECK ((status = 'perlu_tinjau') = (alasan_tinjau IS NOT NULL))
);
CREATE INDEX pesanan_pengguna ON pesanan(pengguna_id, dibuat_pada DESC);
CREATE INDEX pesanan_lembaga ON pesanan(lembaga_id, dibuat_pada DESC);
CREATE INDEX pesanan_menunggu ON pesanan(kedaluwarsa_pada) WHERE status = 'menunggu';

CREATE TABLE hak_paket (
  id bigserial PRIMARY KEY,
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE RESTRICT,
  jenis text NOT NULL CHECK (jenis IN ('pro','seumur_hidup')),
  -- Pro: the period this grant adds, from the later of the payment time and the end of the Pro
  -- already held. The lifetime seat: from the payment time, with no end.
  mulai timestamptz NOT NULL,
  sampai timestamptz,
  -- The paid order that granted it; NULL only for a grant the operator records by hand.
  pesanan_id uuid UNIQUE REFERENCES pesanan(id) ON DELETE RESTRICT,
  catatan text CHECK (catatan IS NULL OR length(catatan) BETWEEN 1 AND 300),
  pada timestamptz NOT NULL DEFAULT now(),
  CHECK ((jenis = 'pro' AND sampai IS NOT NULL AND sampai > mulai) OR (jenis = 'seumur_hidup' AND sampai IS NULL)),
  CHECK (pesanan_id IS NOT NULL OR catatan IS NOT NULL)
);
CREATE INDEX hak_paket_pengguna ON hak_paket(pengguna_id, jenis);
-- One lifetime seat per account.
CREATE UNIQUE INDEX hak_paket_satu_seumur_hidup ON hak_paket(pengguna_id) WHERE jenis = 'seumur_hidup';
CREATE TRIGGER hak_paket_append_only BEFORE UPDATE OR DELETE ON hak_paket
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER hak_paket_no_truncate BEFORE TRUNCATE ON hak_paket EXECUTE FUNCTION tolak_truncate();

CREATE TABLE notifikasi_midtrans (
  id bigserial PRIMARY KEY,
  -- Midtrans' order_id as sent ("bd-<pesanan id>"); may name no order of ours (a test from the dashboard).
  order_id text NOT NULL CHECK (length(order_id) BETWEEN 1 AND 100),
  pesanan_id uuid REFERENCES pesanan(id) ON DELETE RESTRICT,
  status_code text NOT NULL,
  -- transaction_status as reported. Not covered by the signature: kept for the record only.
  status_dilaporkan text,
  -- The whole body as received (signature included; it proves nothing to anyone without the server key).
  isi jsonb NOT NULL,
  diterima_pada timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifikasi_midtrans_pesanan ON notifikasi_midtrans(pesanan_id, diterima_pada);
CREATE TRIGGER notifikasi_midtrans_append_only BEFORE UPDATE OR DELETE ON notifikasi_midtrans
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER notifikasi_midtrans_no_truncate BEFORE TRUNCATE ON notifikasi_midtrans EXECUTE FUNCTION tolak_truncate();

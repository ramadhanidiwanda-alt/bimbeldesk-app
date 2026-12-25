-- Parents pay invoices online through the institution's OWN Midtrans account (decision 0009).
-- Nothing here touches our own account's tables (pesanan, hak_paket, notifikasi_midtrans; 0018).
--
--   gateway_lembaga       on/off, and the random name of the institution's notification URL
--   gateway_kunci_lama    keys that were replaced or removed while payments made with them can
--                         still change; ciphertext only, wiped by the worker afterwards
--   pembayaran_online     one attempt to pay an invoice online and where it stands. A process
--                         record, not a fact: the fact is the row it leads to in pembayaran
--   catatan_gateway       what Midtrans told us about an attempt, append-only
--   tinjau_online         money that does not fit, waiting for a person

CREATE TABLE gateway_lembaga (
  lembaga_id uuid PRIMARY KEY REFERENCES lembaga(id) ON DELETE CASCADE,
  aktif boolean NOT NULL DEFAULT false,
  -- In the notification URL instead of the institution's id. Stays the same when keys change.
  token_notif text NOT NULL UNIQUE CHECK (token_notif ~ '^[A-Za-z0-9_-]{32}$'),
  diubah_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE gateway_kunci_lama (
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  -- pengaturan.versi of the vault row it was copied from.
  versi uuid NOT NULL,
  sandi bytea NOT NULL,
  produksi boolean NOT NULL,
  dicabut_pada timestamptz NOT NULL,
  PRIMARY KEY (lembaga_id, versi)
);

CREATE TABLE pembayaran_online (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  -- NULL only for the owner's test payment with sandbox keys, which belongs to no invoice.
  tagihan_id uuid,
  -- order_id at Midtrans. Random, so it tells nothing and never repeats in the institution's account.
  kode text NOT NULL UNIQUE CHECK (kode ~ '^inv-[a-f0-9]{32}$'),
  -- Made with production keys, so with real money. Fixed when the attempt starts, whatever the keys are later.
  produksi boolean NOT NULL DEFAULT false,
  -- The keys this attempt was made with; NULL only for a simulated one (demo).
  kunci_versi uuid,
  simulasi boolean NOT NULL DEFAULT false,
  -- Demo only: what the simulated page answered.
  simulasi_status text CHECK (simulasi_status IN ('settlement','deny')),
  -- Rupiah, computed on the server when the attempt starts.
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  cicilan_ke smallint CHECK (cicilan_ke > 0),
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN
    ('menunggu','tertahan','dibayar','gagal','kedaluwarsa','dibatalkan','perlu_tinjau','tak_terperiksa','dikembalikan','uji_berhasil')),
  snap_token text CHECK (length(snap_token) <= 255),
  redirect_url text CHECK (length(redirect_url) <= 500),
  transaksi_id text CHECK (length(transaksi_id) <= 100),
  metode_bayar text CHECK (length(metode_bayar) <= 40),
  status_midtrans text CHECK (length(status_midtrans) <= 50),
  -- The recorded payment. UNIQUE: one attempt leads to at most one payment.
  pembayaran_id uuid UNIQUE,
  dibuat_pada timestamptz NOT NULL,
  kedaluwarsa_pada timestamptz NOT NULL,
  dibayar_pada timestamptz,
  dicek_pada timestamptz,
  -- The last answer that was applied, and the last notification (also one with a wrong signature). A
  -- notification later than the last answer is news we could not follow up yet.
  dijawab_pada timestamptz,
  notif_pada timestamptz,
  -- Whether any notification had a matching signature; NULL = none arrived.
  notif_sah boolean,
  -- Status questions are numbered; an answer is applied only if no later question was answered first.
  cek_ke integer NOT NULL DEFAULT 0,
  cek_terapkan integer NOT NULL DEFAULT 0,
  UNIQUE (lembaga_id, id),
  FOREIGN KEY (lembaga_id, tagihan_id) REFERENCES tagihan(lembaga_id, id) ON DELETE CASCADE,
  FOREIGN KEY (lembaga_id, pembayaran_id) REFERENCES pembayaran(lembaga_id, id) ON DELETE CASCADE,
  CHECK (simulasi OR kunci_versi IS NOT NULL),
  -- Sandbox money never touches an invoice: real money or a demo's simulation has one, a sandbox test has none.
  CHECK (NOT (simulasi AND produksi)),
  CHECK ((tagihan_id IS NOT NULL) = (produksi OR simulasi)),
  CHECK (pembayaran_id IS NULL OR produksi OR simulasi),
  CHECK (status <> 'uji_berhasil' OR tagihan_id IS NULL),
  CHECK (simulasi OR simulasi_status IS NULL),
  CHECK ((status = 'dibayar') = (pembayaran_id IS NOT NULL))
);
CREATE INDEX pembayaran_online_tagihan ON pembayaran_online(tagihan_id, dibuat_pada DESC);
CREATE INDEX pembayaran_online_uji ON pembayaran_online(lembaga_id, dibuat_pada DESC) WHERE tagihan_id IS NULL;
CREATE INDEX pembayaran_online_kunci ON pembayaran_online(lembaga_id, kunci_versi);
CREATE INDEX pembayaran_online_cek ON pembayaran_online(kedaluwarsa_pada, status);

CREATE TABLE catatan_gateway (
  id bigserial PRIMARY KEY,
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  pembayaran_online_id uuid NOT NULL,
  -- A notification with a valid signature, or the status API's answer (only when it changed).
  sumber text NOT NULL CHECK (sumber IN ('notifikasi','status')),
  -- Selected fields only (statuses, amounts, times): never the payer's name, card or account number.
  isi jsonb NOT NULL,
  diterima_pada timestamptz NOT NULL,
  FOREIGN KEY (lembaga_id, pembayaran_online_id) REFERENCES pembayaran_online(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX catatan_gateway_online ON catatan_gateway(pembayaran_online_id, id);
CREATE TRIGGER catatan_gateway_append_only BEFORE UPDATE OR DELETE ON catatan_gateway
  FOR EACH ROW EXECUTE FUNCTION tolak_ubah_fakta();
CREATE TRIGGER catatan_gateway_no_truncate BEFORE TRUNCATE ON catatan_gateway EXECUTE FUNCTION tolak_truncate();

CREATE TABLE tinjau_online (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  pembayaran_online_id uuid NOT NULL,
  alasan text NOT NULL CHECK (alasan IN ('TAGIHAN_LUNAS','MELEBIHI_SISA','TAGIHAN_BATAL','JUMLAH_BEDA','DITAHAN',
    'DANA_KEMBALI','DANA_KEMBALI_SEBAGIAN','BERBALIK','TIDAK_TERPERIKSA','GAGAL_DICATAT')),
  -- The amount this item is about: what was paid, or what went back.
  jumlah bigint NOT NULL CHECK (jumlah >= 0),
  dibuat_pada timestamptz NOT NULL,
  ditangani_pada timestamptz,
  -- NULL on a handled item = it solved itself (e.g. a held payment was approved).
  ditangani_oleh uuid REFERENCES pengguna(id) ON DELETE SET NULL,
  catatan text CHECK (length(catatan) <= 300),
  UNIQUE (lembaga_id, id),
  -- The same news twice is one item; a second, larger partial refund is a new one.
  UNIQUE (pembayaran_online_id, alasan, jumlah),
  FOREIGN KEY (lembaga_id, pembayaran_online_id) REFERENCES pembayaran_online(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX tinjau_online_terbuka ON tinjau_online(lembaga_id, dibuat_pada DESC) WHERE ditangani_pada IS NULL;

-- Online payments join the same facts table as cash and transfers. `kanal` = how the parent paid
-- (qris, va_bca, gopay...); the append-only trigger already covers every column.
ALTER TABLE pembayaran DROP CONSTRAINT pembayaran_metode_check;
ALTER TABLE pembayaran ADD CONSTRAINT pembayaran_metode_check CHECK (metode IN ('tunai','transfer','lain','online'));
ALTER TABLE pembayaran ADD COLUMN kanal text CHECK (kanal IS NULL OR (metode = 'online' AND length(kanal) <= 40));

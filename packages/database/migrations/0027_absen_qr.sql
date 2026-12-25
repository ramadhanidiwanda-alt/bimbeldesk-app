-- QR attendance: the tutor or an admin shows a QR code for one session; students scan it with
-- their own phone, pick their name from that session's roster (no account) and are marked present.
--
-- The check-in goes through the ordinary attendance path (catatKehadiran), recorded on behalf of
-- the staff member who opened the QR, so quota is deducted exactly as when staff tap "Present".
-- A QR check-in never overwrites a status staff already recorded; staff correct a wrong check-in
-- on the normal attendance screen, which writes the usual difference in effect (decision 0003).
--
-- absen_qr        one short-lived link per session: valid from about an hour before the start
--                 until shortly after the end (berlaku_sampai). Stored as is, like the parent
--                 portal token, so the tutor and an admin can show the same code on two screens.
-- absen_qr_masuk  who checked in by QR and when, so staff can tell a self check-in from their own entry.

CREATE TABLE absen_qr (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lembaga_id uuid NOT NULL REFERENCES lembaga(id) ON DELETE CASCADE,
  sesi_id uuid NOT NULL,
  token text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  dibuat_oleh uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  berlaku_sampai timestamptz NOT NULL,
  FOREIGN KEY (lembaga_id, sesi_id) REFERENCES sesi(lembaga_id, id) ON DELETE CASCADE
);
CREATE INDEX absen_qr_sesi ON absen_qr(lembaga_id, sesi_id, berlaku_sampai DESC);

CREATE TABLE absen_qr_masuk (
  lembaga_id uuid NOT NULL,
  sesi_id uuid NOT NULL,
  murid_id uuid NOT NULL,
  masuk_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sesi_id, murid_id),
  FOREIGN KEY (lembaga_id, sesi_id, murid_id) REFERENCES sesi_murid(lembaga_id, sesi_id, murid_id) ON DELETE CASCADE
);

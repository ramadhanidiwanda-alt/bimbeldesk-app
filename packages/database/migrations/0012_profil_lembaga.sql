-- Onboarding profile per institution: a few short profiling answers collected after sign-up,
-- used for marketing segmentation. Marketing consent (izin_marketing) is a separate, explicit
-- opt-in and is not part of accepting the terms of service (UU PDP). izin_marketing_pada records
-- when the consent was last given or withdrawn.
CREATE TABLE profil_lembaga (
  lembaga_id uuid PRIMARY KEY REFERENCES lembaga(id) ON DELETE CASCADE,
  versi int NOT NULL DEFAULT 1,
  jenjang text[] NOT NULL DEFAULT '{}',
  jumlah_murid text,
  alat_sekarang text[] NOT NULL DEFAULT '{}',
  kebutuhan text[] NOT NULL DEFAULT '{}',
  sumber text,
  sumber_lain text,
  izin_marketing boolean NOT NULL DEFAULT false,
  izin_marketing_pada timestamptz,
  selesai_pada timestamptz,
  dilewati_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now()
);

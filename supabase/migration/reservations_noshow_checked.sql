-- =============================================================
-- Bloqueo automatico de tesseras ERASMUS por no presentarse —
-- ejecutar en: Supabase Dashboard → SQL Editor → New query → Run
-- =============================================================

alter table public.reservations
  add column if not exists noshow_checked_at timestamptz;

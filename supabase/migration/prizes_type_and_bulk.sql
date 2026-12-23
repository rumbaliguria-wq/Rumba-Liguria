-- =============================================================
-- Regalo o Aviso Importante, a una persona, por categoria o a
-- todos — ejecutar en: Supabase Dashboard → SQL Editor → New query → Run
-- =============================================================

alter table public.prizes
  alter column event_id drop not null,
  add column if not exists type text not null default 'regalo';

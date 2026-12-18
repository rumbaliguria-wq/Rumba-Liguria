-- =============================================================
-- Historial de bloqueos de tessera — ejecutar en:
-- Supabase Dashboard → SQL Editor → New query → Run
-- =============================================================

create table if not exists public.card_block_history (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.client_cards(id) on delete cascade,
  event_id uuid references public.events(id) on delete set null,
  event_title text,
  blocked_at timestamptz not null default now()
);

create index if not exists card_block_history_card_idx on public.card_block_history (card_id, blocked_at desc);

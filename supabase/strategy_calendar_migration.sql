-- «Стратегія» → Календар. Закрита таблиця (RLS без політик), доступ лише через /api/strategy.
-- Можна запускати повторно.

-- Календар: події (маркетинг, заходи, зустрічі, запуски…). Дедлайни
-- ініціатив і кроків чекліста календар бере з їхніх таблиць.
create table if not exists strategy_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  kind text not null default 'other' check (kind in ('marketing', 'content', 'event', 'meeting', 'launch', 'deadline', 'other')),
  start_date date not null,
  end_date date not null,
  start_time text,                        -- 'HH:MM'; порожньо — на весь день
  owner text,
  initiative_id uuid references strategy_initiatives(id) on delete set null,
  url text,
  created_by text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  check (end_date >= start_date)
);
create index if not exists strategy_events_range_idx on strategy_events (start_date, end_date);
alter table strategy_events enable row level security;

notify pgrst, 'reload schema';

-- «Стратегія» → Теги з кольорами. Спершу має бути запущена strategy_calendar_migration.sql.
-- Закрита таблиця (RLS без політик). Можна запускати повторно.

-- Теги з кольорами: маркетинг, операційка, команда… Ініціатива або подія
-- підсвічується кольором свого першого тегу.
create table if not exists strategy_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#64748b',
  sort double precision default 0,
  created_at timestamptz default now()
);
alter table strategy_tags enable row level security;
alter table strategy_initiatives add column if not exists tags jsonb not null default '[]'::jsonb;
alter table strategy_events add column if not exists tags jsonb not null default '[]'::jsonb;
insert into strategy_tags (name, color, sort) values
  ('Маркетинг', '#ec4899', 1), ('Продажі', '#f59e0b', 2), ('Операційка', '#3b82f6', 3),
  ('Команда', '#10b981', 4), ('Продукт', '#a855f7', 5)
on conflict (name) do nothing;

notify pgrst, 'reload schema';

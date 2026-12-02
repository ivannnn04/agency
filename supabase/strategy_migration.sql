-- «Стратегія»: закритий простір для стратегічних завдань адміністратора і
-- тих учасників команди, кому він дав доступ (strategy_members).
--
-- Усі таблиці закриті: RLS увімкнено і НЕМАЄ жодної політики, тобто з браузера
-- (ключ anon) їх не прочитати. Доступ тільки через /api/strategy/*, де сервер
-- перевіряє, хто питає. Можна запускати повторно.
--
-- Люди позначаються ключем: 'admin' — адміністратор, інакше id учасника команди.

create table if not exists strategy_members (
  team_member_id uuid primary key references team_members(id) on delete cascade,
  created_at timestamptz default now()
);

-- OKR: цілі на квартал і ключові результати з чекінами
create table if not exists strategy_objectives (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  quarter text not null,                 -- '2026-Q4'
  owner text,
  color text default '#14b8a6',
  sort double precision default 0,
  created_at timestamptz default now()
);
create index if not exists strategy_objectives_quarter_idx on strategy_objectives (quarter, sort);

create table if not exists strategy_key_results (
  id uuid primary key default gen_random_uuid(),
  objective_id uuid not null references strategy_objectives(id) on delete cascade,
  title text not null,
  start_value numeric not null default 0,
  target_value numeric not null default 100,
  current_value numeric not null default 0,
  unit text default '',
  owner text,
  confidence int default 7 check (confidence between 1 and 10),
  sort double precision default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists strategy_key_results_obj_idx on strategy_key_results (objective_id, sort);

create table if not exists strategy_kr_checkins (
  id uuid primary key default gen_random_uuid(),
  kr_id uuid not null references strategy_key_results(id) on delete cascade,
  value numeric not null,
  confidence int,
  note text,
  author text,
  created_at timestamptz default now()
);
create index if not exists strategy_kr_checkins_kr_idx on strategy_kr_checkins (kr_id, created_at desc);

-- KPI: метрики з ціллю і значеннями по тижнях або місяцях
create table if not exists strategy_kpis (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  unit text default '',
  target numeric,
  direction text not null default 'up' check (direction in ('up', 'down')),
  period text not null default 'month' check (period in ('week', 'month')),
  owner text,
  sort double precision default 0,
  created_at timestamptz default now()
);

create table if not exists strategy_kpi_values (
  id uuid primary key default gen_random_uuid(),
  kpi_id uuid not null references strategy_kpis(id) on delete cascade,
  period_start date not null,
  value numeric not null,
  note text,
  created_at timestamptz default now(),
  unique (kpi_id, period_start)
);

-- Стратегічні ініціативи (завдання): канбан, таймлайн, список
create table if not exists strategy_initiatives (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description_html text,
  description_text text,
  status text not null default 'idea' check (status in ('idea', 'plan', 'doing', 'review', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'critical')),
  owner text,
  start_date date,
  due_date date,
  kr_id uuid references strategy_key_results(id) on delete set null,
  color text,
  sort double precision default 0,
  created_by text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists strategy_initiatives_status_idx on strategy_initiatives (status, sort);

-- Чекліст (туду) ініціативи
create table if not exists strategy_checklist (
  id uuid primary key default gen_random_uuid(),
  initiative_id uuid not null references strategy_initiatives(id) on delete cascade,
  text text not null,
  done boolean not null default false,
  owner text,
  due_date date,
  sort double precision default 0,
  created_at timestamptz default now()
);
create index if not exists strategy_checklist_init_idx on strategy_checklist (initiative_id, sort);

-- Документи (rich text), можуть належати ініціативі
create table if not exists strategy_docs (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Без назви',
  emoji text,
  content_html text,
  content_text text,
  initiative_id uuid references strategy_initiatives(id) on delete set null,
  sort double precision default 0,
  updated_by text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Дошки (Excalidraw): елементи сцени, файли (картинки) окремо
create table if not exists strategy_boards (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Нова дошка',
  initiative_id uuid references strategy_initiatives(id) on delete set null,
  elements jsonb not null default '[]'::jsonb,
  files jsonb not null default '{}'::jsonb,
  app_state jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  sort double precision default 0,
  updated_by text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Посилання: Google Sheets / Docs / Figma / будь-що — до ініціативи або документа
create table if not exists strategy_links (
  id uuid primary key default gen_random_uuid(),
  initiative_id uuid references strategy_initiatives(id) on delete cascade,
  doc_id uuid references strategy_docs(id) on delete cascade,
  url text not null,
  title text,
  kind text,
  created_by text,
  created_at timestamptz default now()
);
create index if not exists strategy_links_init_idx on strategy_links (initiative_id);

-- Чат: загальний канал і обговорення ініціатив, з тредами (parent_id)
create table if not exists strategy_messages (
  id uuid primary key default gen_random_uuid(),
  initiative_id uuid references strategy_initiatives(id) on delete cascade,
  parent_id uuid references strategy_messages(id) on delete cascade,
  author text not null,
  author_name text,
  content text not null,
  pinned boolean not null default false,
  edited_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists strategy_messages_feed_idx on strategy_messages (initiative_id, parent_id, created_at);
create index if not exists strategy_messages_parent_idx on strategy_messages (parent_id, created_at);

-- Хто що бачив (непрочитані)
create table if not exists strategy_reads (
  person text not null,
  scope text not null,                    -- 'chat' | 'thread:<id>' | 'initiative:<id>'
  seen_at timestamptz not null default now(),
  primary key (person, scope)
);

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

-- Закрито для браузера: RLS без політик (доступ тільки сервером)
do $$
declare t text;
begin
  foreach t in array array[
    'strategy_members', 'strategy_objectives', 'strategy_key_results', 'strategy_kr_checkins',
    'strategy_kpis', 'strategy_kpi_values', 'strategy_initiatives', 'strategy_checklist',
    'strategy_docs', 'strategy_boards', 'strategy_links', 'strategy_messages', 'strategy_reads', 'strategy_events', 'strategy_tags'
  ] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

notify pgrst, 'reload schema';

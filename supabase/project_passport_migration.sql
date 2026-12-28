-- Паспорт проєкту: a Notion-like page per project (brief, scope, materials,
-- links, files). The admin and the team members on the project edit it; the
-- client reads it only while client_visible is on.
--
-- The tables have RLS on and no policies: the browser never reads them
-- directly, every request goes through /api/passport and /api/portal, which
-- check who is asking. Files live in a private bucket and are opened through
-- short-lived links. Safe to run more than once.

create table if not exists project_passports (
  project_id uuid primary key references projects(id) on delete cascade,
  title text,
  icon text,
  content jsonb not null,
  version int not null default 1,
  client_visible boolean not null default false,
  updated_by text,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table project_passports enable row level security;

-- Earlier states, to look back and restore
create table if not exists project_passport_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  version int not null,
  title text,
  content jsonb not null,
  saved_by text,
  saved_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists project_passport_versions_idx
  on project_passport_versions (project_id, created_at desc);
alter table project_passport_versions enable row level security;

-- The admin's own starting template (without a row the built-in one is used)
create table if not exists project_passport_template (
  id text primary key default 'main',
  content jsonb not null,
  updated_at timestamptz not null default now()
);
alter table project_passport_template enable row level security;

-- Private storage for passport files, up to 50 MB each
insert into storage.buckets (id, name, public, file_size_limit)
values ('passport-files', 'passport-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

notify pgrst, 'reload schema';

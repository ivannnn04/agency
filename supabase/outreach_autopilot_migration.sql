-- Outreach autopilot: the Chrome extension in each Dribbble / Behance account
-- reads the boards, our server picks jobs and writes bids with Claude, the
-- extension sends approved bids, and Telegram reports and takes decisions.
--
-- All tables here are read and written by the server only (service role):
-- RLS is on with NO policies. The admin's CRM reads them through admin APIs.

-- NOTE: "outreach_accounts" already exists in this DB — it holds the lead-gen
-- account names of the Leads page. The autopilot uses outreach_bot_accounts.

-- If the first version of this migration turned RLS on for the Leads-page
-- table (it has no policies, so the page lost access) — turn it back off
do $$
begin
  if to_regclass('public.outreach_accounts') is not null
     and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'outreach_accounts') then
    execute 'alter table public.outreach_accounts disable row level security';
  end if;
end $$;

-- Each connected account (one Chrome profile with the extension)
create table if not exists outreach_bot_accounts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('dribbble', 'behance')),
  handle text not null,                       -- profile nick on the platform
  owner_name text,                            -- whose account it is
  sender_name text,                           -- name used in bids ("Ivan")
  voice text not null default 'we' check (voice in ('we', 'i')),
  status text not null default 'active' check (status in ('active', 'paused')),
  pause_reason text,
  paused_until timestamptz,                   -- set for rate limits: resumes by itself
  auto_send boolean not null default false,   -- autopilot for this account
  daily_limit int not null default 10,        -- automatic bids per 24 h
  followup_daily_limit int not null default 5,
  min_credits int not null default 20,
  credits int,                                -- last read from the board
  test_passed boolean not null default false, -- one real bid sent and confirmed
  token_hash text unique,                     -- extension key (sha256)
  pair_code text,
  pair_code_expires timestamptz,
  ext_version text,
  last_seen_at timestamptz,
  last_scan_at timestamptz,
  created_at timestamptz default now()
);
alter table outreach_bot_accounts enable row level security;

-- Every job seen on a board, also the rejected ones (with the reason)
create table if not exists outreach_jobs (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  external_id text not null,
  url text,
  title text,
  brief text,
  budget_text text,
  budget_usd numeric,
  client_name text,
  status text not null default 'new',         -- new | processing | detail | rejected | scam | card | approved | sent | failed | skipped
  reject_reason text,
  score int,
  score_reason text,
  account_id uuid references outreach_bot_accounts(id) on delete set null,
  proposal_id uuid,
  bid_text text,
  bid_attempts int not null default 0,
  bid_problem text,                           -- why it went to a card instead of out
  telegram_message_id bigint,
  raw jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (platform, external_id)
);
create index if not exists outreach_jobs_status_idx on outreach_jobs (status, created_at);
alter table outreach_jobs enable row level security;

-- Cases a bid may use: shots / projects with an optional proof line
create table if not exists outreach_cases (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references outreach_bot_accounts(id) on delete cascade,  -- null = every account
  title text not null,
  client text,                                -- who the client is, up to 6 words
  fits text,                                  -- when the case is a good fit
  url text not null,
  proof text,                                 -- verbatim line with an absolute number, client-approved
  active boolean not null default true,
  source text not null default 'manual',      -- manual | profile
  external_id text,
  created_at timestamptz default now()
);
create unique index if not exists outreach_cases_ext_idx on outreach_cases (account_id, external_id) where external_id is not null;
alter table outreach_cases enable row level security;

-- What the extension of an account has to do next: send a bid or a follow-up
create table if not exists outreach_actions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references outreach_bot_accounts(id) on delete cascade,
  kind text not null check (kind in ('bid', 'followup', 'detail')),
  job_id uuid references outreach_jobs(id) on delete cascade,
  proposal_id uuid,
  payload jsonb not null default '{}'::jsonb,
  approved_via text,                          -- telegram | crm | auto | test
  status text not null default 'pending' check (status in ('draft', 'pending', 'taken', 'done', 'failed', 'cancelled')),
  attempts int not null default 0,
  error text,
  taken_at timestamptz,
  done_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists outreach_actions_queue_idx on outreach_actions (account_id, status, created_at);
alter table outreach_actions enable row level security;

-- Log: scans, decisions, stop events, sends
create table if not exists outreach_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references outreach_bot_accounts(id) on delete cascade,
  job_id uuid references outreach_jobs(id) on delete cascade,
  kind text not null,
  message text,
  data jsonb,
  created_at timestamptz default now()
);
create index if not exists outreach_events_idx on outreach_events (created_at desc);
alter table outreach_events enable row level security;

-- Every threshold and switch, changed without a deploy
create table if not exists outreach_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz default now()
);
alter table outreach_settings enable row level security;

-- Telegram queue: take -> send, so a failed write never sends twice
create table if not exists outreach_notifications (
  id uuid primary key default gen_random_uuid(),
  text text not null,
  buttons jsonb,
  urgent boolean not null default false,
  job_id uuid references outreach_jobs(id) on delete cascade,  -- a card: its message id is saved on the job
  attempts int not null default 0,
  taken_at timestamptz,
  sent_at timestamptz,
  error text,
  created_at timestamptz default now()
);
create index if not exists outreach_notifications_idx on outreach_notifications (sent_at, created_at);
alter table outreach_notifications enable row level security;

-- Claude calls, to watch the cost
create table if not exists outreach_ai_usage (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  model text not null,
  input_tokens int,
  output_tokens int,
  ok boolean not null default true,
  created_at timestamptz default now()
);
alter table outreach_ai_usage enable row level security;

-- Sent bids keep using outreach_proposals (the CRM list); they gain links
alter table outreach_proposals add column if not exists account_id uuid references outreach_bot_accounts(id) on delete set null;
alter table outreach_proposals add column if not exists job_id uuid references outreach_jobs(id) on delete set null;
alter table outreach_proposals add column if not exists approved_via text;
alter table outreach_proposals add column if not exists thread_url text;
alter table outreach_proposals add column if not exists followup_stage int not null default 0;
alter table outreach_proposals add column if not exists next_followup_at timestamptz;
alter table outreach_proposals add column if not exists last_our_message_at timestamptz;
alter table outreach_proposals add column if not exists thread_seen_at timestamptz;

-- Installs that ran the first version: point every link to outreach_bot_accounts
alter table outreach_jobs drop constraint if exists outreach_jobs_account_id_fkey;
alter table outreach_jobs add constraint outreach_jobs_account_id_fkey foreign key (account_id) references outreach_bot_accounts(id) on delete set null;
alter table outreach_cases drop constraint if exists outreach_cases_account_id_fkey;
alter table outreach_cases add constraint outreach_cases_account_id_fkey foreign key (account_id) references outreach_bot_accounts(id) on delete cascade;
alter table outreach_actions drop constraint if exists outreach_actions_account_id_fkey;
alter table outreach_actions add constraint outreach_actions_account_id_fkey foreign key (account_id) references outreach_bot_accounts(id) on delete cascade;
alter table outreach_events drop constraint if exists outreach_events_account_id_fkey;
alter table outreach_events add constraint outreach_events_account_id_fkey foreign key (account_id) references outreach_bot_accounts(id) on delete cascade;
alter table outreach_proposals drop constraint if exists outreach_proposals_account_id_fkey;
alter table outreach_proposals add constraint outreach_proposals_account_id_fkey foreign key (account_id) references outreach_bot_accounts(id) on delete set null;

notify pgrst, 'reload schema';

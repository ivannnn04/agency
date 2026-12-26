-- Outreach: several accounts per platform (one Chrome profile each).
--  * specialties: which kinds of briefs an account takes (empty = any)
--  * seen_handle: who is actually logged in in that Chrome profile, as the
--    extension last saw it; a change pauses the account
--  * category: what a brief is about, for routing and per-account stats
-- Safe to run more than once.

alter table outreach_bot_accounts add column if not exists specialties text[] not null default '{}';
alter table outreach_bot_accounts add column if not exists seen_handle text;
alter table outreach_bot_accounts add column if not exists seen_handle_at timestamptz;

alter table outreach_jobs add column if not exists category text;

-- one client never gets intros from two of our accounts
create index if not exists outreach_jobs_client_handle_idx
  on outreach_jobs ((raw->>'client_handle')) where status = 'sent';
create index if not exists outreach_proposals_account_sent_idx
  on outreach_proposals (account_id, sent_at);

notify pgrst, 'reload schema';

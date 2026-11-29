-- Outreach autopilot: run the server pass every 15 minutes (Vercel Cron on
-- this plan is daily only). Needs the pg_cron and pg_net extensions, which
-- Supabase has. Replace PASTE_CRON_SECRET with the CRON_SECRET value from
-- Vercel before running; it is kept encrypted in Supabase Vault.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('PASTE_CRON_SECRET', 'outreach_cron_secret');

select cron.schedule(
  'gudrix-outreach',
  '*/15 * * * *',
  $$
  select net.http_get(
    url := 'https://agency-omega-topaz.vercel.app/api/cron/outreach',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'outreach_cron_secret')
    ),
    timeout_milliseconds := 10000
  );
  $$
);

-- Check:   select * from cron.job_run_details order by start_time desc limit 5;
-- Stop:    select cron.unschedule('gudrix-outreach');

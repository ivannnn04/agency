-- «Мої гроші» on /my-money: the owner's own accounts and cash, next to the
-- business accounts of the common app. Run after my_finance_migration.sql.
-- Closed the same way: row level security without policies, server only.

create table if not exists my_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  currency text not null check (currency in ('UAH', 'USD', 'EUR')),
  balance numeric(15,2) not null default 0,
  -- The day the owner last counted this money. Notes about earlier days do not
  -- touch the balance on their own: that money was already gone by then.
  counted_on date not null default current_date,
  created_at timestamptz not null default now()
);
alter table my_accounts enable row level security;
revoke all on my_accounts from anon, authenticated;

-- Which of the owner's accounts a note was paid from (or came to), and the sum
-- in that account's currency when it differs from the note's currency
alter table my_finance add column if not exists account_id uuid references my_accounts(id) on delete set null;
alter table my_finance add column if not exists account_amount numeric(15,2) check (account_amount > 0);
create index if not exists my_finance_account_idx on my_finance (account_id);

-- The balance follows the notes: adding, editing, deleting and undoing a note
-- all pass through here, in the same transaction as the note itself
create or replace function my_finance_move() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' and old.account_id is not null then
    update my_accounts set balance = balance
      - case when old.type = 'income' then 1 else -1 end * coalesce(old.account_amount, old.amount)
    where id = old.account_id;
  end if;
  if tg_op <> 'DELETE' and new.account_id is not null then
    update my_accounts set balance = balance
      + case when new.type = 'income' then 1 else -1 end * coalesce(new.account_amount, new.amount)
    where id = new.account_id;
  end if;
  return null;
end;
$$;
drop trigger if exists my_finance_move on my_finance;
create trigger my_finance_move after insert or update or delete on my_finance
  for each row execute function my_finance_move();

-- Posting to the common app, as before, plus one thing: the money leaves the
-- business account, so it goes back to the owner's own account
create or replace function my_finance_post(
  p_id uuid, p_account uuid, p_amount numeric, p_category uuid default null, p_project uuid default null
) returns uuid language plpgsql as $$
declare
  r my_finance%rowtype;
  acc accounts%rowtype;
  tx uuid;
begin
  select * into r from my_finance where id = p_id for update;
  if not found then raise exception 'Запису вже немає'; end if;
  if r.transaction_id is not null then raise exception 'Цей запис уже проведено'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Вкажи суму на рахунку'; end if;
  select * into acc from accounts where id = p_account;
  if not found then raise exception 'Рахунок не знайдено'; end if;

  insert into transactions (type, amount, currency, account_id, category_id, project_id, date, comment, is_planned)
  values (r.type, p_amount, acc.currency, p_account, p_category, p_project,
          r.day::timestamp at time zone 'utc', coalesce(nullif(r.note, ''), r.category), false)
  returning id into tx;
  update accounts set balance = balance + case when r.type = 'income' then p_amount else -p_amount end where id = p_account;
  update my_finance set transaction_id = tx, account_id = null, account_amount = null, updated_at = now() where id = p_id;
  return tx;
end;
$$;
revoke execute on function my_finance_post(uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
grant execute on function my_finance_post(uuid, uuid, numeric, uuid, uuid) to service_role;

notify pgrst, 'reload schema';

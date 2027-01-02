-- «Мої фінанси»: the owner's private income and expense notes (/my-money).
-- Nobody reaches these rows with the public key: row level security is on and
-- there are no policies, so only our server reads them, after checking that
-- the signed-in person is the owner.

create table if not exists my_finance (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'expense' check (type in ('income', 'expense')),
  scope text not null default 'personal' check (scope in ('personal', 'business')),
  amount numeric(15,2) not null check (amount > 0),
  currency text not null check (currency in ('UAH', 'USD', 'EUR')),
  category text,
  note text,
  day date not null default current_date,
  photos text[] not null default '{}',
  -- The operation in the common app this note was posted as. Deleting that
  -- operation there makes the note "not posted" again.
  transaction_id uuid references transactions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists my_finance_day_idx on my_finance (day desc);
create unique index if not exists my_finance_transaction_idx on my_finance (transaction_id) where transaction_id is not null;

alter table my_finance enable row level security;
revoke all on my_finance from anon, authenticated;

-- Post a note to the common app: the operation, the account balance and the
-- link are written together or not at all, and a note is never posted twice.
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
  update my_finance set transaction_id = tx, updated_at = now() where id = p_id;
  return tx;
end;
$$;

-- Take it back: remove the operation and return the money to the account
create or replace function my_finance_unpost(p_id uuid) returns void language plpgsql as $$
declare
  r my_finance%rowtype;
  t transactions%rowtype;
begin
  select * into r from my_finance where id = p_id for update;
  if not found then raise exception 'Запису вже немає'; end if;
  if r.transaction_id is null then return; end if;
  select * into t from transactions where id = r.transaction_id for update;
  if found then
    if t.type = 'transfer' then raise exception 'Операцію в CRM змінили на переказ: скасуй її там'; end if;
    if not coalesce(t.is_planned, false) then
      update accounts set balance = balance - case when t.type = 'income' then t.amount else -t.amount end where id = t.account_id;
    end if;
    delete from transactions where id = t.id;
  end if;
  update my_finance set transaction_id = null, updated_at = now() where id = p_id;
end;
$$;

revoke execute on function my_finance_post(uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke execute on function my_finance_unpost(uuid) from public, anon, authenticated;
grant execute on function my_finance_post(uuid, uuid, numeric, uuid, uuid) to service_role;
grant execute on function my_finance_unpost(uuid) to service_role;

-- Receipts and photos: a private bucket, opened only with short-lived links
insert into storage.buckets (id, name, public, file_size_limit)
values ('my-finance', 'my-finance', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

notify pgrst, 'reload schema';

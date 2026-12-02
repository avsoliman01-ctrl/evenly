-- =============================================================================
-- Evenly — Supabase schema
--
-- Run this whole file once in: Supabase Dashboard → SQL Editor → New query → Run
-- It is safe to run again after an update (idempotent).
--
-- Security model
--   * Every table has Row Level Security. You can only read or write a group
--     (and its members, expenses, payments) if you are a linked member of it.
--   * People join a group either by signing in with the email address the group
--     creator entered for them (claim_memberships), or with the group's invite
--     code (join_group).
--   * Optional: put your three email addresses in public.app_allowlist so nobody
--     else can create groups or join with a code, even if they sign up.
-- =============================================================================

-- ----------------------------------------------------------------- tables ----

create table if not exists public.groups (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 1 and 80),
  type            text not null default 'other' check (type in ('trip', 'home', 'couple', 'other')),
  base_currency   text not null default 'USD' check (base_currency ~ '^[A-Z]{3}$'),
  simplify_debts  boolean not null default true,
  -- Custom default split: {"method": "equal"|"percent"|"shares", "values": {"<member id>": number}}
  default_split   jsonb,
  archived        boolean not null default false,
  invite_code     text unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_by      uuid,
  updated_at      timestamptz not null default now()
);

create table if not exists public.group_members (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete set null,   -- null until the person joins
  name        text not null check (char_length(name) between 1 and 60),
  email       text,                                                  -- used to auto-link on sign-in
  color       text,
  avatar      text,
  aliases     text[] not null default '{}' check (cardinality(aliases) <= 10),  -- other names, e.g. the legal name a bank shows
  removed     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (group_id, user_id)
);
-- Added after the first release: lets older databases pick the column up when this file is re-run.
alter table public.group_members
  add column if not exists aliases text[] not null default '{}' check (cardinality(aliases) <= 10);
create index if not exists group_members_user_idx  on public.group_members (user_id);
create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_members_email_idx on public.group_members (lower(email));

create table if not exists public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  group_id           uuid not null references public.groups (id) on delete cascade,
  description        text not null check (char_length(description) between 1 and 140),
  amount             numeric(14, 2) not null check (amount > 0),        -- in `currency`
  currency           text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  fx_rate            numeric(20, 10) not null default 1 check (fx_rate > 0), -- 1 currency = fx_rate base currency
  category           text not null default 'other',
  date               date not null default current_date,
  notes              text,
  split_method       text not null default 'equal'
                     check (split_method in ('equal', 'exact', 'percent', 'shares', 'itemized')),
  split_meta         jsonb,                                            -- itemized: {"tax": n, "tip": n}
  recurrence         text not null default 'none'
                     check (recurrence in ('none', 'weekly', 'biweekly', 'monthly', 'yearly')),
  recurrence_next    date,
  recurrence_parent  uuid,                                             -- template this copy came from
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_by         uuid,
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,                                      -- soft delete (restorable)
  deleted_by         uuid
);
create index if not exists expenses_group_idx on public.expenses (group_id, date desc);

create table if not exists public.expense_payers (
  expense_id  uuid not null references public.expenses (id) on delete cascade,
  member_id   uuid not null references public.group_members (id) on delete cascade,
  amount      numeric(14, 2) not null,
  primary key (expense_id, member_id)
);

create table if not exists public.expense_splits (
  expense_id  uuid not null references public.expenses (id) on delete cascade,
  member_id   uuid not null references public.group_members (id) on delete cascade,
  amount      numeric(14, 2) not null,       -- what this member owes, in the expense currency
  value       numeric(14, 4),                -- the input: percent, shares, exact amount or item subtotal
  primary key (expense_id, member_id)
);

create table if not exists public.expense_items (
  id          uuid not null default gen_random_uuid(),
  expense_id  uuid not null references public.expenses (id) on delete cascade,
  name        text not null default '',
  price       numeric(14, 2) not null default 0,
  member_ids  uuid[] not null default '{}',
  position    int not null default 0,
  primary key (expense_id, id)
);

create table if not exists public.settlements (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  from_member  uuid not null references public.group_members (id) on delete cascade,
  to_member    uuid not null references public.group_members (id) on delete cascade,
  amount       numeric(14, 2) not null check (amount > 0),
  currency     text not null default 'USD',
  fx_rate      numeric(20, 10) not null default 1 check (fx_rate > 0),
  date         date not null default current_date,
  note         text,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  deleted_by   uuid,
  check (from_member <> to_member)
);
create index if not exists settlements_group_idx on public.settlements (group_id, date desc);

-- Optional allowlist. Empty = anyone who signs in may create groups.
create table if not exists public.app_allowlist (
  email text primary key check (email = lower(email))
);

-- ---------------------------------------------------------------- helpers ----

-- True if the signed-in user may use this group (linked, not removed, or its creator).
-- SECURITY DEFINER so policies can call it without recursive RLS checks.
create or replace function public.can_access_group(gid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
           select 1 from public.group_members m
           where m.group_id = gid and m.user_id = auth.uid() and not m.removed)
      or exists (
           select 1 from public.groups g
           where g.id = gid and g.created_by = auth.uid());
$$;

create or replace function public.is_allowed_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    not exists (select 1 from public.app_allowlist)
    or exists (select 1 from public.app_allowlist a where a.email = lower(auth.jwt() ->> 'email'))
  );
$$;

-- True if every id in `ids` is a member of group `gid`.
create or replace function public.members_in_group(gid uuid, ids uuid[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (
    select 1 from unnest(ids) as x(mid)
    where not exists (select 1 from public.group_members m where m.id = x.mid and m.group_id = gid)
  );
$$;

-- --------------------------------------------------------------- triggers ----

-- created_by / updated_by / timestamps are set by the database, not the client.
create or replace function public.tg_audit()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := coalesce(new.created_at, now());
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.tg_soft_delete()
returns trigger
language plpgsql
as $$
begin
  if new.deleted_at is not null and (tg_op = 'INSERT' or old.deleted_at is null) then
    new.deleted_by := coalesce(auth.uid(), new.deleted_by);
  elsif new.deleted_at is null then
    new.deleted_by := null;
  end if;
  return new;
end;
$$;

-- Members: emails are normalised, members can't move between groups, and an
-- account link can only ever be set by that account itself and never removed.
create or replace function public.tg_member_guard()
returns trigger
language plpgsql
as $$
begin
  new.email := nullif(lower(trim(new.email)), '');
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.group_id := old.group_id;
    new.created_at := old.created_at;
    if old.user_id is not null then
      new.user_id := old.user_id;
    elsif new.user_id is not null and auth.uid() is not null and new.user_id <> auth.uid() then
      new.user_id := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists groups_audit on public.groups;
create trigger groups_audit before insert or update on public.groups
  for each row execute function public.tg_audit();

drop trigger if exists expenses_audit on public.expenses;
create trigger expenses_audit before insert or update on public.expenses
  for each row execute function public.tg_audit();
drop trigger if exists expenses_soft_delete on public.expenses;
create trigger expenses_soft_delete before insert or update on public.expenses
  for each row execute function public.tg_soft_delete();

drop trigger if exists settlements_audit on public.settlements;
create trigger settlements_audit before insert or update on public.settlements
  for each row execute function public.tg_audit();
drop trigger if exists settlements_soft_delete on public.settlements;
create trigger settlements_soft_delete before insert or update on public.settlements
  for each row execute function public.tg_soft_delete();

drop trigger if exists members_guard on public.group_members;
create trigger members_guard before insert or update on public.group_members
  for each row execute function public.tg_member_guard();

-- ------------------------------------------------------- row level security --

alter table public.groups         enable row level security;
alter table public.group_members  enable row level security;
alter table public.expenses       enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_splits enable row level security;
alter table public.expense_items  enable row level security;
alter table public.settlements    enable row level security;
alter table public.app_allowlist  enable row level security;   -- no policies: not readable via the API

-- groups
drop policy if exists groups_select on public.groups;
create policy groups_select on public.groups for select to authenticated
  -- created_by is checked on the row itself so INSERT ... RETURNING works for a brand-new group
  using (created_by = (select auth.uid()) or public.can_access_group(id));
drop policy if exists groups_insert on public.groups;
create policy groups_insert on public.groups for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_allowed_user());
drop policy if exists groups_update on public.groups;
create policy groups_update on public.groups for update to authenticated
  using (public.can_access_group(id)) with check (public.can_access_group(id));
drop policy if exists groups_delete on public.groups;
create policy groups_delete on public.groups for delete to authenticated
  using (created_by = (select auth.uid()));

-- group_members (no hard delete: members are soft-removed so history stays intact)
drop policy if exists members_select on public.group_members;
create policy members_select on public.group_members for select to authenticated
  using (public.can_access_group(group_id));
drop policy if exists members_insert on public.group_members;
create policy members_insert on public.group_members for insert to authenticated
  with check (public.can_access_group(group_id) and (user_id is null or user_id = (select auth.uid())));
drop policy if exists members_update on public.group_members;
create policy members_update on public.group_members for update to authenticated
  using (public.can_access_group(group_id)) with check (public.can_access_group(group_id));

-- expenses (soft delete only)
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated
  using (public.can_access_group(group_id));
drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.can_access_group(group_id));
drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses for update to authenticated
  using (public.can_access_group(group_id)) with check (public.can_access_group(group_id));

-- expense children: allowed when the parent expense is
do $$
declare t text;
begin
  foreach t in array array['expense_payers', 'expense_splits', 'expense_items'] loop
    execute format('drop policy if exists %1$s_all on public.%1$s', t);
    execute format($f$
      create policy %1$s_all on public.%1$s for all to authenticated
        using (exists (select 1 from public.expenses e where e.id = expense_id and public.can_access_group(e.group_id)))
        with check (exists (select 1 from public.expenses e where e.id = expense_id and public.can_access_group(e.group_id)))
    $f$, t);
  end loop;
end $$;

-- settlements (soft delete only)
drop policy if exists settlements_select on public.settlements;
create policy settlements_select on public.settlements for select to authenticated
  using (public.can_access_group(group_id));
drop policy if exists settlements_insert on public.settlements;
create policy settlements_insert on public.settlements for insert to authenticated
  with check (public.can_access_group(group_id) and public.members_in_group(group_id, array[from_member, to_member]));
drop policy if exists settlements_update on public.settlements;
create policy settlements_update on public.settlements for update to authenticated
  using (public.can_access_group(group_id))
  with check (public.can_access_group(group_id) and public.members_in_group(group_id, array[from_member, to_member]));

-- Only signed-in users get table access; the anon role gets nothing.
revoke all on public.groups, public.group_members, public.expenses, public.expense_payers,
              public.expense_splits, public.expense_items, public.settlements, public.app_allowlist
  from anon;
grant select, insert, update, delete on public.groups, public.group_members, public.expenses,
  public.expense_payers, public.expense_splits, public.expense_items, public.settlements
  to authenticated;

-- ------------------------------------------------------------------- RPCs ----

-- Save an expense with its payers, splits and receipt items in ONE transaction,
-- so other devices never see a half-written expense. Runs with the caller's
-- permissions (RLS applies). Validates that the numbers add up.
create or replace function public.save_expense(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  eid   uuid    := (p ->> 'id')::uuid;
  gid   uuid    := (p ->> 'group_id')::uuid;
  total numeric := round((p ->> 'amount')::numeric, 2);
  paid  numeric;
  owed  numeric;
  ids   uuid[];
begin
  if eid is null or gid is null then
    raise exception 'id and group_id are required' using errcode = '22023';
  end if;
  if not public.can_access_group(gid) then
    raise exception 'You are not a member of this group' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct (x ->> 'member_id')::uuid), '{}') into ids
  from (select jsonb_array_elements(coalesce(p -> 'payers', '[]'::jsonb)) as x
        union all
        select jsonb_array_elements(coalesce(p -> 'splits', '[]'::jsonb))) s;
  if not public.members_in_group(gid, ids) then
    raise exception 'Everyone on an expense must be a member of its group' using errcode = '22023';
  end if;

  select coalesce(sum((x ->> 'amount')::numeric), 0) into paid
    from jsonb_array_elements(coalesce(p -> 'payers', '[]'::jsonb)) x;
  select coalesce(sum((x ->> 'amount')::numeric), 0) into owed
    from jsonb_array_elements(coalesce(p -> 'splits', '[]'::jsonb)) x;
  if abs(paid - total) > 0.011 or abs(owed - total) > 0.011 then
    raise exception 'Paid (%) and owed (%) must both equal the total (%)', paid, owed, total using errcode = '22023';
  end if;

  insert into public.expenses as e
    (id, group_id, description, amount, currency, fx_rate, category, date, notes,
     split_method, split_meta, recurrence, recurrence_next, recurrence_parent)
  values
    (eid, gid, p ->> 'description', total,
     coalesce(p ->> 'currency', 'USD'),
     coalesce((p ->> 'fx_rate')::numeric, 1),
     coalesce(p ->> 'category', 'other'),
     coalesce((p ->> 'date')::date, current_date),
     nullif(p ->> 'notes', ''),
     coalesce(p ->> 'split_method', 'equal'),
     nullif(p -> 'split_meta', 'null'::jsonb),
     coalesce(p ->> 'recurrence', 'none'),
     (p ->> 'recurrence_next')::date,
     (p ->> 'recurrence_parent')::uuid)
  on conflict (id) do update set
    group_id          = excluded.group_id,
    description       = excluded.description,
    amount            = excluded.amount,
    currency          = excluded.currency,
    fx_rate           = excluded.fx_rate,
    category          = excluded.category,
    date              = excluded.date,
    notes             = excluded.notes,
    split_method      = excluded.split_method,
    split_meta        = excluded.split_meta,
    recurrence        = excluded.recurrence,
    recurrence_next   = excluded.recurrence_next,
    recurrence_parent = excluded.recurrence_parent;

  delete from public.expense_payers where expense_id = eid;
  delete from public.expense_splits where expense_id = eid;
  delete from public.expense_items  where expense_id = eid;

  insert into public.expense_payers (expense_id, member_id, amount)
  select eid, t.mid, sum(t.amt)
  from (select (x ->> 'member_id')::uuid as mid, (x ->> 'amount')::numeric as amt
        from jsonb_array_elements(coalesce(p -> 'payers', '[]'::jsonb)) x) t
  group by t.mid;

  insert into public.expense_splits (expense_id, member_id, amount, value)
  select eid, t.mid, sum(t.amt), max(t.val)
  from (select (x ->> 'member_id')::uuid as mid, (x ->> 'amount')::numeric as amt, (x ->> 'value')::numeric as val
        from jsonb_array_elements(coalesce(p -> 'splits', '[]'::jsonb)) x) t
  group by t.mid;

  insert into public.expense_items (id, expense_id, name, price, member_ids, position)
  select coalesce((x ->> 'id')::uuid, gen_random_uuid()), eid,
         left(coalesce(x ->> 'name', ''), 120),
         coalesce((x ->> 'price')::numeric, 0),
         coalesce(array(select jsonb_array_elements_text(coalesce(x -> 'member_ids', '[]'::jsonb)))::uuid[], '{}'),
         (ord - 1)::int
  from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) with ordinality as t(x, ord);

  return eid;
end;
$$;

-- Link every placeholder member whose email matches the signed-in (verified) email.
create or replace function public.claim_memberships()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  em  text := lower(auth.jwt() ->> 'email');
  n   int;
begin
  if uid is null or coalesce(em, '') = '' then return 0; end if;
  if not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null) then
    return 0;
  end if;
  update public.group_members m
     set user_id = uid
   where m.id in (
     select distinct on (x.group_id) x.id
       from public.group_members x
      where x.user_id is null and not x.removed and lower(x.email) = em
        and not exists (select 1 from public.group_members y where y.group_id = x.group_id and y.user_id = uid)
      order by x.group_id, x.created_at);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- What you see after typing an invite code: the group and its unclaimed members.
create or replace function public.preview_invite(code text)
returns table (group_id uuid, group_name text, group_type text,
               member_id uuid, member_name text, member_color text, member_avatar text)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.type, m.id, m.name, m.color, m.avatar
    from public.groups g
    left join public.group_members m
      on m.group_id = g.id and m.user_id is null and not m.removed
   where public.is_allowed_user()
     and g.invite_code = upper(trim(code))
   order by m.created_at;
$$;

-- Join with an invite code, either as an existing placeholder member or as a new one.
create or replace function public.join_group(
  p_code text, p_member uuid default null, p_name text default null,
  p_color text default null, p_avatar text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid  uuid := auth.uid();
  gid  uuid;
  mine uuid;
begin
  if not public.is_allowed_user() then
    raise exception 'This account is not allowed to join groups' using errcode = '42501';
  end if;
  select g.id into gid from public.groups g where g.invite_code = upper(trim(p_code));
  if gid is null then
    raise exception 'No group found for that invite code' using errcode = 'P0002';
  end if;

  select m.id into mine from public.group_members m where m.group_id = gid and m.user_id = uid;
  if mine is not null then
    update public.group_members set removed = false where id = mine;
    return gid;
  end if;

  if p_member is not null then
    update public.group_members m set user_id = uid
     where m.id = p_member and m.group_id = gid and m.user_id is null;
    if found then return gid; end if;
  end if;

  insert into public.group_members (group_id, user_id, name, email, color, avatar)
  values (gid, uid,
          coalesce(nullif(trim(p_name), ''), split_part(coalesce(auth.jwt() ->> 'email', 'friend'), '@', 1)),
          lower(auth.jwt() ->> 'email'), p_color, p_avatar);
  return gid;
end;
$$;

create or replace function public.regenerate_invite(gid uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
begin
  if not public.can_access_group(gid) then
    raise exception 'You are not a member of this group' using errcode = '42501';
  end if;
  update public.groups set invite_code = c where id = gid;
  return c;
end;
$$;

-- Functions are callable by signed-in users only.
revoke execute on function public.save_expense(jsonb), public.claim_memberships(),
  public.preview_invite(text), public.join_group(text, uuid, text, text, text),
  public.regenerate_invite(uuid), public.can_access_group(uuid), public.is_allowed_user(),
  public.members_in_group(uuid, uuid[])
  from public, anon;
grant execute on function public.save_expense(jsonb), public.claim_memberships(),
  public.preview_invite(text), public.join_group(text, uuid, text, text, text),
  public.regenerate_invite(uuid), public.can_access_group(uuid), public.is_allowed_user(),
  public.members_in_group(uuid, uuid[])
  to authenticated;

-- ------------------------------------------------------- payment alerts ----
-- Bank text alerts ("SAM sent you $25 with Zelle") forwarded by an iPhone
-- Shortcut. The Shortcut has no login, so each user gets a long random key;
-- only its SHA-256 hash is stored. The app reads the raw text, matches the
-- sender to a group member and asks before recording anything.
create table if not exists public.alert_keys (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  key_hash    text not null unique,
  created_at  timestamptz not null default now()
);
alter table public.alert_keys enable row level security;
-- No policies: only the security-definer functions below touch this table.

create table if not exists public.payment_alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  text          text not null check (char_length(text) between 1 and 1000),
  status        text not null default 'pending' check (status in ('pending', 'recorded', 'dismissed')),
  settlement_id uuid,
  received_at   timestamptz not null default now()
);
create index if not exists payment_alerts_user_idx on public.payment_alerts (user_id, status, received_at desc);
alter table public.payment_alerts enable row level security;

drop policy if exists payment_alerts_select on public.payment_alerts;
create policy payment_alerts_select on public.payment_alerts
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists payment_alerts_update on public.payment_alerts;
create policy payment_alerts_update on public.payment_alerts
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists payment_alerts_delete on public.payment_alerts;
create policy payment_alerts_delete on public.payment_alerts
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, update (status, settlement_id), delete on public.payment_alerts to authenticated;

-- Make (or replace) my Shortcut key. Returned once; only the hash is kept.
create or replace function public.create_alert_key()
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  insert into public.alert_keys (user_id, key_hash)
  values (auth.uid(), encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (user_id) do update set key_hash = excluded.key_hash, created_at = now();
  return k;
end;
$$;

-- Turn Shortcut forwarding off for me.
create or replace function public.delete_alert_key()
returns void
language sql volatile security definer set search_path = ''
as $$ delete from public.alert_keys where user_id = auth.uid(); $$;

-- Does a key exist for me? (the key itself is never readable)
create or replace function public.has_alert_key()
returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.alert_keys where user_id = auth.uid()); $$;

-- Called by the Shortcut with the anon key: POST /rest/v1/rpc/forward_payment_alert
-- {"key": "...", "text": "..."}. Unknown keys get the same error as bad input.
create or replace function public.forward_payment_alert(key text, text text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare uid uuid;
begin
  select a.user_id into uid from public.alert_keys a
  where a.key_hash = encode(sha256(convert_to(coalesce(key, ''), 'UTF8')), 'hex');
  if uid is null or coalesce(char_length(btrim(text)), 0) = 0 then
    raise exception 'Not accepted' using errcode = '42501';
  end if;
  -- Keep a runaway automation from filling the table.
  if (select count(*) from public.payment_alerts p
      where p.user_id = uid and p.received_at > now() - interval '1 hour') >= 30 then
    raise exception 'Too many alerts, try later' using errcode = '54000';
  end if;
  insert into public.payment_alerts (user_id, text) values (uid, left(btrim(text), 1000));
  -- Tidy up: forget handled alerts after 90 days.
  delete from public.payment_alerts p
  where p.user_id = uid and p.status <> 'pending' and p.received_at < now() - interval '90 days';
end;
$$;

revoke execute on function public.create_alert_key(), public.delete_alert_key(), public.has_alert_key(),
  public.forward_payment_alert(text, text) from public, anon;
grant execute on function public.create_alert_key(), public.delete_alert_key(), public.has_alert_key()
  to authenticated;
grant execute on function public.forward_payment_alert(text, text) to anon, authenticated;

-- ---------------------------------------------------------------- realtime ---
-- Stream row changes to the app so edits on one phone appear on the others.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['groups', 'group_members', 'expenses', 'settlements', 'payment_alerts'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

-- =============================================================================
-- Optional: lock the app to your three people (run with your real emails):
--   insert into public.app_allowlist (email) values
--     ('you@example.com'), ('friend1@example.com'), ('friend2@example.com')
--   on conflict do nothing;
-- =============================================================================

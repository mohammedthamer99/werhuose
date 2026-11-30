-- =============================================================
-- مستودعي — PostgreSQL schema for Supabase
-- Run this file in the Supabase SQL editor (or `supabase db push`).
-- It is safe to re-run: it drops and recreates policies, functions
-- and triggers, but never drops tables or data.
-- =============================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- Lightweight Arabic normalisation used by generated search columns.
create or replace function public.ar_normalize(p_value text)
returns text
language sql
immutable
parallel safe
as $$
  select translate(upper(coalesce(p_value, '')), 'أإآىة', 'ااايه');
$$;

-- -------------------------------------------------------------
-- Enums
-- -------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('admin', 'employee');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.pallet_status as enum ('normal', 'hold', 'ret');
exception when duplicate_object then null; end $$;

-- -------------------------------------------------------------
-- Tables
-- -------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  role public.user_role not null default 'employee',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists companies_name_unique
  on public.companies (lower(btrim(name)));

create table if not exists public.pallets (
  id uuid primary key default gen_random_uuid(),
  row_code text not null,
  position_number smallint not null,
  level_number smallint not null,
  location_code text generated always as (
    row_code || '-' || lpad(position_number::text, 2, '0') || '-' || lpad(level_number::text, 2, '0')
  ) stored,
  company_id uuid references public.companies (id) on delete restrict,
  item_name text not null check (length(btrim(item_name)) > 0),
  batch_code text,
  quantity numeric(14, 2) check (quantity is null or quantity >= 0),
  status public.pallet_status not null default 'normal',
  expiry_date date,
  legacy_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  search_text text generated always as (
    public.ar_normalize(coalesce(item_name, '') || ' ' || coalesce(batch_code, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  constraint pallets_row_check check (row_code in ('A','B','C','D','E','F','G','H','J','K')),
  constraint pallets_position_check check (position_number between 1 and 54),
  constraint pallets_level_check check (
    (row_code in ('A','H') and level_number between 1 and 4)
    or (row_code not in ('A','H') and level_number between 1 and 5)
  ),
  constraint pallets_location_unique unique (row_code, position_number, level_number),
  constraint pallets_location_code_unique unique (location_code)
);

create table if not exists public.pieces (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies (id) on delete restrict,
  item_name text not null check (length(btrim(item_name)) > 0),
  batch_code text,
  quantity numeric(14, 2) check (quantity is null or quantity >= 0),
  storage_location text,
  expiry_date date,
  legacy_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  search_text text generated always as (
    public.ar_normalize(coalesce(item_name, '') || ' ' || coalesce(batch_code, '') || ' ' || coalesce(storage_location, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action_type text not null,
  item_name text,
  company_id uuid references public.companies (id) on delete set null,
  batch_code text,
  quantity numeric(14, 2),
  remaining_quantity numeric(14, 2),
  source_location text,
  destination_location text,
  user_id uuid references public.profiles (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  legacy_key text unique,
  created_at timestamptz not null default now()
);

-- Add generated search columns to existing installations.
alter table public.pallets add column if not exists search_text text
  generated always as (
    public.ar_normalize(coalesce(item_name, '') || ' ' || coalesce(batch_code, ''))
  ) stored;
alter table public.pieces add column if not exists search_text text
  generated always as (
    public.ar_normalize(coalesce(item_name, '') || ' ' || coalesce(batch_code, '') || ' ' || coalesce(storage_location, ''))
  ) stored;

-- -------------------------------------------------------------
-- Indexes
-- -------------------------------------------------------------
create index if not exists pallets_company_idx on public.pallets (company_id);
create index if not exists pallets_status_idx on public.pallets (status);
create index if not exists pallets_expiry_idx on public.pallets (expiry_date);
create index if not exists pallets_row_level_idx on public.pallets (row_code, level_number);
create index if not exists pallets_item_trgm_idx on public.pallets using gin (item_name gin_trgm_ops);
create index if not exists pallets_batch_trgm_idx on public.pallets using gin (batch_code gin_trgm_ops);
create index if not exists pallets_location_trgm_idx on public.pallets using gin (location_code gin_trgm_ops);
create index if not exists pallets_search_trgm_idx on public.pallets using gin (search_text gin_trgm_ops);

create index if not exists pieces_company_idx on public.pieces (company_id);
create index if not exists pieces_expiry_idx on public.pieces (expiry_date);
create index if not exists pieces_item_trgm_idx on public.pieces using gin (item_name gin_trgm_ops);
create index if not exists pieces_batch_trgm_idx on public.pieces using gin (batch_code gin_trgm_ops);
create index if not exists pieces_search_trgm_idx on public.pieces using gin (search_text gin_trgm_ops);

create index if not exists activity_logs_created_idx on public.activity_logs (created_at desc);
create index if not exists activity_logs_user_idx on public.activity_logs (user_id);
create index if not exists activity_logs_company_idx on public.activity_logs (company_id);
create index if not exists activity_logs_action_idx on public.activity_logs (action_type);
create index if not exists activity_logs_item_trgm_idx on public.activity_logs using gin (item_name gin_trgm_ops);

-- -------------------------------------------------------------
-- Helper functions
-- -------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.profiles where id = auth.uid();
$$;

revoke all on function public.is_admin() from public;
revoke all on function public.current_user_role() from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.current_user_role() to authenticated;

-- Create a profile automatically for every new auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'employee'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -------------------------------------------------------------
-- Defaults / updated_at
-- -------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  if tg_table_name in ('pallets', 'pieces') then
    new.updated_by = coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end;
$$;

drop trigger if exists companies_set_updated_at on public.companies;
create trigger companies_set_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();

drop trigger if exists pallets_set_updated_at on public.pallets;
create trigger pallets_set_updated_at
  before update on public.pallets
  for each row execute function public.set_updated_at();

drop trigger if exists pieces_set_updated_at on public.pieces;
create trigger pieces_set_updated_at
  before update on public.pieces
  for each row execute function public.set_updated_at();

-- -------------------------------------------------------------
-- Activity log triggers
-- The triggers do not run for service-role migration imports
-- (auth.uid() is null) so legacy logs are imported exactly once.
-- -------------------------------------------------------------
create or replace function public.log_pallet_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if coalesce(current_setting('app.skip_activity_log', true), '') = '1' then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      remaining_quantity, source_location, user_id, metadata
    ) values (
      'pallet_in', new.item_name, new.company_id, new.batch_code, new.quantity,
      new.quantity, new.location_code, auth.uid(),
      jsonb_build_object('status', new.status, 'expiry_date', new.expiry_date)
    );
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      remaining_quantity, source_location, user_id, metadata
    ) values (
      'pallet_edit', new.item_name, new.company_id, new.batch_code, new.quantity,
      new.quantity, new.location_code, auth.uid(),
      jsonb_build_object(
        'previous', jsonb_build_object(
          'item_name', old.item_name,
          'company_id', old.company_id,
          'batch_code', old.batch_code,
          'quantity', old.quantity,
          'status', old.status,
          'expiry_date', old.expiry_date,
          'location_code', old.location_code
        ),
        'status', new.status,
        'expiry_date', new.expiry_date
      )
    );
    return new;
  else
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, user_id, metadata
    ) values (
      'pallet_out', old.item_name, old.company_id, old.batch_code, old.quantity,
      old.location_code, auth.uid(),
      jsonb_build_object('status', old.status, 'expiry_date', old.expiry_date)
    );
    return old;
  end if;
end;
$$;

drop trigger if exists pallets_activity_log on public.pallets;
create trigger pallets_activity_log
  after insert or update or delete on public.pallets
  for each row execute function public.log_pallet_change();

create or replace function public.log_piece_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if coalesce(current_setting('app.skip_activity_log', true), '') = '1' then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, user_id, metadata
    ) values (
      'piece_in', new.item_name, new.company_id, new.batch_code, new.quantity,
      new.storage_location, auth.uid(),
      jsonb_build_object('expiry_date', new.expiry_date)
    );
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, user_id, metadata
    ) values (
      'piece_edit', new.item_name, new.company_id, new.batch_code, new.quantity,
      new.storage_location, auth.uid(),
      jsonb_build_object(
        'previous', jsonb_build_object(
          'item_name', old.item_name,
          'company_id', old.company_id,
          'batch_code', old.batch_code,
          'quantity', old.quantity,
          'storage_location', old.storage_location,
          'expiry_date', old.expiry_date
        ),
        'expiry_date', new.expiry_date
      )
    );
    return new;
  else
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, user_id, metadata
    ) values (
      'piece_delete', old.item_name, old.company_id, old.batch_code, old.quantity,
      old.storage_location, auth.uid(),
      jsonb_build_object('expiry_date', old.expiry_date)
    );
    return old;
  end if;
end;
$$;

drop trigger if exists pieces_activity_log on public.pieces;
create trigger pieces_activity_log
  after insert or update or delete on public.pieces
  for each row execute function public.log_piece_change();

create or replace function public.log_company_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if coalesce(current_setting('app.skip_activity_log', true), '') = '1' then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values ('company_in', new.name, new.id, auth.uid(), '{}'::jsonb);
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values (
      'company_edit', new.name, new.id, auth.uid(),
      jsonb_build_object('previous_name', old.name)
    );
    return new;
  else
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values ('company_delete', old.name, null, auth.uid(), jsonb_build_object('company_id', old.id));
    return old;
  end if;
end;
$$;

drop trigger if exists companies_activity_log on public.companies;
create trigger companies_activity_log
  after insert or update or delete on public.companies
  for each row execute function public.log_company_change();

-- -------------------------------------------------------------
-- Atomic RPCs
-- -------------------------------------------------------------
create or replace function public.withdraw_quantity(
  p_location text,
  p_quantity numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pallet public.pallets%rowtype;
  v_remaining numeric;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول لتنفيذ العملية';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'الكمية المسحوبة يجب أن تكون أكبر من صفر';
  end if;

  select * into v_pallet
  from public.pallets
  where location_code = p_location
  for update;

  if not found then
    raise exception 'الموقع % غير موجود', p_location;
  end if;
  if v_pallet.quantity is null then
    raise exception 'لا توجد كمية مسجلة في هذا الموقع';
  end if;
  if p_quantity > v_pallet.quantity then
    raise exception 'الكمية المطلوبة أكبر من المتوفر (%). المتوفر: %', p_quantity, v_pallet.quantity;
  end if;

  v_remaining := v_pallet.quantity - p_quantity;

  perform set_config('app.skip_activity_log', '1', true);

  if v_remaining <= 0 then
    delete from public.pallets where id = v_pallet.id;
    v_remaining := 0;
  else
    update public.pallets set quantity = v_remaining where id = v_pallet.id;
  end if;

  insert into public.activity_logs (
    action_type, item_name, company_id, batch_code, quantity,
    remaining_quantity, source_location, user_id, metadata
  ) values (
    'withdraw', v_pallet.item_name, v_pallet.company_id, v_pallet.batch_code,
    p_quantity, v_remaining, v_pallet.location_code, auth.uid(),
    jsonb_build_object('cleared', v_remaining = 0, 'status', v_pallet.status)
  );

  return jsonb_build_object(
    'remaining', v_remaining,
    'cleared', v_remaining = 0
  );
end;
$$;

create or replace function public.move_pallet(
  p_source text,
  p_row text,
  p_position integer,
  p_level integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pallet public.pallets%rowtype;
  v_row text := upper(btrim(p_row));
  v_destination text;
  v_max_level integer;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول لتنفيذ العملية';
  end if;
  if v_row not in ('A','B','C','D','E','F','G','H','J','K') then
    raise exception 'الصف غير صحيح';
  end if;
  if p_position is null or p_position < 1 or p_position > 54 then
    raise exception 'رقم الموقع يجب أن يكون بين 1 و 54';
  end if;
  v_max_level := case when v_row in ('A','H') then 4 else 5 end;
  if p_level is null or p_level < 1 or p_level > v_max_level then
    raise exception 'رقم الدور يجب أن يكون بين 1 و %', v_max_level;
  end if;

  v_destination := v_row || '-' || lpad(p_position::text, 2, '0') || '-' || lpad(p_level::text, 2, '0');

  if v_destination = p_source then
    raise exception 'اختر موقعاً مختلفاً';
  end if;

  select * into v_pallet
  from public.pallets
  where location_code = p_source
  for update;

  if not found then
    raise exception 'الموقع % غير موجود', p_source;
  end if;

  if exists (select 1 from public.pallets where location_code = v_destination) then
    raise exception 'الموقع الجديد % مشغول', v_destination;
  end if;

  perform set_config('app.skip_activity_log', '1', true);

  update public.pallets
  set row_code = v_row,
      position_number = p_position,
      level_number = p_level
  where id = v_pallet.id;

  insert into public.activity_logs (
    action_type, item_name, company_id, batch_code, quantity,
    source_location, destination_location, user_id, metadata
  ) values (
    'move', v_pallet.item_name, v_pallet.company_id, v_pallet.batch_code, v_pallet.quantity,
    v_pallet.location_code, v_destination, auth.uid(),
    jsonb_build_object('status', v_pallet.status)
  );

  return jsonb_build_object('destination', v_destination);
end;
$$;

revoke all on function public.withdraw_quantity(text, numeric) from public;
revoke all on function public.move_pallet(text, text, integer, integer) from public;
grant execute on function public.withdraw_quantity(text, numeric) to authenticated;
grant execute on function public.move_pallet(text, text, integer, integer) to authenticated;

-- -------------------------------------------------------------
-- Dashboard stats (respects RLS because it is security invoker)
-- -------------------------------------------------------------
create or replace function public.dashboard_stats()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  with pallet_stats as (
    select
      count(*)::bigint as pallets_count,
      coalesce(sum(quantity), 0) as pallets_quantity,
      count(*) filter (where status = 'hold')::bigint as hold_count,
      count(*) filter (where status = 'ret')::bigint as ret_count,
      count(*) filter (where expiry_date is not null and expiry_date < current_date)::bigint as expired_count,
      count(*) filter (
        where expiry_date is not null
          and expiry_date >= current_date
          and expiry_date <= current_date + 30
      )::bigint as expiring_count
    from public.pallets
  ),
  piece_stats as (
    select
      count(*)::bigint as pieces_count,
      coalesce(sum(quantity), 0) as pieces_quantity,
      count(*) filter (where expiry_date is not null and expiry_date < current_date)::bigint as expired_count,
      count(*) filter (
        where expiry_date is not null
          and expiry_date >= current_date
          and expiry_date <= current_date + 30
      )::bigint as expiring_count
    from public.pieces
  )
  select jsonb_build_object(
    'occupied', p.pallets_count,
    'empty', 2592 - p.pallets_count,
    'pallets_count', p.pallets_count,
    'materials_count', p.pallets_count + s.pieces_count,
    'pieces_count', s.pieces_count,
    'pallets_quantity', p.pallets_quantity,
    'pieces_quantity', s.pieces_quantity,
    'total_quantity', p.pallets_quantity + s.pieces_quantity,
    'hold_count', p.hold_count,
    'ret_count', p.ret_count,
    'expiring_count', p.expiring_count + s.expiring_count,
    'expired_count', p.expired_count + s.expired_count
  )
  from pallet_stats p cross join piece_stats s;
$$;

revoke all on function public.dashboard_stats() from public;
grant execute on function public.dashboard_stats() to authenticated;

-- -------------------------------------------------------------
-- Row Level Security
-- -------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.pallets enable row level security;
alter table public.pieces enable row level security;
alter table public.activity_logs enable row level security;

-- profiles
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- companies: everyone can read/create (needed when saving items with a new
-- company name), only admins can rename/delete.
drop policy if exists companies_select on public.companies;
create policy companies_select on public.companies
  for select to authenticated using (true);

drop policy if exists companies_insert on public.companies;
create policy companies_insert on public.companies
  for insert to authenticated with check (auth.uid() is not null);

drop policy if exists companies_admin_update on public.companies;
create policy companies_admin_update on public.companies
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists companies_admin_delete on public.companies;
create policy companies_admin_delete on public.companies
  for delete to authenticated using (public.is_admin());

-- pallets: all authenticated staff can read and work with pallets.
drop policy if exists pallets_select on public.pallets;
create policy pallets_select on public.pallets
  for select to authenticated using (true);

drop policy if exists pallets_insert on public.pallets;
create policy pallets_insert on public.pallets
  for insert to authenticated with check (auth.uid() is not null);

drop policy if exists pallets_update on public.pallets;
create policy pallets_update on public.pallets
  for update to authenticated
  using (auth.uid() is not null) with check (auth.uid() is not null);

drop policy if exists pallets_delete on public.pallets;
create policy pallets_delete on public.pallets
  for delete to authenticated using (auth.uid() is not null);

-- pieces: staff can add/edit, only admins can delete.
drop policy if exists pieces_select on public.pieces;
create policy pieces_select on public.pieces
  for select to authenticated using (true);

drop policy if exists pieces_insert on public.pieces;
create policy pieces_insert on public.pieces
  for insert to authenticated with check (auth.uid() is not null);

drop policy if exists pieces_update on public.pieces;
create policy pieces_update on public.pieces
  for update to authenticated
  using (auth.uid() is not null) with check (auth.uid() is not null);

drop policy if exists pieces_admin_delete on public.pieces;
create policy pieces_admin_delete on public.pieces
  for delete to authenticated using (public.is_admin());

-- activity logs: append-only, readable by admins only.
drop policy if exists activity_logs_admin_select on public.activity_logs;
create policy activity_logs_admin_select on public.activity_logs
  for select to authenticated using (public.is_admin());

-- No insert/update/delete policies are created on purpose. Only the
-- security-definer triggers and the service role can write log rows.

-- -------------------------------------------------------------
-- Realtime (optional live refresh)
-- -------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.pallets;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.pieces;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.companies;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- =============================================================
-- Bootstrap
-- 1) Create the first user from Supabase Dashboard > Authentication > Users
--    (disable public sign-ups in Authentication > Providers > Email).
-- 2) Promote that user to admin (replace the email):
--
--    update public.profiles
--    set role = 'admin'
--    where id = (select id from auth.users where email = 'admin@example.com');
--
-- All other accounts must be created from the app's Settings page by an admin.
-- =============================================================


-- -------------------------------------------------------------
-- Permissions for Open Access (No Login Requirement)
-- -------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to anon, authenticated, service_role;
grant all privileges on all routines in schema public to anon, authenticated, service_role;
grant all privileges on all sequences in schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on routines to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Disable RLS on all tables so all reads and writes work without login
alter table if exists public.profiles disable row level security;
alter table if exists public.companies disable row level security;
alter table if exists public.pallets disable row level security;
alter table if exists public.pieces disable row level security;
alter table if exists public.activity_logs disable row level security;

-- =============================================================
-- Step 2 of 2 — Accounts, username login and granular permissions
-- Run AFTER supabase/auth_permissions_enum.sql and schema.sql.
-- Safe to re-run; never drops tables or data.
-- =============================================================

do $$ begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'user_role'
      and e.enumlabel = 'super_admin'
  ) then
    raise exception 'شغّل الملف supabase/auth_permissions_enum.sql أولاً ثم أعد تشغيل هذا الملف.';
  end if;
end $$;

-- -------------------------------------------------------------
-- Profiles: username, internal auth email, status, permissions
-- -------------------------------------------------------------
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists auth_email text;
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists permissions jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists last_login_at timestamptz;
alter table public.profiles add column if not exists created_by uuid references public.profiles (id) on delete set null;
alter table public.profiles add column if not exists updated_by uuid references public.profiles (id) on delete set null;

update public.profiles p
set
  username = coalesce(
    p.username,
    nullif(
      lower(regexp_replace(split_part(coalesce(u.email, ''), '@', 1), '[^a-zA-Z0-9_.-]', '', 'g')),
      ''
    ),
    'user_' || substr(replace(p.id::text, '-', ''), 1, 8)
  ),
  auth_email = coalesce(p.auth_email, lower(u.email))
from auth.users u
where u.id = p.id
  and (p.username is null or p.auth_email is null);

update public.profiles
set username = 'user_' || substr(replace(id::text, '-', ''), 1, 8)
where username is null
   or username !~ '^[a-z0-9][a-z0-9_.-]{2,29}$';

update public.profiles
set username = lower(username)
where username <> lower(username);

alter table public.profiles alter column username set not null;
alter table public.profiles alter column permissions set default '[]'::jsonb;

do $$ begin
  alter table public.profiles
    add constraint profiles_username_format
    check (username = lower(username) and username ~ '^[a-z0-9][a-z0-9_.-]{2,29}$');
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.profiles
    add constraint profiles_permissions_array
    check (jsonb_typeof(permissions) = 'array');
exception when duplicate_object then null; end $$;

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username));
create unique index if not exists profiles_auth_email_unique
  on public.profiles (lower(auth_email))
  where auth_email is not null;

-- Promote the original bootstrap account to super_admin.
update public.profiles p
set role = 'super_admin'
from auth.users u
where u.id = p.id
  and lower(u.email) = 'admin0@gmail.com';

-- -------------------------------------------------------------
-- Helper functions (all security definer to avoid RLS recursion)
-- -------------------------------------------------------------
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active
      and role = 'super_admin'
  );
$$;

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active
      and (
        role = 'super_admin'
        or permissions ? p_permission
      )
  );
$$;

create or replace function public.has_any_permission(p_permissions text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active
      and (
        role = 'super_admin'
        or permissions ?| p_permissions
      )
  );
$$;

create or replace function public.is_admin_account()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and is_active
      and role in ('admin', 'super_admin')
  );
$$;

create or replace function public.can_access_accounts()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin_account()
    and public.has_permission('accounts.view');
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_admin_account();
$$;

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.profiles
  where id = auth.uid() and is_active;
$$;

revoke all on function public.is_active_user() from public;
revoke all on function public.is_super_admin() from public;
revoke all on function public.has_permission(text) from public;
revoke all on function public.has_any_permission(text[]) from public;
revoke all on function public.is_admin_account() from public;
revoke all on function public.can_access_accounts() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.current_user_role() from public;

grant execute on function public.is_active_user() to authenticated, service_role;
grant execute on function public.is_super_admin() to authenticated, service_role;
grant execute on function public.has_permission(text) to authenticated, service_role;
grant execute on function public.has_any_permission(text[]) to authenticated, service_role;
grant execute on function public.is_admin_account() to authenticated, service_role;
grant execute on function public.can_access_accounts() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.current_user_role() to authenticated, service_role;

-- Auto-create profiles for future auth users with username metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_username text;
begin
  v_username := coalesce(
    nullif(lower(btrim(new.raw_user_meta_data ->> 'username')), ''),
    nullif(
      lower(regexp_replace(split_part(coalesce(new.email, ''), '@', 1), '[^a-zA-Z0-9_.-]', '', 'g')),
      ''
    )
  );
  if v_username is null or v_username !~ '^[a-z0-9][a-z0-9_.-]{2,29}$' then
    v_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;

  insert into public.profiles (
    id, full_name, username, auth_email, role, is_active, permissions
  ) values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      v_username
    ),
    v_username,
    lower(new.email),
    'employee',
    true,
    '[]'::jsonb
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Safe directory of names for activity logs / pickers (no sensitive columns).
create or replace view public.profile_directory
with (security_barrier = true) as
select id, username, full_name, role
from public.profiles;

revoke all on table public.profile_directory from public, anon;
grant select on table public.profile_directory to authenticated, service_role;

-- -------------------------------------------------------------
-- Atomic RPCs: enforce permissions inside the database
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
  if not public.has_permission('inventory.edit') then
    raise exception 'ليس لديك صلاحية تعديل المخزون';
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

  if v_remaining <= 0 and not public.has_permission('inventory.delete') then
    raise exception 'سحب كامل الكمية يتطلب صلاحية حذف الباليتات';
  end if;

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
volatile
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
  if not public.has_permission('inventory.edit') then
    raise exception 'ليس لديك صلاحية نقل الباليتات';
  end if;
  if v_row not in ('A','B','C','D','E','F','G','H','J','K') then
    raise exception 'الصف غير صحيح';
  end if;
  if p_position is null or p_position < 1 or p_position > 54 then
    raise exception 'رقم الموقع يجب أن يكون بين 1 و 54';
  end if;
  v_max_level := 5;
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
grant execute on function public.withdraw_quantity(text, numeric) to authenticated, service_role;
grant execute on function public.move_pallet(text, text, integer, integer) to authenticated, service_role;

-- Dashboard stats: security definer, requires dashboard.view.
create or replace function public.dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if not public.has_permission('dashboard.view') then
    raise exception 'ليس لديك صلاحية عرض لوحة التحكم';
  end if;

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
  into v_result
  from pallet_stats p cross join piece_stats s;

  return v_result;
end;
$$;

revoke all on function public.dashboard_stats() from public;
grant execute on function public.dashboard_stats() to authenticated, service_role;

-- Aggregated company usage for the companies section (no row-level leak).
create or replace function public.get_company_usage()
returns table (
  company_id uuid,
  pallets_count bigint,
  pieces_count bigint,
  total_quantity numeric
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('materials.view') then
    raise exception 'ليس لديك صلاحية عرض الشركات';
  end if;

  return query
  with pallet_agg as (
    select
      p.company_id,
      count(*)::bigint as pallets_count,
      coalesce(sum(p.quantity), 0)::numeric as total_quantity
    from public.pallets p
    where p.company_id is not null
    group by p.company_id
  ),
  piece_agg as (
    select
      x.company_id,
      count(*)::bigint as pieces_count,
      coalesce(sum(x.quantity), 0)::numeric as total_quantity
    from public.pieces x
    where x.company_id is not null
    group by x.company_id
  )
  select
    c.id,
    coalesce(pa.pallets_count, 0)::bigint,
    coalesce(xa.pieces_count, 0)::bigint,
    (coalesce(pa.total_quantity, 0) + coalesce(xa.total_quantity, 0))::numeric
  from public.companies c
  left join pallet_agg pa on pa.company_id = c.id
  left join piece_agg xa on xa.company_id = c.id
  order by c.name;
end;
$$;

revoke all on function public.get_company_usage() from public;
grant execute on function public.get_company_usage() to authenticated, service_role;

-- -------------------------------------------------------------
-- Row Level Security: deny by default, grant by permission
-- -------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.pallets enable row level security;
alter table public.pieces enable row level security;
alter table public.activity_logs enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'companies', 'pallets', 'pieces', 'activity_logs')
  loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- profiles: own row always (to read active state); all rows for account admins.
create policy profiles_select_own_or_accounts on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.can_access_accounts());

-- companies
create policy companies_select_active on public.companies
  for select to authenticated
  using (public.is_active_user());

create policy companies_insert_authorized on public.companies
  for insert to authenticated
  with check (
    public.has_any_permission(array['materials.create', 'inventory.create', 'inventory.edit'])
  );

create policy companies_update_authorized on public.companies
  for update to authenticated
  using (public.has_permission('materials.edit'))
  with check (public.has_permission('materials.edit'));

create policy companies_delete_authorized on public.companies
  for delete to authenticated
  using (public.has_permission('materials.delete'));

-- pallets
create policy pallets_select_inventory on public.pallets
  for select to authenticated
  using (public.has_permission('inventory.view'));

create policy pallets_insert_inventory on public.pallets
  for insert to authenticated
  with check (public.has_permission('inventory.create'));

create policy pallets_update_inventory on public.pallets
  for update to authenticated
  using (public.has_permission('inventory.edit'))
  with check (public.has_permission('inventory.edit'));

create policy pallets_delete_inventory on public.pallets
  for delete to authenticated
  using (public.has_permission('inventory.delete'));

-- pieces
create policy pieces_select_materials on public.pieces
  for select to authenticated
  using (public.has_permission('materials.view'));

create policy pieces_insert_materials on public.pieces
  for insert to authenticated
  with check (public.has_permission('materials.create'));

create policy pieces_update_materials on public.pieces
  for update to authenticated
  using (public.has_permission('materials.edit'))
  with check (public.has_permission('materials.edit'));

create policy pieces_delete_materials on public.pieces
  for delete to authenticated
  using (public.has_permission('materials.delete'));

-- activity logs: readable with view or export; writes only via triggers/service role.
create policy activity_logs_select_authorized on public.activity_logs
  for select to authenticated
  using (
    public.has_permission('activity_log.view')
    or public.has_permission('activity_log.export')
  );

-- Sticker tables (only if stickers_schema.sql has already been applied).
do $$
declare
  pol record;
begin
  if to_regclass('public.sticker_employees') is not null then
    execute 'alter table public.sticker_employees enable row level security';
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'sticker_employees'
    loop
      execute format('drop policy if exists %I on public.sticker_employees', pol.policyname);
    end loop;

    execute $policy$
      create policy sticker_employees_select_authorized on public.sticker_employees
        for select to authenticated
        using (
          public.has_any_permission(array[
            'stickers.view', 'stickers.create', 'stickers.edit',
            'stickers.delete', 'stickers.history', 'stickers.employees'
          ])
        )
    $policy$;
    execute $policy$
      create policy sticker_employees_insert_authorized on public.sticker_employees
        for insert to authenticated
        with check (public.has_permission('stickers.employees'))
    $policy$;
    execute $policy$
      create policy sticker_employees_update_authorized on public.sticker_employees
        for update to authenticated
        using (public.has_permission('stickers.employees'))
        with check (public.has_permission('stickers.employees'))
    $policy$;
    execute $policy$
      create policy sticker_employees_delete_authorized on public.sticker_employees
        for delete to authenticated
        using (public.has_permission('stickers.employees'))
    $policy$;
  end if;

  if to_regclass('public.sticker_production_records') is not null then
    execute 'alter table public.sticker_production_records enable row level security';
    for pol in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'sticker_production_records'
    loop
      execute format('drop policy if exists %I on public.sticker_production_records', pol.policyname);
    end loop;

    execute $policy$
      create policy sticker_records_select_authorized on public.sticker_production_records
        for select to authenticated
        using (
          public.has_permission('stickers.view')
          and (production_date = current_date or public.has_permission('stickers.history'))
        )
    $policy$;
    execute $policy$
      create policy sticker_records_insert_authorized on public.sticker_production_records
        for insert to authenticated
        with check (
          public.has_permission('stickers.create')
          and (production_date = current_date or public.has_permission('stickers.history'))
        )
    $policy$;
    execute $policy$
      create policy sticker_records_update_authorized on public.sticker_production_records
        for update to authenticated
        using (
          public.has_permission('stickers.edit')
          and (production_date = current_date or public.has_permission('stickers.history'))
        )
        with check (
          public.has_permission('stickers.edit')
          and (production_date = current_date or public.has_permission('stickers.history'))
        )
    $policy$;
    execute $policy$
      create policy sticker_records_delete_authorized on public.sticker_production_records
        for delete to authenticated
        using (
          public.has_permission('stickers.delete')
          and (production_date = current_date or public.has_permission('stickers.history'))
        )
    $policy$;
  end if;
end $$;

-- -------------------------------------------------------------
-- Grants: no anonymous access
-- -------------------------------------------------------------
revoke all on schema public from anon;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all routines in schema public from anon;
revoke all on all tables in schema public from public;
revoke all on all routines in schema public from public;

grant usage on schema public to authenticated, service_role;
grant all privileges on all tables in schema public to authenticated, service_role;
grant all privileges on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;

-- =============================================================
-- Bootstrap notes
-- Existing account admin0@gmail.com was promoted to super_admin.
-- Accounts created by that super_admin are logged in by username
-- plus password through Supabase Auth.
-- =============================================================

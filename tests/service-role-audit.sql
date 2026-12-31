begin;

do $$ begin
  begin
    execute 'create role anon';
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    execute 'create role authenticated';
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    execute 'create role service_role bypassrls';
  exception when duplicate_object or unique_violation then null;
  end;
  execute 'alter role service_role bypassrls';
end $$;

create schema auth;

create function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('test.auth_uid', true), '')::uuid;
$$;

create function auth.role()
returns text
language sql
stable
as $$
  select current_setting('test.auth_role', true);
$$;

create function public.has_permission(p_permission text)
returns boolean
language sql
stable
as $$
  select current_setting('test.allow_permission', true) = 'on';
$$;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table public.pallets (
  id uuid primary key default gen_random_uuid(),
  row_code text not null,
  position_number smallint not null,
  level_number smallint not null,
  location_code text generated always as (
    row_code || '-' || lpad(position_number::text, 2, '0') || '-' || lpad(level_number::text, 2, '0')
  ) stored,
  company_id uuid,
  item_name text not null,
  batch_code text,
  quantity numeric,
  status text not null default 'normal',
  expiry_date date
);

create table public.pieces (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,
  item_name text not null,
  batch_code text,
  quantity numeric,
  storage_location text,
  expiry_date date
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action_type text not null,
  item_name text,
  company_id uuid,
  batch_code text,
  quantity numeric,
  remaining_quantity numeric,
  source_location text,
  destination_location text,
  user_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

\ir ../supabase/migrations/20261231000200_single_admin_auth.sql
\ir ../supabase/migrations/20261231000300_service_role_audit.sql

create trigger pallets_activity_log
  after insert or update or delete on public.pallets
  for each row execute function public.log_pallet_change();

create trigger pieces_activity_log
  after insert or update or delete on public.pieces
  for each row execute function public.log_piece_change();

create trigger companies_activity_log
  after insert or update or delete on public.companies
  for each row execute function public.log_company_change();

do $$
begin
  if has_function_privilege('authenticated', 'public.withdraw_quantity(text, numeric)', 'EXECUTE') then
    raise exception 'authenticated must not execute withdraw_quantity';
  end if;
  if has_function_privilege('anon', 'public.dashboard_stats()', 'EXECUTE') then
    raise exception 'anon must not execute dashboard_stats';
  end if;
  if not has_function_privilege('service_role', 'public.withdraw_quantity(text, numeric)', 'EXECUTE') then
    raise exception 'service_role must execute withdraw_quantity';
  end if;
  if not has_function_privilege('service_role', 'public.dashboard_stats()', 'EXECUTE') then
    raise exception 'service_role must execute dashboard_stats';
  end if;
end $$;

set role service_role;

do $$
declare
  v_result jsonb;
  v_before integer;
  v_after integer;
begin
  perform set_config('test.auth_role', 'service_role', true);
  perform set_config('test.auth_uid', '', true);
  perform set_config('test.allow_permission', 'off', true);

  -- Service-role actions carry the internal actor header so triggers audit them.
  perform set_config('request.headers', '{"x-admin-actor":"1"}', true);
  insert into public.companies (id, name)
  values ('00000000-0000-0000-0000-000000000001', 'شركة اختبار');

  if not exists (
    select 1 from public.activity_logs
    where action_type = 'company_in'
      and item_name = 'شركة اختبار'
      and user_id is null
      and metadata ->> 'actor_name' = 'مدير النظام'
  ) then
    raise exception 'service-role company insert was not audited';
  end if;

  -- Requests without the actor header (migration imports) must not be audited.
  perform set_config('request.headers', '', true);
  insert into public.companies (id, name)
  values ('00000000-0000-0000-0000-000000000002', 'ترحيل صامت');
  if exists (
    select 1 from public.activity_logs where item_name = 'ترحيل صامت'
  ) then
    raise exception 'migration import produced an activity log';
  end if;

  -- Explicit skip must suppress audit even with the actor header.
  perform set_config('request.headers', '{"x-admin-actor":"1"}', true);
  perform set_config('app.skip_activity_log', '1', true);
  insert into public.companies (id, name)
  values ('00000000-0000-0000-0000-000000000003', 'بدون سجل');
  perform set_config('app.skip_activity_log', '', true);
  if exists (
    select 1 from public.activity_logs where item_name = 'بدون سجل'
  ) then
    raise exception 'skip_activity_log did not suppress audit';
  end if;

  insert into public.pallets (
    id, row_code, position_number, level_number, company_id,
    item_name, batch_code, quantity, status, expiry_date
  ) values (
    '00000000-0000-0000-0000-000000000101', 'A', 1, 1,
    '00000000-0000-0000-0000-000000000001',
    'مادة اختبار', 'B1', 10, 'normal', null
  );
  if not exists (
    select 1 from public.activity_logs
    where action_type = 'pallet_in'
      and item_name = 'مادة اختبار'
      and user_id is null
      and metadata ->> 'actor_name' = 'مدير النظام'
  ) then
    raise exception 'service-role pallet insert was not audited';
  end if;

  perform set_config('app.skip_activity_log', '', true);
  v_result := public.withdraw_quantity('A-01-01', 2);
  if (v_result ->> 'remaining')::numeric <> 8
    or (v_result ->> 'cleared')::boolean then
    raise exception 'unexpected withdraw result: %', v_result;
  end if;
  if (select quantity from public.pallets where location_code = 'A-01-01') <> 8 then
    raise exception 'withdraw did not update pallet quantity';
  end if;
  if not exists (
    select 1 from public.activity_logs
    where action_type = 'withdraw'
      and item_name = 'مادة اختبار'
      and user_id is null
      and (metadata ->> 'actor_name') = 'مدير النظام'
      and (metadata ->> 'cleared')::boolean = false
  ) then
    raise exception 'withdraw was not audited';
  end if;
  if exists (
    select 1 from public.activity_logs
    where action_type = 'pallet_edit' and item_name = 'مادة اختبار'
  ) then
    raise exception 'withdraw produced a duplicate edit log';
  end if;

  perform set_config('app.skip_activity_log', '', true);
  v_result := public.move_pallet('A-01-01', 'B', 2, 3);
  if v_result ->> 'destination' <> 'B-02-03' then
    raise exception 'unexpected move result: %', v_result;
  end if;
  if not exists (
    select 1 from public.pallets where location_code = 'B-02-03'
  ) then
    raise exception 'move did not relocate pallet';
  end if;
  if not exists (
    select 1 from public.activity_logs
    where action_type = 'move'
      and source_location = 'A-01-01'
      and destination_location = 'B-02-03'
      and user_id is null
      and metadata ->> 'actor_name' = 'مدير النظام'
  ) then
    raise exception 'move was not audited';
  end if;
  if exists (
    select 1 from public.activity_logs
    where action_type = 'pallet_edit' and item_name = 'مادة اختبار'
  ) then
    raise exception 'move produced a duplicate edit log';
  end if;

  perform set_config('app.skip_activity_log', '', true);
  v_result := public.dashboard_stats();
  if (v_result ->> 'occupied')::int <> 1
    or (v_result ->> 'pallets_quantity')::numeric <> 8
    or (v_result ->> 'pieces_count')::int <> 0 then
    raise exception 'unexpected dashboard stats: %', v_result;
  end if;

  -- Direct service-role writes without the action header remain audit-silent.
  select count(*) into v_before from public.activity_logs;
  perform set_config('request.headers', '', true);
  insert into public.pallets (
    id, row_code, position_number, level_number, item_name, quantity
  ) values (
    '00000000-0000-0000-0000-000000000102', 'C', 1, 1, 'بدون سجل', 1
  );
  select count(*) into v_after from public.activity_logs;
  if v_after <> v_before then
    raise exception 'unmarked service-role write produced an activity log';
  end if;
end $$;

commit;

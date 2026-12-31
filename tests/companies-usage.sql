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
    execute 'create role service_role';
  exception when duplicate_object or unique_violation then null;
  end;
end $$;

create schema auth;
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
  select p_permission = 'materials.view'
    and current_setting('test.materials_view', true) = 'on'
    and current_setting('test.auth_role', true) = 'authenticated';
$$;

create table public.companies (
  id uuid primary key,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pallets (
  id uuid primary key,
  company_id uuid references public.companies (id),
  item_name text not null,
  quantity numeric
);

create table public.pieces (
  id uuid primary key,
  company_id uuid references public.companies (id),
  item_name text not null,
  quantity numeric
);

\ir ../supabase/migrations/20261231000000_add_get_companies_usage.sql

insert into public.companies (id, name, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000001', 'شركة ألف', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
  ('00000000-0000-0000-0000-000000000002', 'شركة بلا سجلات', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
  ('00000000-0000-0000-0000-000000000003', 'شركة فقط قطع', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');

insert into public.pallets (id, company_id, item_name, quantity) values
  ('00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000001', 'مادة 1', 10),
  ('00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000001', 'مادة 2', null),
  ('00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000001', 'مادة 3', 5),
  ('00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000003', 'مادة 4', 2),
  ('00000000-0000-0000-0000-000000000105', null, 'مادة غير مرتبطة 1', 7),
  ('00000000-0000-0000-0000-000000000106', null, 'مادة غير مرتبطة 2', null);

insert into public.pieces (id, company_id, item_name, quantity) values
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000001', 'قطعة 1', 3),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000001', 'قطعة 2', null),
  ('00000000-0000-0000-0000-000000000203', null, 'قطعة غير مرتبطة', 4);

do $$
declare
  v_result jsonb;
  v_row jsonb;
  v_denied boolean := false;
begin
  if not (select prosecdef from pg_proc where oid = 'public.get_companies_usage()'::regprocedure) then
    raise exception 'get_companies_usage must be security definer';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.get_companies_usage()'::regprocedure
      and 'search_path=public, pg_temp' = any(proconfig)
  ) then
    raise exception 'get_companies_usage must set a safe search_path';
  end if;
  if not has_function_privilege('authenticated', 'public.get_companies_usage()', 'execute') then
    raise exception 'authenticated must be able to execute get_companies_usage';
  end if;
  if not has_function_privilege('service_role', 'public.get_companies_usage()', 'execute') then
    raise exception 'service_role must be able to execute get_companies_usage';
  end if;
  if has_function_privilege('anon', 'public.get_companies_usage()', 'execute') then
    raise exception 'anon must not be able to execute get_companies_usage';
  end if;

  perform set_config('test.auth_role', 'service_role', true);
  perform set_config('test.materials_view', 'off', true);
  v_result := public.get_companies_usage();

  if (v_result #>> '{totals,companies}')::int <> 3
    or (v_result #>> '{totals,pallets}')::int <> 6
    or (v_result #>> '{totals,pieces}')::int <> 3
    or (v_result #>> '{totals,pallets_quantity}')::numeric <> 24
    or (v_result #>> '{totals,pieces_quantity}')::numeric <> 7
    or (v_result #>> '{totals,total_quantity}')::numeric <> 31
    or (v_result #>> '{totals,unassigned_pallets}')::int <> 2
    or (v_result #>> '{totals,unassigned_pieces}')::int <> 1
  then
    raise exception 'unexpected totals: %', v_result->'totals';
  end if;

  if jsonb_array_length(v_result->'rows') <> 3 then
    raise exception 'expected all companies including empty ones';
  end if;

  select value into v_row
  from jsonb_array_elements(v_result->'rows')
  where value->>'name' = 'شركة ألف';
  if v_row is null
    or (v_row->>'pallets_count')::int <> 3
    or (v_row->>'pieces_count')::int <> 2
    or (v_row->>'materials_count')::int <> 5
    or (v_row->>'pallets_quantity')::numeric <> 15
    or (v_row->>'pieces_quantity')::numeric <> 3
    or (v_row->>'total_quantity')::numeric <> 18
  then
    raise exception 'unexpected company A row: %', v_row;
  end if;

  select value into v_row
  from jsonb_array_elements(v_result->'rows')
  where value->>'name' = 'شركة بلا سجلات';
  if v_row is null
    or (v_row->>'pallets_count')::int <> 0
    or (v_row->>'pieces_count')::int <> 0
    or (v_row->>'materials_count')::int <> 0
    or (v_row->>'pallets_quantity')::numeric <> 0
    or (v_row->>'pieces_quantity')::numeric <> 0
    or (v_row->>'total_quantity')::numeric <> 0
  then
    raise exception 'unexpected empty company row: %', v_row;
  end if;

  select value into v_row
  from jsonb_array_elements(v_result->'rows')
  where value->>'name' = 'شركة فقط قطع';
  if v_row is null
    or (v_row->>'pallets_count')::int <> 1
    or (v_row->>'pieces_count')::int <> 0
    or (v_row->>'pallets_quantity')::numeric <> 2
    or (v_row->>'pieces_quantity')::numeric <> 0
  then
    raise exception 'unexpected company C row: %', v_row;
  end if;

  perform set_config('test.auth_role', 'authenticated', true);
  perform set_config('test.materials_view', 'off', true);
  begin
    perform public.get_companies_usage();
    raise exception 'anonymous authenticated call without permission unexpectedly succeeded';
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'expected insufficient_privilege';
  end if;

  perform set_config('test.materials_view', 'on', true);
  v_result := public.get_companies_usage();
  if (v_result #>> '{totals,companies}')::int <> 3 then
    raise exception 'authorized authenticated call returned unexpected result';
  end if;

  perform set_config('test.auth_role', 'anon', true);
  perform set_config('test.materials_view', 'on', true);
  v_denied := false;
  begin
    perform public.get_companies_usage();
    raise exception 'anon call unexpectedly succeeded';
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'expected insufficient_privilege for anon';
  end if;

  delete from public.pallets;
  delete from public.pieces;

  perform set_config('test.auth_role', 'service_role', true);
  v_result := public.get_companies_usage();
  if (v_result #>> '{totals,companies}')::int <> 3
    or (v_result #>> '{totals,pallets}')::int <> 0
    or (v_result #>> '{totals,pieces}')::int <> 0
    or (v_result #>> '{totals,total_quantity}')::numeric <> 0
    or (v_result #>> '{totals,unassigned_pallets}')::int <> 0
    or (v_result #>> '{totals,unassigned_pieces}')::int <> 0
  then
    raise exception 'unexpected empty-table totals: %', v_result;
  end if;
end $$;

rollback;

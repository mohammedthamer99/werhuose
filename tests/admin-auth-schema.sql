do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    begin
      create role anon nologin noinherit;
    exception when duplicate_object or unique_violation then null;
    end;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    begin
      create role authenticated nologin noinherit;
    exception when duplicate_object or unique_violation then null;
    end;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    begin
      create role service_role nologin noinherit;
    exception when duplicate_object or unique_violation then null;
    end;
  end if;
end $$;

create table public.companies (id uuid primary key);

create or replace function public.get_my_permissions()
returns text[]
language sql
stable
as $$ select array[]::text[] $$;

create or replace function public.ensure_admin_user(p_email text)
returns uuid
language sql
security definer
set search_path = public, pg_temp
as $$ select '00000000-0000-0000-0000-000000000000'::uuid $$;

create table public.pallets (id uuid primary key);
insert into public.companies (id) values ('11111111-1111-1111-1111-111111111111');

create policy companies_legacy_public_read on public.companies
  for select to public using (true);
create policy pallets_legacy_anon_all on public.pallets
  for all to anon using (true) with check (true);

grant all privileges on table public.companies, public.pallets to anon, authenticated;
create function public.legacy_admin_rpc() returns text
language sql security definer as $$ select 'legacy-secret' $$;
grant execute on function public.legacy_admin_rpc() to public, anon;

\ir ../supabase/migrations/20261231000200_single_admin_auth.sql
\ir ../supabase/migrations/20261231000200_single_admin_auth.sql
\ir ../supabase/migrations/20261231000400_ip_scoped_pin_rate_limit.sql
\ir ../supabase/migrations/20261231000400_ip_scoped_pin_rate_limit.sql

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.admin_sessions'::regclass) then
    raise exception 'admin_sessions RLS is disabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.auth_rate_limit'::regclass) then
    raise exception 'auth_rate_limit RLS is disabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.companies'::regclass) then
    raise exception 'companies RLS is disabled by auth migration';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.pallets'::regclass) then
    raise exception 'pallets RLS is disabled by auth migration';
  end if;

  if has_schema_privilege('anon', 'public', 'USAGE') then
    raise exception 'anon can still use the public schema';
  end if;
  if has_schema_privilege('authenticated', 'public', 'USAGE') then
    raise exception 'authenticated can still use the public schema';
  end if;
  if has_function_privilege('anon', 'public.legacy_admin_rpc()', 'EXECUTE') then
    raise exception 'anon can still execute legacy public routines';
  end if;
  if has_function_privilege('authenticated', 'public.legacy_admin_rpc()', 'EXECUTE') then
    raise exception 'authenticated can still execute legacy public routines';
  end if;
  if has_table_privilege('anon', 'public.companies', 'SELECT') then
    raise exception 'anon can still select companies';
  end if;
  if has_table_privilege('anon', 'public.pallets', 'SELECT') then
    raise exception 'anon can still select pallets';
  end if;
  if has_table_privilege('authenticated', 'public.companies', 'SELECT') then
    raise exception 'authenticated can still select companies';
  end if;
  if has_table_privilege('authenticated', 'public.pallets', 'SELECT') then
    raise exception 'authenticated can still select pallets';
  end if;
  if has_table_privilege('anon', 'public.admin_sessions', 'SELECT') then
    raise exception 'anon can read admin_sessions';
  end if;
  if has_table_privilege('anon', 'public.auth_rate_limit', 'SELECT') then
    raise exception 'anon can read auth_rate_limit';
  end if;
  if has_table_privilege('authenticated', 'public.admin_sessions', 'SELECT') then
    raise exception 'authenticated can read admin_sessions';
  end if;
  if has_table_privilege('authenticated', 'public.auth_rate_limit', 'SELECT') then
    raise exception 'authenticated can read auth_rate_limit';
  end if;
  if not has_table_privilege('service_role', 'public.admin_sessions', 'SELECT, INSERT, UPDATE, DELETE') then
    raise exception 'service_role lacks admin_sessions access';
  end if;
  if not has_table_privilege('service_role', 'public.auth_rate_limit', 'SELECT, INSERT, UPDATE, DELETE') then
    raise exception 'service_role lacks auth_rate_limit access';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename in ('companies', 'pallets')
      and roles && array['anon'::name, 'public'::name]
  ) then
    raise exception 'legacy public/anon policies were not removed';
  end if;

  if has_function_privilege('anon', 'public.auth_claim_pin_attempt(text)', 'EXECUTE') then
    raise exception 'anon can execute auth_claim_pin_attempt';
  end if;
  if has_function_privilege('authenticated', 'public.auth_claim_pin_attempt(text)', 'EXECUTE') then
    raise exception 'authenticated can execute auth_claim_pin_attempt';
  end if;
  if has_function_privilege('anon', 'public.auth_record_pin_failure(text)', 'EXECUTE') then
    raise exception 'anon can execute auth_record_pin_failure';
  end if;
  if has_function_privilege('anon', 'public.auth_clear_pin_failures(text)', 'EXECUTE') then
    raise exception 'anon can execute auth_clear_pin_failures';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind in ('f', 'p')
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ) then
    raise exception 'anon can execute a public routine';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind in ('f', 'p')
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ) then
    raise exception 'authenticated can execute a public routine';
  end if;
  if not has_function_privilege('service_role', 'public.auth_claim_pin_attempt(text)', 'EXECUTE') then
    raise exception 'service_role cannot execute auth_claim_pin_attempt';
  end if;
  if not has_function_privilege('service_role', 'public.auth_record_pin_failure(text)', 'EXECUTE') then
    raise exception 'service_role cannot execute auth_record_pin_failure';
  end if;
  if not has_function_privilege('service_role', 'public.auth_clear_pin_failures(text)', 'EXECUTE') then
    raise exception 'service_role cannot execute auth_clear_pin_failures';
  end if;
end $$;

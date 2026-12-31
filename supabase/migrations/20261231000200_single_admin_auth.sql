-- Single-owner PIN authentication: server-only session and shared rate-limit state.
-- The PIN hash itself is never stored in the database; it lives in ADMIN_PIN_HASH.

create table if not exists public.admin_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  pin_fingerprint text not null check (pin_fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists admin_sessions_expires_at_idx
  on public.admin_sessions (expires_at);

create index if not exists admin_sessions_pin_fingerprint_idx
  on public.admin_sessions (pin_fingerprint);

create table if not exists public.auth_rate_limit (
  scope text primary key check (length(scope) between 1 and 100),
  failures integer not null default 0 check (failures >= 0),
  locked_until timestamptz,
  last_failure_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.admin_sessions enable row level security;
alter table public.auth_rate_limit enable row level security;

revoke all on schema public from public, anon, authenticated;
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all routines in schema public from public, anon, authenticated;
revoke all on table public.admin_sessions from public, anon, authenticated;
revoke all on table public.auth_rate_limit from public, anon, authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete on table public.admin_sessions to service_role;
grant select, insert, update, delete on table public.auth_rate_limit to service_role;

drop policy if exists admin_sessions_service_role_all on public.admin_sessions;
create policy admin_sessions_service_role_all on public.admin_sessions
  for all to service_role using (true) with check (true);

drop policy if exists auth_rate_limit_service_role_all on public.auth_rate_limit;
create policy auth_rate_limit_service_role_all on public.auth_rate_limit
  for all to service_role using (true) with check (true);

alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

create or replace function public.auth_claim_pin_attempt(p_scope text)
returns table (
  allowed boolean,
  retry_after_seconds integer,
  failures integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz;
  v_row public.auth_rate_limit%rowtype;
  v_failures integer;
  v_locked_until timestamptz := null;
  v_backoff integer := 0;
begin
  if p_scope is null or length(p_scope) = 0 then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  select *
  into v_row
  from public.auth_rate_limit
  where scope = p_scope
  for update;

  v_now := clock_timestamp();

  if v_row.locked_until is not null and v_row.locked_until > v_now then
    return query
    select
      false,
      greatest(
        1,
        ceil(extract(epoch from (v_row.locked_until - v_now)))::integer
      ),
      v_row.failures;
    return;
  end if;

  -- Reserve the attempt atomically before Argon2 verification so parallel
  -- requests cannot bypass the shared failure budget.
  v_failures := v_row.failures + 1;
  if v_failures >= 5 then
    v_backoff := least(
      300,
      30 * power(2, least(v_failures - 5, 4))::integer
    );
    v_locked_until := v_now + make_interval(secs => v_backoff);
  end if;

  update public.auth_rate_limit
  set
    failures = v_failures,
    locked_until = v_locked_until,
    updated_at = v_now
  where scope = p_scope;

  return query select true, 0, v_failures;
end;
$$;

create or replace function public.auth_record_pin_failure(p_scope text)
returns table (
  failures integer,
  retry_after_seconds integer,
  locked_until timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz;
  v_row public.auth_rate_limit%rowtype;
  v_retry_after integer := 0;
begin
  if p_scope is null or length(p_scope) = 0 then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  select *
  into v_row
  from public.auth_rate_limit
  where scope = p_scope
  for update;

  v_now := clock_timestamp();

  if v_row.locked_until is not null and v_row.locked_until > v_now then
    v_retry_after := greatest(
      1,
      ceil(extract(epoch from (v_row.locked_until - v_now)))::integer
    );
  end if;

  update public.auth_rate_limit
  set
    last_failure_at = v_now,
    updated_at = v_now
  where scope = p_scope;

  return query
  select
    v_row.failures,
    v_retry_after,
    case when v_retry_after > 0 then v_row.locked_until else null end;
end;
$$;

create or replace function public.auth_clear_pin_failures(p_scope text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_scope is null or length(p_scope) = 0 then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  update public.auth_rate_limit
  set
    failures = 0,
    locked_until = null,
    last_failure_at = null,
    updated_at = clock_timestamp()
  where scope = p_scope;
end;
$$;

revoke all on function public.auth_claim_pin_attempt(text) from public, anon, authenticated;
revoke all on function public.auth_record_pin_failure(text) from public, anon, authenticated;
revoke all on function public.auth_clear_pin_failures(text) from public, anon, authenticated;
grant execute on function public.auth_claim_pin_attempt(text) to service_role;
grant execute on function public.auth_record_pin_failure(text) to service_role;
grant execute on function public.auth_clear_pin_failures(text) to service_role;

-- Defense in depth: ensure anonymous visitors cannot read/write warehouse data
-- and remove legacy permissive policies that targeted PUBLIC or anon.
do $$
declare
  target_table text;
  policy_row record;
begin
  foreach target_table in array array[
    'profiles',
    'companies',
    'pallets',
    'pieces',
    'activity_logs',
    'sticker_employees',
    'sticker_production_records'
  ]
  loop
    if to_regclass(format('public.%I', target_table)) is not null then
      execute format('alter table public.%I enable row level security', target_table);
      execute format(
        'revoke all on table public.%I from anon, public',
        target_table
      );

      for policy_row in
        select policyname
        from pg_policies
        where schemaname = 'public'
          and tablename = target_table
          and (roles && array['anon'::name, 'public'::name])
      loop
        execute format(
          'drop policy if exists %I on public.%I',
          policy_row.policyname,
          target_table
        );
      end loop;
    end if;
  end loop;
end $$;

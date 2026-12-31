-- IP-scoped PIN rate limiting with a short distributed-failure guard.
-- Safe to rerun: adds one nullable column and replaces RPC bodies without
-- touching existing rows. The app stores only an HMAC of the client IP as the
-- scope, never the raw address.

alter table public.auth_rate_limit
  add column if not exists window_started_at timestamptz;

revoke all on table public.auth_rate_limit from public, anon, authenticated;
grant select, insert, update, delete on table public.auth_rate_limit to service_role;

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
  c_global_scope constant text := 'admin_pin:global';
  c_global_window constant interval := interval '10 minutes';
  c_global_cooldown constant interval := interval '15 seconds';
  v_now timestamptz;
  v_row public.auth_rate_limit%rowtype;
  v_global public.auth_rate_limit%rowtype;
  v_failures integer;
  v_locked_until timestamptz := null;
  v_backoff integer := 0;
  v_retry integer;
begin
  if p_scope is null or length(p_scope) between 1 and 100 is not true then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;
  if p_scope = c_global_scope then
    raise exception 'reserved rate limit scope' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (c_global_scope)
  on conflict (scope) do nothing;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  select *
  into v_global
  from public.auth_rate_limit
  where scope = c_global_scope
  for update;

  select *
  into v_row
  from public.auth_rate_limit
  where scope = p_scope
  for update;

  v_now := clock_timestamp();

  if v_global.window_started_at is not null
    and v_global.window_started_at <= v_now - c_global_window
  then
    update public.auth_rate_limit
    set
      failures = 0,
      locked_until = null,
      window_started_at = null,
      updated_at = v_now
    where scope = c_global_scope;
    v_global.failures := 0;
    v_global.locked_until := null;
    v_global.window_started_at := null;
  end if;

  if v_global.locked_until is not null and v_global.locked_until > v_now then
    v_retry := greatest(
      1,
      ceil(extract(epoch from (v_global.locked_until - v_now)))::integer
    );
    return query select false, v_retry, 0;
    return;
  end if;

  if v_row.locked_until is not null and v_row.locked_until > v_now then
    v_retry := greatest(
      1,
      ceil(extract(epoch from (v_row.locked_until - v_now)))::integer
    );
    return query select false, v_retry, v_row.failures;
    return;
  end if;

  -- Reserve the attempt atomically before Argon2 verification so parallel
  -- requests cannot bypass the per-IP failure budget.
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
  c_global_scope constant text := 'admin_pin:global';
  c_global_window constant interval := interval '10 minutes';
  c_distinct_ip_threshold constant integer := 10;
  c_global_cooldown constant interval := interval '15 seconds';
  v_now timestamptz;
  v_row public.auth_rate_limit%rowtype;
  v_global public.auth_rate_limit%rowtype;
  v_retry_ip integer := 0;
  v_retry_global integer := 0;
  v_retry integer := 0;
  v_locked_until timestamptz := null;
begin
  if p_scope is null or length(p_scope) between 1 and 100 is not true then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;
  if p_scope = c_global_scope then
    raise exception 'reserved rate limit scope' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (c_global_scope)
  on conflict (scope) do nothing;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  select *
  into v_global
  from public.auth_rate_limit
  where scope = c_global_scope
  for update;

  select *
  into v_row
  from public.auth_rate_limit
  where scope = p_scope
  for update;

  v_now := clock_timestamp();

  if v_global.window_started_at is null
    or v_global.window_started_at <= v_now - c_global_window
  then
    v_global.window_started_at := v_now;
    v_global.failures := 0;
    v_global.locked_until := null;
  end if;

  update public.auth_rate_limit
  set
    last_failure_at = v_now,
    updated_at = v_now
  where scope = p_scope;

  -- Count each IP once per global window. Repeating failures from one IP can
  -- never raise the distributed guard by itself.
  if v_row.window_started_at is null
    or v_row.window_started_at < v_global.window_started_at
  then
    v_global.failures := v_global.failures + 1;
    update public.auth_rate_limit
    set window_started_at = v_global.window_started_at
    where scope = p_scope;

    if v_global.failures >= c_distinct_ip_threshold then
      v_global.locked_until := greatest(
        coalesce(v_global.locked_until, v_now),
        v_now + c_global_cooldown
      );
    end if;
  end if;

  update public.auth_rate_limit
  set
    failures = v_global.failures,
    window_started_at = v_global.window_started_at,
    locked_until = v_global.locked_until,
    updated_at = v_now
  where scope = c_global_scope;

  if v_row.locked_until is not null and v_row.locked_until > v_now then
    v_retry_ip := greatest(
      1,
      ceil(extract(epoch from (v_row.locked_until - v_now)))::integer
    );
  end if;

  if v_global.locked_until is not null and v_global.locked_until > v_now then
    v_retry_global := greatest(
      1,
      ceil(extract(epoch from (v_global.locked_until - v_now)))::integer
    );
  end if;

  v_retry := greatest(v_retry_ip, v_retry_global);
  if v_retry = 0 then
    v_locked_until := null;
  elsif v_retry_global >= v_retry_ip then
    v_locked_until := v_global.locked_until;
  else
    v_locked_until := v_row.locked_until;
  end if;

  return query select v_row.failures, v_retry, v_locked_until;
end;
$$;

create or replace function public.auth_clear_pin_failures(p_scope text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_global_scope constant text := 'admin_pin:global';
begin
  if p_scope is null or length(p_scope) between 1 and 100 is not true then
    raise exception 'rate limit scope is required' using errcode = '22023';
  end if;
  if p_scope = c_global_scope then
    raise exception 'reserved rate limit scope' using errcode = '22023';
  end if;

  insert into public.auth_rate_limit (scope)
  values (p_scope)
  on conflict (scope) do nothing;

  -- Keep window_started_at as the per-IP dedupe marker for the global guard.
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

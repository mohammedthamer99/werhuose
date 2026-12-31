-- Service-role runtime compatibility and audit metadata.
-- The application authenticates the single owner with a PIN and then performs
-- data operations through the Supabase service role. These functions must keep
-- their granular guards for direct authenticated callers, while allowing the
-- already-guarded server actions to operate and preserving activity logging.

create or replace function public.audit_actor_present()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    or (
      coalesce(auth.role(), '') = 'service_role'
      and coalesce(
        nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-admin-actor',
        ''
      ) = '1'
    );
$$;

revoke all on function public.audit_actor_present() from public, anon, authenticated, service_role;

create or replace function public.log_pallet_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text := case when auth.uid() is null then 'مدير النظام' else null end;
begin
  if not public.audit_actor_present() then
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
      jsonb_build_object('status', new.status, 'expiry_date', new.expiry_date, 'actor_name', v_actor_name)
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
        'expiry_date', new.expiry_date,
        'actor_name', v_actor_name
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
      jsonb_build_object('status', old.status, 'expiry_date', old.expiry_date, 'actor_name', v_actor_name)
    );
    return old;
  end if;
end;
$$;

create or replace function public.log_piece_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text := case when auth.uid() is null then 'مدير النظام' else null end;
begin
  if not public.audit_actor_present() then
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
      jsonb_build_object('expiry_date', new.expiry_date, 'actor_name', v_actor_name)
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
        'expiry_date', new.expiry_date,
        'actor_name', v_actor_name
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
      jsonb_build_object('expiry_date', old.expiry_date, 'actor_name', v_actor_name)
    );
    return old;
  end if;
end;
$$;

create or replace function public.log_company_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_name text := case when auth.uid() is null then 'مدير النظام' else null end;
begin
  if not public.audit_actor_present() then
    return coalesce(new, old);
  end if;
  if coalesce(current_setting('app.skip_activity_log', true), '') = '1' then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values ('company_in', new.name, new.id, auth.uid(), jsonb_build_object('actor_name', v_actor_name));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values (
      'company_edit', new.name, new.id, auth.uid(),
      jsonb_build_object('previous_name', old.name, 'actor_name', v_actor_name)
    );
    return new;
  else
    insert into public.activity_logs (action_type, item_name, company_id, user_id, metadata)
    values (
      'company_delete', old.name, null, auth.uid(),
      jsonb_build_object('company_id', old.id, 'actor_name', v_actor_name)
    );
    return old;
  end if;
end;
$$;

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
  v_service boolean := coalesce(auth.role(), '') = 'service_role';
  v_actor_name text := case when auth.uid() is null then 'مدير النظام' else null end;
begin
  if not v_service then
    if auth.uid() is null then
      raise exception 'يجب تسجيل الدخول لتنفيذ العملية';
    end if;
    if not public.has_permission('inventory.edit') then
      raise exception 'ليس لديك صلاحية تعديل المخزون';
    end if;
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

  if v_remaining <= 0 and not v_service and not public.has_permission('inventory.delete') then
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
    jsonb_build_object('cleared', v_remaining = 0, 'status', v_pallet.status, 'actor_name', v_actor_name)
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
  v_service boolean := coalesce(auth.role(), '') = 'service_role';
  v_actor_name text := case when auth.uid() is null then 'مدير النظام' else null end;
begin
  if not v_service then
    if auth.uid() is null then
      raise exception 'يجب تسجيل الدخول لتنفيذ العملية';
    end if;
    if not public.has_permission('inventory.edit') then
      raise exception 'ليس لديك صلاحية نقل الباليتات';
    end if;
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
    jsonb_build_object('status', v_pallet.status, 'actor_name', v_actor_name)
  );

  return jsonb_build_object('destination', v_destination);
end;
$$;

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
  if coalesce(auth.role(), '') <> 'service_role'
    and not public.has_permission('dashboard.view') then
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

revoke all on function public.log_pallet_change() from public, anon, authenticated, service_role;
revoke all on function public.log_piece_change() from public, anon, authenticated, service_role;
revoke all on function public.log_company_change() from public, anon, authenticated, service_role;
revoke all on function public.withdraw_quantity(text, numeric) from public, anon, authenticated;
revoke all on function public.move_pallet(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.dashboard_stats() from public, anon, authenticated;
grant execute on function public.withdraw_quantity(text, numeric) to service_role;
grant execute on function public.move_pallet(text, text, integer, integer) to service_role;
grant execute on function public.dashboard_stats() to service_role;

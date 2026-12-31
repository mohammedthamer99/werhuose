-- Atomic pallet movement/replacement and multi-item withdrawals.
-- These RPCs are callable only by the server-side service-role client that
-- carries the internal x-admin-actor marker after the Server Action checks permissions.

alter table public.pallets
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create or replace function public.withdraw_multi_item(
  p_location text,
  p_item_index integer,
  p_item_name text,
  p_batch_code text,
  p_expected_quantity numeric,
  p_quantity numeric,
  p_can_delete boolean default false
)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, pg_temp
as $$
declare
  v_pallet public.pallets%rowtype;
  v_items jsonb;
  v_selected jsonb;
  v_remaining_items jsonb;
  v_selected_remaining numeric;
  v_primary jsonb;
  v_primary_quantity numeric;
  v_carton_packing numeric;
  v_expiry_date date;
  v_has_sticker boolean;
  v_metadata jsonb;
  v_actor_name text := 'مدير النظام';
begin
  if coalesce(auth.role(), '') <> 'service_role'
    or not public.audit_actor_present() then
    raise exception 'غير مصرح بتنفيذ عملية السحب الذرية' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'الكمية المسحوبة يجب أن تكون أكبر من صفر';
  end if;
  if p_item_index is null or p_item_index < 0 then
    raise exception 'المادة المحددة غير صحيحة';
  end if;

  select * into v_pallet
  from public.pallets
  where location_code = p_location
  for update;

  if not found then
    raise exception 'الموقع % غير موجود', p_location;
  end if;

  v_items := v_pallet.metadata -> 'items';
  if jsonb_typeof(v_items) is distinct from 'array' then
    raise exception 'الباليت لم يعد يحتوي عدة مواد؛ حدّث البيانات وحاول مجدداً';
  end if;
  if jsonb_array_length(v_items) <= 1 then
    raise exception 'الباليت لم يعد يحتوي عدة مواد؛ حدّث البيانات وحاول مجدداً';
  end if;
  if p_item_index >= jsonb_array_length(v_items) then
    raise exception 'المادة المحددة لم تعد موجودة؛ حدّث البيانات وحاول مجدداً';
  end if;

  v_selected := v_items -> p_item_index;
  if v_selected ->> 'item_name' is distinct from p_item_name
    or nullif(v_selected ->> 'batch_code', '') is distinct from p_batch_code
    or nullif(v_selected ->> 'quantity', '')::numeric is distinct from p_expected_quantity then
    raise exception 'تغيرت بيانات المواد في الباليت؛ حدّث البيانات وحاول مجدداً';
  end if;
  if nullif(v_selected ->> 'quantity', '') is null then
    raise exception 'لا توجد كمية مسجلة للمادة المحددة';
  end if;

  v_selected_remaining := (v_selected ->> 'quantity')::numeric - p_quantity;
  if v_selected_remaining < 0 then
    raise exception 'الكمية المطلوبة أكبر من المتوفر من المادة المحددة (%)',
      (v_selected ->> 'quantity')::numeric;
  end if;

  if v_selected_remaining = 0 then
    select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb)
    into v_remaining_items
    from jsonb_array_elements(v_items) with ordinality
    where ordinality <> p_item_index + 1;
  else
    v_remaining_items := jsonb_set(
      v_items,
      array[p_item_index::text, 'quantity'],
      to_jsonb(v_selected_remaining),
      false
    );
  end if;

  perform set_config('app.skip_activity_log', '1', true);

  if jsonb_array_length(v_remaining_items) = 0 then
    if not coalesce(p_can_delete, false) then
      raise exception 'سحب كامل الكمية يتطلب صلاحية حذف الباليتات' using errcode = '42501';
    end if;
    delete from public.pallets where id = v_pallet.id;
    v_primary_quantity := 0;
  else
    v_primary := v_remaining_items -> 0;
    select
      case when count(nullif(value ->> 'quantity', '')::numeric) = 0 then null
           else sum(nullif(value ->> 'quantity', '')::numeric) end,
      min(nullif(value ->> 'expiry_date', '')::date),
      bool_and(coalesce((value ->> 'has_sticker')::boolean, false))
    into v_primary_quantity, v_expiry_date, v_has_sticker
    from jsonb_array_elements(v_remaining_items);

    v_carton_packing := nullif(v_primary ->> 'carton_packing', '')::numeric;
    v_metadata := coalesce(v_pallet.metadata, '{}'::jsonb) - 'items';
    if jsonb_array_length(v_remaining_items) > 1 then
      v_metadata := jsonb_set(v_metadata, '{items}', v_remaining_items, true);
    end if;

    update public.pallets
    set item_name = v_primary ->> 'item_name',
        batch_code = nullif(v_primary ->> 'batch_code', ''),
        quantity = v_primary_quantity,
        carton_packing = v_carton_packing,
        expiry_date = v_expiry_date,
        has_sticker = v_has_sticker,
        metadata = v_metadata
    where id = v_pallet.id;
  end if;

  insert into public.activity_logs (
    action_type, item_name, company_id, batch_code, quantity,
    remaining_quantity, source_location, user_id, metadata
  ) values (
    'withdraw', v_selected ->> 'item_name', v_pallet.company_id,
    nullif(v_selected ->> 'batch_code', ''), p_quantity,
    v_selected_remaining, v_pallet.location_code, auth.uid(),
    jsonb_build_object(
      'cleared', jsonb_array_length(v_remaining_items) = 0,
      'multi_item', true,
      'actor_name', v_actor_name
    )
  );

  return jsonb_build_object(
    'remaining', coalesce(v_primary_quantity, 0),
    'item_remaining', v_selected_remaining,
    'cleared', jsonb_array_length(v_remaining_items) = 0
  );
end;
$$;

create or replace function public.move_pallet_atomic(
  p_source text,
  p_row text,
  p_position integer,
  p_level integer,
  p_item_index integer default null,
  p_item_name text default null,
  p_batch_code text default null,
  p_expected_quantity numeric default null,
  p_replace_occupied boolean default false,
  p_actor_name text default null
)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, pg_temp
as $$
declare
  v_source public.pallets%rowtype;
  v_occupant public.pallets%rowtype;
  v_items jsonb;
  v_selected jsonb;
  v_remaining_items jsonb;
  v_primary jsonb;
  v_primary_quantity numeric;
  v_carton_packing numeric;
  v_expiry_date date;
  v_has_sticker boolean;
  v_metadata jsonb;
  v_row text := upper(btrim(p_row));
  v_destination text;
  v_actor text := coalesce(nullif(btrim(p_actor_name), ''), 'مدير النظام');
  v_partial boolean := p_item_index is not null;
begin
  if coalesce(auth.role(), '') <> 'service_role'
    or not public.audit_actor_present() then
    raise exception 'غير مصرح بتنفيذ عملية النقل الذرية' using errcode = '42501';
  end if;
  if v_row not in ('A','B','C','D','E','F','G','H','J','K') then
    raise exception 'الصف غير صحيح';
  end if;
  if p_position is null or p_position < 1 or p_position > 54 then
    raise exception 'رقم الموقع يجب أن يكون بين 1 و 54';
  end if;
  if p_level is null or p_level < 1
    or p_level > (case when v_row in ('A','K') then 4 else 5 end) then
    raise exception 'رقم الدور غير صحيح';
  end if;
  v_destination := v_row || '-' || lpad(p_position::text, 2, '0')
    || '-' || lpad(p_level::text, 2, '0');
  if v_destination = p_source then
    raise exception 'اختر موقعاً مختلفاً';
  end if;

  select * into v_source
  from public.pallets
  where location_code = p_source
  for update;
  if not found then
    raise exception 'الموقع % غير موجود', p_source;
  end if;

  select * into v_occupant
  from public.pallets
  where location_code = v_destination
  for update;

  if found and not coalesce(p_replace_occupied, false) then
    raise exception 'الموقع الجديد % مشغول', v_destination;
  end if;

  if v_partial then
    v_items := v_source.metadata -> 'items';
    if p_item_index < 0 or jsonb_typeof(v_items) is distinct from 'array' then
      raise exception 'المادة المحددة لم تعد موجودة؛ حدّث البيانات وحاول مجدداً';
    end if;
    if jsonb_array_length(v_items) <= 1
      or p_item_index >= jsonb_array_length(v_items) then
      raise exception 'المادة المحددة لم تعد موجودة؛ حدّث البيانات وحاول مجدداً';
    end if;
    v_selected := v_items -> p_item_index;
    if v_selected ->> 'item_name' is distinct from p_item_name
      or nullif(v_selected ->> 'batch_code', '') is distinct from p_batch_code
      or nullif(v_selected ->> 'quantity', '')::numeric is distinct from p_expected_quantity then
      raise exception 'تغيرت بيانات المواد في الباليت؛ حدّث البيانات وحاول مجدداً';
    end if;
    select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb)
    into v_remaining_items
    from jsonb_array_elements(v_items) with ordinality
    where ordinality <> p_item_index + 1;
  end if;

  perform set_config('app.skip_activity_log', '1', true);

  if v_occupant.id is not null then
    delete from public.pallets where id = v_occupant.id;
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, user_id, metadata
    ) values (
      'pallet_out', v_occupant.item_name, v_occupant.company_id,
      v_occupant.batch_code, v_occupant.quantity, v_occupant.location_code,
      auth.uid(), jsonb_build_object('status', v_occupant.status, 'actor_name', v_actor,
        'replaced_during_move', true)
    );
  end if;

  if not v_partial then
    update public.pallets
    set row_code = v_row, position_number = p_position, level_number = p_level
    where id = v_source.id;
    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, destination_location, user_id, metadata
    ) values (
      'move', v_source.item_name, v_source.company_id, v_source.batch_code,
      v_source.quantity, v_source.location_code, v_destination, auth.uid(),
      jsonb_build_object('status', v_source.status, 'actor_name', v_actor,
        'replaced', v_occupant.id is not null)
    );
  else
    insert into public.pallets (
      row_code, position_number, level_number, company_id, item_name,
      batch_code, quantity, carton_packing, has_sticker, status, expiry_date, metadata
    ) values (
      v_row, p_position, p_level, v_source.company_id,
      v_selected ->> 'item_name', nullif(v_selected ->> 'batch_code', ''),
      nullif(v_selected ->> 'quantity', '')::numeric,
      nullif(v_selected ->> 'carton_packing', '')::numeric,
      coalesce((v_selected ->> 'has_sticker')::boolean, false),
      v_source.status, nullif(v_selected ->> 'expiry_date', '')::date, '{}'::jsonb
    );

    v_primary := v_remaining_items -> 0;
    select
      case when count(nullif(value ->> 'quantity', '')::numeric) = 0 then null
           else sum(nullif(value ->> 'quantity', '')::numeric) end,
      min(nullif(value ->> 'expiry_date', '')::date),
      bool_and(coalesce((value ->> 'has_sticker')::boolean, false))
    into v_primary_quantity, v_expiry_date, v_has_sticker
    from jsonb_array_elements(v_remaining_items);
    v_carton_packing := nullif(v_primary ->> 'carton_packing', '')::numeric;
    v_metadata := coalesce(v_source.metadata, '{}'::jsonb) - 'items';
    if jsonb_array_length(v_remaining_items) > 1 then
      v_metadata := jsonb_set(v_metadata, '{items}', v_remaining_items, true);
    end if;

    update public.pallets
    set item_name = v_primary ->> 'item_name',
        batch_code = nullif(v_primary ->> 'batch_code', ''),
        quantity = v_primary_quantity,
        carton_packing = v_carton_packing,
        expiry_date = v_expiry_date,
        has_sticker = v_has_sticker,
        metadata = v_metadata
    where id = v_source.id;

    insert into public.activity_logs (
      action_type, item_name, company_id, batch_code, quantity,
      source_location, destination_location, user_id, metadata
    ) values (
      'move', v_selected ->> 'item_name', v_source.company_id,
      nullif(v_selected ->> 'batch_code', ''),
      nullif(v_selected ->> 'quantity', '')::numeric,
      v_source.location_code, v_destination, auth.uid(),
      jsonb_build_object('status', v_source.status, 'actor_name', v_actor,
        'partial', true, 'moved_item', v_selected ->> 'item_name',
        'replaced', v_occupant.id is not null)
    );
  end if;

  return jsonb_build_object('destination', v_destination);
end;
$$;

revoke all on function public.withdraw_multi_item(text, integer, text, text, numeric, numeric, boolean)
  from public, anon, authenticated;
revoke all on function public.move_pallet_atomic(text, text, integer, integer, integer, text, text, numeric, boolean, text)
  from public, anon, authenticated;
grant execute on function public.withdraw_multi_item(text, integer, text, text, numeric, numeric, boolean)
  to service_role;
grant execute on function public.move_pallet_atomic(text, text, integer, integer, integer, text, text, numeric, boolean, text)
  to service_role;

\ir service-role-audit.sql

reset role;
alter table public.pallets add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.pallets add column if not exists carton_packing numeric;
alter table public.pallets add column if not exists has_sticker boolean not null default false;

\ir ../supabase/migrations/20270101000000_atomic_pallet_operations.sql

set role service_role;
select set_config('test.auth_role', 'service_role', false);
select set_config('test.auth_uid', '', false);
select set_config('request.headers', '{"x-admin-actor":"1"}', false);

do $$
declare
  v_result jsonb;
  v_source_id uuid;
  v_occupant_id uuid;
  v_failed boolean;
begin
  if has_function_privilege('authenticated',
    'public.move_pallet_atomic(text,text,integer,integer,integer,text,text,numeric,boolean,text)', 'execute') then
    raise exception 'authenticated must not execute move_pallet_atomic';
  end if;
  if has_function_privilege('authenticated',
    'public.withdraw_multi_item(text,integer,text,text,numeric,numeric,boolean)', 'execute') then
    raise exception 'authenticated must not execute withdraw_multi_item';
  end if;
  if not has_function_privilege('service_role',
    'public.move_pallet_atomic(text,text,integer,integer,integer,text,text,numeric,boolean,text)', 'execute')
    or not has_function_privilege('service_role',
    'public.withdraw_multi_item(text,integer,text,text,numeric,numeric,boolean)', 'execute') then
    raise exception 'service_role must execute atomic pallet RPCs';
  end if;

  -- Full move + occupied destination replacement is one transaction.
  insert into public.pallets (row_code, position_number, level_number, item_name, quantity)
  values ('A', 2, 1, 'مصدر كامل', 5) returning id into v_source_id;
  insert into public.pallets (row_code, position_number, level_number, item_name, quantity)
  values ('B', 2, 1, 'وجهة قديمة', 9) returning id into v_occupant_id;

  v_result := public.move_pallet_atomic('A-02-01', 'B', 2, 1, null, null, null, null, true, 'مسؤول اختبار');
  if v_result ->> 'destination' <> 'B-02-01'
    or not exists (select 1 from public.pallets where id = v_source_id and location_code = 'B-02-01')
    or exists (select 1 from public.pallets where id = v_occupant_id) then
    raise exception 'full replacement did not complete atomically: %', v_result;
  end if;
  if not exists (select 1 from public.activity_logs where action_type = 'pallet_out'
    and item_name = 'وجهة قديمة' and metadata ->> 'replaced_during_move' = 'true')
    or not exists (select 1 from public.activity_logs where action_type = 'move'
    and source_location = 'A-02-01' and destination_location = 'B-02-01') then
    raise exception 'full replacement activity logs missing';
  end if;

  -- Partial move + replacement keeps the other item at the source.
  insert into public.pallets (
    row_code, position_number, level_number, item_name, quantity, metadata
  ) values (
    'C', 1, 1, 'مادة أولى', 10,
    '{"items":[
      {"item_name":"مادة أولى","batch_code":"C1","quantity":3,"carton_packing":1,"expiry_date":null,"has_sticker":false},
      {"item_name":"مادة ثانية","batch_code":"C2","quantity":7,"carton_packing":2,"expiry_date":null,"has_sticker":true}
    ]}'::jsonb
  );
  insert into public.pallets (row_code, position_number, level_number, item_name, quantity)
  values ('D', 1, 1, 'وجهة جزئية قديمة', 1);

  v_result := public.move_pallet_atomic(
    'C-01-01', 'D', 1, 1, 0, 'مادة أولى', 'C1', 3, true, 'مسؤول اختبار'
  );
  if v_result ->> 'destination' <> 'D-01-01'
    or not exists (select 1 from public.pallets
      where location_code = 'D-01-01' and item_name = 'مادة أولى' and quantity = 3)
    or not exists (select 1 from public.pallets
      where location_code = 'C-01-01' and item_name = 'مادة ثانية'
        and quantity = 7 and not (metadata ? 'items')) then
    raise exception 'partial replacement did not preserve source/destination: %', v_result;
  end if;

  -- A failure after deleting the occupant must roll back the deletion.
  insert into public.pallets (row_code, position_number, level_number, item_name, quantity)
  values ('E', 1, 1, 'مصدر يجب أن يبقى', 4);
  insert into public.pallets (row_code, position_number, level_number, item_name, quantity)
  values ('F', 1, 1, 'وجهة يجب أن تبقى', 2);
  create or replace function public.fail_atomic_move_test()
  returns trigger language plpgsql as $fn$
  begin
    if old.location_code = 'E-01-01' and new.location_code = 'G-01-01' then
      raise exception 'forced update failure';
    end if;
    return new;
  end;
  $fn$;
  create trigger fail_atomic_move_test
    before update on public.pallets
    for each row execute function public.fail_atomic_move_test();

  v_failed := false;
  begin
    perform public.move_pallet_atomic('E-01-01', 'G', 1, 1, null, null, null, null, true, 'مسؤول اختبار');
  exception when others then
    v_failed := true;
  end;
  drop trigger fail_atomic_move_test on public.pallets;
  drop function public.fail_atomic_move_test();
  if not v_failed
    or not exists (select 1 from public.pallets where location_code = 'E-01-01')
    or not exists (select 1 from public.pallets where location_code = 'F-01-01') then
    raise exception 'failed move did not roll back source and occupied destination';
  end if;

  -- Multi-item withdrawal updates the selected item under a row lock.
  insert into public.pallets (
    row_code, position_number, level_number, item_name, quantity, metadata
  ) values (
    'G', 2, 1, 'سحب أول', 15,
    '{"items":[
      {"item_name":"سحب أول","batch_code":"G1","quantity":10,"carton_packing":1,"expiry_date":null,"has_sticker":false},
      {"item_name":"سحب ثاني","batch_code":"G2","quantity":5,"carton_packing":1,"expiry_date":null,"has_sticker":false}
    ]}'::jsonb
  );
  v_result := public.withdraw_multi_item('G-02-01', 0, 'سحب أول', 'G1', 10, 4, false);
  if (v_result ->> 'remaining')::numeric <> 11
    or (v_result ->> 'item_remaining')::numeric <> 6
    or (v_result ->> 'cleared')::boolean
    or (select (metadata #>> '{items,0,quantity}')::numeric from public.pallets where location_code = 'G-02-01') <> 6 then
    raise exception 'multi-item withdrawal returned incorrect result: %', v_result;
  end if;

  v_failed := false;
  begin
    perform public.withdraw_multi_item('G-02-01', 0, 'سحب أول', 'G1', 10, 1, false);
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'stale multi-item quantity was accepted';
  end if;

  v_failed := false;
  begin
    perform public.withdraw_multi_item('G-02-01', 0, 'سحب أول', 'G1', 6, 7, false);
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'withdrawal larger than available quantity was accepted';
  end if;
end $$;

reset role;

-- Used by the Node test to force overlapping calls against the same row.
create or replace function public.atomic_withdraw_test_delay()
returns trigger language plpgsql as $$
begin
  if old.location_code = 'H-01-01' then
    perform pg_sleep(0.75);
  end if;
  return new;
end;
$$;
create trigger atomic_withdraw_test_delay
  before update on public.pallets
  for each row execute function public.atomic_withdraw_test_delay();

insert into public.pallets (
  row_code, position_number, level_number, item_name, quantity, metadata
) values (
  'H', 1, 1, 'تزامن أول', 12,
  '{"items":[
    {"item_name":"تزامن أول","batch_code":"H1","quantity":10,"carton_packing":1,"expiry_date":null,"has_sticker":false},
    {"item_name":"تزامن ثاني","batch_code":"H2","quantity":2,"carton_packing":1,"expiry_date":null,"has_sticker":false}
  ]}'::jsonb
);

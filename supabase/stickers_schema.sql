-- =============================================================
-- قسم الستيكر (Simple daily production tracking)
-- Run manually in Supabase SQL editor AFTER supabase/schema.sql,
-- supabase/auth_permissions_enum.sql and
-- supabase/auth_permissions_schema.sql.
-- Safe to re-run: it only creates the two simple tables/indexes
-- and never drops existing tables or data.
-- =============================================================

create extension if not exists pgcrypto;

-- -------------------------------------------------------------
-- Tables
-- -------------------------------------------------------------
create table if not exists public.sticker_employees (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(btrim(full_name)) > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sticker_employees_name_unique
  on public.sticker_employees (lower(btrim(full_name)));

create table if not exists public.sticker_production_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.sticker_employees (id) on delete restrict,
  material_name text not null check (length(btrim(material_name)) > 0),
  batch_code text not null check (length(btrim(batch_code)) > 0),
  quantity integer not null check (quantity > 0),
  production_date date not null default current_date,
  created_by uuid,
  created_by_name text,
  updated_by uuid,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sticker_records_date_idx
  on public.sticker_production_records (production_date desc);
create index if not exists sticker_records_employee_idx
  on public.sticker_production_records (employee_id);
create index if not exists sticker_records_batch_idx
  on public.sticker_production_records (batch_code);
create index if not exists sticker_records_material_idx
  on public.sticker_production_records (material_name);

-- -------------------------------------------------------------
-- updated_at trigger
-- -------------------------------------------------------------
create or replace function public.sticker_touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists sticker_employees_touch_updated_at on public.sticker_employees;
create trigger sticker_employees_touch_updated_at
  before update on public.sticker_employees
  for each row execute function public.sticker_touch_updated_at();

drop trigger if exists sticker_records_touch_updated_at on public.sticker_production_records;
create trigger sticker_records_touch_updated_at
  before update on public.sticker_production_records
  for each row execute function public.sticker_touch_updated_at();

-- -------------------------------------------------------------
-- Permissions: RLS policies based on granular permissions
-- -------------------------------------------------------------
do $$ begin
  if to_regprocedure('public.has_permission(text)') is null then
    raise exception 'شغّل supabase/auth_permissions_schema.sql قبل supabase/stickers_schema.sql';
  end if;
end $$;

alter table public.sticker_employees enable row level security;
alter table public.sticker_production_records enable row level security;

drop policy if exists sticker_employees_select_authorized on public.sticker_employees;
create policy sticker_employees_select_authorized on public.sticker_employees
  for select to authenticated
  using (
    public.has_any_permission(array[
      'stickers.view', 'stickers.create', 'stickers.edit',
      'stickers.delete', 'stickers.history', 'stickers.employees'
    ])
  );

drop policy if exists sticker_employees_insert_authorized on public.sticker_employees;
create policy sticker_employees_insert_authorized on public.sticker_employees
  for insert to authenticated
  with check (public.has_permission('stickers.employees'));

drop policy if exists sticker_employees_update_authorized on public.sticker_employees;
create policy sticker_employees_update_authorized on public.sticker_employees
  for update to authenticated
  using (public.has_permission('stickers.employees'))
  with check (public.has_permission('stickers.employees'));

drop policy if exists sticker_employees_delete_authorized on public.sticker_employees;
create policy sticker_employees_delete_authorized on public.sticker_employees
  for delete to authenticated
  using (public.has_permission('stickers.employees'));

drop policy if exists sticker_records_select_authorized on public.sticker_production_records;
create policy sticker_records_select_authorized on public.sticker_production_records
  for select to authenticated
  using (
    public.has_permission('stickers.view')
    and (production_date = current_date or public.has_permission('stickers.history'))
  );

drop policy if exists sticker_records_insert_authorized on public.sticker_production_records;
create policy sticker_records_insert_authorized on public.sticker_production_records
  for insert to authenticated
  with check (
    public.has_permission('stickers.create')
    and (production_date = current_date or public.has_permission('stickers.history'))
  );

drop policy if exists sticker_records_update_authorized on public.sticker_production_records;
create policy sticker_records_update_authorized on public.sticker_production_records
  for update to authenticated
  using (
    public.has_permission('stickers.edit')
    and (production_date = current_date or public.has_permission('stickers.history'))
  )
  with check (
    public.has_permission('stickers.edit')
    and (production_date = current_date or public.has_permission('stickers.history'))
  );

drop policy if exists sticker_records_delete_authorized on public.sticker_production_records;
create policy sticker_records_delete_authorized on public.sticker_production_records
  for delete to authenticated
  using (
    public.has_permission('stickers.delete')
    and (production_date = current_date or public.has_permission('stickers.history'))
  );

revoke all on public.sticker_employees, public.sticker_production_records from public, anon;
grant select, insert, update, delete on
  public.sticker_employees,
  public.sticker_production_records
to authenticated, service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

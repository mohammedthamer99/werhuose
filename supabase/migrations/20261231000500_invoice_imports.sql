-- Invoice import review/grouping (no automatic stock mutation).
-- Safe to rerun. Does not touch existing warehouse data.

create table if not exists public.invoice_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null check (length(btrim(file_name)) > 0),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  file_size bigint not null default 0 check (file_size >= 0),
  mime_type text,
  invoice_number text,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected')),
  extraction_method text,
  extraction_warning text,
  uploaded_by_name text not null default 'مدير النظام',
  approved_by_name text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  approved_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);

create unique index if not exists invoice_imports_file_hash_uidx
  on public.invoice_imports (file_hash);

create index if not exists invoice_imports_created_at_idx
  on public.invoice_imports (created_at desc);

create table if not exists public.invoice_import_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.invoice_imports(id) on delete cascade,
  line_no integer not null default 0 check (line_no >= 0),
  material_name text not null check (length(btrim(material_name)) > 0),
  material_name_normalized text not null check (length(btrim(material_name_normalized)) > 0),
  batch_code text not null check (length(btrim(batch_code)) > 0),
  quantity numeric(14,2) not null check (quantity >= 0),
  source_invoice_number text,
  source_file_name text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists invoice_import_rows_import_id_idx
  on public.invoice_import_rows (import_id);
create index if not exists invoice_import_rows_batch_idx
  on public.invoice_import_rows (batch_code);
create index if not exists invoice_import_rows_material_batch_idx
  on public.invoice_import_rows (material_name_normalized, batch_code);

alter table public.invoice_imports enable row level security;
alter table public.invoice_import_rows enable row level security;

revoke all on table public.invoice_imports from public, anon, authenticated;
revoke all on table public.invoice_import_rows from public, anon, authenticated;
grant select, insert, update, delete on table public.invoice_imports to service_role;
grant select, insert, update, delete on table public.invoice_import_rows to service_role;

drop policy if exists invoice_imports_service_role_all on public.invoice_imports;
create policy invoice_imports_service_role_all on public.invoice_imports
  for all to service_role using (true) with check (true);

drop policy if exists invoice_import_rows_service_role_all on public.invoice_import_rows;
create policy invoice_import_rows_service_role_all on public.invoice_import_rows
  for all to service_role using (true) with check (true);

create or replace function public.commit_invoice_import(
  p_file_name text,
  p_file_hash text,
  p_file_size bigint,
  p_mime_type text,
  p_invoice_number text,
  p_extraction_method text,
  p_extraction_warning text,
  p_actor_name text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_import public.invoice_imports%rowtype;
  v_actor text := coalesce(nullif(btrim(p_actor_name), ''), 'مدير النظام');
  v_row jsonb;
  v_count integer := 0;
  v_material text;
  v_material_norm text;
  v_batch text;
  v_qty numeric(14,2);
  v_source_invoice text;
  v_note text;
begin
  if p_file_name is null or btrim(p_file_name) = '' then
    raise exception 'اسم الملف مطلوب' using errcode = '22023';
  end if;
  if p_file_hash is null or p_file_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'بصمة الملف غير صالحة' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'يجب إضافة سطر مادة واحد على الأقل' using errcode = '22023';
  end if;

  insert into public.invoice_imports (
    file_name, file_hash, file_size, mime_type, invoice_number,
    status, extraction_method, extraction_warning, uploaded_by_name,
    approved_by_name, reviewed_at, approved_at, metadata
  ) values (
    btrim(p_file_name),
    lower(btrim(p_file_hash)),
    greatest(0, coalesce(p_file_size, 0)),
    nullif(btrim(coalesce(p_mime_type, '')), ''),
    nullif(btrim(coalesce(p_invoice_number, '')), ''),
    'approved',
    nullif(btrim(coalesce(p_extraction_method, '')), ''),
    nullif(btrim(coalesce(p_extraction_warning, '')), ''),
    v_actor,
    v_actor,
    now(),
    now(),
    jsonb_build_object('source', 'invoice-import-ui')
  )
  returning * into v_import;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_material := btrim(coalesce(v_row->>'material_name', ''));
    v_material_norm := btrim(coalesce(v_row->>'material_name_normalized', ''));
    v_batch := btrim(coalesce(v_row->>'batch_code', ''));
    v_source_invoice := nullif(btrim(coalesce(v_row->>'source_invoice_number', '')), '');
    v_note := nullif(btrim(coalesce(v_row->>'note', '')), '');

    if v_material = '' then
      raise exception 'اسم المادة مطلوب في كل سطر' using errcode = '22023';
    end if;
    if v_batch = '' then
      raise exception 'رقم الباج مطلوب في كل سطر' using errcode = '22023';
    end if;

    begin
      v_qty := (v_row->>'quantity')::numeric(14,2);
    exception when others then
      raise exception 'الكمية غير صالحة' using errcode = '22023';
    end;
    if v_qty is null or v_qty < 0 then
      raise exception 'الكمية يجب أن تكون صفراً أو أكثر' using errcode = '22023';
    end if;

    v_count := v_count + 1;
    insert into public.invoice_import_rows (
      import_id, line_no, material_name, material_name_normalized, batch_code,
      quantity, source_invoice_number, source_file_name, note
    ) values (
      v_import.id,
      v_count,
      v_material,
      case when v_material_norm = '' then lower(v_material) else v_material_norm end,
      v_batch,
      v_qty,
      coalesce(v_source_invoice, nullif(btrim(coalesce(p_invoice_number, '')), '')),
      v_import.file_name,
      v_note
    );
  end loop;

  if v_count = 0 then
    raise exception 'يجب إضافة سطر مادة واحد على الأقل' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'id', v_import.id,
    'status', 'approved',
    'row_count', v_count
  );
end;
$$;

revoke all on function public.commit_invoice_import(text,text,bigint,text,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.commit_invoice_import(text,text,bigint,text,text,text,text,text,jsonb) to service_role;

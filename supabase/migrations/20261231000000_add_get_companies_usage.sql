create or replace function public.get_companies_usage()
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
    and not public.has_permission('materials.view') then
    raise exception 'ليس لديك صلاحية عرض الشركات' using errcode = '42501';
  end if;

  with pallet_groups as (
    select
      p.company_id,
      grouping(p.company_id) = 1 as is_total,
      count(*)::bigint as row_count,
      coalesce(sum(coalesce(p.quantity, 0)), 0)::numeric as quantity_sum,
      count(*) filter (where p.company_id is null)::bigint as unassigned_count
    from public.pallets p
    group by grouping sets ((p.company_id), ())
  ),
  piece_groups as (
    select
      x.company_id,
      grouping(x.company_id) = 1 as is_total,
      count(*)::bigint as row_count,
      coalesce(sum(coalesce(x.quantity, 0)), 0)::numeric as quantity_sum,
      count(*) filter (where x.company_id is null)::bigint as unassigned_count
    from public.pieces x
    group by grouping sets ((x.company_id), ())
  ),
  pallet_agg as (
    select
      company_id,
      row_count as pallets_count,
      quantity_sum as pallets_quantity
    from pallet_groups
    where not is_total and company_id is not null
  ),
  piece_agg as (
    select
      company_id,
      row_count as pieces_count,
      quantity_sum as pieces_quantity
    from piece_groups
    where not is_total and company_id is not null
  ),
  pallet_totals as (
    select
      row_count as pallets,
      quantity_sum as pallets_quantity,
      unassigned_count as unassigned_pallets
    from pallet_groups
    where is_total
  ),
  piece_totals as (
    select
      row_count as pieces,
      quantity_sum as pieces_quantity,
      unassigned_count as unassigned_pieces
    from piece_groups
    where is_total
  ),
  company_rows as (
    select
      c.id,
      c.name,
      c.created_at,
      c.updated_at,
      coalesce(pa.pallets_count, 0)::bigint as pallets_count,
      coalesce(xa.pieces_count, 0)::bigint as pieces_count,
      (coalesce(pa.pallets_count, 0) + coalesce(xa.pieces_count, 0))::bigint as materials_count,
      coalesce(pa.pallets_quantity, 0)::numeric as pallets_quantity,
      coalesce(xa.pieces_quantity, 0)::numeric as pieces_quantity,
      (coalesce(pa.pallets_quantity, 0) + coalesce(xa.pieces_quantity, 0))::numeric as total_quantity
    from public.companies c
    left join pallet_agg pa on pa.company_id = c.id
    left join piece_agg xa on xa.company_id = c.id
  ),
  totals as (
    select
      (select count(*)::bigint from company_rows) as companies,
      coalesce((select pallets from pallet_totals), 0::bigint) as pallets,
      coalesce((select pieces from piece_totals), 0::bigint) as pieces,
      coalesce((select pallets_quantity from pallet_totals), 0::numeric) as pallets_quantity,
      coalesce((select pieces_quantity from piece_totals), 0::numeric) as pieces_quantity,
      coalesce((select unassigned_pallets from pallet_totals), 0::bigint) as unassigned_pallets,
      coalesce((select unassigned_pieces from piece_totals), 0::bigint) as unassigned_pieces
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'name', r.name,
          'created_at', r.created_at,
          'updated_at', r.updated_at,
          'pallets_count', r.pallets_count,
          'pieces_count', r.pieces_count,
          'materials_count', r.materials_count,
          'pallets_quantity', r.pallets_quantity,
          'pieces_quantity', r.pieces_quantity,
          'total_quantity', r.total_quantity
        )
        order by r.name asc, r.id asc
      )
      from company_rows r
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'companies', t.companies,
      'pallets', t.pallets,
      'pieces', t.pieces,
      'pallets_quantity', t.pallets_quantity,
      'pieces_quantity', t.pieces_quantity,
      'total_quantity', t.pallets_quantity + t.pieces_quantity,
      'unassigned_pallets', t.unassigned_pallets,
      'unassigned_pieces', t.unassigned_pieces
    )
  )
  into v_result
  from totals t;

  return v_result;
end;
$$;

revoke all on function public.get_companies_usage() from public, anon;
grant execute on function public.get_companies_usage() to authenticated, service_role;

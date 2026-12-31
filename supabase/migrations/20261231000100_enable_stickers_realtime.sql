-- Enable Realtime refresh for the tables watched by the app, including stickers.
-- Idempotent: creates the Supabase publication if it is missing and skips
-- tables that are already published (explicitly or via FOR ALL TABLES).
do $$
declare
  target_table text;
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    create publication supabase_realtime;
  end if;

  foreach target_table in array array[
    'pallets',
    'pieces',
    'companies',
    'sticker_employees',
    'sticker_production_records'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = target_table
    ) then
      execute format(
        'alter publication supabase_realtime add table public.%I',
        target_table
      );
    end if;
  end loop;
end $$;

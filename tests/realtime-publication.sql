begin;

create table public.companies (id uuid primary key);
create table public.pallets (id uuid primary key);
create table public.pieces (id uuid primary key);
create table public.sticker_employees (id uuid primary key);
create table public.sticker_production_records (id uuid primary key);

\ir ../supabase/migrations/20261231000100_enable_stickers_realtime.sql
\ir ../supabase/migrations/20261231000100_enable_stickers_realtime.sql

do $$
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'supabase_realtime publication was not created';
  end if;
  if (
    select count(*)
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('companies', 'pallets', 'pieces', 'sticker_employees', 'sticker_production_records')
  ) <> 5 then
    raise exception 'app tables were not added to supabase_realtime';
  end if;
  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('companies', 'pallets', 'pieces', 'sticker_employees', 'sticker_production_records')
    group by tablename
    having count(*) > 1
  ) then
    raise exception 'duplicate sticker table membership in supabase_realtime';
  end if;
end $$;

rollback;

begin;

create table public.companies (id uuid primary key);
create table public.pallets (id uuid primary key);
create table public.pieces (id uuid primary key);
create table public.sticker_employees (id uuid primary key);
create table public.sticker_production_records (id uuid primary key);
create publication supabase_realtime for table public.sticker_employees;

\ir ../supabase/migrations/20261231000100_enable_stickers_realtime.sql
\ir ../supabase/migrations/20261231000100_enable_stickers_realtime.sql

do $$
begin
  if (
    select count(*)
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('companies', 'pallets', 'pieces', 'sticker_employees', 'sticker_production_records')
  ) <> 5 then
    raise exception 'existing publication migration did not publish all app tables';
  end if;
end $$;

rollback;

begin;

create table public.companies (id uuid primary key);
create table public.pallets (id uuid primary key);
create table public.pieces (id uuid primary key);
create table public.sticker_employees (id uuid primary key);
create table public.sticker_production_records (id uuid primary key);
create publication supabase_realtime for all tables;

\ir ../supabase/migrations/20261231000100_enable_stickers_realtime.sql

do $$
begin
  if (
    select count(*)
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('companies', 'pallets', 'pieces', 'sticker_employees', 'sticker_production_records')
  ) <> 5 then
    raise exception 'FOR ALL TABLES publication does not expose all app tables';
  end if;
  if (select puballtables from pg_publication where pubname = 'supabase_realtime') is not true then
    raise exception 'migration replaced an existing FOR ALL TABLES publication';
  end if;
end $$;

rollback;

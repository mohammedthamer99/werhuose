-- =============================================================
-- Step 1 of 2 — Add the super_admin role value.
-- Run this file FIRST in the Supabase SQL editor, by itself,
-- then run supabase/auth_permissions_schema.sql.
-- (PostgreSQL cannot use a newly added enum value in the same
-- transaction that adds it, so the enum step is separate.)
-- Safe to re-run.
-- =============================================================

alter type public.user_role add value if not exists 'super_admin';

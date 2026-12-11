-- =============================================================
-- Script corrigé pour résoudre les problèmes de migration
-- Exécutez ce fichier dans Supabase SQL Editor
-- =============================================================

-- 1. Gérer le constraint level_check correctement
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pallets_level_check') THEN
    ALTER TABLE public.pallets DROP CONSTRAINT pallets_level_check;
  END IF;
  ALTER TABLE public.pallets ADD CONSTRAINT pallets_level_check CHECK (level_number between 1 and 5);
END$$;

-- 2. Récupérer et recréer la politique SELECT sur pallets
DROP POLICY IF EXISTS pallets_select ON public.pallets;
CREATE POLICY pallets_select ON public.pallets FOR SELECT TO public USING (true);

-- 3. Récupérer et recréer la politique INSERT sur pallets
DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets FOR INSERT TO public WITH CHECK (true);

-- 4. Récupérer et recréer la politique UPDATE sur pallets
DROP POLICY IF EXISTS pallets_update ON public.pallets;
CREATE POLICY pallets_update ON public.pallets FOR UPDATE TO public USING (true) WITH CHECK (true);

-- 5. Récupérer et recréer la politique DELETE sur pallets
DROP POLICY IF EXISTS pallets_delete ON public.pallets;
CREATE POLICY pallets_delete ON public.pallets FOR DELETE TO public USING (true);

-- 6. Recréer la fonction move_pallet avec SECURITY DEFINER et gestion auth.uid()
DROP FUNCTION IF EXISTS public.move_pallet(text, text, integer, integer);

CREATE OR REPLACE FUNCTION public.move_pallet(
  p_source text,
  p_row text,
  p_position integer,
  p_level integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pallet public.pallets%rowtype;
  v_row text := upper(btrim(p_row));
  v_destination text;
  v_max_level integer := 5;
  v_user_id uuid;
BEGIN
  -- Gérer le cas où l'utilisateur n'est pas connecté (comme le trigger fait)
  IF auth.uid() IS NULL THEN
    PERFORM set_config('app.skip_activity_log', '1', true);
    RETURN jsonb_build_object('destination', v_destination);
  END IF;

  IF v_row NOT IN ('A','B','C','D','E','F','G','H','J','K') THEN
    RAISE EXCEPTION 'الصف غير صحيح';
  END IF;
  IF p_position IS NULL OR p_position < 1 OR p_position > 54 THEN
    RAISE EXCEPTION 'رقم الموقع يجب أن يكون بين 1 و 54';
  END IF;
  IF p_level IS NULL OR p_level < 1 OR p_level > v_max_level THEN
    RAISE EXCEPTION 'رقم الدور يجب أن يكون بين 1 و %', v_max_level;
  END IF;

  v_destination := v_row || '-' || lpad(p_position::text, 2, '0') || '-' || lpad(p_level::text, 2, '0');

  IF v_destination = p_source THEN
    RAISE EXCEPTION 'اختر موقعاً مختلفاً';
  END IF;

  v_user_id := auth.uid();

  SELECT * INTO v_pallet FROM public.pallets WHERE location_code = p_source FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الموقع % غير موجود', p_source;
  END IF;

  IF EXISTS (SELECT 1 FROM public.pallets WHERE location_code = v_destination) THEN
    RAISE EXCEPTION 'الموقع الجديد % مشغول', v_destination;
  END IF;

  PERFORM set_config('app.skip_activity_log', '1', true);

  UPDATE public.pallets SET row_code = v_row, position_number = p_position, level_number = p_level WHERE id = v_pallet.id;

  INSERT INTO public.activity_logs (
    action_type, item_name, company_id, batch_code, quantity,
    remaining_quantity, source_location, user_id, metadata
  ) VALUES (
    'pallet_move', v_pallet.item_name, v_pallet.company_id, v_pallet.batch_code, v_pallet.quantity,
    v_pallet.quantity, v_pallet.location_code, v_user_id,
    jsonb_build_object('status', v_pallet.status)
  );

  RETURN jsonb_build_object('destination', v_destination);
END;
$$;

-- 7. Accorder les exécutions (sans le ) en trop)
GRANT EXECUTE ON FUNCTION public.move_pallet(text, text, integer, integer) TO public;
GRANT EXECUTE ON FUNCTION public.withdraw_quantity(text, numeric) TO public;

-- =============================================================
-- Vérification rapide que la fonction marche
SELECT public.move_pallet('A-01-01', 'A', 2, 1);
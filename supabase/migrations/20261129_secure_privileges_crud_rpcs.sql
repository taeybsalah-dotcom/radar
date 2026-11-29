-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: SECURE PRIVILEGES (OFFERS / COUPONS) CRUD RPCs
-- Migration: 20261129_secure_privileges_crud_rpcs.sql
-- Purpose:
--   1. Provide admin-authenticated SECURITY DEFINER RPCs for creating, updating,
--      toggling, and deleting store privileges (offers/coupons) without
--      weakening RLS on public.privileges for anon.
--   2. Prevent fake localStorage-only success when staff session tokens are used
--      by StoreAdmin (PIN-based admin login).
--   3. Ensure public.privileges is included in supabase_realtime publication.
-- ==============================================================================

ALTER TABLE public.privileges
    ALTER COLUMN required_tier_id DROP NOT NULL;

DROP FUNCTION IF EXISTS public.create_privilege_secure(uuid, jsonb, text);
DROP FUNCTION IF EXISTS public.update_privilege_secure(uuid, jsonb, text);
DROP FUNCTION IF EXISTS public.delete_privilege_secure(uuid, text);

CREATE OR REPLACE FUNCTION public.create_privilege_secure(
    p_store_id uuid,
    p_payload jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_title TEXT;
    v_description TEXT;
    v_image_url TEXT;
    v_cost_points INT := 0;
    v_quantity_limit INT := NULL;
    v_per_customer_limit INT := NULL;
    v_required_tier_id UUID := NULL;
    v_tier_name TEXT := NULL;
    v_valid_start_time TEXT := NULL;
    v_valid_end_time TEXT := NULL;
    v_is_active BOOLEAN := TRUE;
    v_is_hidden BOOLEAN := FALSE;
    v_row public.privileges%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, tenant_id
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STORE_NOT_FOUND',
            'message', 'المتجر غير موجود'
        );
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(
                nullif(current_setting('request.headers', true), '')::json->>'x-staff-token',
                ''
            )), '');
        EXCEPTION WHEN OTHERS THEN
            v_effective_token := NULL;
        END;
    END IF;

    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR public.is_store_admin(p_store_id)
       OR public.has_valid_staff_access(p_store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    END IF;

    IF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id
        INTO v_staff_store_id
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = p_store_id
          AND s.role IN ('admin', 'owner', 'manager')
        LIMIT 1;

        IF v_staff_store_id = p_store_id THEN
            v_has_admin_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: إدارة العروض والامتيازات متاحة لمدير المتجر فقط'
        );
    END IF;

    v_title := NULLIF(BTRIM(COALESCE(p_payload->>'title', '')), '');
    IF v_title IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'TITLE_REQUIRED',
            'message', 'عنوان العرض أو الامتياز مطلوب'
        );
    END IF;

    v_description := NULLIF(BTRIM(COALESCE(p_payload->>'description', '')), '');
    v_image_url := NULLIF(BTRIM(COALESCE(p_payload->>'image_url', '')), '');
    v_valid_start_time := NULLIF(BTRIM(COALESCE(p_payload->>'valid_start_time', '')), '');
    v_valid_end_time := NULLIF(BTRIM(COALESCE(p_payload->>'valid_end_time', '')), '');
    v_cost_points := GREATEST(0, COALESCE(NULLIF(BTRIM(p_payload->>'cost_points'), '')::int, 0));

    IF NULLIF(BTRIM(COALESCE(p_payload->>'quantity_limit', '')), '') IS NOT NULL THEN
        v_quantity_limit := GREATEST(1, (p_payload->>'quantity_limit')::int);
    END IF;

    IF NULLIF(BTRIM(COALESCE(p_payload->>'per_customer_limit', '')), '') IS NOT NULL THEN
        v_per_customer_limit := GREATEST(1, (p_payload->>'per_customer_limit')::int);
    END IF;

    IF p_payload ? 'is_active' AND p_payload->'is_active' IS NOT NULL AND jsonb_typeof(p_payload->'is_active') = 'boolean' THEN
        v_is_active := (p_payload->>'is_active')::boolean;
    END IF;

    IF p_payload ? 'is_hidden' AND p_payload->'is_hidden' IS NOT NULL AND jsonb_typeof(p_payload->'is_hidden') = 'boolean' THEN
        v_is_hidden := (p_payload->>'is_hidden')::boolean;
    END IF;

    IF NULLIF(BTRIM(COALESCE(p_payload->>'required_tier_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id, tier_name
        INTO v_required_tier_id, v_tier_name
        FROM public.tiers
        WHERE id = (p_payload->>'required_tier_id')::uuid
          AND store_id = p_store_id
        LIMIT 1;
    END IF;

    INSERT INTO public.privileges (
        store_id,
        tenant_id,
        required_tier_id,
        title,
        description,
        image_url,
        is_active,
        cost_points,
        quantity_limit,
        per_customer_limit,
        redeemed_count,
        valid_start_time,
        valid_end_time,
        is_hidden,
        created_at,
        updated_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_required_tier_id,
        v_title,
        v_description,
        v_image_url,
        v_is_active,
        v_cost_points,
        v_quantity_limit,
        v_per_customer_limit,
        0,
        v_valid_start_time,
        v_valid_end_time,
        v_is_hidden,
        v_now,
        v_now
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'success', true,
        'privilege', to_jsonb(v_row) || jsonb_build_object('tier_name', v_tier_name)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_privilege_secure(
    p_privilege_id uuid,
    p_updates jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_priv public.privileges%ROWTYPE;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_title TEXT;
    v_description TEXT;
    v_image_url TEXT;
    v_cost_points INT;
    v_quantity_limit INT;
    v_per_customer_limit INT;
    v_required_tier_id UUID;
    v_tier_name TEXT := NULL;
    v_valid_start_time TEXT;
    v_valid_end_time TEXT;
    v_is_active BOOLEAN;
    v_is_hidden BOOLEAN;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_priv
    FROM public.privileges
    WHERE id = p_privilege_id
    FOR UPDATE;

    IF v_priv.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'PRIVILEGE_NOT_FOUND',
            'message', 'العرض أو الامتياز غير موجود'
        );
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(
                nullif(current_setting('request.headers', true), '')::json->>'x-staff-token',
                ''
            )), '');
        EXCEPTION WHEN OTHERS THEN
            v_effective_token := NULL;
        END;
    END IF;

    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR public.is_store_admin(v_priv.store_id)
       OR public.has_valid_staff_access(v_priv.store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    END IF;

    IF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id
        INTO v_staff_store_id
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = v_priv.store_id
          AND s.role IN ('admin', 'owner', 'manager')
        LIMIT 1;

        IF v_staff_store_id = v_priv.store_id THEN
            v_has_admin_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: تعديل العروض والامتيازات متاح لمدير المتجر فقط'
        );
    END IF;

    v_title := CASE
        WHEN p_updates ? 'title' THEN NULLIF(BTRIM(COALESCE(p_updates->>'title', '')), '')
        ELSE v_priv.title
    END;
    IF v_title IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'TITLE_REQUIRED',
            'message', 'عنوان العرض أو الامتياز مطلوب'
        );
    END IF;

    v_description := CASE
        WHEN p_updates ? 'description' THEN NULLIF(BTRIM(COALESCE(p_updates->>'description', '')), '')
        ELSE v_priv.description
    END;

    v_image_url := CASE
        WHEN p_updates ? 'image_url' THEN NULLIF(BTRIM(COALESCE(p_updates->>'image_url', '')), '')
        ELSE v_priv.image_url
    END;

    v_valid_start_time := CASE
        WHEN p_updates ? 'valid_start_time' THEN NULLIF(BTRIM(COALESCE(p_updates->>'valid_start_time', '')), '')
        ELSE v_priv.valid_start_time
    END;

    v_valid_end_time := CASE
        WHEN p_updates ? 'valid_end_time' THEN NULLIF(BTRIM(COALESCE(p_updates->>'valid_end_time', '')), '')
        ELSE v_priv.valid_end_time
    END;

    v_cost_points := CASE
        WHEN p_updates ? 'cost_points' THEN GREATEST(0, COALESCE(NULLIF(BTRIM(p_updates->>'cost_points'), '')::int, 0))
        ELSE COALESCE(v_priv.cost_points, 0)
    END;

    v_quantity_limit := CASE
        WHEN p_updates ? 'quantity_limit' THEN
            CASE WHEN NULLIF(BTRIM(COALESCE(p_updates->>'quantity_limit', '')), '') IS NULL THEN NULL
                 ELSE GREATEST(1, (p_updates->>'quantity_limit')::int) END
        ELSE v_priv.quantity_limit
    END;

    v_per_customer_limit := CASE
        WHEN p_updates ? 'per_customer_limit' THEN
            CASE WHEN NULLIF(BTRIM(COALESCE(p_updates->>'per_customer_limit', '')), '') IS NULL THEN NULL
                 ELSE GREATEST(1, (p_updates->>'per_customer_limit')::int) END
        ELSE v_priv.per_customer_limit
    END;

    v_is_active := CASE
        WHEN p_updates ? 'is_active' AND p_updates->'is_active' IS NOT NULL AND jsonb_typeof(p_updates->'is_active') = 'boolean'
            THEN (p_updates->>'is_active')::boolean
        ELSE v_priv.is_active
    END;

    v_is_hidden := CASE
        WHEN p_updates ? 'is_hidden' AND p_updates->'is_hidden' IS NOT NULL AND jsonb_typeof(p_updates->'is_hidden') = 'boolean'
            THEN (p_updates->>'is_hidden')::boolean
        ELSE v_priv.is_hidden
    END;

    IF p_updates ? 'required_tier_id' THEN
        IF NULLIF(BTRIM(COALESCE(p_updates->>'required_tier_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            SELECT id INTO v_required_tier_id
            FROM public.tiers
            WHERE id = (p_updates->>'required_tier_id')::uuid
              AND store_id = v_priv.store_id
            LIMIT 1;
        ELSE
            v_required_tier_id := NULL;
        END IF;
    ELSE
        v_required_tier_id := v_priv.required_tier_id;
    END IF;

    UPDATE public.privileges
    SET title = v_title,
        description = v_description,
        image_url = v_image_url,
        required_tier_id = v_required_tier_id,
        cost_points = v_cost_points,
        quantity_limit = v_quantity_limit,
        per_customer_limit = v_per_customer_limit,
        valid_start_time = v_valid_start_time,
        valid_end_time = v_valid_end_time,
        is_active = v_is_active,
        is_hidden = v_is_hidden,
        updated_at = v_now
    WHERE id = v_priv.id
    RETURNING * INTO v_priv;

    IF v_priv.required_tier_id IS NOT NULL THEN
        SELECT tier_name INTO v_tier_name FROM public.tiers WHERE id = v_priv.required_tier_id LIMIT 1;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'privilege', to_jsonb(v_priv) || jsonb_build_object('tier_name', v_tier_name)
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_privilege_secure(
    p_privilege_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_priv RECORD;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, store_id
    INTO v_priv
    FROM public.privileges
    WHERE id = p_privilege_id;

    IF v_priv.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'PRIVILEGE_NOT_FOUND',
            'message', 'العرض أو الامتياز غير موجود'
        );
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(
                nullif(current_setting('request.headers', true), '')::json->>'x-staff-token',
                ''
            )), '');
        EXCEPTION WHEN OTHERS THEN
            v_effective_token := NULL;
        END;
    END IF;

    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR public.is_store_admin(v_priv.store_id)
       OR public.has_valid_staff_access(v_priv.store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    END IF;

    IF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id
        INTO v_staff_store_id
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = v_priv.store_id
          AND s.role IN ('admin', 'owner', 'manager')
        LIMIT 1;

        IF v_staff_store_id = v_priv.store_id THEN
            v_has_admin_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: حذف العروض والامتيازات متاح لمدير المتجر فقط'
        );
    END IF;

    DELETE FROM public.privileges WHERE id = p_privilege_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_id', p_privilege_id,
        'store_id', v_priv.store_id
    );
END;
$function$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.privileges;
EXCEPTION
    WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

GRANT EXECUTE ON FUNCTION public.create_privilege_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_privilege_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_privilege_secure(uuid, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ==============================================================================
-- 20261127_secure_branch_management_rpcs.sql
-- Secure SECURITY DEFINER RPCs for managing store_branches:
--   - update_store_branch_secure
--   - create_store_branch_secure
--   - delete_store_branch_secure
-- Supports Super Admin, Tenant Admin (scoped to tenant_id), and Store Admin
-- (via active staff session token), without opening write access to anon.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ RPC: update_store_branch_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_store_branch_secure(
    p_branch_id UUID,
    p_updates JSONB,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_branch RECORD;
    v_store_tenant TEXT;
    v_curr_tenant TEXT;
    v_authorized BOOLEAN := FALSE;
    v_lat DOUBLE PRECISION;
    v_lng DOUBLE PRECISION;
    v_override TEXT;
    v_name TEXT;
    v_code TEXT;
    v_updated RECORD;
BEGIN
    IF p_branch_id IS NULL OR p_updates IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: معرف الفرع والبيانات المطلوبة مفقودة';
    END IF;

    SELECT b.id, b.store_id, s.tenant_id
    INTO v_branch
    FROM public.store_branches b
    JOIN public.stores s ON s.id = b.store_id
    WHERE b.id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BRANCH_NOT_FOUND: الفرع المطلوب غير موجود';
    END IF;

    v_store_tenant := v_branch.tenant_id;

    -- Authorization: Service Role / Postgres direct session
    IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
        v_authorized := TRUE;
    END IF;

    -- Authorization: Super Admin or Authenticated Tenant Admin
    IF NOT v_authorized AND auth.uid() IS NOT NULL THEN
        BEGIN
            IF public.is_super_admin() THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;

        IF NOT v_authorized THEN
            BEGIN
                v_curr_tenant := public.current_tenant_id();
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_store_tenant THEN
                    v_authorized := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    -- Authorization: Store Admin PIN Session (explicit p_staff_token or header)
    IF NOT v_authorized AND p_staff_token IS NOT NULL AND length(trim(p_staff_token)) >= 16 THEN
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM public._staff_session(trim(p_staff_token), TRUE) st
                WHERE st.store_id = v_branch.store_id
            ) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        BEGIN
            IF public.has_valid_staff_access(v_branch.store_id, TRUE) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر أو الوكيل مطلوبة لإدارة الفروع';
    END IF;

    -- Validate lat / lng if present in payload
    IF p_updates ? 'lat' THEN
        IF NULLIF(TRIM(COALESCE(p_updates->>'lat', '')), '') IS NOT NULL THEN
            v_lat := (p_updates->>'lat')::DOUBLE PRECISION;
            IF v_lat < -90 OR v_lat > 90 THEN
                RAISE EXCEPTION 'INVALID_COORDINATES: خط العرض (Latitude) خارج النطاق المسموح (-90 إلى 90)';
            END IF;
        ELSE
            v_lat := NULL;
        END IF;
    END IF;

    IF p_updates ? 'lng' THEN
        IF NULLIF(TRIM(COALESCE(p_updates->>'lng', '')), '') IS NOT NULL THEN
            v_lng := (p_updates->>'lng')::DOUBLE PRECISION;
            IF v_lng < -180 OR v_lng > 180 THEN
                RAISE EXCEPTION 'INVALID_COORDINATES: خط الطول (Longitude) خارج النطاق المسموح (-180 إلى 180)';
            END IF;
        ELSE
            v_lng := NULL;
        END IF;
    END IF;

    IF p_updates ? 'manual_override' THEN
        v_override := LOWER(TRIM(COALESCE(p_updates->>'manual_override', 'auto')));
        IF v_override NOT IN ('auto', 'forced_open', 'forced_closed') THEN
            RAISE EXCEPTION 'INVALID_OVERRIDE: وضع تشغيل الفرع غير صالح';
        END IF;
    END IF;

    IF p_updates ? 'name' THEN
        v_name := NULLIF(TRIM(p_updates->>'name'), '');
        IF v_name IS NULL THEN
            RAISE EXCEPTION 'INVALID_NAME: اسم الفرع مطلوب';
        END IF;
    END IF;

    IF p_updates ? 'branch_code' THEN
        v_code := UPPER(NULLIF(TRIM(p_updates->>'branch_code'), ''));
        IF v_code IS NULL THEN
            RAISE EXCEPTION 'INVALID_CODE: كود الفرع مطلوب';
        END IF;
    END IF;

    UPDATE public.store_branches
    SET
        name = CASE WHEN p_updates ? 'name' THEN v_name ELSE name END,
        branch_code = CASE WHEN p_updates ? 'branch_code' THEN v_code ELSE branch_code END,
        city = CASE WHEN p_updates ? 'city' THEN NULLIF(TRIM(p_updates->>'city'), '') ELSE city END,
        address = CASE WHEN p_updates ? 'address' THEN NULLIF(TRIM(p_updates->>'address'), '') ELSE address END,
        phone = CASE WHEN p_updates ? 'phone' THEN NULLIF(TRIM(p_updates->>'phone'), '') ELSE phone END,
        lat = CASE WHEN p_updates ? 'lat' THEN v_lat ELSE lat END,
        lng = CASE WHEN p_updates ? 'lng' THEN v_lng ELSE lng END,
        manual_override = CASE WHEN p_updates ? 'manual_override' THEN v_override ELSE manual_override END,
        working_hours = CASE WHEN p_updates ? 'working_hours' THEN p_updates->'working_hours' ELSE working_hours END,
        delivery_radius_km = CASE WHEN p_updates ? 'delivery_radius_km' THEN NULLIF(TRIM(COALESCE(p_updates->>'delivery_radius_km', '')), '')::NUMERIC ELSE delivery_radius_km END,
        delivery_pricing_type = CASE WHEN p_updates ? 'delivery_pricing_type' THEN p_updates->>'delivery_pricing_type' ELSE delivery_pricing_type END,
        delivery_tiers = CASE WHEN p_updates ? 'delivery_tiers' THEN p_updates->'delivery_tiers' ELSE delivery_tiers END,
        is_open = CASE WHEN p_updates ? 'is_open' THEN COALESCE((p_updates->>'is_open')::BOOLEAN, is_open) ELSE is_open END,
        status = CASE WHEN p_updates ? 'status' THEN COALESCE(NULLIF(TRIM(p_updates->>'status'), ''), status) ELSE status END,
        updated_at = now()
    WHERE id = p_branch_id
    RETURNING * INTO v_updated;

    RETURN jsonb_build_object(
        'success', true,
        'branch', row_to_json(v_updated)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_branch_secure(UUID, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_branch_secure(UUID, JSONB, TEXT) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2️⃣ RPC: create_store_branch_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_store_branch_secure(
    p_store_id UUID,
    p_payload JSONB,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_store RECORD;
    v_curr_tenant TEXT;
    v_authorized BOOLEAN := FALSE;
    v_name TEXT;
    v_created RECORD;
BEGIN
    IF p_store_id IS NULL OR p_payload IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: معرف المتجر وبيانات الفرع مطلوبة';
    END IF;

    SELECT id, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND: المتجر غير موجود';
    END IF;

    IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
        v_authorized := TRUE;
    END IF;

    IF NOT v_authorized AND auth.uid() IS NOT NULL THEN
        BEGIN
            IF public.is_super_admin() THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;

        IF NOT v_authorized THEN
            BEGIN
                v_curr_tenant := public.current_tenant_id();
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_store.tenant_id THEN
                    v_authorized := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    IF NOT v_authorized AND p_staff_token IS NOT NULL AND length(trim(p_staff_token)) >= 16 THEN
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM public._staff_session(trim(p_staff_token), TRUE) st
                WHERE st.store_id = p_store_id
            ) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        BEGIN
            IF public.has_valid_staff_access(p_store_id, TRUE) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر أو الوكيل مطلوبة لإضافة فرع';
    END IF;

    v_name := NULLIF(TRIM(p_payload->>'name'), '');
    IF v_name IS NULL THEN
        RAISE EXCEPTION 'INVALID_NAME: اسم الفرع مطلوب';
    END IF;

    INSERT INTO public.store_branches (
        store_id,
        tenant_id,
        branch_code,
        name,
        city,
        address,
        phone,
        is_main,
        status,
        is_open,
        manual_override,
        working_hours,
        created_at,
        updated_at
    )
    VALUES (
        p_store_id,
        v_store.tenant_id,
        NULLIF(TRIM(p_payload->>'branch_code'), ''),
        v_name,
        NULLIF(TRIM(p_payload->>'city'), ''),
        NULLIF(TRIM(p_payload->>'address'), ''),
        NULLIF(TRIM(p_payload->>'phone'), ''),
        COALESCE((p_payload->>'is_main')::BOOLEAN, false),
        COALESCE(NULLIF(TRIM(p_payload->>'status'), ''), 'active'),
        COALESCE((p_payload->>'is_open')::BOOLEAN, true),
        COALESCE(NULLIF(TRIM(p_payload->>'manual_override'), ''), 'auto'),
        COALESCE(p_payload->'working_hours', '[]'::jsonb),
        now(),
        now()
    )
    RETURNING * INTO v_created;

    RETURN jsonb_build_object(
        'success', true,
        'branch', row_to_json(v_created)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_store_branch_secure(UUID, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_store_branch_secure(UUID, JSONB, TEXT) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3️⃣ RPC: delete_store_branch_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_store_branch_secure(
    p_branch_id UUID,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_branch RECORD;
    v_curr_tenant TEXT;
    v_authorized BOOLEAN := FALSE;
BEGIN
    IF p_branch_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: معرف الفرع مطلوب';
    END IF;

    SELECT b.id, b.store_id, b.is_main, s.tenant_id
    INTO v_branch
    FROM public.store_branches b
    JOIN public.stores s ON s.id = b.store_id
    WHERE b.id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'BRANCH_NOT_FOUND: الفرع المطلوب غير موجود';
    END IF;

    IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
        v_authorized := TRUE;
    END IF;

    IF NOT v_authorized AND auth.uid() IS NOT NULL THEN
        BEGIN
            IF public.is_super_admin() THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;

        IF NOT v_authorized THEN
            BEGIN
                v_curr_tenant := public.current_tenant_id();
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_branch.tenant_id THEN
                    v_authorized := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    IF NOT v_authorized AND p_staff_token IS NOT NULL AND length(trim(p_staff_token)) >= 16 THEN
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM public._staff_session(trim(p_staff_token), TRUE) st
                WHERE st.store_id = v_branch.store_id
            ) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        BEGIN
            IF public.has_valid_staff_access(v_branch.store_id, TRUE) THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_authorized THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر أو الوكيل مطلوبة لحذف الفرع';
    END IF;

    IF v_branch.is_main IS TRUE THEN
        RAISE EXCEPTION 'CANNOT_DELETE_MAIN_BRANCH: لا يمكن حذف الفرع الرئيسي للمتجر';
    END IF;

    DELETE FROM public.store_branches
    WHERE id = p_branch_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_branch_id', p_branch_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_store_branch_secure(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_branch_secure(UUID, TEXT) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

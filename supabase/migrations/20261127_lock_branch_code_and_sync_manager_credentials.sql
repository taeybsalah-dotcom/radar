-- ==============================================================================
-- 20261127_lock_branch_code_and_sync_manager_credentials.sql
-- 1. Lock branch_code in update_store_branch_secure & create_store_branch_secure
-- 2. Repair any existing stores <-> store_staff admin phone mismatch (e.g. car-wash)
--    and revoke stale admin sessions
-- 3. Permanent trigger trg_sync_store_manager_to_staff on public.stores so any
--    manager_contact/manager_name update syncs store_staff & revokes old sessions
-- 4. Secure RPC update_store_manager_credentials_secure for merchant self-service
--    (verifies current PIN, enforces per-tenant phone uniqueness, hashes new PIN,
--     syncs stores + store_staff, revokes old sessions, issues fresh token)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Lock branch_code on Server (Immutable after creation, auto-assigned only)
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
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_store_tenant THEN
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
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر أو الوكيل مطلوبة لإدارة الفروع';
    END IF;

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

    -- Note: branch_code is intentionally immutable and never updated here
    UPDATE public.store_branches
    SET
        name = CASE WHEN p_updates ? 'name' THEN v_name ELSE name END,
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

    -- Note: branch_code is always NULL so trg_assign_unique_branch_code assigns <store_code>-BXX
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
        NULL,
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
-- 2️⃣ One-Time Repair: Sync mismatched admin phones & revoke stale sessions
-- ------------------------------------------------------------------------------
WITH primary_admins AS (
    SELECT DISTINCT ON (st.store_id)
        st.id AS staff_id,
        st.store_id,
        st.phone AS old_staff_phone,
        s.manager_contact AS store_phone,
        s.manager_name AS store_manager_name
    FROM public.store_staff st
    JOIN public.stores s ON s.id = st.store_id
    WHERE st.role = 'admin'
      AND NULLIF(TRIM(s.manager_contact), '') IS NOT NULL
      AND public.normalize_phone(st.phone) IS DISTINCT FROM public.normalize_phone(s.manager_contact)
    ORDER BY st.store_id, st.created_at ASC
),
updated_staff AS (
    UPDATE public.store_staff st
    SET
        phone = TRIM(pa.store_phone),
        name = COALESCE(NULLIF(TRIM(pa.store_manager_name), ''), st.name),
        updated_at = now()
    FROM primary_admins pa
    WHERE st.id = pa.staff_id
    RETURNING st.store_id
)
DELETE FROM public.staff_sessions ss
WHERE ss.store_id IN (SELECT store_id FROM updated_staff)
  AND ss.role IN ('admin', 'owner', 'manager');

-- ------------------------------------------------------------------------------
-- 3️⃣ Permanent Sync Trigger: stores (manager_contact / manager_name) -> store_staff
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_sync_store_manager_to_staff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_admin_id UUID;
    v_phone_changed BOOLEAN;
    v_old_norm TEXT;
BEGIN
    v_phone_changed := (
        public.normalize_phone(NEW.manager_contact) IS DISTINCT FROM public.normalize_phone(OLD.manager_contact)
    );

    IF NOT v_phone_changed AND (NEW.manager_name IS NOT DISTINCT FROM OLD.manager_name) THEN
        RETURN NEW;
    END IF;

    SELECT id INTO v_admin_id
    FROM public.store_staff
    WHERE store_id = NEW.id
      AND role = 'admin'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_admin_id IS NOT NULL THEN
        UPDATE public.store_staff
        SET
            phone = COALESCE(NULLIF(TRIM(NEW.manager_contact), ''), phone),
            name = COALESCE(NULLIF(TRIM(NEW.manager_name), ''), name),
            updated_at = now()
        WHERE id = v_admin_id;
    END IF;

    IF v_phone_changed THEN
        v_old_norm := public.normalize_phone(OLD.manager_contact);
        IF v_old_norm IS NOT NULL AND v_old_norm <> '' THEN
            UPDATE public.store_staff
            SET
                phone = COALESCE(NULLIF(TRIM(NEW.manager_contact), ''), phone),
                updated_at = now()
            WHERE store_id = NEW.id
              AND role = 'admin'
              AND id IS DISTINCT FROM v_admin_id
              AND public.normalize_phone(phone) = v_old_norm;
        END IF;

        DELETE FROM public.staff_sessions
        WHERE store_id = NEW.id
          AND role IN ('admin', 'owner', 'manager');
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_store_manager_to_staff ON public.stores;
CREATE TRIGGER trg_sync_store_manager_to_staff
AFTER UPDATE OF manager_contact, manager_name ON public.stores
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_store_manager_to_staff();

-- ------------------------------------------------------------------------------
-- 4️⃣ Secure RPC: update_store_manager_credentials_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_store_manager_credentials_secure(
    p_store_id UUID,
    p_manager_name TEXT DEFAULT NULL,
    p_manager_contact TEXT DEFAULT NULL,
    p_current_pin TEXT DEFAULT NULL,
    p_new_pin TEXT DEFAULT NULL,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_store RECORD;
    v_admin_staff RECORD;
    v_curr_tenant TEXT;
    v_is_platform_admin BOOLEAN := FALSE;
    v_is_store_admin BOOLEAN := FALSE;
    v_clean_name TEXT;
    v_clean_phone TEXT;
    v_clean_cur_pin TEXT;
    v_clean_new_pin TEXT;
    v_phone_changed BOOLEAN := FALSE;
    v_pin_changed BOOLEAN := FALSE;
    v_is_cur_valid BOOLEAN := FALSE;
    v_updated_store RECORD;
    v_new_token TEXT := NULL;
BEGIN
    IF p_store_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: معرف المتجر مطلوب';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND: المتجر غير موجود';
    END IF;

    IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
        v_is_platform_admin := TRUE;
    END IF;

    IF NOT v_is_platform_admin AND auth.uid() IS NOT NULL THEN
        BEGIN
            IF public.is_super_admin() THEN
                v_is_platform_admin := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;

        IF NOT v_is_platform_admin THEN
            BEGIN
                v_curr_tenant := public.current_tenant_id();
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_store.tenant_id THEN
                    v_is_platform_admin := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    IF NOT v_is_platform_admin AND p_staff_token IS NOT NULL AND length(trim(p_staff_token)) >= 16 THEN
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM public._staff_session(trim(p_staff_token), TRUE) st
                WHERE st.store_id = p_store_id
            ) THEN
                v_is_store_admin := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT v_is_platform_admin AND NOT v_is_store_admin THEN
        BEGIN
            IF public.has_valid_staff_access(p_store_id, TRUE) THEN
                v_is_store_admin := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;

    IF NOT (v_is_platform_admin OR v_is_store_admin) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر أو الوكيل مطلوبة لتحديث بيانات الدخول';
    END IF;

    SELECT * INTO v_admin_staff
    FROM public.store_staff
    WHERE store_id = p_store_id
      AND role = 'admin'
      AND is_active = true
    ORDER BY created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ADMIN_STAFF_NOT_FOUND: لم يتم العثور على حساب المدير لهذا المتجر';
    END IF;

    v_clean_name := NULLIF(TRIM(COALESCE(p_manager_name, '')), '');
    v_clean_phone := NULLIF(TRIM(COALESCE(p_manager_contact, '')), '');
    v_clean_cur_pin := NULLIF(TRIM(COALESCE(p_current_pin, '')), '');
    v_clean_new_pin := NULLIF(TRIM(COALESCE(p_new_pin, '')), '');

    v_phone_changed := (
        v_clean_phone IS NOT NULL
        AND public.normalize_phone(v_clean_phone) IS DISTINCT FROM public.normalize_phone(v_store.manager_contact)
    );
    v_pin_changed := (v_clean_new_pin IS NOT NULL);

    IF v_pin_changed AND v_clean_new_pin !~ '^[0-9]{4,6}$' THEN
        RAISE EXCEPTION 'INVALID_PIN: الرمز السري الجديد يجب أن يتكون من 4 إلى 6 أرقام';
    END IF;

    IF (v_phone_changed OR v_pin_changed) AND (NOT v_is_platform_admin OR v_clean_cur_pin IS NOT NULL) THEN
        IF v_clean_cur_pin IS NULL THEN
            RAISE EXCEPTION 'INVALID_CURRENT_PIN: يرجى إدخال الرمز السري الحالي لتأكيد التغيير';
        END IF;

        IF v_admin_staff.pin_code LIKE '$2%' THEN
            v_is_cur_valid := (v_admin_staff.pin_code = crypt(v_clean_cur_pin, v_admin_staff.pin_code));
        ELSE
            v_is_cur_valid := (TRIM(COALESCE(v_admin_staff.pin_code, '')) = v_clean_cur_pin);
        END IF;

        IF NOT v_is_cur_valid THEN
            RAISE EXCEPTION 'INVALID_CURRENT_PIN: الرمز السري الحالي غير صحيح';
        END IF;
    END IF;

    -- Updates public.stores -> fires trg_enforce_store_phone_unique_per_tenant & trg_sync_store_manager_to_staff
    UPDATE public.stores
    SET
        manager_name = COALESCE(v_clean_name, manager_name),
        manager_contact = COALESCE(v_clean_phone, manager_contact),
        updated_at = now()
    WHERE id = p_store_id
    RETURNING * INTO v_updated_store;

    IF v_pin_changed THEN
        UPDATE public.store_staff
        SET
            pin_code = crypt(v_clean_new_pin, gen_salt('bf', 8)),
            updated_at = now()
        WHERE id = v_admin_staff.id;

        DELETE FROM public.staff_sessions
        WHERE store_id = p_store_id
          AND role IN ('admin', 'owner', 'manager');
    END IF;

    IF v_phone_changed OR v_pin_changed THEN
        v_new_token := public._staff_session_create(p_store_id, v_admin_staff.id::text, 'admin');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'store', row_to_json(v_updated_store),
        'session_token', v_new_token,
        'phone_changed', v_phone_changed,
        'pin_changed', v_pin_changed
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_store_manager_credentials_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_store_manager_credentials_secure(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

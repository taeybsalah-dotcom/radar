-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: LOYALTY QA FIXES & SENTINEL MULTI-TENANT HARDENING
-- Migration: 20261129_loyalty_qa_fixes_and_sentinel_hardening.sql
-- Covers:
--   A. Secure Staff CRUD RPCs (create_store_staff_secure, update_store_staff_secure,
--      delete_store_staff_secure) so StoreAdmin works under strict store_staff RLS.
--   B. Preserve & validate GPS coordinates (lat, lng) inside create_store_branch_secure.
--   C. Enforce server-side coupon Time-Lock (Asia/Riyadh valid_start_time..valid_end_time)
--      in validate_coupon_secure and redeem_coupon_secure.
--   D. Complete Sentinel 100% isolation & immutability compliance for
--      apple_pass_registrations and portal_notifications + safe RPC inserts.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 🅰️ SECTION A: SECURE STORE STAFF CRUD RPCs (ADMIN-AUTHENTICATED)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public._verify_store_admin_access(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF p_store_id IS NULL THEN
        RETURN FALSE;
    END IF;

    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR session_user IN ('postgres', 'supabase_admin')
       OR public.is_store_admin(p_store_id)
       OR public.has_valid_staff_access(p_store_id, TRUE) THEN
        RETURN TRUE;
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

    IF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id
        INTO v_staff_store_id
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = p_store_id
          AND s.role IN ('admin', 'owner', 'manager')
          AND (s.expires_at IS NULL OR s.expires_at > v_now - interval '30 days')
        LIMIT 1;

        IF v_staff_store_id = p_store_id THEN
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
            RETURN TRUE;
        END IF;
    END IF;

    RETURN FALSE;
END;
$function$;

DROP FUNCTION IF EXISTS public.create_store_staff_secure(uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.create_store_staff_secure(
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
    v_name TEXT;
    v_role TEXT;
    v_phone TEXT;
    v_pin TEXT;
    v_is_active BOOLEAN := TRUE;
    v_can_manual BOOLEAN := FALSE;
    v_telegram_chat_id TEXT;
    v_branch_id UUID := NULL;
    v_assigned_branch_ids UUID[] := '{}'::uuid[];
    v_row public.store_staff%ROWTYPE;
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

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: إدارة الموظفين متاحة لمدير المتجر فقط'
        );
    END IF;

    v_name := NULLIF(BTRIM(COALESCE(p_payload->>'name', '')), '');
    IF v_name IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'NAME_REQUIRED',
            'message', 'اسم الموظف مطلوب'
        );
    END IF;

    v_role := LOWER(NULLIF(BTRIM(COALESCE(p_payload->>'role', '')), ''));
    IF v_role IS NULL OR v_role NOT IN ('admin', 'cashier', 'manager', 'staff') THEN
        v_role := 'cashier';
    END IF;

    v_phone := NULLIF(BTRIM(translate(COALESCE(p_payload->>'phone', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    v_pin := NULLIF(BTRIM(translate(COALESCE(p_payload->>'pin_code', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    v_telegram_chat_id := NULLIF(BTRIM(COALESCE(p_payload->>'telegram_chat_id', '')), '');

    IF p_payload ? 'is_active' AND p_payload->'is_active' IS NOT NULL AND jsonb_typeof(p_payload->'is_active') = 'boolean' THEN
        v_is_active := (p_payload->>'is_active')::boolean;
    END IF;

    IF v_role = 'admin' THEN
        v_can_manual := TRUE;
    ELSIF p_payload ? 'can_manual_input_phone' AND p_payload->'can_manual_input_phone' IS NOT NULL AND jsonb_typeof(p_payload->'can_manual_input_phone') = 'boolean' THEN
        v_can_manual := (p_payload->>'can_manual_input_phone')::boolean;
    ELSE
        v_can_manual := FALSE;
    END IF;

    IF NULLIF(BTRIM(COALESCE(p_payload->>'branch_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_branch_id
        FROM public.store_branches
        WHERE id = (p_payload->>'branch_id')::uuid
          AND store_id = p_store_id
        LIMIT 1;
    END IF;

    IF p_payload ? 'assigned_branch_ids' AND jsonb_typeof(p_payload->'assigned_branch_ids') = 'array' THEN
        SELECT COALESCE(array_agg(DISTINCT elem::uuid), '{}'::uuid[])
        INTO v_assigned_branch_ids
        FROM jsonb_array_elements_text(p_payload->'assigned_branch_ids') AS elem
        WHERE elem ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    END IF;

    INSERT INTO public.store_staff (
        store_id,
        tenant_id,
        name,
        phone,
        role,
        pin_code,
        is_active,
        can_manual_input_phone,
        telegram_chat_id,
        branch_id,
        assigned_branch_ids,
        created_at,
        updated_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_name,
        v_phone,
        v_role,
        v_pin,
        v_is_active,
        v_can_manual,
        v_telegram_chat_id,
        v_branch_id,
        COALESCE(v_assigned_branch_ids, '{}'::uuid[]),
        v_now,
        v_now
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
        'success', true,
        'staff', to_jsonb(v_row)
    );
END;
$function$;

DROP FUNCTION IF EXISTS public.update_store_staff_secure(uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.update_store_staff_secure(
    p_staff_id uuid,
    p_updates jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_existing public.store_staff%ROWTYPE;
    v_updated public.store_staff%ROWTYPE;
    v_name TEXT;
    v_role TEXT;
    v_phone TEXT;
    v_pin TEXT;
    v_is_active BOOLEAN;
    v_can_manual BOOLEAN;
    v_telegram_chat_id TEXT;
    v_branch_id UUID;
    v_assigned_branch_ids UUID[];
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_existing
    FROM public.store_staff
    WHERE id = p_staff_id;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STAFF_NOT_FOUND',
            'message', 'الموظف غير موجود'
        );
    END IF;

    IF NOT public._verify_store_admin_access(v_existing.store_id, p_staff_token) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: تعديل بيانات الموظف متاح لمدير المتجر فقط'
        );
    END IF;

    v_name := v_existing.name;
    IF p_updates ? 'name' THEN
        v_name := NULLIF(BTRIM(COALESCE(p_updates->>'name', '')), '');
        IF v_name IS NULL THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'NAME_REQUIRED',
                'message', 'اسم الموظف لا يمكن أن يكون فارغاً'
            );
        END IF;
    END IF;

    v_role := v_existing.role;
    IF p_updates ? 'role' THEN
        v_role := LOWER(NULLIF(BTRIM(COALESCE(p_updates->>'role', '')), ''));
        IF v_role IS NULL OR v_role NOT IN ('admin', 'cashier', 'manager', 'staff') THEN
            v_role := v_existing.role;
        END IF;
    END IF;

    v_phone := v_existing.phone;
    IF p_updates ? 'phone' THEN
        v_phone := NULLIF(BTRIM(translate(COALESCE(p_updates->>'phone', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    END IF;

    v_pin := v_existing.pin_code;
    IF p_updates ? 'pin_code' THEN
        v_pin := NULLIF(BTRIM(translate(COALESCE(p_updates->>'pin_code', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    END IF;

    v_is_active := v_existing.is_active;
    IF p_updates ? 'is_active' AND p_updates->'is_active' IS NOT NULL AND jsonb_typeof(p_updates->'is_active') = 'boolean' THEN
        v_is_active := (p_updates->>'is_active')::boolean;
    END IF;

    v_can_manual := v_existing.can_manual_input_phone;
    IF p_updates ? 'can_manual_input_phone' AND p_updates->'can_manual_input_phone' IS NOT NULL AND jsonb_typeof(p_updates->'can_manual_input_phone') = 'boolean' THEN
        v_can_manual := (p_updates->>'can_manual_input_phone')::boolean;
    END IF;

    v_telegram_chat_id := v_existing.telegram_chat_id;
    IF p_updates ? 'telegram_chat_id' THEN
        v_telegram_chat_id := NULLIF(BTRIM(COALESCE(p_updates->>'telegram_chat_id', '')), '');
    END IF;

    v_branch_id := v_existing.branch_id;
    IF p_updates ? 'branch_id' THEN
        IF NULLIF(BTRIM(COALESCE(p_updates->>'branch_id', '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            SELECT id INTO v_branch_id
            FROM public.store_branches
            WHERE id = (p_updates->>'branch_id')::uuid
              AND store_id = v_existing.store_id
            LIMIT 1;
        ELSE
            v_branch_id := NULL;
        END IF;
    END IF;

    v_assigned_branch_ids := COALESCE(v_existing.assigned_branch_ids, '{}'::uuid[]);
    IF p_updates ? 'assigned_branch_ids' THEN
        IF jsonb_typeof(p_updates->'assigned_branch_ids') = 'array' THEN
            SELECT COALESCE(array_agg(DISTINCT elem::uuid), '{}'::uuid[])
            INTO v_assigned_branch_ids
            FROM jsonb_array_elements_text(p_updates->'assigned_branch_ids') AS elem
            WHERE elem ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
        ELSE
            v_assigned_branch_ids := '{}'::uuid[];
        END IF;
    END IF;

    UPDATE public.store_staff
    SET name = v_name,
        role = v_role,
        phone = v_phone,
        pin_code = v_pin,
        is_active = v_is_active,
        can_manual_input_phone = v_can_manual,
        telegram_chat_id = v_telegram_chat_id,
        branch_id = v_branch_id,
        assigned_branch_ids = v_assigned_branch_ids,
        updated_at = v_now
    WHERE id = p_staff_id
    RETURNING * INTO v_updated;

    IF v_updated.role = 'admin'
       AND p_updates ? 'pin_code'
       AND NULLIF(BTRIM(COALESCE(v_updated.pin_code, '')), '') IS NOT NULL THEN
        UPDATE public.stores
        SET admin_pin = v_updated.pin_code,
            updated_at = v_now
        WHERE id = v_updated.store_id;
    END IF;

    IF v_updated.is_active IS FALSE THEN
        DELETE FROM public.staff_sessions
        WHERE staff_id = p_staff_id::text;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'staff', to_jsonb(v_updated)
    );
END;
$function$;

DROP FUNCTION IF EXISTS public.delete_store_staff_secure(uuid, text);
CREATE OR REPLACE FUNCTION public.delete_store_staff_secure(
    p_staff_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_existing public.store_staff%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_existing
    FROM public.store_staff
    WHERE id = p_staff_id;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STAFF_NOT_FOUND',
            'message', 'الموظف غير موجود'
        );
    END IF;

    IF NOT public._verify_store_admin_access(v_existing.store_id, p_staff_token) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: حذف الموظف متاح لمدير المتجر فقط'
        );
    END IF;

    DELETE FROM public.staff_sessions
    WHERE staff_id = p_staff_id::text;

    DELETE FROM public.store_staff
    WHERE id = p_staff_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_id', p_staff_id,
        'store_id', v_existing.store_id
    );
END;
$function$;

REVOKE ALL ON FUNCTION public._verify_store_admin_access(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_store_staff_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_store_staff_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_store_staff_secure(uuid, text) TO anon, authenticated, service_role;


-- ==============================================================================
-- 🅱️ SECTION B: PRESERVE & VALIDATE GPS COORDINATES (lat, lng) IN create_store_branch_secure
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_store_branch_secure(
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
    v_curr_tenant TEXT;
    v_authorized BOOLEAN := FALSE;
    v_name TEXT;
    v_lat_raw TEXT;
    v_lng_raw TEXT;
    v_lat DOUBLE PRECISION := NULL;
    v_lng DOUBLE PRECISION := NULL;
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

    v_lat_raw := COALESCE(
        NULLIF(TRIM(COALESCE(p_payload->>'lat', '')), ''),
        NULLIF(TRIM(COALESCE(p_payload->>'latitude', '')), '')
    );
    IF v_lat_raw IS NOT NULL THEN
        v_lat := v_lat_raw::DOUBLE PRECISION;
        IF v_lat < -90 OR v_lat > 90 THEN
            RAISE EXCEPTION 'INVALID_COORDINATES: خط العرض (Latitude) خارج النطاق المسموح (-90 إلى 90)';
        END IF;
    END IF;

    v_lng_raw := COALESCE(
        NULLIF(TRIM(COALESCE(p_payload->>'lng', '')), ''),
        NULLIF(TRIM(COALESCE(p_payload->>'longitude', '')), '')
    );
    IF v_lng_raw IS NOT NULL THEN
        v_lng := v_lng_raw::DOUBLE PRECISION;
        IF v_lng < -180 OR v_lng > 180 THEN
            RAISE EXCEPTION 'INVALID_COORDINATES: خط الطول (Longitude) خارج النطاق المسموح (-180 إلى 180)';
        END IF;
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
        lat,
        lng,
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
        v_lat,
        v_lng,
        now(),
        now()
    )
    RETURNING * INTO v_created;

    RETURN jsonb_build_object(
        'success', true,
        'branch', row_to_json(v_created)
    );
END;
$function$;


-- ==============================================================================
-- 🅲 SECTION C: SERVER-SIDE COUPON TIME-LOCK ENFORCEMENT (Asia/Riyadh)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.is_coupon_within_valid_time(
    p_start_time text,
    p_end_time text,
    p_now timestamptz DEFAULT clock_timestamp()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_start TEXT := NULLIF(BTRIM(COALESCE(p_start_time, '')), '');
    v_end TEXT := NULLIF(BTRIM(COALESCE(p_end_time, '')), '');
    v_riyadh TIMESTAMP;
    v_now_min INT;
    v_start_min INT;
    v_end_min INT;
BEGIN
    IF v_start IS NULL OR v_end IS NULL OR (v_start = '00:00' AND v_end = '23:59') THEN
        RETURN TRUE;
    END IF;

    IF v_start !~ '^\d{1,2}:\d{2}$' OR v_end !~ '^\d{1,2}:\d{2}$' THEN
        RETURN TRUE;
    END IF;

    v_riyadh := p_now AT TIME ZONE 'Asia/Riyadh';
    v_now_min := (EXTRACT(HOUR FROM v_riyadh)::INT * 60) + EXTRACT(MINUTE FROM v_riyadh)::INT;
    v_start_min := (split_part(v_start, ':', 1)::INT * 60) + split_part(v_start, ':', 2)::INT;
    v_end_min := (split_part(v_end, ':', 1)::INT * 60) + split_part(v_end, ':', 2)::INT;

    IF v_start_min <= v_end_min THEN
        RETURN v_now_min >= v_start_min AND v_now_min <= v_end_min;
    ELSE
        RETURN v_now_min >= v_start_min OR v_now_min <= v_end_min;
    END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_coupon_secure(p_store_id uuid, p_coupon_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_code TEXT;
    v_coupon RECORD;
BEGIN
    PERFORM public.assert_platform_active();

    v_clean_code := UPPER(BTRIM(COALESCE(p_coupon_code, '')));
    IF v_clean_code = '' THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'INVALID_COUPON',
            'message', 'رمز الكوبون فارغ'
        );
    END IF;

    SELECT * INTO v_coupon
    FROM public.customer_coupons
    WHERE (
        UPPER(BTRIM(coupon_code)) = v_clean_code
        OR id::text = lower(v_clean_code)
    )
    ORDER BY (store_id = p_store_id) DESC, purchased_at DESC NULLS LAST
    LIMIT 1;

    IF v_coupon.id IS NULL THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'COUPON_NOT_FOUND',
            'message', 'الكوبون غير صالح أو غير مسجل في النظام ❌'
        );
    END IF;

    IF v_coupon.store_id <> p_store_id THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'WRONG_STORE',
            'coupon_store_id', v_coupon.store_id,
            'customer_phone', v_coupon.customer_phone,
            'message', 'عفواً، هذا الكوبون خاص بمتجر آخر ولا يمكن صرفه هنا ❌'
        );
    END IF;

    IF v_coupon.status IN ('REDEEMED', 'USED') THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'ALREADY_REDEEMED',
            'message', 'هذا الكوبون محروق وتم استخدامه مسبقاً ❌',
            'coupon', jsonb_build_object(
                'id', v_coupon.id,
                'coupon_code', v_coupon.coupon_code,
                'customer_id', v_coupon.customer_id,
                'customer_phone', v_coupon.customer_phone,
                'customer_name', v_coupon.customer_name,
                'store_id', v_coupon.store_id,
                'privilege_id', v_coupon.privilege_id,
                'privilege_title', v_coupon.privilege_title,
                'cost_points', COALESCE(v_coupon.cost_points, 0),
                'status', v_coupon.status,
                'valid_start_time', v_coupon.valid_start_time,
                'valid_end_time', v_coupon.valid_end_time,
                'purchased_at', v_coupon.purchased_at,
                'used_at', v_coupon.redeemed_at
            )
        );
    END IF;

    IF v_coupon.status <> 'ACTIVE' THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'INACTIVE_COUPON',
            'message', 'عفواً، حالة الكوبون غير صالحة للصرف (' || COALESCE(v_coupon.status, 'UNKNOWN') || ') ❌'
        );
    END IF;

    IF NOT public.is_coupon_within_valid_time(v_coupon.valid_start_time, v_coupon.valid_end_time) THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'OUTSIDE_VALID_HOURS',
            'message', format('عذراً، هذا الكوبون متاح للصرف فقط بين الساعة %s و %s بتوقيت السعودية ⏰', v_coupon.valid_start_time, v_coupon.valid_end_time),
            'coupon', jsonb_build_object(
                'id', v_coupon.id,
                'coupon_code', v_coupon.coupon_code,
                'customer_id', v_coupon.customer_id,
                'customer_phone', v_coupon.customer_phone,
                'customer_name', v_coupon.customer_name,
                'store_id', v_coupon.store_id,
                'privilege_id', v_coupon.privilege_id,
                'privilege_title', v_coupon.privilege_title,
                'cost_points', COALESCE(v_coupon.cost_points, 0),
                'status', v_coupon.status,
                'valid_start_time', v_coupon.valid_start_time,
                'valid_end_time', v_coupon.valid_end_time,
                'purchased_at', v_coupon.purchased_at,
                'used_at', v_coupon.redeemed_at
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'coupon', jsonb_build_object(
            'id', v_coupon.id,
            'coupon_code', v_coupon.coupon_code,
            'customer_id', v_coupon.customer_id,
            'customer_phone', v_coupon.customer_phone,
            'customer_name', v_coupon.customer_name,
            'store_id', v_coupon.store_id,
            'privilege_id', v_coupon.privilege_id,
            'privilege_title', v_coupon.privilege_title,
            'cost_points', COALESCE(v_coupon.cost_points, 0),
            'status', v_coupon.status,
            'valid_start_time', v_coupon.valid_start_time,
            'valid_end_time', v_coupon.valid_end_time,
            'purchased_at', v_coupon.purchased_at,
            'used_at', v_coupon.redeemed_at
        )
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_coupon_secure(
    p_store_id uuid,
    p_coupon_code text,
    p_staff_token text DEFAULT NULL::text,
    p_staff_id text DEFAULT NULL::text,
    p_staff_name text DEFAULT NULL::text,
    p_branch_id uuid DEFAULT NULL::uuid,
    p_branch_name text DEFAULT NULL::text,
    p_entry_method text DEFAULT 'qr_scan'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_coupon RECORD;
    v_effective_token TEXT;
    v_staff_id_str TEXT := NULL;
    v_staff_uuid UUID := NULL;
    v_branch_uuid UUID := NULL;
    v_clean_code TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NOT NULL THEN
        SELECT s.staff_id INTO v_staff_id_str
        FROM public.staff_sessions s
        WHERE s.token_hash = encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex')
        LIMIT 1;

        UPDATE public.staff_sessions
        SET expires_at = v_now + interval '30 days'
        WHERE token_hash = encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
    END IF;

    v_clean_code := UPPER(BTRIM(COALESCE(p_coupon_code, '')));
    IF v_clean_code = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_COUPON', 'message', 'رمز الكوبون فارغ');
    END IF;

    SELECT * INTO v_coupon
    FROM public.customer_coupons
    WHERE (UPPER(BTRIM(coupon_code)) = v_clean_code OR id::text = lower(v_clean_code))
    FOR UPDATE
    LIMIT 1;

    IF v_coupon.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'COUPON_NOT_FOUND', 'message', 'الكوبون غير صالح أو غير مسجل في النظام ❌');
    END IF;

    IF v_coupon.store_id <> p_store_id THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'WRONG_STORE',
            'customer_phone', v_coupon.customer_phone,
            'coupon_store_id', v_coupon.store_id,
            'message', 'عفواً، هذا الكوبون خاص بمتجر آخر ولا يمكن صرفه هنا ❌'
        );
    END IF;

    IF v_coupon.status <> 'ACTIVE' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'ALREADY_REDEEMED',
            'message', 'هذا الكوبون محروق وتم استخدامه مسبقاً ❌'
        );
    END IF;

    IF NOT public.is_coupon_within_valid_time(v_coupon.valid_start_time, v_coupon.valid_end_time, v_now) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'OUTSIDE_VALID_HOURS',
            'message', format('عذراً، لا يمكن صرف هذا الكوبون الآن — ساعات الصرف المسموحة من %s إلى %s بتوقيت السعودية ⏰', v_coupon.valid_start_time, v_coupon.valid_end_time)
        );
    END IF;

    IF p_staff_id IS NOT NULL AND p_staff_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_staff_uuid FROM public.store_staff WHERE id = p_staff_id::uuid LIMIT 1;
    ELSIF v_staff_id_str IS NOT NULL AND v_staff_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_staff_uuid FROM public.store_staff WHERE id = v_staff_id_str::uuid LIMIT 1;
    END IF;

    IF p_branch_id IS NOT NULL THEN
        SELECT id INTO v_branch_uuid FROM public.store_branches WHERE id = p_branch_id LIMIT 1;
    END IF;

    UPDATE public.customer_coupons
    SET status = 'REDEEMED',
        redeemed_at = v_now,
        redeemed_by_staff_id = v_staff_uuid,
        branch_id = COALESCE(v_branch_uuid, branch_id)
    WHERE id = v_coupon.id;

    INSERT INTO public.audit_logs (
        store_id,
        customer_id,
        customer_phone,
        customer_name,
        points_changed,
        purchase_amount,
        staff_id,
        branch_id,
        action,
        event_type,
        entry_method,
        metadata,
        created_at
    ) VALUES (
        p_store_id,
        v_coupon.customer_id,
        v_coupon.customer_phone,
        v_coupon.customer_name,
        0,
        0,
        v_staff_uuid,
        v_branch_uuid,
        'REDEEM_REWARD',
        'REDEEM_COUPON',
        COALESCE(NULLIF(BTRIM(p_entry_method), ''), 'qr_scan'),
        jsonb_build_object(
            'coupon_id', v_coupon.id,
            'coupon_code', v_coupon.coupon_code,
            'privilege_id', v_coupon.privilege_id,
            'privilege_title', v_coupon.privilege_title,
            'cost_points', v_coupon.cost_points,
            'branch_id', p_branch_id,
            'branch_name', p_branch_name,
            'cashier_name', COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'كاشير المتجر'),
            'redeemed_at', v_now
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'coupon_id', v_coupon.id,
        'coupon_code', v_coupon.coupon_code,
        'privilege_title', v_coupon.privilege_title,
        'customer_phone', v_coupon.customer_phone,
        'customer_name', v_coupon.customer_name,
        'cost_points', v_coupon.cost_points,
        'redeemed_at', v_now,
        'coupon', jsonb_build_object(
            'id', v_coupon.id,
            'coupon_code', v_coupon.coupon_code,
            'customer_id', v_coupon.customer_id,
            'customer_phone', v_coupon.customer_phone,
            'customer_name', v_coupon.customer_name,
            'store_id', v_coupon.store_id,
            'privilege_id', v_coupon.privilege_id,
            'privilege_title', v_coupon.privilege_title,
            'cost_points', COALESCE(v_coupon.cost_points, 0),
            'status', 'REDEEMED',
            'used_at', v_now,
            'purchased_at', v_coupon.purchased_at,
            'cashier_name', COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'كاشير المتجر')
        )
    );
END;
$function$;


-- ==============================================================================
-- 🅳 SECTION D: SENTINEL MULTI-TENANT HARDENING
--    Tables: public.apple_pass_registrations + public.portal_notifications
-- ==============================================================================

-- D1. public.apple_pass_registrations
ALTER TABLE public.apple_pass_registrations
    ADD COLUMN IF NOT EXISTS tenant_id TEXT;

UPDATE public.apple_pass_registrations r
SET tenant_id = s.tenant_id
FROM public.stores s
WHERE r.store_id = s.id
  AND r.tenant_id IS NULL;

UPDATE public.apple_pass_registrations
SET tenant_id = 'radar'
WHERE tenant_id IS NULL;

ALTER TABLE public.apple_pass_registrations
    ALTER COLUMN tenant_id SET NOT NULL,
    ALTER COLUMN tenant_id DROP DEFAULT;

CREATE INDEX IF NOT EXISTS idx_apple_pass_registrations_tenant_id
    ON public.apple_pass_registrations (tenant_id);

ALTER TABLE public.apple_pass_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_full_access ON public.apple_pass_registrations;
CREATE POLICY service_role_full_access
    ON public.apple_pass_registrations
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS tenant_isolation_select ON public.apple_pass_registrations;
CREATE POLICY tenant_isolation_select
    ON public.apple_pass_registrations
    FOR SELECT
    TO authenticated
    USING (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_insert ON public.apple_pass_registrations;
CREATE POLICY tenant_isolation_insert
    ON public.apple_pass_registrations
    FOR INSERT
    TO authenticated
    WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_update ON public.apple_pass_registrations;
CREATE POLICY tenant_isolation_update
    ON public.apple_pass_registrations
    FOR UPDATE
    TO authenticated
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS tenant_isolation_delete ON public.apple_pass_registrations;
CREATE POLICY tenant_isolation_delete
    ON public.apple_pass_registrations
    FOR DELETE
    TO authenticated
    USING (tenant_id = public.current_tenant_id());

DROP TRIGGER IF EXISTS trg_lock_tenant_mutation ON public.apple_pass_registrations;
CREATE TRIGGER trg_lock_tenant_mutation
    BEFORE UPDATE ON public.apple_pass_registrations
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_prevent_tenant_mutation();

-- Ensure passkit_register_device populates tenant_id on INSERT without touching it on CONFLICT
CREATE OR REPLACE FUNCTION public.passkit_register_device(
    p_device_id text,
    p_push_token text,
    p_pass_type_id text,
    p_serial_number text,
    p_store_id uuid,
    p_customer_id uuid,
    p_auth_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store_tenant TEXT;
    v_exists BOOLEAN := FALSE;
    v_was_present BOOLEAN := FALSE;
BEGIN
    IF COALESCE(TRIM(p_device_id), '') = ''
       OR COALESCE(TRIM(p_push_token), '') = ''
       OR COALESCE(TRIM(p_pass_type_id), '') = ''
       OR COALESCE(TRIM(p_serial_number), '') = ''
       OR p_store_id IS NULL
       OR p_customer_id IS NULL
       OR COALESCE(TRIM(p_auth_token_hash), '') = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PARAMETERS');
    END IF;

    SELECT tenant_id INTO v_store_tenant
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store_tenant IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND');
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.store_customers
        WHERE id = p_customer_id
          AND store_id = p_store_id
    ) INTO v_exists;

    IF NOT v_exists THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND');
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.apple_pass_registrations
        WHERE device_library_id = TRIM(p_device_id)
          AND pass_type_id = TRIM(p_pass_type_id)
          AND serial_number = TRIM(p_serial_number)
    ) INTO v_was_present;

    INSERT INTO public.apple_pass_registrations (
        device_library_id,
        push_token,
        pass_type_id,
        serial_number,
        store_id,
        tenant_id,
        customer_id,
        auth_token_hash,
        pass_updated_at,
        created_at,
        updated_at
    ) VALUES (
        TRIM(p_device_id),
        TRIM(p_push_token),
        TRIM(p_pass_type_id),
        TRIM(p_serial_number),
        p_store_id,
        v_store_tenant,
        p_customer_id,
        LOWER(TRIM(p_auth_token_hash)),
        now(),
        now(),
        now()
    )
    ON CONFLICT (device_library_id, pass_type_id, serial_number) DO UPDATE
    SET push_token = EXCLUDED.push_token,
        auth_token_hash = EXCLUDED.auth_token_hash,
        updated_at = now();

    RETURN jsonb_build_object(
        'success', true,
        'created', (NOT v_was_present)
    );
END;
$function$;

-- D2. public.portal_notifications
UPDATE public.portal_notifications pn
SET tenant_id = s.tenant_id
FROM public.stores s
WHERE pn.store_id = s.id
  AND pn.tenant_id IS NULL;

UPDATE public.portal_notifications
SET tenant_id = 'platform'
WHERE tenant_id IS NULL;

ALTER TABLE public.portal_notifications
    ALTER COLUMN tenant_id SET NOT NULL,
    ALTER COLUMN tenant_id DROP DEFAULT;

CREATE INDEX IF NOT EXISTS idx_portal_notifications_tenant_id
    ON public.portal_notifications (tenant_id);

ALTER TABLE public.portal_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_full_access ON public.portal_notifications;
CREATE POLICY service_role_full_access
    ON public.portal_notifications
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS tenant_isolation_select ON public.portal_notifications;
CREATE POLICY tenant_isolation_select
    ON public.portal_notifications
    FOR SELECT
    TO authenticated
    USING (tenant_id = public.current_tenant_id());

DROP TRIGGER IF EXISTS trg_lock_tenant_mutation ON public.portal_notifications;
CREATE TRIGGER trg_lock_tenant_mutation
    BEFORE UPDATE ON public.portal_notifications
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_prevent_tenant_mutation();

-- Ensure send_portal_notification_secure always supplies non-null tenant_id
CREATE OR REPLACE FUNCTION public.send_portal_notification_secure(
    p_target_type TEXT,
    p_title TEXT,
    p_body TEXT,
    p_store_id UUID DEFAULT NULL,
    p_target_id TEXT DEFAULT NULL,
    p_target_phone TEXT DEFAULT NULL,
    p_sender_portal TEXT DEFAULT 'store',
    p_sender_name TEXT DEFAULT NULL,
    p_sound_type TEXT DEFAULT 'notification',
    p_tenant_id TEXT DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::jsonb,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_target_type TEXT := LOWER(TRIM(COALESCE(p_target_type, '')));
    v_title TEXT := NULLIF(TRIM(COALESCE(p_title, '')), '');
    v_body TEXT := NULLIF(TRIM(COALESCE(p_body, '')), '');
    v_target_portal TEXT;
    v_store_id UUID := p_store_id;
    v_tenant_id TEXT := NULLIF(TRIM(COALESCE(p_tenant_id, '')), '');
    v_jwt_role TEXT := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');
    v_jwt_tenant TEXT := NULLIF(TRIM(COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')), '');
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID;
    v_staff_id_str TEXT;
    v_has_auth BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_phone_last9 TEXT;
    v_store_tenant TEXT;
    v_inserted public.portal_notifications%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_active();

    IF v_title IS NULL OR v_body IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_CONTENT', 'message', 'عنوان الإشعار ونص الرسالة مطلوبان');
    END IF;

    v_target_portal := CASE v_target_type
        WHEN 'customer' THEN 'customer'
        WHEN 'all_customers' THEN 'customer'
        WHEN 'store' THEN 'store'
        WHEN 'all_stores' THEN 'store'
        WHEN 'cashier' THEN 'cashier'
        WHEN 'partner' THEN 'partner'
        WHEN 'all_partners' THEN 'partner'
        WHEN 'super_admin' THEN 'super_admin'
        WHEN 'broadcast' THEN 'all'
        ELSE NULL
    END;

    IF v_target_portal IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_TARGET_TYPE', 'message', 'نوع الجهة المستهدفة غير صالح');
    END IF;

    IF v_store_id IS NULL AND v_target_type = 'store' AND COALESCE(p_target_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_store_id := p_target_id::uuid;
    END IF;

    IF v_store_id IS NOT NULL THEN
        SELECT tenant_id INTO v_store_tenant
        FROM public.stores
        WHERE id = v_store_id;
        IF v_store_tenant IS NOT NULL THEN
            v_tenant_id := v_store_tenant;
        END IF;
    END IF;

    IF v_tenant_id IS NULL AND v_jwt_tenant IS NOT NULL THEN
        v_tenant_id := v_jwt_tenant;
    END IF;

    IF auth.role() = 'service_role' OR public.is_super_admin() THEN
        v_has_auth := TRUE;
    ELSIF v_jwt_role = 'tenant_admin' AND v_jwt_tenant IS NOT NULL THEN
        IF v_tenant_id IS NULL OR v_tenant_id = v_jwt_tenant THEN
            v_has_auth := TRUE;
        END IF;
    ELSIF v_store_id IS NOT NULL AND v_target_type IN ('customer', 'all_customers', 'cashier', 'store') THEN
        IF public.has_store_access(v_store_id) THEN
            v_has_auth := TRUE;
        ELSE
            v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
            IF v_effective_token IS NULL THEN
                BEGIN
                    v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
                EXCEPTION WHEN OTHERS THEN
                    v_effective_token := NULL;
                END;
            END IF;

            IF v_effective_token IS NOT NULL THEN
                v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
                SELECT s.store_id, s.staff_id
                INTO v_staff_store_id, v_staff_id_str
                FROM public.staff_sessions s
                WHERE s.token_hash = v_token_hash
                  AND s.store_id = v_store_id
                  AND (s.expires_at IS NULL OR s.expires_at > v_now - interval '30 days')
                LIMIT 1;

                IF v_staff_store_id IS NOT NULL THEN
                    v_has_auth := TRUE;
                    UPDATE public.staff_sessions
                    SET expires_at = v_now + interval '30 days'
                    WHERE token_hash = v_token_hash;
                ELSIF v_effective_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                    SELECT id::text INTO v_staff_id_str
                    FROM public.store_staff
                    WHERE id = v_effective_token::uuid
                      AND store_id = v_store_id
                      AND is_active = true
                    LIMIT 1;
                    IF v_staff_id_str IS NOT NULL THEN
                        v_has_auth := TRUE;
                    END IF;
                END IF;
            END IF;
        END IF;
    END IF;

    IF NOT v_has_auth THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'message', 'غير مصرح بإرسال هذا الإشعار');
    END IF;

    v_tenant_id := COALESCE(v_tenant_id, 'platform');

    v_clean_phone := NULLIF(BTRIM(COALESCE(p_target_phone, '')), '');
    IF v_clean_phone IS NOT NULL THEN
        v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_norm_phone := COALESCE(
            public.normalize_saudi_phone(v_clean_phone),
            NULLIF(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '')
        );
        v_phone_last9 := RIGHT(regexp_replace(COALESCE(v_norm_phone, v_clean_phone), '[^0-9]', '', 'g'), 9);
    END IF;

    INSERT INTO public.portal_notifications (
        tenant_id,
        store_id,
        sender_portal,
        sender_name,
        target_portal,
        target_type,
        target_id,
        target_phone,
        title,
        body,
        sound_type,
        metadata
    ) VALUES (
        v_tenant_id,
        v_store_id,
        COALESCE(NULLIF(LOWER(TRIM(p_sender_portal)), ''), 'store'),
        NULLIF(TRIM(COALESCE(p_sender_name, '')), ''),
        v_target_portal,
        v_target_type,
        NULLIF(TRIM(COALESCE(p_target_id, '')), ''),
        COALESCE(v_norm_phone, v_clean_phone),
        v_title,
        v_body,
        COALESCE(NULLIF(LOWER(TRIM(p_sound_type)), ''), 'notification'),
        COALESCE(p_metadata, '{}'::jsonb)
    )
    RETURNING * INTO v_inserted;

    IF v_store_id IS NOT NULL THEN
        IF v_target_type = 'customer' THEN
            UPDATE public.store_customers
            SET latest_notification_title = v_title,
                latest_notification_body = v_body,
                latest_notification_at = v_now
            WHERE store_id = v_store_id
              AND (
                  (COALESCE(p_target_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND id = p_target_id::uuid)
                  OR (
                      LENGTH(COALESCE(v_phone_last9, '')) >= 8
                      AND RIGHT(regexp_replace(translate(COALESCE(phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), 9) = v_phone_last9
                  )
              );
        ELSIF v_target_type = 'all_customers' THEN
            UPDATE public.store_customers
            SET latest_notification_title = v_title,
                latest_notification_body = v_body,
                latest_notification_at = v_now
            WHERE store_id = v_store_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'notification', row_to_json(v_inserted)
    );
END;
$$;

COMMIT;

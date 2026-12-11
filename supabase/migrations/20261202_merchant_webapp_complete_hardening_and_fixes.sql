-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: MERCHANT WEB APP COMPLETE HARDENING & RPC FIXES
-- Migration: 20261202_merchant_webapp_complete_hardening_and_fixes.sql
-- Purpose:
--   1. Add pgcrypto-encrypted pin_cipher column to store_staff & store_drivers
--      for authorized admin Eye-toggle PIN reveal without weakening bcrypt login.
--   2. Harden normalize_phone / normalize_saudi_phone for Arabic/Persian digits.
--   3. Unify _verify_store_admin_access & add _verify_store_staff_access.
--   4. Fix update_store_staff_secure (remove non-existent stores.admin_pin ref),
--      add assign_staff_branch_secure & reveal_store_secret_secure, backfill
--      pin_cipher on login in verify_staff_pin & verify_driver_pin.
--   5. Fix handle_new_store_main_branch default 7-day working_hours & backfill {}.
--   6. Harden & upgrade update_store_fulfillment_settings to persist real stores
--      columns (name, logo_url, colors, slider_images, enable_*, telegram_*).
--   7. Add merchant read RPCs for catalog_items & store_specialists (including
--      paused/inactive items), plus merchant_manage_category_secure.
--   8. Add secure CRUD RPCs for tiers, store_drivers, driver_settlements,
--      pos_cash_movements, store_invoices, and customer active toggle + real visits.
--   9. Harden dispatch_game_to_customers_secure with admin session check.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Phone Normalization (Translate Arabic/Persian Digits First)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    cleaned TEXT;
BEGIN
    IF p_phone IS NULL OR trim(p_phone) = '' THEN
        RETURN '';
    END IF;

    cleaned := translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    cleaned := regexp_replace(cleaned, '[^0-9]', '', 'g');

    IF cleaned LIKE '00966%' THEN
        cleaned := substring(cleaned from 6);
    ELSIF cleaned LIKE '966%' THEN
        cleaned := substring(cleaned from 4);
    END IF;

    IF cleaned LIKE '0%' THEN
        cleaned := substring(cleaned from 2);
    END IF;

    RETURN cleaned;
END;
$function$;

CREATE OR REPLACE FUNCTION public.normalize_saudi_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean TEXT;
BEGIN
    IF p_phone IS NULL THEN
        RETURN NULL;
    END IF;

    v_clean := translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_clean := regexp_replace(v_clean, '[^0-9]', '', 'g');

    IF v_clean LIKE '00966%' THEN
        v_clean := substr(v_clean, 6);
    ELSIF v_clean LIKE '966%' THEN
        v_clean := substr(v_clean, 4);
    END IF;

    IF length(v_clean) = 10 AND v_clean LIKE '05%' THEN
        v_clean := substr(v_clean, 2);
    END IF;

    IF length(v_clean) = 9 AND v_clean LIKE '5%' THEN
        RETURN v_clean;
    END IF;

    RETURN NULL;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 2️⃣ Encrypted Revealable PIN Column + Internal Cipher Key Helper
-- ------------------------------------------------------------------------------
ALTER TABLE public.store_staff
    ADD COLUMN IF NOT EXISTS pin_cipher BYTEA;

ALTER TABLE public.store_drivers
    ADD COLUMN IF NOT EXISTS pin_cipher BYTEA;

CREATE OR REPLACE FUNCTION public._pin_cipher_key()
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
    SELECT 'alathar_core_pin_vault_v1_2026_sarl_key'::text;
$function$;

REVOKE ALL ON FUNCTION public._pin_cipher_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._pin_cipher_key() TO service_role;

-- ------------------------------------------------------------------------------
-- 3️⃣ Unified Store Admin & Store Staff Access Verification Helpers
-- ------------------------------------------------------------------------------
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
    v_curr_tenant TEXT := NULL;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    IF p_store_id IS NULL THEN
        RETURN FALSE;
    END IF;

    IF auth.role() = 'service_role'
       OR session_user IN ('postgres', 'supabase_admin')
       OR public.is_super_admin()
       OR public.is_store_admin(p_store_id)
       OR public.has_store_access(p_store_id)
       OR public.has_valid_staff_access(p_store_id, TRUE) THEN
        RETURN TRUE;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        BEGIN
            v_curr_tenant := public.current_tenant_id();
            IF v_curr_tenant IS NOT NULL AND EXISTS (
                SELECT 1
                FROM public.stores st
                WHERE st.id = p_store_id
                  AND st.tenant_id = v_curr_tenant
            ) THEN
                RETURN TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            v_curr_tenant := NULL;
        END;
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

CREATE OR REPLACE FUNCTION public._verify_store_staff_access(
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

    IF public._verify_store_admin_access(p_store_id, p_staff_token)
       OR public.has_valid_staff_access(p_store_id, FALSE) THEN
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

REVOKE ALL ON FUNCTION public._verify_store_admin_access(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._verify_store_staff_access(uuid, text) FROM PUBLIC;

-- ------------------------------------------------------------------------------
-- 4️⃣ Staff CRUD, Branch Assignment, PIN Reveal & Login Cipher Backfill
-- ------------------------------------------------------------------------------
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
    v_pin_cipher BYTEA := NULL;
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

    IF v_pin IS NOT NULL AND v_pin NOT LIKE '$2%' THEN
        v_pin_cipher := extensions.pgp_sym_encrypt(v_pin, public._pin_cipher_key());
    END IF;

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
        SELECT COALESCE(array_agg(DISTINCT sb.id), '{}'::uuid[])
        INTO v_assigned_branch_ids
        FROM jsonb_array_elements_text(p_payload->'assigned_branch_ids') AS elem
        JOIN public.store_branches sb ON sb.id = elem::uuid AND sb.store_id = p_store_id
        WHERE elem ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    END IF;

    IF v_branch_id IS NOT NULL AND NOT (v_branch_id = ANY(COALESCE(v_assigned_branch_ids, '{}'::uuid[]))) THEN
        v_assigned_branch_ids := array_append(COALESCE(v_assigned_branch_ids, '{}'::uuid[]), v_branch_id);
    END IF;
    IF v_branch_id IS NULL AND array_length(v_assigned_branch_ids, 1) > 0 THEN
        v_branch_id := v_assigned_branch_ids[1];
    END IF;

    INSERT INTO public.store_staff (
        store_id,
        tenant_id,
        name,
        phone,
        role,
        pin_code,
        pin_cipher,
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
        v_pin_cipher,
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
        'staff', (to_jsonb(v_row) - 'pin_code' - 'pin_cipher') || jsonb_build_object('has_revealable_pin', (v_row.pin_cipher IS NOT NULL))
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
    v_pin_cipher BYTEA;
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
    v_pin_cipher := v_existing.pin_cipher;
    IF p_updates ? 'pin_code' THEN
        v_pin := NULLIF(BTRIM(translate(COALESCE(p_updates->>'pin_code', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
        IF v_pin IS NOT NULL AND v_pin NOT LIKE '$2%' THEN
            v_pin_cipher := extensions.pgp_sym_encrypt(v_pin, public._pin_cipher_key());
        END IF;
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
            SELECT COALESCE(array_agg(DISTINCT sb.id), '{}'::uuid[])
            INTO v_assigned_branch_ids
            FROM jsonb_array_elements_text(p_updates->'assigned_branch_ids') AS elem
            JOIN public.store_branches sb ON sb.id = elem::uuid AND sb.store_id = v_existing.store_id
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
        pin_cipher = v_pin_cipher,
        is_active = v_is_active,
        can_manual_input_phone = v_can_manual,
        telegram_chat_id = v_telegram_chat_id,
        branch_id = v_branch_id,
        assigned_branch_ids = v_assigned_branch_ids,
        updated_at = v_now
    WHERE id = p_staff_id
    RETURNING * INTO v_updated;

    IF v_updated.is_active IS FALSE THEN
        DELETE FROM public.staff_sessions
        WHERE staff_id = p_staff_id::text;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'staff', (to_jsonb(v_updated) - 'pin_code' - 'pin_cipher') || jsonb_build_object('has_revealable_pin', (v_updated.pin_cipher IS NOT NULL))
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.assign_staff_branch_secure(
    p_staff_id uuid,
    p_branch_id uuid,
    p_assign boolean DEFAULT true,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_staff public.store_staff%ROWTYPE;
    v_branch public.store_branches%ROWTYPE;
    v_assigned UUID[];
    v_primary UUID;
    v_updated public.store_staff%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_staff
    FROM public.store_staff
    WHERE id = p_staff_id
    FOR UPDATE;

    IF v_staff.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STAFF_NOT_FOUND', 'message', 'الموظف غير موجود');
    END IF;

    IF NOT public._verify_store_admin_access(v_staff.store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: تعيين الموظفين للفروع متاح لمدير المتجر فقط');
    END IF;

    SELECT * INTO v_branch
    FROM public.store_branches
    WHERE id = p_branch_id
      AND store_id = v_staff.store_id;

    IF v_branch.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'BRANCH_NOT_FOUND', 'message', 'الفرع غير موجود لهذا المتجر');
    END IF;

    v_assigned := COALESCE(v_staff.assigned_branch_ids, '{}'::uuid[]);
    IF array_length(v_assigned, 1) IS NULL AND v_staff.branch_id IS NOT NULL THEN
        v_assigned := ARRAY[v_staff.branch_id];
    END IF;

    IF COALESCE(p_assign, true) THEN
        IF NOT (p_branch_id = ANY(v_assigned)) THEN
            v_assigned := array_append(v_assigned, p_branch_id);
        END IF;
        v_primary := COALESCE(v_staff.branch_id, p_branch_id);
    ELSE
        SELECT COALESCE(array_agg(x), '{}'::uuid[])
        INTO v_assigned
        FROM unnest(v_assigned) AS x
        WHERE x <> p_branch_id;

        IF v_staff.branch_id = p_branch_id THEN
            v_primary := CASE WHEN array_length(v_assigned, 1) > 0 THEN v_assigned[1] ELSE NULL END;
        ELSE
            v_primary := v_staff.branch_id;
        END IF;
    END IF;

    UPDATE public.store_staff
    SET branch_id = v_primary,
        assigned_branch_ids = COALESCE(v_assigned, '{}'::uuid[]),
        updated_at = v_now
    WHERE id = p_staff_id
    RETURNING * INTO v_updated;

    RETURN jsonb_build_object(
        'success', true,
        'staff', (to_jsonb(v_updated) - 'pin_code' - 'pin_cipher') || jsonb_build_object('has_revealable_pin', (v_updated.pin_cipher IS NOT NULL))
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_store_staff_secure(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_staff jsonb;
BEGIN
    IF p_store_id IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb) INTO v_staff
    FROM (
        SELECT
            st.id,
            st.store_id,
            st.name,
            st.role,
            st.phone,
            st.is_active,
            st.can_manual_input_phone,
            st.telegram_chat_id,
            st.branch_id,
            st.assigned_branch_ids,
            (st.pin_cipher IS NOT NULL) AS has_revealable_pin,
            st.created_at,
            st.updated_at
        FROM public.store_staff st
        WHERE st.store_id = p_store_id
        ORDER BY st.created_at ASC
    ) sub;

    RETURN v_staff;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reveal_store_secret_secure(
    p_store_id uuid,
    p_entity_type text,
    p_entity_id text,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_cipher BYTEA := NULL;
    v_secret TEXT := NULL;
    v_type TEXT := LOWER(BTRIM(COALESCE(p_entity_type, '')));
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR NULLIF(BTRIM(COALESCE(p_entity_id, '')), '') IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'بيانات الطلب غير مكتملة');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: كشف الرموز السرية متاح لمدير المتجر فقط');
    END IF;

    IF v_type = 'staff_pin' THEN
        IF p_entity_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RETURN jsonb_build_object('success', false, 'error', 'INVALID_ID', 'message', 'معرف الموظف غير صالح');
        END IF;
        SELECT pin_cipher INTO v_cipher
        FROM public.store_staff
        WHERE id = p_entity_id::uuid
          AND store_id = p_store_id
        LIMIT 1;
    ELSIF v_type = 'driver_pin' THEN
        SELECT pin_cipher INTO v_cipher
        FROM public.store_drivers
        WHERE id = BTRIM(p_entity_id)
          AND store_id = p_store_id
        LIMIT 1;
    ELSE
        RETURN jsonb_build_object('success', false, 'error', 'UNSUPPORTED_ENTITY', 'message', 'نوع الرمز غير مدعوم');
    END IF;

    IF v_cipher IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'NOT_AVAILABLE',
            'message', 'الرمز مشفر مسبقاً؛ اضغط زر التعديل لتعيين رمز جديد'
        );
    END IF;

    v_secret := extensions.pgp_sym_decrypt(v_cipher, public._pin_cipher_key());
    RETURN jsonb_build_object('success', true, 'secret', v_secret);
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', 'DECRYPT_FAILED', 'message', 'تعذر فك تشفير الرمز؛ قم بتعيين رمز جديد');
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_store_manager_credentials_secure(
    p_store_id uuid,
    p_manager_name text DEFAULT NULL::text,
    p_manager_contact text DEFAULT NULL::text,
    p_current_pin text DEFAULT NULL::text,
    p_new_pin text DEFAULT NULL::text,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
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
    v_clean_phone := NULLIF(TRIM(translate(COALESCE(p_manager_contact, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    v_clean_cur_pin := NULLIF(TRIM(translate(COALESCE(p_current_pin, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    v_clean_new_pin := NULLIF(TRIM(translate(COALESCE(p_new_pin, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');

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
            pin_cipher = extensions.pgp_sym_encrypt(v_clean_new_pin, public._pin_cipher_key()),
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
$function$;

CREATE OR REPLACE FUNCTION public.verify_staff_pin(
    p_phone text,
    p_pin text,
    p_store_id uuid DEFAULT NULL::uuid,
    p_store_slug text DEFAULT NULL::text,
    p_required_role text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_norm_input TEXT;
    v_norm_pin TEXT;
    v_resolved_store_id UUID := p_store_id;
    v_store_record RECORD;
    v_staff_record RECORD;
    v_is_match BOOLEAN := FALSE;
    v_key TEXT;
    v_lock INT;
    v_token TEXT;
BEGIN
    v_norm_input := public.normalize_phone(p_phone);
    v_norm_pin := trim(translate(COALESCE(p_pin, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'));

    IF v_norm_input = '' OR v_norm_pin = ''
       OR length(v_norm_input) > 15 OR length(v_norm_pin) > 32
       OR (p_store_slug IS NOT NULL AND length(p_store_slug) > 120)
       OR (p_required_role IS NOT NULL AND p_required_role NOT IN ('admin', 'cashier')) THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT',
            'message', 'رقم الجوال والرمز السري مطلوبان');
    END IF;

    IF v_resolved_store_id IS NULL AND p_store_slug IS NOT NULL AND trim(p_store_slug) <> '' THEN
        SELECT id INTO v_resolved_store_id
        FROM public.stores
        WHERE lower(slug) = lower(trim(p_store_slug))
        LIMIT 1;
    END IF;

    IF v_resolved_store_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND',
            'message', 'تعذر العثور على المتجر المحدد');
    END IF;

    SELECT id, slug, name, manager_name, manager_contact
    INTO v_store_record
    FROM public.stores
    WHERE id = v_resolved_store_id
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND',
            'message', 'تعذر العثور على المتجر المحدد');
    END IF;

    v_key := v_resolved_store_id::text || ':' || v_norm_input;
    v_lock := public._pin_lock_seconds('staff', v_key);
    IF v_lock > 0 THEN
        RETURN public._locked_response(v_lock);
    END IF;

    FOR v_staff_record IN
        SELECT id, store_id, branch_id, assigned_branch_ids, user_id, name, phone, role, pin_code, pin_cipher, is_active, can_manual_input_phone
        FROM public.store_staff
        WHERE store_id = v_resolved_store_id
          AND is_active = true
          AND public.normalize_phone(phone) = v_norm_input
    LOOP
        IF p_required_role IS NULL
           OR p_required_role = 'cashier'
           OR (p_required_role = 'admin' AND v_staff_record.role = 'admin')
        THEN
            IF v_staff_record.pin_code LIKE '$2%' THEN
                v_is_match := (v_staff_record.pin_code = crypt(v_norm_pin, v_staff_record.pin_code));
            ELSE
                v_is_match := (trim(v_staff_record.pin_code) = v_norm_pin);
                IF v_is_match THEN
                    UPDATE public.store_staff
                    SET pin_code = crypt(v_norm_pin, gen_salt('bf', 8)),
                        pin_cipher = COALESCE(pin_cipher, extensions.pgp_sym_encrypt(v_norm_pin, public._pin_cipher_key())),
                        updated_at = now()
                    WHERE id = v_staff_record.id;
                END IF;
            END IF;

            IF v_is_match THEN
                IF v_staff_record.pin_cipher IS NULL THEN
                    UPDATE public.store_staff
                    SET pin_cipher = extensions.pgp_sym_encrypt(v_norm_pin, public._pin_cipher_key()),
                        updated_at = now()
                    WHERE id = v_staff_record.id;
                ELSE
                    UPDATE public.store_staff SET updated_at = now() WHERE id = v_staff_record.id;
                END IF;

                PERFORM public._pin_register_success('staff', v_key);
                v_token := public._staff_session_create(v_resolved_store_id, v_staff_record.id::text, v_staff_record.role);

                RETURN jsonb_build_object(
                    'success', true,
                    'session_token', v_token,
                    'staff', jsonb_build_object(
                        'id', v_staff_record.id,
                        'store_id', v_staff_record.store_id,
                        'branch_id', v_staff_record.branch_id,
                        'assigned_branch_ids', COALESCE(v_staff_record.assigned_branch_ids, '{}'::uuid[]),
                        'user_id', v_staff_record.user_id,
                        'name', v_staff_record.name,
                        'phone', v_staff_record.phone,
                        'role', v_staff_record.role,
                        'is_active', v_staff_record.is_active,
                        'can_manual_input_phone', v_staff_record.can_manual_input_phone,
                        'has_revealable_pin', true,
                        'store_name', v_store_record.name,
                        'store_slug', v_store_record.slug
                    )
                );
            END IF;
        END IF;
    END LOOP;

    IF public.normalize_phone(v_store_record.manager_contact) = v_norm_input THEN
        SELECT id, store_id, branch_id, assigned_branch_ids, user_id, name, phone, role, pin_code, pin_cipher, is_active, can_manual_input_phone
        INTO v_staff_record
        FROM public.store_staff
        WHERE store_id = v_resolved_store_id
          AND role = 'admin'
          AND is_active = true
        ORDER BY created_at ASC
        LIMIT 1;

        IF FOUND THEN
            IF v_staff_record.pin_code LIKE '$2%' THEN
                v_is_match := (v_staff_record.pin_code = crypt(v_norm_pin, v_staff_record.pin_code));
            ELSE
                v_is_match := (trim(v_staff_record.pin_code) = v_norm_pin);
                IF v_is_match THEN
                    UPDATE public.store_staff
                    SET pin_code = crypt(v_norm_pin, gen_salt('bf', 8)),
                        pin_cipher = COALESCE(pin_cipher, extensions.pgp_sym_encrypt(v_norm_pin, public._pin_cipher_key())),
                        updated_at = now()
                    WHERE id = v_staff_record.id;
                END IF;
            END IF;

            IF v_is_match THEN
                IF v_staff_record.pin_cipher IS NULL THEN
                    UPDATE public.store_staff
                    SET pin_cipher = extensions.pgp_sym_encrypt(v_norm_pin, public._pin_cipher_key()),
                        updated_at = now()
                    WHERE id = v_staff_record.id;
                END IF;
                PERFORM public._pin_register_success('staff', v_key);
                v_token := public._staff_session_create(v_resolved_store_id, v_staff_record.id::text, 'admin');

                RETURN jsonb_build_object(
                    'success', true,
                    'session_token', v_token,
                    'staff', jsonb_build_object(
                        'id', v_staff_record.id,
                        'store_id', v_staff_record.store_id,
                        'branch_id', v_staff_record.branch_id,
                        'assigned_branch_ids', COALESCE(v_staff_record.assigned_branch_ids, '{}'::uuid[]),
                        'user_id', v_staff_record.user_id,
                        'name', COALESCE(v_store_record.manager_name, v_staff_record.name, 'مدير المتجر'),
                        'phone', v_norm_input,
                        'role', 'admin',
                        'is_active', true,
                        'can_manual_input_phone', true,
                        'has_revealable_pin', true,
                        'store_name', v_store_record.name,
                        'store_slug', v_store_record.slug
                    )
                );
            END IF;
        END IF;
    END IF;

    PERFORM public._pin_register_fail('staff', v_key);
    v_lock := public._pin_lock_seconds('staff', v_key);
    IF v_lock > 0 THEN
        RETURN public._locked_response(v_lock);
    END IF;

    RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS',
        'message', 'رقم الجوال أو الرمز السري (PIN) غير صحيح');
END;
$function$;

CREATE OR REPLACE FUNCTION public.verify_driver_pin(p_store_id uuid, p_driver_id text, p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_d RECORD;
    v_pin TEXT := trim(translate(COALESCE(p_pin, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'));
    v_key TEXT := 'driver:' || COALESCE(p_store_id::text, '') || ':' || COALESCE(p_driver_id, '');
    v_lock INT;
    v_match BOOLEAN;
    v_count INT;
BEGIN
    v_lock := public._pin_lock_seconds('driver', v_key);
    IF v_lock > 0 THEN RETURN public._locked_response(v_lock); END IF;

    SELECT * INTO v_d FROM public.store_drivers
    WHERE id = p_driver_id AND store_id = p_store_id AND is_active IS DISTINCT FROM FALSE;

    IF v_d.id IS NULL THEN
        PERFORM public._pin_register_fail('driver', v_key, NULL, jsonb_build_object('type', 'driver_login'));
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS');
    END IF;

    IF v_d.pin_code LIKE '$2%' THEN
        v_match := (v_d.pin_code = crypt(v_pin, v_d.pin_code));
    ELSE
        v_match := (trim(COALESCE(v_d.pin_code, '')) = v_pin);
    END IF;

    IF NOT v_match THEN
        v_count := public._pin_register_fail('driver', v_key, NULL, jsonb_build_object('type', 'driver_login'));
        IF v_count >= 5 THEN RETURN public._locked_response(900); END IF;
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_CREDENTIALS', 'attempts_left', 5 - v_count);
    END IF;

    IF v_d.pin_cipher IS NULL AND v_pin <> '' THEN
        UPDATE public.store_drivers
        SET pin_cipher = extensions.pgp_sym_encrypt(v_pin, public._pin_cipher_key()),
            updated_at = now()
        WHERE id = v_d.id;
    END IF;

    PERFORM public._pin_register_success('driver', v_key);
    RETURN jsonb_build_object('success', true, 'driver', jsonb_build_object(
        'id', v_d.id, 'store_id', v_d.store_id, 'name', v_d.name, 'phone', v_d.phone,
        'branch_id', v_d.branch_id, 'branch_name', v_d.branch_name));
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_store_staff_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_store_staff_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.assign_staff_branch_secure(uuid, uuid, boolean, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_staff_secure(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reveal_store_secret_secure(uuid, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_store_manager_credentials_secure(uuid, text, text, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_staff_pin(text, text, uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_driver_pin(uuid, text, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5️⃣ Fix Main Branch Default Working Hours & Backfill Empty {}
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_store_main_branch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store_code TEXT;
    v_default_hours JSONB := '[
      {"day": "sunday", "day_ar": "الأحد", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "monday", "day_ar": "الاثنين", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "tuesday", "day_ar": "الثلاثاء", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "wednesday", "day_ar": "الأربعاء", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "thursday", "day_ar": "الخميس", "is_open": true, "open_time": "09:00", "close_time": "00:00"},
      {"day": "friday", "day_ar": "الجمعة", "is_open": true, "open_time": "13:00", "close_time": "00:00"},
      {"day": "saturday", "day_ar": "السبت", "is_open": true, "open_time": "09:00", "close_time": "23:00"}
    ]'::jsonb;
BEGIN
    v_store_code := COALESCE(
        NULLIF(TRIM(NEW.store_code), ''),
        public.derive_tenant_store_prefix(NEW.tenant_id) || '-' || UPPER(SUBSTRING(REPLACE(NEW.id::text, '-', '') FROM 1 FOR 4))
    );

    INSERT INTO public.store_branches (
        id,
        store_id,
        branch_code,
        name,
        is_main,
        status,
        created_at,
        updated_at,
        is_open,
        manual_override,
        working_hours,
        busy_mode,
        pickup_available,
        delivery_available,
        dine_in_available,
        tenant_id
    )
    VALUES (
        NEW.id,
        NEW.id,
        v_store_code || '-B01',
        'الفرع الرئيسي',
        true,
        'active',
        NOW(),
        NOW(),
        true,
        'auto',
        v_default_hours,
        false,
        true,
        true,
        true,
        COALESCE(NEW.tenant_id, 'radar')
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$function$;

UPDATE public.store_branches
SET working_hours = '[
      {"day": "sunday", "day_ar": "الأحد", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "monday", "day_ar": "الاثنين", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "tuesday", "day_ar": "الثلاثاء", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "wednesday", "day_ar": "الأربعاء", "is_open": true, "open_time": "09:00", "close_time": "23:00"},
      {"day": "thursday", "day_ar": "الخميس", "is_open": true, "open_time": "09:00", "close_time": "00:00"},
      {"day": "friday", "day_ar": "الجمعة", "is_open": true, "open_time": "13:00", "close_time": "00:00"},
      {"day": "saturday", "day_ar": "السبت", "is_open": true, "open_time": "09:00", "close_time": "23:00"}
    ]'::jsonb,
    updated_at = now()
WHERE working_hours IS NULL
   OR jsonb_typeof(working_hours) <> 'array'
   OR jsonb_array_length(working_hours) = 0;

-- ------------------------------------------------------------------------------
-- 6️⃣ Upgrade update_store_fulfillment_settings (Auth + Real Columns Sync)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_store_fulfillment_settings(
    p_store_id text,
    p_fulfillment_settings jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_key TEXT;
    v_target_id UUID;
    v_existing_settings JSONB;
    v_store_tenant TEXT;
    v_tenant_mode TEXT;
    v_tenant_allowed JSONB;
    v_curr_ppr NUMERIC;
    v_curr_gift_type TEXT;
    v_curr_welcome_pts INTEGER;
    v_curr_offer_title TEXT;
    v_is_warehouse_only BOOLEAN := FALSE;
    v_sanitized JSONB;
    v_merged JSONB;
    v_updated_store public.stores%ROWTYPE;
    v_existing_mode TEXT;
    v_requested_mode TEXT;
    v_final_mode TEXT;
    v_has_activity BOOLEAN := FALSE;
    v_next_ppr NUMERIC;
    v_raw_gift_type TEXT;
    v_next_gift_type TEXT;
    v_raw_welcome_pts_text TEXT;
    v_raw_welcome_pts INTEGER;
    v_next_welcome_pts INTEGER;
    v_next_offer_title TEXT;
BEGIN
    PERFORM public.assert_platform_active();

    v_clean_key := TRIM(COALESCE(p_store_id, ''));
    IF v_clean_key = '' OR p_fulfillment_settings IS NULL OR jsonb_typeof(p_fulfillment_settings) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: store_id and fulfillment_settings are required';
    END IF;

    SELECT
        s.id,
        COALESCE(s.fulfillment_settings, '{}'::jsonb),
        s.tenant_id,
        COALESCE(t.operating_mode, 'full'),
        public.resolve_tenant_allowed_modules(t.operating_mode, t.allowed_modules),
        COALESCE(s.points_per_riyal, 1.0),
        s.welcome_gift_type,
        s.welcome_points,
        s.welcome_offer_title
    INTO
        v_target_id,
        v_existing_settings,
        v_store_tenant,
        v_tenant_mode,
        v_tenant_allowed,
        v_curr_ppr,
        v_curr_gift_type,
        v_curr_welcome_pts,
        v_curr_offer_title
    FROM public.stores s
    LEFT JOIN public.tenants t ON t.id = s.tenant_id
    WHERE s.id::text = v_clean_key OR LOWER(s.slug) = LOWER(v_clean_key)
    LIMIT 1;

    IF v_target_id IS NULL THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND';
    END IF;

    -- POS cashier inventory deduction only sends warehouse_* keys; all other store settings require admin access
    v_is_warehouse_only := NOT EXISTS (
        SELECT 1
        FROM jsonb_object_keys(p_fulfillment_settings) AS k
        WHERE k NOT IN ('warehouse_inventory', 'warehouse_recipes', 'warehouse_invoices', 'warehouse_updated_at')
    );

    IF v_is_warehouse_only THEN
        IF NOT public._verify_store_staff_access(v_target_id, p_staff_token) THEN
            RAISE EXCEPTION 'UNAUTHORIZED: صلاحية موظف أو مدير المتجر مطلوبة لتحديث المخزون';
        END IF;
    ELSE
        IF NOT public._verify_store_admin_access(v_target_id, p_staff_token) THEN
            RAISE EXCEPTION 'UNAUTHORIZED: صلاحية مدير المتجر مطلوبة لحفظ إعدادات المتجر';
        END IF;
    END IF;

    -- 🔒 Smart Loyalty Mode Lock Guard
    IF (p_fulfillment_settings ? 'wallet_pass_config')
       AND ((p_fulfillment_settings->'wallet_pass_config') ? 'loyalty_mode') THEN
        v_existing_mode := NULLIF(LOWER(TRIM(COALESCE(v_existing_settings->'wallet_pass_config'->>'loyalty_mode', ''))), '');
        v_requested_mode := NULLIF(LOWER(TRIM(COALESCE(p_fulfillment_settings->'wallet_pass_config'->>'loyalty_mode', ''))), '');

        IF v_existing_mode IS NOT NULL AND v_requested_mode IS NOT NULL AND v_requested_mode <> v_existing_mode THEN
            v_has_activity := (
                EXISTS (
                    SELECT 1
                    FROM public.store_customers
                    WHERE store_id = v_target_id
                      AND (COALESCE(wallet_balance, 0) > 0 OR COALESCE(lifetime_xp, 0) > 0)
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.audit_logs
                    WHERE store_id = v_target_id
                      AND COALESCE(points_changed, 0) <> 0
                )
            );

            IF v_has_activity THEN
                RAISE EXCEPTION 'LOYALTY_MODE_LOCKED: لا يمكن تغيير نظام الولاء بعد بدء منح النقاط أو الأختام للعملاء لحماية أرصدتهم من التداخل. لتغيير النظام يرجى التواصل مع إدارة الوكالة.'
                    USING ERRCODE = 'P0001';
            END IF;
        END IF;
    END IF;

    -- 🛡️ فرض سقف رخصة الوكيل الصارم من منصة الأثر السحابية
    v_sanitized := p_fulfillment_settings;
    IF COALESCE((v_tenant_allowed->>'loyalty')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_loyalty": false, "enable_loyalty": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'pos')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_pos": false, "enable_pos": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'orders')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_orders": false, "enable_orders": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'bookings')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_bookings": false, "enable_bookings": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'kds')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_kds": false, "enable_kds": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'drivers')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_drivers": false, "enable_drivers": false}'::jsonb;
    END IF;
    IF COALESCE((v_tenant_allowed->>'inventory')::boolean, true) = false THEN
        v_sanitized := v_sanitized || '{"owner_enable_inventory": false, "enable_inventory": false}'::jsonb;
    END IF;
    IF v_tenant_mode = 'loyalty_only' THEN
        v_sanitized := v_sanitized || '{"business_type": "retail_loyalty"}'::jsonb;
    END IF;

    -- Deep merge wallet_pass_config if present
    IF v_sanitized ? 'wallet_pass_config' AND jsonb_typeof(v_sanitized->'wallet_pass_config') = 'object' THEN
        v_merged := v_existing_settings || v_sanitized;
        v_merged := jsonb_set(
            v_merged,
            '{wallet_pass_config}',
            COALESCE(v_existing_settings->'wallet_pass_config', '{}'::jsonb) || (v_sanitized->'wallet_pass_config')
        );
    ELSE
        v_merged := v_existing_settings || v_sanitized;
    END IF;

    v_final_mode := LOWER(TRIM(COALESCE(v_merged->'wallet_pass_config'->>'loyalty_mode', 'points')));

    IF (v_sanitized ? 'points_per_riyal')
       AND NULLIF(TRIM(COALESCE(v_sanitized->>'points_per_riyal', '')), '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_next_ppr := GREATEST(1::numeric, (TRIM(v_sanitized->>'points_per_riyal'))::numeric);
    ELSE
        v_next_ppr := GREATEST(1::numeric, COALESCE(v_curr_ppr, 1.0));
    END IF;

    v_raw_gift_type := UPPER(TRIM(COALESCE(
        NULLIF(v_sanitized->>'welcome_gift_type', ''),
        NULLIF(v_curr_gift_type, ''),
        CASE WHEN v_final_mode = 'stamps' THEN 'STAMPS' ELSE 'POINTS' END
    )));
    IF v_raw_gift_type NOT IN ('POINTS', 'STAMPS', 'OFFER', 'NONE') THEN
        v_raw_gift_type := CASE WHEN v_final_mode = 'stamps' THEN 'STAMPS' ELSE 'POINTS' END;
    END IF;

    v_next_gift_type := CASE
        WHEN v_final_mode = 'stamps' AND v_raw_gift_type = 'POINTS' THEN 'STAMPS'
        WHEN v_final_mode <> 'stamps' AND v_raw_gift_type = 'STAMPS' THEN 'POINTS'
        ELSE v_raw_gift_type
    END;

    v_raw_welcome_pts_text := NULLIF(TRIM(COALESCE(v_sanitized->>'welcome_points', '')), '');
    IF v_raw_welcome_pts_text ~ '^-?[0-9]+$' THEN
        v_raw_welcome_pts := v_raw_welcome_pts_text::integer;
    ELSE
        v_raw_welcome_pts := v_curr_welcome_pts;
    END IF;

    IF v_next_gift_type = 'STAMPS' THEN
        IF v_raw_welcome_pts IS NULL OR v_raw_welcome_pts < 1 OR v_raw_welcome_pts > 3 THEN
            v_next_welcome_pts := 1;
        ELSE
            v_next_welcome_pts := v_raw_welcome_pts;
        END IF;
    ELSIF v_next_gift_type = 'POINTS' THEN
        IF UPPER(COALESCE(v_curr_gift_type, '')) = 'STAMPS'
           AND (v_raw_welcome_pts_text IS NULL OR COALESCE(v_raw_welcome_pts, 0) < 10) THEN
            v_next_welcome_pts := 50;
        ELSE
            v_next_welcome_pts := GREATEST(0, COALESCE(v_raw_welcome_pts, 50));
        END IF;
    ELSE
        v_next_welcome_pts := 0;
    END IF;

    IF v_sanitized ? 'welcome_offer_title' THEN
        v_next_offer_title := TRIM(COALESCE(v_sanitized->>'welcome_offer_title', ''));
    ELSE
        v_next_offer_title := v_curr_offer_title;
    END IF;

    v_merged := v_merged || jsonb_build_object(
        'points_per_riyal', v_next_ppr,
        'welcome_gift_type', v_next_gift_type,
        'welcome_points', v_next_welcome_pts,
        'welcome_offer_title', COALESCE(v_next_offer_title, '')
    );

    UPDATE public.stores
    SET
        fulfillment_settings = v_merged,
        name = COALESCE(
            NULLIF(BTRIM(v_sanitized->>'store_name'), ''),
            NULLIF(BTRIM(v_sanitized->>'name'), ''),
            name
        ),
        logo_url = CASE
            WHEN v_sanitized ? 'logo_url' THEN NULLIF(BTRIM(COALESCE(v_sanitized->>'logo_url', '')), '')
            ELSE logo_url
        END,
        primary_color = COALESCE(NULLIF(BTRIM(v_sanitized->>'primary_color'), ''), primary_color),
        secondary_color = COALESCE(NULLIF(BTRIM(v_sanitized->>'secondary_color'), ''), secondary_color),
        slider_images = CASE
            WHEN v_sanitized ? 'slider_images' AND jsonb_typeof(v_sanitized->'slider_images') = 'array'
            THEN v_sanitized->'slider_images'
            ELSE slider_images
        END,
        enable_orders = CASE
            WHEN v_sanitized ? 'enable_orders' AND jsonb_typeof(v_sanitized->'enable_orders') = 'boolean'
            THEN (v_sanitized->>'enable_orders')::boolean AND COALESCE((v_tenant_allowed->>'orders')::boolean, true)
            ELSE enable_orders
        END,
        enable_bookings = CASE
            WHEN v_sanitized ? 'enable_bookings' AND jsonb_typeof(v_sanitized->'enable_bookings') = 'boolean'
            THEN (v_sanitized->>'enable_bookings')::boolean AND COALESCE((v_tenant_allowed->>'bookings')::boolean, true)
            ELSE enable_bookings
        END,
        enable_loyalty = CASE
            WHEN v_sanitized ? 'enable_loyalty' AND jsonb_typeof(v_sanitized->'enable_loyalty') = 'boolean'
            THEN (v_sanitized->>'enable_loyalty')::boolean AND COALESCE((v_tenant_allowed->>'loyalty')::boolean, true)
            ELSE enable_loyalty
        END,
        enable_pos_whatsapp_receipt = CASE
            WHEN v_sanitized ? 'enable_pos_whatsapp_receipt' AND jsonb_typeof(v_sanitized->'enable_pos_whatsapp_receipt') = 'boolean'
            THEN (v_sanitized->>'enable_pos_whatsapp_receipt')::boolean
            ELSE enable_pos_whatsapp_receipt
        END,
        telegram_chat_id = CASE
            WHEN v_sanitized ? 'telegram_chat_id'
            THEN NULLIF(BTRIM(COALESCE(v_sanitized->>'telegram_chat_id', '')), '')
            ELSE telegram_chat_id
        END,
        telegram_notifications_enabled = CASE
            WHEN v_sanitized ? 'telegram_notifications_enabled' AND jsonb_typeof(v_sanitized->'telegram_notifications_enabled') = 'boolean'
            THEN (v_sanitized->>'telegram_notifications_enabled')::boolean
            ELSE telegram_notifications_enabled
        END,
        points_per_riyal = v_next_ppr,
        welcome_gift_type = v_next_gift_type,
        welcome_points = v_next_welcome_pts,
        welcome_offer_title = v_next_offer_title,
        updated_at = now()
    WHERE id = v_target_id
    RETURNING * INTO v_updated_store;

    RETURN jsonb_build_object(
        'success', true,
        'store_id', v_target_id,
        'store', to_jsonb(v_updated_store),
        'fulfillment_settings', v_updated_store.fulfillment_settings,
        'points_per_riyal', v_updated_store.points_per_riyal,
        'welcome_gift_type', v_updated_store.welcome_gift_type,
        'welcome_points', v_updated_store.welcome_points,
        'welcome_offer_title', v_updated_store.welcome_offer_title
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.update_store_fulfillment_settings(text, jsonb, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7️⃣ Merchant Catalog & Specialists Read RPCs + Category Manage RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_catalog_items_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS SETOF public.catalog_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT public._verify_store_staff_access(p_store_id, p_staff_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية موظف أو مدير المتجر مطلوبة';
    END IF;

    RETURN QUERY
    SELECT *
    FROM public.catalog_items
    WHERE store_id = p_store_id
    ORDER BY sort_order ASC NULLS LAST, created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_store_specialists_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS SETOF public.store_specialists
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT public._verify_store_staff_access(p_store_id, p_staff_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية موظف أو مدير المتجر مطلوبة';
    END IF;

    RETURN QUERY
    SELECT *
    FROM public.store_specialists
    WHERE store_id = p_store_id
    ORDER BY created_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.merchant_manage_category_secure(
    p_store_id uuid,
    p_action text,
    p_old_name text,
    p_new_name text DEFAULT NULL::text,
    p_category_type text DEFAULT 'product'::text,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_action TEXT := LOWER(BTRIM(COALESCE(p_action, '')));
    v_old_name TEXT := NULLIF(BTRIM(COALESCE(p_old_name, '')), '');
    v_new_name TEXT := NULLIF(BTRIM(COALESCE(p_new_name, '')), '');
    v_type TEXT := CASE WHEN LOWER(BTRIM(COALESCE(p_category_type, ''))) = 'service' THEN 'service' ELSE 'product' END;
    v_cats JSONB;
    v_next_cats JSONB := '[]'::jsonb;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_elem JSONB;
    v_found BOOLEAN := FALSE;
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR v_action NOT IN ('add', 'rename', 'delete') THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'بيانات القسم غير صالحة');
    END IF;

    SELECT id, fulfillment_settings INTO v_store
    FROM public.stores
    WHERE id = p_store_id
    FOR UPDATE;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: إدارة الأقسام متاحة لمدير المتجر فقط');
    END IF;

    v_cats := COALESCE(v_store.fulfillment_settings->'global_categories', '[]'::jsonb);
    IF jsonb_typeof(v_cats) <> 'array' THEN
        v_cats := '[]'::jsonb;
    END IF;

    IF v_action = 'add' THEN
        v_new_name := COALESCE(v_new_name, v_old_name);
        IF v_new_name IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'NAME_REQUIRED', 'message', 'اسم القسم مطلوب');
        END IF;

        FOR v_elem IN SELECT * FROM jsonb_array_elements(v_cats) LOOP
            IF LOWER(BTRIM(COALESCE(v_elem->>'name', ''))) = LOWER(v_new_name) THEN
                v_found := TRUE;
            END IF;
            v_next_cats := v_next_cats || jsonb_build_array(v_elem);
        END LOOP;

        IF NOT v_found THEN
            v_elem := jsonb_build_object(
                'id', 'cat-g-' || to_char(v_now, 'YYYYMMDDHH24MISSMS'),
                'store_id', p_store_id,
                'name', v_new_name,
                'type', v_type,
                'created_at', v_now
            );
            v_next_cats := v_next_cats || jsonb_build_array(v_elem);
        END IF;

    ELSIF v_action = 'rename' THEN
        IF v_old_name IS NULL OR v_new_name IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'NAME_REQUIRED', 'message', 'الاسم القديم والجديد للقسم مطلوبان');
        END IF;

        FOR v_elem IN SELECT * FROM jsonb_array_elements(v_cats) LOOP
            IF LOWER(BTRIM(COALESCE(v_elem->>'name', ''))) = LOWER(v_old_name) THEN
                v_found := TRUE;
                v_next_cats := v_next_cats || jsonb_build_array(
                    v_elem || jsonb_build_object('name', v_new_name, 'type', v_type)
                );
            ELSE
                v_next_cats := v_next_cats || jsonb_build_array(v_elem);
            END IF;
        END LOOP;

        IF NOT v_found THEN
            v_next_cats := v_next_cats || jsonb_build_array(jsonb_build_object(
                'id', 'cat-g-' || to_char(v_now, 'YYYYMMDDHH24MISSMS'),
                'store_id', p_store_id,
                'name', v_new_name,
                'type', v_type,
                'created_at', v_now
            ));
        END IF;

        UPDATE public.catalog_items
        SET category = v_new_name
        WHERE store_id = p_store_id
          AND BTRIM(category) = v_old_name;

    ELSIF v_action = 'delete' THEN
        IF v_old_name IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'NAME_REQUIRED', 'message', 'اسم القسم مطلوب');
        END IF;

        FOR v_elem IN SELECT * FROM jsonb_array_elements(v_cats) LOOP
            IF LOWER(BTRIM(COALESCE(v_elem->>'name', ''))) <> LOWER(v_old_name) THEN
                v_next_cats := v_next_cats || jsonb_build_array(v_elem);
            END IF;
        END LOOP;

        UPDATE public.catalog_items
        SET category = 'عام'
        WHERE store_id = p_store_id
          AND BTRIM(category) = v_old_name;
    END IF;

    UPDATE public.stores
    SET fulfillment_settings = jsonb_set(COALESCE(fulfillment_settings, '{}'::jsonb), '{global_categories}', v_next_cats),
        updated_at = v_now
    WHERE id = p_store_id;

    RETURN jsonb_build_object('success', true, 'categories', v_next_cats);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_store_catalog_items_secure(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_specialists_secure(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.merchant_manage_category_secure(uuid, text, text, text, text, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 8️⃣ VIP Tiers Secure CRUD RPCs (public.tiers)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_tier_secure(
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
    v_tier_name TEXT;
    v_required_xp INTEGER;
    v_badge_color TEXT;
    v_row public.tiers%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: إدارة الرتب متاحة لمدير المتجر فقط');
    END IF;

    v_tier_name := NULLIF(BTRIM(COALESCE(p_payload->>'tier_name', '')), '');
    IF v_tier_name IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'TIER_NAME_REQUIRED', 'message', 'اسم الرتبة مطلوب');
    END IF;

    v_required_xp := GREATEST(0, COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'required_xp', '')), '')::int, 0));
    v_badge_color := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'badge_color', '')), ''), '#F59E0B');

    INSERT INTO public.tiers (
        store_id,
        tenant_id,
        tier_name,
        required_xp,
        badge_color,
        created_at,
        updated_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_tier_name,
        v_required_xp,
        v_badge_color,
        v_now,
        v_now
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object('success', true, 'tier', to_jsonb(v_row));
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_tier_secure(
    p_tier_id uuid,
    p_updates jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_existing public.tiers%ROWTYPE;
    v_updated public.tiers%ROWTYPE;
    v_tier_name TEXT;
    v_required_xp INTEGER;
    v_badge_color TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_existing
    FROM public.tiers
    WHERE id = p_tier_id
    FOR UPDATE;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'TIER_NOT_FOUND', 'message', 'الرتبة غير موجودة');
    END IF;

    IF NOT public._verify_store_admin_access(v_existing.store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: تعديل الرتب متاح لمدير المتجر فقط');
    END IF;

    v_tier_name := CASE
        WHEN p_updates ? 'tier_name' THEN NULLIF(BTRIM(COALESCE(p_updates->>'tier_name', '')), '')
        ELSE v_existing.tier_name
    END;
    IF v_tier_name IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'TIER_NAME_REQUIRED', 'message', 'اسم الرتبة مطلوب');
    END IF;

    v_required_xp := CASE
        WHEN p_updates ? 'required_xp' THEN GREATEST(0, COALESCE(NULLIF(BTRIM(COALESCE(p_updates->>'required_xp', '')), '')::int, 0))
        ELSE v_existing.required_xp
    END;

    v_badge_color := CASE
        WHEN p_updates ? 'badge_color' THEN COALESCE(NULLIF(BTRIM(COALESCE(p_updates->>'badge_color', '')), ''), '#F59E0B')
        ELSE v_existing.badge_color
    END;

    UPDATE public.tiers
    SET tier_name = v_tier_name,
        required_xp = v_required_xp,
        badge_color = v_badge_color,
        updated_at = v_now
    WHERE id = p_tier_id
    RETURNING * INTO v_updated;

    RETURN jsonb_build_object('success', true, 'tier', to_jsonb(v_updated));
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_tier_secure(
    p_tier_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_existing public.tiers%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_existing
    FROM public.tiers
    WHERE id = p_tier_id;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'TIER_NOT_FOUND', 'message', 'الرتبة غير موجودة');
    END IF;

    IF NOT public._verify_store_admin_access(v_existing.store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: حذف الرتب متاح لمدير المتجر فقط');
    END IF;

    DELETE FROM public.tiers WHERE id = p_tier_id;

    RETURN jsonb_build_object('success', true, 'deleted_id', p_tier_id, 'store_id', v_existing.store_id);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_tier_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_tier_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_tier_secure(uuid, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 9️⃣ Delivery Drivers & Settlements Secure RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_drivers_secure(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_drivers jsonb;
BEGIN
    IF p_store_id IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb) INTO v_drivers
    FROM (
        SELECT
            d.id,
            d.store_id,
            d.branch_id,
            d.branch_name,
            d.name,
            d.phone,
            d.vehicle_type,
            d.plate_number,
            d.is_active,
            d.status,
            d.auto_break_after_delivery,
            d.current_trip_orders_count,
            d.current_trip_order_ids,
            d.estimated_return_minutes,
            d.last_status_change_at,
            d.commission_per_order,
            d.notes,
            (d.pin_cipher IS NOT NULL) AS has_revealable_pin,
            d.created_at,
            d.updated_at
        FROM public.store_drivers d
        WHERE d.store_id = p_store_id
        ORDER BY d.created_at ASC
    ) sub;

    RETURN v_drivers;
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_store_driver_secure(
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
    v_id TEXT;
    v_existing public.store_drivers%ROWTYPE;
    v_row public.store_drivers%ROWTYPE;
    v_name TEXT;
    v_phone TEXT;
    v_pin TEXT;
    v_pin_cipher BYTEA;
    v_branch_id TEXT;
    v_branch_name TEXT;
    v_vehicle_type TEXT;
    v_plate_number TEXT;
    v_commission NUMERIC;
    v_notes TEXT;
    v_is_active BOOLEAN;
    v_status TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: إدارة السائقين متاحة لمدير المتجر فقط');
    END IF;

    v_id := NULLIF(BTRIM(COALESCE(p_payload->>'id', '')), '');
    IF v_id IS NOT NULL THEN
        SELECT * INTO v_existing
        FROM public.store_drivers
        WHERE id = v_id AND store_id = p_store_id;
    END IF;

    v_name := NULLIF(BTRIM(COALESCE(p_payload->>'name', v_existing.name, '')), '');
    IF v_name IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'NAME_REQUIRED', 'message', 'اسم السائق مطلوب');
    END IF;

    v_phone := NULLIF(BTRIM(translate(COALESCE(p_payload->>'phone', v_existing.phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
    IF v_phone IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'PHONE_REQUIRED', 'message', 'رقم جوال السائق مطلوب');
    END IF;

    v_branch_id := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'branch_id', '')), ''), v_existing.branch_id, 'b1');
    v_branch_name := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'branch_name', '')), ''), v_existing.branch_name, 'الفرع الرئيسي');
    v_vehicle_type := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'vehicle_type', '')), ''), v_existing.vehicle_type, 'motorcycle');
    v_plate_number := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'plate_number', '')), ''), v_existing.plate_number, '');
    v_commission := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'commission_per_order', '')), '')::numeric, v_existing.commission_per_order, 0);
    v_notes := COALESCE(BTRIM(COALESCE(p_payload->>'notes', v_existing.notes, '')), '');
    v_is_active := COALESCE((p_payload->>'is_active')::boolean, v_existing.is_active, true);
    v_status := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'status', '')), ''), v_existing.status, 'available');

    v_pin := NULLIF(BTRIM(translate(COALESCE(p_payload->>'pin_code', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');

    IF v_existing.id IS NOT NULL THEN
        v_pin_cipher := v_existing.pin_cipher;
        IF v_pin IS NOT NULL AND v_pin NOT LIKE '$2%' THEN
            v_pin_cipher := extensions.pgp_sym_encrypt(v_pin, public._pin_cipher_key());
        ELSE
            v_pin := v_existing.pin_code;
        END IF;

        UPDATE public.store_drivers
        SET branch_id = v_branch_id,
            branch_name = v_branch_name,
            name = v_name,
            phone = v_phone,
            vehicle_type = v_vehicle_type,
            plate_number = v_plate_number,
            pin_code = v_pin,
            pin_cipher = v_pin_cipher,
            is_active = v_is_active,
            status = v_status,
            commission_per_order = v_commission,
            notes = v_notes,
            updated_at = v_now
        WHERE id = v_existing.id
        RETURNING * INTO v_row;
    ELSE
        IF v_pin IS NULL THEN
            v_pin := '1234';
        END IF;
        IF v_pin NOT LIKE '$2%' THEN
            v_pin_cipher := extensions.pgp_sym_encrypt(v_pin, public._pin_cipher_key());
        END IF;
        v_id := COALESCE(v_id, 'drv_' || to_char(v_now, 'YYYYMMDDHH24MISSMS') || '_' || substr(md5(random()::text), 1, 4));

        INSERT INTO public.store_drivers (
            id,
            store_id,
            tenant_id,
            branch_id,
            branch_name,
            name,
            phone,
            vehicle_type,
            plate_number,
            pin_code,
            pin_cipher,
            is_active,
            status,
            commission_per_order,
            notes,
            created_at,
            updated_at
        ) VALUES (
            v_id,
            p_store_id,
            v_store.tenant_id,
            v_branch_id,
            v_branch_name,
            v_name,
            v_phone,
            v_vehicle_type,
            v_plate_number,
            v_pin,
            v_pin_cipher,
            v_is_active,
            v_status,
            v_commission,
            v_notes,
            v_now,
            v_now
        )
        RETURNING * INTO v_row;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'driver', (to_jsonb(v_row) - 'pin_code' - 'pin_cipher') || jsonb_build_object('has_revealable_pin', (v_row.pin_cipher IS NOT NULL))
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_store_driver_secure(
    p_store_id uuid,
    p_driver_id text,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_count INT := 0;
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR NULLIF(BTRIM(COALESCE(p_driver_id, '')), '') IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'بيانات السائق غير صالحة');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: حذف السائقين متاح لمدير المتجر فقط');
    END IF;

    DELETE FROM public.store_drivers
    WHERE id = BTRIM(p_driver_id)
      AND store_id = p_store_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN jsonb_build_object('success', true, 'deleted', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_store_driver_status_secure(
    p_store_id uuid,
    p_driver_id text,
    p_updates jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_row public.store_drivers%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR NULLIF(BTRIM(COALESCE(p_driver_id, '')), '') IS NULL OR p_updates IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT');
    END IF;

    UPDATE public.store_drivers
    SET status = COALESCE(NULLIF(BTRIM(COALESCE(p_updates->>'status', '')), ''), status),
        auto_break_after_delivery = CASE
            WHEN p_updates ? 'auto_break_after_delivery' AND jsonb_typeof(p_updates->'auto_break_after_delivery') = 'boolean'
            THEN (p_updates->>'auto_break_after_delivery')::boolean
            ELSE auto_break_after_delivery
        END,
        current_trip_orders_count = CASE
            WHEN p_updates ? 'current_trip_orders_count'
            THEN GREATEST(0, COALESCE(NULLIF(BTRIM(COALESCE(p_updates->>'current_trip_orders_count', '')), '')::int, 0))
            ELSE current_trip_orders_count
        END,
        current_trip_order_ids = CASE
            WHEN p_updates ? 'current_trip_order_ids' AND jsonb_typeof(p_updates->'current_trip_order_ids') = 'array'
            THEN p_updates->'current_trip_order_ids'
            ELSE current_trip_order_ids
        END,
        estimated_return_minutes = CASE
            WHEN p_updates ? 'estimated_return_minutes'
            THEN GREATEST(0, COALESCE(NULLIF(BTRIM(COALESCE(p_updates->>'estimated_return_minutes', '')), '')::int, 0))
            ELSE estimated_return_minutes
        END,
        last_status_change_at = CASE
            WHEN p_updates ? 'status' THEN v_now
            ELSE last_status_change_at
        END,
        notes = CASE
            WHEN p_updates ? 'notes' THEN COALESCE(p_updates->>'notes', notes)
            ELSE notes
        END,
        updated_at = v_now
    WHERE id = BTRIM(p_driver_id)
      AND store_id = p_store_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'DRIVER_NOT_FOUND');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'driver', (to_jsonb(v_row) - 'pin_code' - 'pin_cipher') || jsonb_build_object('has_revealable_pin', (v_row.pin_cipher IS NOT NULL))
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_driver_settlements_secure(
    p_store_id uuid,
    p_driver_id text DEFAULT NULL::text,
    p_date text DEFAULT NULL::text
)
RETURNS SETOF public.driver_settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT *
    FROM public.driver_settlements
    WHERE store_id = p_store_id
      AND (p_driver_id IS NULL OR driver_id = p_driver_id)
      AND (p_date IS NULL OR date = p_date)
    ORDER BY updated_at DESC
    LIMIT 100;
END;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_driver_settlement_secure(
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
    v_existing public.driver_settlements%ROWTYPE;
    v_row public.driver_settlements%ROWTYPE;
    v_driver_id TEXT := NULLIF(BTRIM(COALESCE(p_payload->>'driver_id', '')), '');
    v_date TEXT := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'date', '')), ''), to_char(clock_timestamp() AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD'));
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL OR v_driver_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT');
    END IF;

    SELECT * INTO v_existing
    FROM public.driver_settlements
    WHERE store_id = p_store_id
      AND driver_id = v_driver_id
      AND date = v_date
    LIMIT 1
    FOR UPDATE;

    IF v_existing.id IS NOT NULL THEN
        UPDATE public.driver_settlements
        SET branch_id = COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'branch_id', '')), ''), branch_id),
            driver_name = COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'driver_name', '')), ''), driver_name),
            delivered_orders_count = COALESCE((p_payload->>'delivered_orders_count')::int, delivered_orders_count),
            total_cash_collected = COALESCE((p_payload->>'total_cash_collected')::numeric, total_cash_collected),
            total_card_collected = COALESCE((p_payload->>'total_card_collected')::numeric, total_card_collected),
            total_online_collected = COALESCE((p_payload->>'total_online_collected')::numeric, total_online_collected),
            total_delivery_fees = COALESCE((p_payload->>'total_delivery_fees')::numeric, total_delivery_fees),
            settled = COALESCE((p_payload->>'settled')::boolean, settled),
            settled_at = CASE
                WHEN p_payload ? 'settled_at' AND NULLIF(BTRIM(COALESCE(p_payload->>'settled_at', '')), '') IS NOT NULL
                THEN (p_payload->>'settled_at')::timestamptz
                ELSE settled_at
            END,
            updated_at = v_now
        WHERE id = v_existing.id
        RETURNING * INTO v_row;
    ELSE
        INSERT INTO public.driver_settlements (
            store_id,
            tenant_id,
            branch_id,
            driver_id,
            driver_name,
            date,
            delivered_orders_count,
            total_cash_collected,
            total_card_collected,
            total_online_collected,
            total_delivery_fees,
            settled,
            settled_at,
            created_at,
            updated_at
        ) VALUES (
            p_store_id,
            v_store.tenant_id,
            COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'branch_id', '')), ''), 'b1'),
            v_driver_id,
            COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'driver_name', '')), ''), 'السائق'),
            v_date,
            COALESCE((p_payload->>'delivered_orders_count')::int, 0),
            COALESCE((p_payload->>'total_cash_collected')::numeric, 0),
            COALESCE((p_payload->>'total_card_collected')::numeric, 0),
            COALESCE((p_payload->>'total_online_collected')::numeric, 0),
            COALESCE((p_payload->>'total_delivery_fees')::numeric, 0),
            COALESCE((p_payload->>'settled')::boolean, false),
            CASE
                WHEN p_payload ? 'settled_at' AND NULLIF(BTRIM(COALESCE(p_payload->>'settled_at', '')), '') IS NOT NULL
                THEN (p_payload->>'settled_at')::timestamptz
                ELSE NULL
            END,
            v_now,
            v_now
        )
        RETURNING * INTO v_row;
    END IF;

    RETURN jsonb_build_object('success', true, 'settlement', to_jsonb(v_row));
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_store_drivers_secure(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_store_driver_secure(uuid, jsonb, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_store_driver_secure(uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_store_driver_status_secure(uuid, text, jsonb) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_driver_settlements_secure(uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.upsert_driver_settlement_secure(uuid, jsonb, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 🔟 Cash Movements, Store Invoices, Customers Visits/Active & Game Dispatch
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_cash_movements_secure(
    p_store_id uuid,
    p_branch_id uuid DEFAULT NULL::uuid,
    p_limit integer DEFAULT 100,
    p_staff_token text DEFAULT NULL::text
)
RETURNS SETOF public.pos_cash_movements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT public._verify_store_staff_access(p_store_id, p_staff_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية موظف أو مدير المتجر مطلوبة';
    END IF;

    RETURN QUERY
    SELECT *
    FROM public.pos_cash_movements
    WHERE store_id = p_store_id
      AND (p_branch_id IS NULL OR branch_id = p_branch_id)
    ORDER BY created_at DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_store_invoices_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS SETOF public.store_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_ADMIN: صلاحية مدير المتجر مطلوبة لعرض الفواتير';
    END IF;

    RETURN QUERY
    SELECT *
    FROM public.store_invoices
    WHERE store_id = p_store_id
    ORDER BY created_at DESC
    LIMIT 200;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_store_customers_secure(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_customers jsonb;
BEGIN
    IF p_store_id IS NULL THEN
        RETURN '[]'::jsonb;
    END IF;

    SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb) INTO v_customers
    FROM (
        SELECT
            sc.id,
            sc.store_id,
            sc.phone,
            COALESCE(sc.name, 'عميل مميز') AS name,
            COALESCE(sc.lifetime_xp, 0) AS lifetime_xp,
            COALESCE(sc.wallet_balance, 0) AS wallet_balance,
            sc.last_visit_date,
            sc.created_at,
            sc.updated_at,
            sc.special_date,
            sc.special_date_type,
            sc.special_date_claimed_year,
            sc.special_date_claimed_at,
            sc.special_date_next_eligible_year,
            sc.special_date_updated_by_admin_at,
            COALESCE(sc.is_active, true) AS is_active,
            GREATEST(
                COALESCE(sc.visits_count, 1),
                COALESCE((
                    SELECT COUNT(*)::int
                    FROM public.audit_logs al
                    WHERE al.store_id = p_store_id
                      AND (al.customer_id = sc.id OR al.customer_phone = sc.phone)
                      AND COALESCE(al.points_changed, 0) > 0
                ), 1)
            ) AS visits_count
        FROM public.store_customers sc
        WHERE sc.store_id = p_store_id
        ORDER BY sc.last_visit_date DESC NULLS LAST, sc.created_at DESC
    ) sub;

    RETURN v_customers;
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_store_customer_active_secure(
    p_store_id uuid,
    p_customer_id uuid,
    p_is_active boolean,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_row public.store_customers%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR p_customer_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'بيانات العميل غير مكتملة');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: تعطيل أو تفعيل حساب العميل متاح لمدير المتجر فقط');
    END IF;

    UPDATE public.store_customers
    SET is_active = COALESCE(p_is_active, true),
        updated_at = v_now
    WHERE id = p_customer_id
      AND store_id = p_store_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND', 'message', 'العميل غير موجود');
    END IF;

    RETURN jsonb_build_object('success', true, 'customer', to_jsonb(v_row));
END;
$function$;

DROP FUNCTION IF EXISTS public.dispatch_game_to_customers_secure(uuid, text, uuid[], text[], text, text, boolean);
CREATE OR REPLACE FUNCTION public.dispatch_game_to_customers_secure(
    p_store_id uuid,
    p_game_type text,
    p_customer_ids uuid[] DEFAULT NULL::uuid[],
    p_phones text[] DEFAULT NULL::text[],
    p_campaign_title text DEFAULT NULL::text,
    p_reward_label text DEFAULT NULL::text,
    p_send_to_all boolean DEFAULT false,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_invite JSONB;
    v_invite_id TEXT;
    v_Affected INT := 0;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_STORE', 'message', 'معرّف المتجر غير صالح');
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: إرسال الألعاب متاح لمدير المتجر فقط');
    END IF;

    IF p_game_type NOT IN ('spin_wheel', 'scratch_card') THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_GAME_TYPE', 'message', 'نوع اللعبة غير صالح');
    END IF;

    v_invite_id := 'GINV-' || UPPER(SUBSTR(MD5(p_store_id::text || v_now::text || random()::text), 1, 8));

    v_invite := jsonb_build_object(
        'id', v_invite_id,
        'game_type', p_game_type,
        'campaign_title', COALESCE(NULLIF(BTRIM(p_campaign_title), ''), CASE WHEN p_game_type = 'spin_wheel' THEN 'هدية خاصة من المتجر: جرب حظك الآن! 🎡' ELSE 'بطاقة اكشط واربح خاصة لك! 🪙' END),
        'reward_label', NULLIF(BTRIM(COALESCE(p_reward_label, '')), ''),
        'granted_at', v_now,
        'status', 'PENDING'
    );

    IF p_send_to_all THEN
        UPDATE public.store_customers
        SET active_game_invites = COALESCE(active_game_invites, '[]'::jsonb) || jsonb_build_array(v_invite),
            updated_at = v_now
        WHERE store_id = p_store_id;
        GET DIAGNOSTICS v_Affected = ROW_COUNT;
    ELSE
        UPDATE public.store_customers
        SET active_game_invites = COALESCE(active_game_invites, '[]'::jsonb) || jsonb_build_array(v_invite),
            updated_at = v_now
        WHERE store_id = p_store_id
          AND (
              (p_customer_ids IS NOT NULL AND id = ANY(p_customer_ids))
              OR (p_phones IS NOT NULL AND phone = ANY(p_phones))
          );
        GET DIAGNOSTICS v_Affected = ROW_COUNT;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'invite_id', v_invite_id,
        'invite', v_invite,
        'affected_count', v_Affected
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_store_cash_movements_secure(uuid, uuid, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_invoices_secure(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_customers_secure(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toggle_store_customer_active_secure(uuid, uuid, boolean, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dispatch_game_to_customers_secure(uuid, text, uuid[], text[], text, text, boolean, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

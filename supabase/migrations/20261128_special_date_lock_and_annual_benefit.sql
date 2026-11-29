-- ==============================================================================
-- 20261128_special_date_lock_and_annual_benefit.sql
--   1. Add annual occasion benefit tracking columns to public.store_customers
--   2. Include them in get_store_customers_secure
--   3. Harden update_customer_profile_public with one-time customer lock
--   4. Add admin_update_customer_special_date_secure for merchant rollover / same-year grant
-- ==============================================================================

BEGIN;

-- 1. Columns on public.store_customers
ALTER TABLE public.store_customers
    ADD COLUMN IF NOT EXISTS special_date_claimed_year INTEGER,
    ADD COLUMN IF NOT EXISTS special_date_claimed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS special_date_next_eligible_year INTEGER,
    ADD COLUMN IF NOT EXISTS special_date_updated_by_admin_at TIMESTAMPTZ;

-- 2. Update get_store_customers_secure to expose annual special_date tracking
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
            true AS is_active,
            1 AS visits_count
        FROM public.store_customers sc
        WHERE sc.store_id = p_store_id
        ORDER BY sc.last_visit_date DESC NULLS LAST, sc.created_at DESC
    ) sub;

    RETURN v_customers;
END;
$function$;

-- 3. Harden update_customer_profile_public with Server-Side One-Time Special Date Lock
CREATE OR REPLACE FUNCTION public.update_customer_profile_public(
    p_store_id uuid,
    p_phone text,
    p_name text DEFAULT NULL::text,
    p_special_date text DEFAULT NULL::text,
    p_special_date_type text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_clean_special_date TEXT;
    v_clean_special_type TEXT;
    v_existing public.store_customers%ROWTYPE;
    v_cust RECORD;
    v_cur_year INT := EXTRACT(YEAR FROM clock_timestamp())::int;
BEGIN
    PERFORM public.assert_platform_active();

    v_clean_phone := BTRIM(COALESCE(p_phone, ''));
    v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := COALESCE(
        public.normalize_saudi_phone(v_clean_phone),
        NULLIF(regexp_replace(regexp_replace(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '^(00966|966)', ''), '^0+', ''), '')
    );

    IF p_store_id IS NULL OR v_norm_phone IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT');
    END IF;

    v_clean_special_date := NULLIF(BTRIM(COALESCE(p_special_date, '')), '');
    v_clean_special_type := NULLIF(BTRIM(COALESCE(p_special_date_type, '')), '');

    SELECT * INTO v_existing
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_norm_phone
          OR phone = v_clean_phone
          OR phone = '0' || v_norm_phone
          OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
      )
    LIMIT 1
    FOR UPDATE;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND');
    END IF;

    -- Server-side lock: once special_date is documented, customer cannot alter it from client app
    IF v_clean_special_date IS NOT NULL AND NULLIF(BTRIM(COALESCE(v_existing.special_date, '')), '') IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'SPECIAL_DATE_LOCKED',
            'message', 'تم توثيق مناسبتك مسبقاً ولا يمكن تعديلها من التطبيق — يرجى مراجعة إدارة المتجر.'
        );
    END IF;

    UPDATE public.store_customers
    SET name = COALESCE(NULLIF(BTRIM(p_name), ''), name),
        special_date = COALESCE(v_clean_special_date, special_date),
        special_date_type = CASE
            WHEN v_clean_special_date IS NOT NULL THEN COALESCE(v_clean_special_type, special_date_type, 'يوم ميلادي')
            ELSE special_date_type
        END,
        special_date_next_eligible_year = CASE
            WHEN v_clean_special_date IS NOT NULL THEN COALESCE(special_date_next_eligible_year, v_cur_year)
            ELSE special_date_next_eligible_year
        END,
        updated_at = clock_timestamp()
    WHERE id = v_existing.id
    RETURNING
        id,
        store_id,
        phone,
        name,
        wallet_balance,
        lifetime_xp,
        special_date,
        special_date_type,
        special_date_claimed_year,
        special_date_claimed_at,
        special_date_next_eligible_year,
        special_date_updated_by_admin_at,
        last_visit_date,
        created_at
    INTO v_cust;

    RETURN jsonb_build_object(
        'success', true,
        'customer', row_to_json(v_cust)
    );
END;
$function$;

-- 4. Secure Merchant Admin RPC to manage customer identity, special_date, and annual gift rollover
CREATE OR REPLACE FUNCTION public.admin_update_customer_special_date_secure(
    p_store_id uuid,
    p_customer_id uuid,
    p_name text DEFAULT NULL::text,
    p_phone text DEFAULT NULL::text,
    p_special_date text DEFAULT NULL::text,
    p_special_date_type text DEFAULT NULL::text,
    p_gift_policy text DEFAULT 'auto'::text,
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
    v_staff_id_str TEXT := NULL;
    v_has_access BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_cur_year INT := EXTRACT(YEAR FROM v_now)::int;

    v_existing public.store_customers%ROWTYPE;
    v_conflict public.store_customers%ROWTYPE;
    v_cust public.store_customers%ROWTYPE;

    v_clean_name TEXT;
    v_raw_phone TEXT;
    v_phone_digits TEXT;
    v_norm_phone TEXT := NULL;

    v_clean_special_date TEXT;
    v_clean_special_type TEXT;
    v_policy TEXT;

    v_new_special_date TEXT;
    v_new_special_type TEXT;
    v_new_claimed_year INT;
    v_new_claimed_at TIMESTAMPTZ;
    v_new_next_year INT;
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, tenant_id, name
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    -- Authenticate Admin / Staff / Super Admin / Tenant Reseller
    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN
            v_effective_token := NULL;
        END;
    END IF;

    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR public.has_store_access(p_store_id) THEN
        v_has_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id, s.staff_id
        INTO v_staff_store_id, v_staff_id_str
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = p_store_id
          AND (s.expires_at IS NULL OR s.expires_at > v_now - interval '30 days')
        LIMIT 1;

        IF v_staff_store_id IS NOT NULL THEN
            v_has_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        ELSIF v_effective_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            SELECT id::text INTO v_staff_id_str
            FROM public.store_staff
            WHERE id = v_effective_token::uuid
              AND store_id = p_store_id
              AND is_active = true
            LIMIT 1;
            IF v_staff_id_str IS NOT NULL THEN
                v_has_access := TRUE;
            END IF;
        END IF;
    END IF;

    IF NOT v_has_access THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_STAFF',
            'message', 'صلاحية التاجر أو المدير مطلوبة لتحديث بيانات ومناسبة العميل'
        );
    END IF;

    SELECT * INTO v_existing
    FROM public.store_customers
    WHERE id = p_customer_id
      AND store_id = p_store_id
    LIMIT 1
    FOR UPDATE;

    IF v_existing.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND', 'message', 'العميل غير موجود في هذا المتجر');
    END IF;

    -- Optional phone normalization + duplicate guard
    v_raw_phone := BTRIM(COALESCE(p_phone, ''));
    IF v_raw_phone <> '' THEN
        v_raw_phone := translate(v_raw_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_phone_digits := regexp_replace(v_raw_phone, '[^0-9]', '', 'g');
        IF length(v_phone_digits) < 9 THEN
            RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم الجوال غير صحيح');
        END IF;
        v_norm_phone := COALESCE(public.normalize_saudi_phone(v_raw_phone), RIGHT(v_phone_digits, 9));

        SELECT * INTO v_conflict
        FROM public.store_customers
        WHERE store_id = p_store_id
          AND id <> v_existing.id
          AND (
              phone = v_norm_phone
              OR phone = '0' || RIGHT(v_norm_phone, 9)
              OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
          )
        LIMIT 1;

        IF v_conflict.id IS NOT NULL THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'PHONE_ALREADY_EXISTS',
                'message', 'رقم الجوال المدخل مسجّل بالفعل لعميل آخر في نفس المتجر'
            );
        END IF;
    END IF;

    v_clean_name := NULLIF(BTRIM(COALESCE(p_name, '')), '');
    v_clean_special_date := NULLIF(BTRIM(COALESCE(p_special_date, '')), '');
    v_clean_special_type := NULLIF(BTRIM(COALESCE(p_special_date_type, '')), '');
    v_policy := LOWER(BTRIM(COALESCE(p_gift_policy, 'auto')));

    IF p_special_date IS NOT NULL THEN
        v_new_special_date := v_clean_special_date;
        v_new_special_type := CASE
            WHEN v_clean_special_date IS NULL THEN NULL
            ELSE COALESCE(v_clean_special_type, v_existing.special_date_type, 'يوم ميلادي')
        END;
    ELSE
        v_new_special_date := v_existing.special_date;
        v_new_special_type := v_existing.special_date_type;
    END IF;

    v_new_claimed_year := v_existing.special_date_claimed_year;
    v_new_claimed_at := v_existing.special_date_claimed_at;
    v_new_next_year := v_existing.special_date_next_eligible_year;

    IF v_policy = 'mark_claimed' THEN
        v_new_claimed_year := v_cur_year;
        v_new_claimed_at := v_now;
        v_new_next_year := v_cur_year + 1;
    ELSIF v_policy = 'defer_next_year' THEN
        v_new_next_year := GREATEST(COALESCE(v_existing.special_date_next_eligible_year, v_cur_year + 1), v_cur_year + 1);
    ELSIF v_policy = 'allow_current_year' THEN
        v_new_next_year := v_cur_year;
        IF v_new_claimed_year = v_cur_year THEN
            v_new_claimed_year := NULL;
            v_new_claimed_at := NULL;
        END IF;
    ELSE
        -- 'auto': preserve rollover if already claimed this year; otherwise preserve or initialize current year
        IF v_existing.special_date_claimed_year = v_cur_year THEN
            v_new_next_year := GREATEST(COALESCE(v_existing.special_date_next_eligible_year, v_cur_year + 1), v_cur_year + 1);
        ELSIF v_new_special_date IS NOT NULL THEN
            v_new_next_year := COALESCE(v_existing.special_date_next_eligible_year, v_cur_year);
        END IF;
    END IF;

    UPDATE public.store_customers
    SET name = COALESCE(v_clean_name, name),
        phone = COALESCE(v_norm_phone, phone),
        special_date = v_new_special_date,
        special_date_type = v_new_special_type,
        special_date_claimed_year = v_new_claimed_year,
        special_date_claimed_at = v_new_claimed_at,
        special_date_next_eligible_year = v_new_next_year,
        special_date_updated_by_admin_at = CASE
            WHEN p_special_date IS DISTINCT FROM v_existing.special_date OR v_policy IN ('defer_next_year', 'allow_current_year', 'mark_claimed')
            THEN v_now
            ELSE special_date_updated_by_admin_at
        END,
        updated_at = v_now
    WHERE id = v_existing.id
    RETURNING * INTO v_cust;

    RETURN jsonb_build_object(
        'success', true,
        'customer', to_jsonb(v_cust)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_customer_special_date_secure(uuid, uuid, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_customer_special_date_secure(uuid, uuid, text, text, text, text, text, text) TO anon, authenticated, service_role;

COMMIT;

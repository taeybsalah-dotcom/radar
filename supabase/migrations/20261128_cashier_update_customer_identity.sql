-- ==============================================================================
-- 20261128_cashier_update_customer_identity.sql
-- Secure Cashier RPC to complete/update customer phone & name after QR/coupon scan
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.cashier_update_customer_identity_secure(
    p_store_id uuid,
    p_customer_id uuid DEFAULT NULL,
    p_current_phone text DEFAULT NULL,
    p_new_phone text DEFAULT NULL,
    p_new_name text DEFAULT NULL,
    p_staff_token text DEFAULT NULL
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

    v_raw_cur_phone TEXT;
    v_cur_digits TEXT;
    v_norm_cur_phone TEXT := NULL;

    v_raw_new_phone TEXT;
    v_new_digits TEXT;
    v_norm_new_phone TEXT := NULL;

    v_clean_name TEXT;
    v_cust public.store_customers%ROWTYPE;
    v_conflict public.store_customers%ROWTYPE;
    v_merged BOOLEAN := FALSE;
BEGIN
    -- 1. Platform Kill-Switch Check
    PERFORM public.assert_platform_active();

    -- 2. Validate Store
    SELECT id, tenant_id, name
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

    -- 3. Authenticate Cashier / Store Admin Session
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
            'message', 'جلسة الكاشير غير مصرحة لتحديث بيانات العميل'
        );
    END IF;

    -- 4. Normalize Current & New Phones
    v_raw_cur_phone := BTRIM(COALESCE(p_current_phone, ''));
    IF v_raw_cur_phone <> '' THEN
        v_raw_cur_phone := translate(v_raw_cur_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_cur_digits := regexp_replace(v_raw_cur_phone, '[^0-9]', '', 'g');
        IF length(v_cur_digits) >= 9 THEN
            v_norm_cur_phone := COALESCE(
                public.normalize_saudi_phone(v_raw_cur_phone),
                RIGHT(v_cur_digits, 9)
            );
        END IF;
    END IF;

    v_raw_new_phone := BTRIM(COALESCE(p_new_phone, ''));
    IF v_raw_new_phone <> '' THEN
        v_raw_new_phone := translate(v_raw_new_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_new_digits := regexp_replace(v_raw_new_phone, '[^0-9]', '', 'g');
        IF length(v_new_digits) < 9 THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'INVALID_PHONE',
                'message', 'يرجى إدخال رقم جوال صحيح للعميل (9 أرقام على الأقل)'
            );
        END IF;
        v_norm_new_phone := COALESCE(
            public.normalize_saudi_phone(v_raw_new_phone),
            RIGHT(v_new_digits, 9)
        );
        IF v_norm_new_phone IS NULL OR length(v_norm_new_phone) < 9 THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'INVALID_PHONE',
                'message', 'يرجى إدخال رقم جوال صحيح للعميل (9 أرقام على الأقل)'
            );
        END IF;
    END IF;

    v_clean_name := NULLIF(BTRIM(COALESCE(p_new_name, '')), '');

    -- 5. Locate Existing Customer (by UUID first, then current phone)
    IF p_customer_id IS NOT NULL THEN
        SELECT * INTO v_cust
        FROM public.store_customers
        WHERE id = p_customer_id
          AND store_id = p_store_id
        LIMIT 1;
    END IF;

    IF v_cust.id IS NULL AND v_norm_cur_phone IS NOT NULL THEN
        SELECT * INTO v_cust
        FROM public.store_customers
        WHERE store_id = p_store_id
          AND (
              phone = v_norm_cur_phone
              OR phone = v_raw_cur_phone
              OR phone = '0' || RIGHT(v_norm_cur_phone, 9)
              OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_cur_phone, 9)
          )
        ORDER BY updated_at DESC NULLS LAST, created_at ASC
        LIMIT 1;
    END IF;

    -- 6. Execute Update / Merge / Upsert
    IF v_cust.id IS NOT NULL THEN
        IF v_norm_new_phone IS NOT NULL AND RIGHT(regexp_replace(v_cust.phone, '[^0-9]', '', 'g'), 9) <> RIGHT(v_norm_new_phone, 9) THEN
            -- Check for conflict with another customer owning the new phone in same store
            SELECT * INTO v_conflict
            FROM public.store_customers
            WHERE store_id = p_store_id
              AND id <> v_cust.id
              AND (
                  phone = v_norm_new_phone
                  OR phone = '0' || RIGHT(v_norm_new_phone, 9)
                  OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_new_phone, 9)
              )
            ORDER BY updated_at DESC NULLS LAST
            LIMIT 1;

            IF v_conflict.id IS NOT NULL THEN
                UPDATE public.store_customers
                SET name = COALESCE(v_clean_name, name),
                    updated_at = v_now
                WHERE id = v_conflict.id
                RETURNING * INTO v_cust;
                v_merged := TRUE;
            ELSE
                UPDATE public.store_customers
                SET phone = v_norm_new_phone,
                    name = COALESCE(v_clean_name, name),
                    updated_at = v_now
                WHERE id = v_cust.id
                RETURNING * INTO v_cust;
            END IF;
        ELSE
            UPDATE public.store_customers
            SET name = COALESCE(v_clean_name, name),
                updated_at = v_now
            WHERE id = v_cust.id
            RETURNING * INTO v_cust;
        END IF;
    ELSIF v_norm_new_phone IS NOT NULL THEN
        SELECT * INTO v_cust
        FROM public.store_customers
        WHERE store_id = p_store_id
          AND (
              phone = v_norm_new_phone
              OR phone = '0' || RIGHT(v_norm_new_phone, 9)
              OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_new_phone, 9)
          )
        ORDER BY updated_at DESC NULLS LAST
        LIMIT 1;

        IF v_cust.id IS NOT NULL THEN
            IF v_clean_name IS NOT NULL THEN
                UPDATE public.store_customers
                SET name = v_clean_name,
                    updated_at = v_now
                WHERE id = v_cust.id
                RETURNING * INTO v_cust;
            END IF;
        ELSE
            INSERT INTO public.store_customers (
                store_id,
                tenant_id,
                phone,
                name,
                wallet_balance,
                lifetime_xp,
                visits_count,
                is_active,
                last_visit_date,
                created_at,
                updated_at
            )
            VALUES (
                p_store_id,
                v_store.tenant_id,
                v_norm_new_phone,
                COALESCE(v_clean_name, 'عميل مميز'),
                0,
                0,
                1,
                true,
                v_now,
                v_now,
                v_now
            )
            RETURNING * INTO v_cust;
        END IF;
    ELSE
        RETURN jsonb_build_object(
            'success', false,
            'error', 'PHONE_REQUIRED',
            'message', 'يرجى إدخال رقم جوال صحيح للعميل (9 أرقام على الأقل)'
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'merged_existing', v_merged,
        'customer', to_jsonb(v_cust)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.cashier_update_customer_identity_secure(uuid, uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cashier_update_customer_identity_secure(uuid, uuid, text, text, text, text) TO anon, authenticated, service_role;

COMMIT;

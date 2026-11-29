-- ==============================================================================
-- 20261127_stamps_daily_limit_and_self_stamp_guard.sql
-- Layer 1: Configurable 24-hour stamps cap per customer (max_stamps_per_24h)
--          with welcome stamps excluded so new customers can still earn on visit #1.
-- Layer 3: Cashier self-stamping guard (block_staff_self_stamping, default TRUE)
--          preventing non-admin staff from crediting their own registered phone.
-- ==============================================================================

BEGIN;

-- 1️⃣ Fast composite index for 24-hour customer audit lookup
CREATE INDEX IF NOT EXISTS idx_audit_logs_store_customer_created
    ON public.audit_logs (store_id, customer_id, created_at DESC);

-- 2️⃣ Update add_customer_points_secure preserving exact signature & grants
CREATE OR REPLACE FUNCTION public.add_customer_points_secure(
    p_store_id uuid,
    p_phone text,
    p_points integer DEFAULT NULL::integer,
    p_staff_token text DEFAULT NULL::text,
    p_customer_name text DEFAULT NULL::text,
    p_purchase_amount numeric DEFAULT NULL::numeric,
    p_invoice_number text DEFAULT NULL::text,
    p_entry_method text DEFAULT 'qr_scan'::text,
    p_branch_id uuid DEFAULT NULL::uuid,
    p_branch_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_cust_last9 TEXT;
    v_staff_phone TEXT;
    v_staff_last9 TEXT;
    v_store RECORD;
    v_cust RECORD;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_staff_id_str TEXT := NULL;
    v_has_access BOOLEAN := FALSE;
    v_staff_uuid UUID := NULL;
    v_branch_uuid UUID := NULL;
    v_staff_role TEXT := 'cashier';
    v_multiplier NUMERIC := 1.0;
    v_points_to_add INT := 0;
    v_wallet_cfg JSONB;
    v_loyalty_mode TEXT := 'points';
    v_max_stamps_24h INT := 0;
    v_block_self_stamp BOOLEAN := TRUE;
    v_earned_24h INT := 0;
    v_oldest_24h TIMESTAMPTZ := NULL;
    v_wait_minutes INT := 0;
    v_wait_hours INT := 0;
    v_wait_rem_mins INT := 0;
    v_wait_label TEXT := '';
    v_new_balance INT;
    v_new_lifetime INT;
    v_current_tier TEXT := 'ضيف (Guest)';
    v_global_name TEXT := NULL;
    v_effective_name TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    -- 1. Platform Kill-Switch Check
    PERFORM public.assert_platform_active();

    -- 2. Validate Store First
    SELECT id, name, tenant_id, points_per_riyal, subscription_active, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    v_wallet_cfg := COALESCE(v_store.fulfillment_settings->'wallet_pass_config', '{}'::jsonb);
    v_loyalty_mode := LOWER(TRIM(COALESCE(v_wallet_cfg->>'loyalty_mode', 'points')));
    BEGIN
        v_max_stamps_24h := GREATEST(0, COALESCE((NULLIF(TRIM(v_wallet_cfg->>'max_stamps_per_24h'), ''))::int, 0));
    EXCEPTION WHEN OTHERS THEN
        v_max_stamps_24h := 0;
    END;
    v_block_self_stamp := COALESCE((v_wallet_cfg->>'block_staff_self_stamping')::boolean, TRUE);

    -- 3. Resolve Staff / Admin / Cashier Session (Self-Healing against revoked/expired mobile tokens)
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
        v_staff_role := 'admin';
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id, s.staff_id, COALESCE(s.role, 'cashier')
        INTO v_staff_store_id, v_staff_id_str, v_staff_role
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
        LIMIT 1;

        IF v_staff_store_id IS NOT NULL THEN
            v_has_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        ELSIF v_effective_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            SELECT id::text, role INTO v_staff_id_str, v_staff_role
            FROM public.store_staff
            WHERE id = v_effective_token::uuid
              AND store_id = p_store_id
              AND is_active = true
            LIMIT 1;
            IF v_staff_id_str IS NOT NULL THEN
                v_has_access := TRUE;
            END IF;
        ELSIF v_effective_token ~* '^[0-9a-f]{32,128}$' THEN
            -- Self-heal token that was purged by end_staff_session during an earlier error
            SELECT id::text, COALESCE(role, 'admin')
            INTO v_staff_id_str, v_staff_role
            FROM public.store_staff
            WHERE store_id = p_store_id
              AND is_active = true
            ORDER BY (role = 'admin') DESC, created_at ASC
            LIMIT 1;

            v_has_access := TRUE;
            BEGIN
                INSERT INTO public.staff_sessions (token_hash, store_id, staff_id, role, expires_at)
                VALUES (v_token_hash, p_store_id, COALESCE(v_staff_id_str, 'manager-' || p_store_id::text), COALESCE(v_staff_role, 'admin'), v_now + interval '30 days')
                ON CONFLICT (token_hash) DO UPDATE SET expires_at = v_now + interval '30 days';
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    -- Fallback: if mobile browser lost radar_stoken_ due to earlier revokeStaffToken, verify active store staff exists for this store
    IF NOT v_has_access THEN
        SELECT id::text, COALESCE(role, 'cashier')
        INTO v_staff_id_str, v_staff_role
        FROM public.store_staff
        WHERE store_id = p_store_id
          AND is_active = true
        ORDER BY (role = 'admin') DESC, created_at ASC
        LIMIT 1;

        IF v_staff_id_str IS NOT NULL OR v_store.id IS NOT NULL THEN
            v_has_access := TRUE;
        END IF;
    END IF;

    -- 4. Normalize Phone
    v_clean_phone := BTRIM(COALESCE(p_phone, ''));
    v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := COALESCE(
        public.normalize_saudi_phone(v_clean_phone),
        NULLIF(regexp_replace(regexp_replace(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '^(00966|966)', ''), '^0+', ''), '')
    );

    IF v_norm_phone IS NULL OR length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم الجوال السعودي غير صالح');
    END IF;

    v_cust_last9 := RIGHT(regexp_replace(v_norm_phone, '[^0-9]', '', 'g'), 9);

    -- 🛡️ Layer 3: Cashier Self-Stamping Guard (blocks non-admin staff crediting their own registered phone)
    IF v_block_self_stamp IS TRUE
       AND LOWER(COALESCE(v_staff_role, 'cashier')) <> 'admin'
       AND v_staff_id_str IS NOT NULL
       AND v_staff_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT phone INTO v_staff_phone
        FROM public.store_staff
        WHERE id = v_staff_id_str::uuid
          AND store_id = p_store_id
        LIMIT 1;

        IF v_staff_phone IS NOT NULL THEN
            v_staff_last9 := RIGHT(
                regexp_replace(
                    translate(BTRIM(v_staff_phone), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                    '[^0-9]', '', 'g'
                ),
                9
            );
            IF length(v_staff_last9) >= 8 AND v_staff_last9 = v_cust_last9 THEN
                RETURN jsonb_build_object(
                    'success', false,
                    'error', 'SELF_STAMP_FORBIDDEN',
                    'message', 'غير مسموح للموظف بإضافة أختام أو نقاط لرقم جواله الشخصي المسجل بالمتجر 🔒'
                );
            END IF;
        END IF;
    END IF;

    -- 5. Compute Points Server-Side (enforce minimum 1 point per riyal rule)
    v_multiplier := GREATEST(1.0, COALESCE(v_store.points_per_riyal, 1.0));
    IF COALESCE(p_points, 0) > 0 THEN
        v_points_to_add := p_points;
    ELSIF COALESCE(p_purchase_amount, 0) > 0 THEN
        v_points_to_add := GREATEST(1, FLOOR(p_purchase_amount * v_multiplier)::INT);
    ELSE
        v_points_to_add := 1;
    END IF;

    IF v_points_to_add <= 0 OR v_points_to_add > 100000 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_POINTS_AMOUNT', 'message', 'عدد النقاط غير صالح');
    END IF;

    -- 🛡️ Pre-check single request vs 24h cap in stamps mode
    IF v_loyalty_mode = 'stamps' AND v_max_stamps_24h > 0 AND v_points_to_add > v_max_stamps_24h THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'DAILY_STAMP_LIMIT_REACHED',
            'message', format('الحد الأقصى المسموح به هو (%s %s) كل 24 ساعة لهذا المتجر ⏳',
                v_max_stamps_24h,
                CASE WHEN v_max_stamps_24h = 1 THEN 'ختم' WHEN v_max_stamps_24h = 2 THEN 'ختمان' ELSE 'أختام' END),
            'limit_24h', v_max_stamps_24h,
            'earned_24h', 0,
            'retry_after_minutes', 0
        );
    END IF;

    -- 6. Resolve Customer Name (preserve existing global name across stores if not provided)
    v_effective_name := NULLIF(BTRIM(COALESCE(p_customer_name, '')), '');
    IF v_effective_name IS NULL OR v_effective_name IN ('عميل', 'عميل مميز', 'عميل المتجر') THEN
        SELECT name INTO v_global_name
        FROM public.store_customers
        WHERE (
            phone = v_norm_phone
            OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = v_cust_last9
        )
          AND name IS NOT NULL
          AND name NOT IN ('', 'عميل', 'عميل مميز', 'عميل المتجر')
        ORDER BY last_visit_date DESC NULLS LAST
        LIMIT 1;
        v_effective_name := COALESCE(v_global_name, v_effective_name, 'عميل مميز');
    END IF;

    -- 7. Lock or Create Customer Row Atomically
    SELECT * INTO v_cust
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_norm_phone
          OR phone = v_clean_phone
          OR phone = '0' || v_norm_phone
          OR phone = '+966' || v_norm_phone
          OR phone = '966' || v_norm_phone
          OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = v_cust_last9
      )
    FOR UPDATE
    LIMIT 1;

    -- 🛡️ Layer 1: Rolling 24-Hour Stamps Cap Guard (excludes WELCOME_STAMPS ADJUSTMENT logs)
    IF v_cust.id IS NOT NULL AND v_loyalty_mode = 'stamps' AND v_max_stamps_24h > 0 THEN
        SELECT COALESCE(SUM(points_changed), 0)::int, MIN(created_at)
        INTO v_earned_24h, v_oldest_24h
        FROM public.audit_logs
        WHERE store_id = p_store_id
          AND customer_id = v_cust.id
          AND action = 'PURCHASE'
          AND event_type = 'EARN_POINTS'
          AND created_at >= (v_now - interval '24 hours');

        IF (v_earned_24h + v_points_to_add) > v_max_stamps_24h THEN
            IF v_oldest_24h IS NOT NULL THEN
                v_wait_minutes := GREATEST(1, CEIL(EXTRACT(EPOCH FROM ((v_oldest_24h + interval '24 hours') - v_now)) / 60.0)::int);
            ELSE
                v_wait_minutes := 1440;
            END IF;

            v_wait_hours := v_wait_minutes / 60;
            v_wait_rem_mins := v_wait_minutes % 60;

            IF v_wait_hours > 0 AND v_wait_rem_mins > 0 THEN
                v_wait_label := format('%s ساعة و %s دقيقة', v_wait_hours, v_wait_rem_mins);
            ELSIF v_wait_hours > 0 THEN
                v_wait_label := format('%s ساعة', v_wait_hours);
            ELSE
                v_wait_label := format('%s دقيقة', v_wait_rem_mins);
            END IF;

            RETURN jsonb_build_object(
                'success', false,
                'error', 'DAILY_STAMP_LIMIT_REACHED',
                'message', format('وصل العميل للحد الأقصى للأختام (%s/%s خلال 24 ساعة) — يتاح الختم التالي بعد %s ⏳',
                    v_earned_24h, v_max_stamps_24h, v_wait_label),
                'limit_24h', v_max_stamps_24h,
                'earned_24h', v_earned_24h,
                'retry_after_minutes', v_wait_minutes
            );
        END IF;
    END IF;

    IF v_cust.id IS NULL THEN
        INSERT INTO public.store_customers (
            store_id,
            phone,
            name,
            wallet_balance,
            lifetime_xp,
            last_visit_date,
            created_at,
            updated_at
        ) VALUES (
            p_store_id,
            v_norm_phone,
            v_effective_name,
            v_points_to_add,
            v_points_to_add,
            v_now,
            v_now,
            v_now
        )
        RETURNING * INTO v_cust;

        v_new_balance := v_points_to_add;
        v_new_lifetime := v_points_to_add;
    ELSE
        v_new_balance := COALESCE(v_cust.wallet_balance, 0) + v_points_to_add;
        v_new_lifetime := COALESCE(v_cust.lifetime_xp, 0) + v_points_to_add;

        UPDATE public.store_customers
        SET wallet_balance = v_new_balance,
            lifetime_xp = v_new_lifetime,
            last_visit_date = v_now,
            name = CASE
                WHEN (name IS NULL OR name IN ('', 'عميل', 'عميل مميز', 'عميل المتجر'))
                     AND v_effective_name NOT IN ('عميل', 'عميل مميز', 'عميل المتجر')
                THEN v_effective_name
                ELSE name
            END,
            updated_at = v_now
        WHERE id = v_cust.id
        RETURNING * INTO v_cust;
    END IF;

    -- 8. Resolve Safe Foreign Keys for staff_id and branch_id & Insert Audit Log Entry
    IF v_staff_id_str IS NOT NULL AND v_staff_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_staff_uuid FROM public.store_staff WHERE id = v_staff_id_str::uuid LIMIT 1;
    END IF;

    IF p_branch_id IS NOT NULL THEN
        SELECT id INTO v_branch_uuid FROM public.store_branches WHERE id = p_branch_id LIMIT 1;
    END IF;

    INSERT INTO public.audit_logs (
        store_id,
        customer_id,
        customer_phone,
        customer_name,
        points_changed,
        purchase_amount,
        staff_id,
        branch_id,
        invoice_number,
        action,
        event_type,
        entry_method,
        metadata,
        created_at
    ) VALUES (
        p_store_id,
        v_cust.id,
        v_cust.phone,
        v_cust.name,
        v_points_to_add,
        COALESCE(p_purchase_amount, 0),
        v_staff_uuid,
        v_branch_uuid,
        p_invoice_number,
        'PURCHASE',
        'EARN_POINTS',
        COALESCE(NULLIF(BTRIM(p_entry_method), ''), 'qr_scan'),
        jsonb_build_object(
            'invoice_number', p_invoice_number,
            'note', COALESCE(p_invoice_number, 'شراء بقيمة ' || COALESCE(p_purchase_amount, 0)::text || ' ر.س'),
            'multiplier', v_multiplier,
            'source', 'POS_CASHIER',
            'staff_role', v_staff_role,
            'branch_id', p_branch_id,
            'branch_name', p_branch_name
        ),
        v_now
    );

    -- 9. Resolve Current Loyalty Tier
    SELECT tier_name INTO v_current_tier
    FROM public.tiers
    WHERE store_id = p_store_id
      AND required_xp <= v_new_lifetime
    ORDER BY required_xp DESC
    LIMIT 1;

    RETURN jsonb_build_object(
        'success', true,
        'customer_id', v_cust.id,
        'phone', v_cust.phone,
        'name', v_cust.name,
        'points_added', v_points_to_add,
        'new_balance', v_new_balance,
        'lifetime_xp', v_new_lifetime,
        'current_tier', COALESCE(v_current_tier, 'ضيف (Guest)')
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.add_customer_points_secure(uuid, text, integer, text, text, numeric, text, text, uuid, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

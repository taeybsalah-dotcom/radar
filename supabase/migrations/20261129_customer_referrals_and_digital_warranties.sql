-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: CUSTOMER-TO-CUSTOMER REFERRALS & DIGITAL WARRANTY PASSES
-- Migration: 20261129_customer_referrals_and_digital_warranties.sql
-- Purpose:
--   1. Add referral_code to public.store_customers + public.customer_referrals
--      table with full Sentinel RLS, tenant_id isolation, and anti-fraud checks.
--   2. Automatically grant referrer reward & notify referrer when referred friend
--      completes their first qualifying purchase/stamp via audit_logs trigger.
--   3. Create public.customer_warranties table with full Sentinel RLS, merchant/
--      cashier issuance RPC, public customer/QR lookup RPC, maintenance logging,
--      and voiding RPCs + push notification updates on store_customers.
-- ==============================================================================

-- 1️⃣ Extend store_customers with per-store unique customer referral_code
ALTER TABLE public.store_customers
    ADD COLUMN IF NOT EXISTS referral_code text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_store_customers_store_referral_code
    ON public.store_customers(store_id, referral_code)
    WHERE referral_code IS NOT NULL;

-- 2️⃣ Create public.customer_referrals (Sentinel-Compliant Multi-Tenant Isolation)
CREATE TABLE IF NOT EXISTS public.customer_referrals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    tenant_id text NOT NULL REFERENCES public.tenants(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    referrer_customer_id uuid NOT NULL REFERENCES public.store_customers(id) ON DELETE CASCADE,
    referrer_phone text NOT NULL,
    referrer_name text,
    referral_code text NOT NULL,
    referred_customer_id uuid REFERENCES public.store_customers(id) ON DELETE SET NULL,
    referred_phone text NOT NULL,
    referred_name text,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
    reward_granted integer NOT NULL DEFAULT 0,
    friend_coupon_code text,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_customer_referrals_store_referred UNIQUE (store_id, referred_phone)
);

CREATE INDEX IF NOT EXISTS idx_customer_referrals_tenant_id
    ON public.customer_referrals(tenant_id);
CREATE INDEX IF NOT EXISTS idx_customer_referrals_store_referrer
    ON public.customer_referrals(store_id, referrer_customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_referrals_store_referred
    ON public.customer_referrals(store_id, referred_phone);

ALTER TABLE public.customer_referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_select" ON public.customer_referrals;
DROP POLICY IF EXISTS "tenant_isolation_insert" ON public.customer_referrals;
DROP POLICY IF EXISTS "tenant_isolation_update" ON public.customer_referrals;
DROP POLICY IF EXISTS "tenant_isolation_delete" ON public.customer_referrals;
DROP POLICY IF EXISTS "service_role_full_access" ON public.customer_referrals;

CREATE POLICY "tenant_isolation_select" ON public.customer_referrals
    FOR SELECT TO authenticated
    USING (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_insert" ON public.customer_referrals
    FOR INSERT TO authenticated
    WITH CHECK (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_update" ON public.customer_referrals
    FOR UPDATE TO authenticated
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_delete" ON public.customer_referrals
    FOR DELETE TO authenticated
    USING (tenant_id = public.current_tenant_id());

CREATE POLICY "service_role_full_access" ON public.customer_referrals
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_assign_tenant_store ON public.customer_referrals;
CREATE TRIGGER trg_assign_tenant_store
    BEFORE INSERT ON public.customer_referrals
    FOR EACH ROW EXECUTE FUNCTION public.trg_auto_assign_tenant_from_store();

DROP TRIGGER IF EXISTS trg_lock_tenant_mutation ON public.customer_referrals;
CREATE TRIGGER trg_lock_tenant_mutation
    BEFORE UPDATE OF tenant_id ON public.customer_referrals
    FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_tenant_mutation();

-- 3️⃣ Create public.customer_warranties (Sentinel-Compliant Multi-Tenant Isolation)
CREATE TABLE IF NOT EXISTS public.customer_warranties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    tenant_id text NOT NULL REFERENCES public.tenants(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    customer_id uuid REFERENCES public.store_customers(id) ON DELETE SET NULL,
    customer_phone text NOT NULL,
    customer_name text,
    warranty_code text NOT NULL UNIQUE,
    service_title text NOT NULL,
    item_label text NOT NULL DEFAULT 'السيارة ورقم اللوحة',
    item_details text,
    invoice_number text,
    duration_months integer NOT NULL DEFAULT 12 CHECK (duration_months >= 1),
    start_date date NOT NULL DEFAULT CURRENT_DATE,
    end_date date NOT NULL,
    maintenance_interval_months integer,
    next_maintenance_date date,
    maintenance_logs jsonb NOT NULL DEFAULT '[]'::jsonb,
    terms_text text,
    status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'VOIDED')),
    issued_by_staff_id uuid REFERENCES public.store_staff(id) ON DELETE SET NULL,
    issued_by_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_warranties_tenant_id
    ON public.customer_warranties(tenant_id);
CREATE INDEX IF NOT EXISTS idx_customer_warranties_store_phone
    ON public.customer_warranties(store_id, customer_phone);
CREATE INDEX IF NOT EXISTS idx_customer_warranties_code
    ON public.customer_warranties(warranty_code);

ALTER TABLE public.customer_warranties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_isolation_select" ON public.customer_warranties;
DROP POLICY IF EXISTS "tenant_isolation_insert" ON public.customer_warranties;
DROP POLICY IF EXISTS "tenant_isolation_update" ON public.customer_warranties;
DROP POLICY IF EXISTS "tenant_isolation_delete" ON public.customer_warranties;
DROP POLICY IF EXISTS "service_role_full_access" ON public.customer_warranties;

CREATE POLICY "tenant_isolation_select" ON public.customer_warranties
    FOR SELECT TO authenticated
    USING (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_insert" ON public.customer_warranties
    FOR INSERT TO authenticated
    WITH CHECK (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_update" ON public.customer_warranties
    FOR UPDATE TO authenticated
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id());

CREATE POLICY "tenant_isolation_delete" ON public.customer_warranties
    FOR DELETE TO authenticated
    USING (tenant_id = public.current_tenant_id());

CREATE POLICY "service_role_full_access" ON public.customer_warranties
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_assign_tenant_store ON public.customer_warranties;
CREATE TRIGGER trg_assign_tenant_store
    BEFORE INSERT ON public.customer_warranties
    FOR EACH ROW EXECUTE FUNCTION public.trg_auto_assign_tenant_from_store();

DROP TRIGGER IF EXISTS trg_lock_tenant_mutation ON public.customer_warranties;
CREATE TRIGGER trg_lock_tenant_mutation
    BEFORE UPDATE OF tenant_id ON public.customer_warranties
    FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_tenant_mutation();

-- 4️⃣ RPC: Get or Create Customer Referral Code & Stats (Customer App)
CREATE OR REPLACE FUNCTION public.get_or_create_customer_referral_profile(
    p_store_id uuid,
    p_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_cust RECORD;
    v_code TEXT;
    v_total INT := 0;
    v_completed INT := 0;
    v_pending INT := 0;
    v_rewards INT := 0;
    v_rows JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.assert_platform_active();

    v_clean_phone := translate(BTRIM(COALESCE(p_phone, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := COALESCE(
        public.normalize_saudi_phone(v_clean_phone),
        NULLIF(regexp_replace(regexp_replace(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '^(00966|966)', ''), '^0+', ''), '')
    );

    IF v_norm_phone IS NULL OR length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم الجوال غير صالح');
    END IF;

    SELECT * INTO v_cust
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_norm_phone
          OR phone = v_clean_phone
          OR phone = '0' || v_norm_phone
          OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
      )
    LIMIT 1;

    IF v_cust.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND', 'message', 'العميل غير مسجل في المتجر');
    END IF;

    v_code := NULLIF(BTRIM(COALESCE(v_cust.referral_code, '')), '');
    IF v_code IS NULL THEN
        LOOP
            v_code := 'REF-' || UPPER(SUBSTRING(replace(gen_random_uuid()::text, '-', ''), 1, 6));
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM public.store_customers WHERE store_id = p_store_id AND referral_code = v_code
            );
        END LOOP;

        UPDATE public.store_customers
        SET referral_code = v_code,
            updated_at = clock_timestamp()
        WHERE id = v_cust.id;
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE status = 'COMPLETED'),
        COUNT(*) FILTER (WHERE status = 'PENDING'),
        COALESCE(SUM(reward_granted) FILTER (WHERE status = 'COMPLETED'), 0)
    INTO v_total, v_completed, v_pending, v_rewards
    FROM public.customer_referrals
    WHERE store_id = p_store_id
      AND referrer_customer_id = v_cust.id;

    SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT id, referred_name, referred_phone, status, reward_granted, friend_coupon_code, completed_at, created_at
        FROM public.customer_referrals
        WHERE store_id = p_store_id
          AND referrer_customer_id = v_cust.id
        ORDER BY created_at DESC
        LIMIT 25
    ) t;

    RETURN jsonb_build_object(
        'success', true,
        'customer_id', v_cust.id,
        'referral_code', v_code,
        'stats', jsonb_build_object(
            'total', v_total,
            'completed', v_completed,
            'pending', v_pending,
            'total_rewards', v_rewards
        ),
        'referrals', v_rows
    );
END;
$function$;

-- 5️⃣ RPC: Register Pending Customer Referral + Optional Friend Welcome Coupon
CREATE OR REPLACE FUNCTION public.register_customer_referral_public(
    p_store_id uuid,
    p_referral_code text,
    p_referred_phone text,
    p_referred_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_wallet_cfg JSONB;
    v_clean_code TEXT;
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_referrer RECORD;
    v_friend RECORD;
    v_friend_name TEXT;
    v_existing_ref RECORD;
    v_gift_enabled BOOLEAN := FALSE;
    v_gift_title TEXT := NULL;
    v_coupon_code TEXT := NULL;
    v_ref_id UUID;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, name, tenant_id, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    v_wallet_cfg := COALESCE(v_store.fulfillment_settings->'wallet_pass_config', '{}'::jsonb);
    IF COALESCE((v_wallet_cfg->>'enable_customer_referrals')::boolean, FALSE) IS NOT TRUE THEN
        RETURN jsonb_build_object('success', false, 'error', 'REFERRALS_DISABLED', 'message', 'نظام دعوة الأصدقاء غير مفعل حالياً في هذا المتجر');
    END IF;

    v_clean_code := UPPER(BTRIM(COALESCE(p_referral_code, '')));
    IF v_clean_code = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_CODE', 'message', 'كود الإحالة غير صالح');
    END IF;

    v_clean_phone := translate(BTRIM(COALESCE(p_referred_phone, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := COALESCE(
        public.normalize_saudi_phone(v_clean_phone),
        NULLIF(regexp_replace(regexp_replace(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '^(00966|966)', ''), '^0+', ''), '')
    );

    IF v_norm_phone IS NULL OR length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم الجوال غير صالح');
    END IF;

    SELECT * INTO v_referrer
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND UPPER(BTRIM(COALESCE(referral_code, ''))) = v_clean_code
    LIMIT 1;

    IF v_referrer.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'REFERRER_NOT_FOUND', 'message', 'كود الإحالة غير موجود في هذا المتجر');
    END IF;

    IF RIGHT(regexp_replace(COALESCE(v_referrer.phone, ''), '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9) THEN
        RETURN jsonb_build_object('success', false, 'error', 'SELF_REFERRAL_BLOCKED', 'message', 'لا يمكنك استخدام كود الإحالة الخاص بك لنفسك');
    END IF;

    SELECT * INTO v_existing_ref
    FROM public.customer_referrals
    WHERE store_id = p_store_id
      AND RIGHT(regexp_replace(referred_phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
    LIMIT 1;

    IF v_existing_ref.id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_registered', true,
            'referral_id', v_existing_ref.id,
            'referrer_name', v_existing_ref.referrer_name,
            'friend_coupon_code', v_existing_ref.friend_coupon_code
        );
    END IF;

    SELECT * INTO v_friend
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_norm_phone
          OR phone = v_clean_phone
          OR phone = '0' || v_norm_phone
          OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
      )
    FOR UPDATE
    LIMIT 1;

    IF v_friend.id IS NOT NULL AND (COALESCE(v_friend.visits_count, 0) > 0 OR COALESCE(v_friend.wallet_balance, 0) > 0) THEN
        RETURN jsonb_build_object('success', false, 'error', 'EXISTING_CUSTOMER', 'message', 'ميزة الدعوة متاحة للعملاء الجدد فقط عند أول تسجيل');
    END IF;

    v_friend_name := COALESCE(NULLIF(BTRIM(COALESCE(p_referred_name, '')), ''), v_friend.name, 'عميل مدعو');

    IF v_friend.id IS NULL THEN
        INSERT INTO public.store_customers (
            store_id,
            tenant_id,
            phone,
            name,
            wallet_balance,
            lifetime_xp,
            visits_count,
            is_active,
            created_at,
            updated_at
        ) VALUES (
            p_store_id,
            v_store.tenant_id,
            v_norm_phone,
            v_friend_name,
            0,
            0,
            0,
            true,
            v_now,
            v_now
        )
        RETURNING * INTO v_friend;
    END IF;

    v_gift_enabled := COALESCE((v_wallet_cfg->>'referral_friend_gift_enabled')::boolean, FALSE);
    v_gift_title := NULLIF(BTRIM(COALESCE(v_wallet_cfg->>'referral_friend_gift_title', '')), '');

    IF v_gift_enabled AND v_gift_title IS NOT NULL THEN
        v_coupon_code := 'GIFT-' || UPPER(SUBSTRING(replace(gen_random_uuid()::text, '-', ''), 1, 6));
        INSERT INTO public.customer_coupons (
            store_id,
            tenant_id,
            customer_id,
            customer_phone,
            customer_name,
            privilege_id,
            privilege_title,
            coupon_code,
            cost_points,
            status,
            valid_start_time,
            valid_end_time,
            purchased_at
        ) VALUES (
            p_store_id,
            v_store.tenant_id,
            v_friend.id,
            v_friend.phone,
            v_friend_name,
            NULL,
            v_gift_title,
            v_coupon_code,
            0,
            'ACTIVE',
            '00:00',
            '23:59',
            v_now
        );
    END IF;

    INSERT INTO public.customer_referrals (
        store_id,
        tenant_id,
        referrer_customer_id,
        referrer_phone,
        referrer_name,
        referral_code,
        referred_customer_id,
        referred_phone,
        referred_name,
        status,
        reward_granted,
        friend_coupon_code,
        created_at,
        updated_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_referrer.id,
        v_referrer.phone,
        COALESCE(v_referrer.name, v_referrer.phone),
        v_clean_code,
        v_friend.id,
        v_friend.phone,
        v_friend_name,
        'PENDING',
        0,
        v_coupon_code,
        v_now,
        v_now
    )
    RETURNING id INTO v_ref_id;

    RETURN jsonb_build_object(
        'success', true,
        'referral_id', v_ref_id,
        'referrer_name', COALESCE(v_referrer.name, 'صديقك'),
        'friend_coupon_code', v_coupon_code,
        'friend_gift_title', v_gift_title
    );
END;
$function$;

-- 6️⃣ Internal Auto-Reward on Friend First Purchase/Stamp + Trigger on audit_logs
CREATE OR REPLACE FUNCTION public.complete_pending_customer_referral_internal(
    p_store_id uuid,
    p_referred_phone text,
    p_staff_name text DEFAULT 'النظام'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_ref public.customer_referrals%ROWTYPE;
    v_store RECORD;
    v_wallet_cfg JSONB;
    v_loyalty_mode TEXT := 'points';
    v_reward INT := 1;
    v_referrer public.store_customers%ROWTYPE;
    v_unit_msg TEXT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    v_clean_phone := translate(BTRIM(COALESCE(p_referred_phone, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := regexp_replace(v_clean_phone, '[^0-9]', '', 'g');
    IF length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('completed', false);
    END IF;

    SELECT * INTO v_ref
    FROM public.customer_referrals
    WHERE store_id = p_store_id
      AND status = 'PENDING'
      AND RIGHT(regexp_replace(referred_phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
    FOR UPDATE
    LIMIT 1;

    IF v_ref.id IS NULL THEN
        RETURN jsonb_build_object('completed', false);
    END IF;

    SELECT id, name, tenant_id, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    v_wallet_cfg := COALESCE(v_store.fulfillment_settings->'wallet_pass_config', '{}'::jsonb);
    v_loyalty_mode := LOWER(TRIM(COALESCE(v_wallet_cfg->>'loyalty_mode', 'points')));

    BEGIN
        v_reward := COALESCE((NULLIF(BTRIM(v_wallet_cfg->>'referral_referrer_reward_amount'), ''))::int, CASE WHEN v_loyalty_mode = 'stamps' THEN 1 ELSE 50 END);
    EXCEPTION WHEN OTHERS THEN
        v_reward := CASE WHEN v_loyalty_mode = 'stamps' THEN 1 ELSE 50 END;
    END;
    v_reward := GREATEST(1, v_reward);

    SELECT * INTO v_referrer
    FROM public.store_customers
    WHERE id = v_ref.referrer_customer_id
      AND store_id = p_store_id
    FOR UPDATE
    LIMIT 1;

    IF v_referrer.id IS NULL THEN
        RETURN jsonb_build_object('completed', false);
    END IF;

    v_unit_msg := CASE
        WHEN v_loyalty_mode = 'stamps' THEN CASE WHEN v_reward = 1 THEN 'ختم ولاء جديد' ELSE v_reward::text || ' أختام ولاء' END
        WHEN v_loyalty_mode = 'cashback' THEN v_reward::text || ' ر.س رصيد'
        ELSE v_reward::text || ' نقطة ولاء'
    END;

    UPDATE public.store_customers
    SET wallet_balance = COALESCE(wallet_balance, 0) + v_reward,
        lifetime_xp = COALESCE(lifetime_xp, 0) + v_reward,
        latest_notification_title = 'مبروك! مكافأة عميل من طرفك 🎉',
        latest_notification_body = 'زارنا صديقك (' || COALESCE(NULLIF(v_ref.referred_name, ''), v_ref.referred_phone) || ') وأُضيف ' || v_unit_msg || ' إلى بطاقتك!',
        latest_notification_at = v_now,
        updated_at = v_now
    WHERE id = v_referrer.id;

    INSERT INTO public.audit_logs (
        store_id,
        tenant_id,
        customer_id,
        customer_phone,
        customer_name,
        points_changed,
        purchase_amount,
        action,
        event_type,
        entry_method,
        metadata,
        created_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_referrer.id,
        v_referrer.phone,
        v_referrer.name,
        v_reward,
        0,
        'ADJUSTMENT',
        'REFERRAL_REWARD',
        'AUTO_REFERRAL',
        jsonb_build_object(
            'reason', 'مكافأة جلب عميل جديد (' || COALESCE(NULLIF(v_ref.referred_name, ''), v_ref.referred_phone) || ')',
            'referred_phone', v_ref.referred_phone,
            'referral_id', v_ref.id,
            'loyalty_mode', v_loyalty_mode,
            'cashier_name', COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'نظام الإحالات')
        ),
        v_now
    );

    UPDATE public.customer_referrals
    SET status = 'COMPLETED',
        reward_granted = v_reward,
        completed_at = v_now,
        updated_at = v_now
    WHERE id = v_ref.id;

    RETURN jsonb_build_object(
        'completed', true,
        'referrer_phone', v_referrer.phone,
        'referrer_name', v_referrer.name,
        'reward_granted', v_reward
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_trg_auto_complete_referral_on_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
    IF NEW.action = 'PURCHASE' AND COALESCE(NEW.points_changed, 0) > 0 AND NEW.customer_phone IS NOT NULL THEN
        BEGIN
            PERFORM public.complete_pending_customer_referral_internal(
                NEW.store_id,
                NEW.customer_phone,
                COALESCE(NEW.metadata->>'cashier_name', 'الكاشير')
            );
        EXCEPTION WHEN OTHERS THEN
            NULL;
        END;
    END IF;
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_auto_complete_referral_on_purchase ON public.audit_logs;
CREATE TRIGGER trg_auto_complete_referral_on_purchase
    AFTER INSERT ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.fn_trg_auto_complete_referral_on_purchase();

-- 7️⃣ RPC: Admin Read of Store Referrals Ledger
CREATE OR REPLACE FUNCTION public.get_store_referrals_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_total INT := 0;
    v_completed INT := 0;
    v_pending INT := 0;
    v_rewards INT := 0;
    v_rows JSONB := '[]'::jsonb;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN v_effective_token := NULL; END;
    END IF;

    IF public.is_super_admin() OR auth.role() = 'service_role' OR public.is_store_admin(p_store_id) OR public.has_valid_staff_access(p_store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
        SELECT s.store_id INTO v_staff_store_id
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash AND s.store_id = p_store_id AND s.role IN ('admin', 'owner', 'manager')
        LIMIT 1;
        IF v_staff_store_id = p_store_id THEN
            v_has_admin_access := TRUE;
            UPDATE public.staff_sessions SET expires_at = v_now + interval '30 days' WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: عرض سجل الإحالات متاح لمدير المتجر فقط');
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE status = 'COMPLETED'),
        COUNT(*) FILTER (WHERE status = 'PENDING'),
        COALESCE(SUM(reward_granted) FILTER (WHERE status = 'COMPLETED'), 0)
    INTO v_total, v_completed, v_pending, v_rewards
    FROM public.customer_referrals
    WHERE store_id = p_store_id;

    SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT id, referrer_customer_id, referrer_phone, referrer_name, referral_code,
               referred_customer_id, referred_phone, referred_name, status, reward_granted,
               friend_coupon_code, completed_at, created_at
        FROM public.customer_referrals
        WHERE store_id = p_store_id
        ORDER BY created_at DESC
        LIMIT 100
    ) t;

    RETURN jsonb_build_object(
        'success', true,
        'stats', jsonb_build_object('total', v_total, 'completed', v_completed, 'pending', v_pending, 'total_rewards', v_rewards),
        'referrals', v_rows
    );
END;
$function$;

-- 8️⃣ RPCs: Digital Warranty Cards (Issue, List, Public Lookup, Maintenance, Void)
CREATE OR REPLACE FUNCTION public.issue_customer_warranty_secure(
    p_store_id uuid,
    p_payload jsonb,
    p_staff_token text DEFAULT NULL::text,
    p_staff_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_wallet_cfg JSONB;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_staff_id_str TEXT := NULL;
    v_staff_uuid UUID := NULL;
    v_has_access BOOLEAN := FALSE;
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_cust RECORD;
    v_cust_name TEXT;
    v_service_title TEXT;
    v_item_label TEXT;
    v_item_details TEXT;
    v_invoice_number TEXT;
    v_duration_months INT;
    v_start_date DATE;
    v_end_date DATE;
    v_maint_interval INT := NULL;
    v_next_maint DATE := NULL;
    v_terms TEXT;
    v_code TEXT;
    v_row public.customer_warranties%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT id, name, tenant_id, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    v_wallet_cfg := COALESCE(v_store.fulfillment_settings->'wallet_pass_config', '{}'::jsonb);
    IF COALESCE((v_wallet_cfg->>'enable_warranty_cards')::boolean, FALSE) IS NOT TRUE THEN
        RETURN jsonb_build_object('success', false, 'error', 'WARRANTY_DISABLED', 'message', 'خدمة بطاقات الضمان غير مفعلة لهذا المتجر');
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN v_effective_token := NULL; END;
    END IF;

    IF public.is_super_admin() OR auth.role() = 'service_role' OR public.is_store_admin(p_store_id) OR public.has_store_access(p_store_id) THEN
        v_has_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
        SELECT s.store_id, s.staff_id INTO v_staff_store_id, v_staff_id_str
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash AND s.store_id = p_store_id
        LIMIT 1;
        IF v_staff_store_id = p_store_id THEN
            v_has_access := TRUE;
            UPDATE public.staff_sessions SET expires_at = v_now + interval '30 days' WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_access THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_STAFF', 'message', 'غير مصرح: إصدار بطاقة الضمان متاح لمدير المتجر أو الكاشير المعتمد فقط');
    END IF;

    v_clean_phone := translate(BTRIM(COALESCE(p_payload->>'customer_phone', '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := COALESCE(
        public.normalize_saudi_phone(v_clean_phone),
        NULLIF(regexp_replace(regexp_replace(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '^(00966|966)', ''), '^0+', ''), '')
    );

    IF v_norm_phone IS NULL OR length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم جوال العميل غير صالح');
    END IF;

    v_service_title := NULLIF(BTRIM(COALESCE(p_payload->>'service_title', '')), '');
    IF v_service_title IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'SERVICE_REQUIRED', 'message', 'اسم الخدمة أو الباقة المشمولة بالضمان مطلوب');
    END IF;

    v_duration_months := GREATEST(1, COALESCE(NULLIF(BTRIM(p_payload->>'duration_months'), '')::int, 12));
    v_start_date := COALESCE(NULLIF(BTRIM(p_payload->>'start_date'), '')::date, CURRENT_DATE);
    v_end_date := (v_start_date + make_interval(months => v_duration_months))::date;

    IF NULLIF(BTRIM(COALESCE(p_payload->>'maintenance_interval_months', '')), '') IS NOT NULL THEN
        v_maint_interval := GREATEST(1, (p_payload->>'maintenance_interval_months')::int);
        v_next_maint := (v_start_date + make_interval(months => v_maint_interval))::date;
    END IF;

    v_item_label := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'item_label', '')), ''), NULLIF(BTRIM(COALESCE(v_wallet_cfg->>'warranty_item_label', '')), ''), 'السيارة ورقم اللوحة');
    v_item_details := NULLIF(BTRIM(COALESCE(p_payload->>'item_details', '')), '');
    v_invoice_number := NULLIF(BTRIM(COALESCE(p_payload->>'invoice_number', '')), '');
    v_terms := NULLIF(BTRIM(COALESCE(p_payload->>'terms_text', '')), '');

    SELECT * INTO v_cust
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_norm_phone
          OR phone = v_clean_phone
          OR phone = '0' || v_norm_phone
          OR RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9)
      )
    FOR UPDATE
    LIMIT 1;

    v_cust_name := COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'customer_name', '')), ''), v_cust.name, 'عميل مميز');

    IF v_cust.id IS NULL THEN
        INSERT INTO public.store_customers (
            store_id, tenant_id, phone, name, wallet_balance, lifetime_xp, visits_count, is_active,
            latest_notification_title, latest_notification_body, latest_notification_at, created_at, updated_at
        ) VALUES (
            p_store_id, v_store.tenant_id, v_norm_phone, v_cust_name, 0, 0, 1, true,
            'تم إصدار بطاقة الضمان الرقمية 🛡️',
            'تم توثيق ضمان (' || v_service_title || ') حتى تاريخ ' || to_char(v_end_date, 'YYYY-MM-DD'),
            v_now, v_now, v_now
        )
        RETURNING * INTO v_cust;
    ELSE
        UPDATE public.store_customers
        SET name = COALESCE(NULLIF(BTRIM(COALESCE(p_payload->>'customer_name', '')), ''), name),
            latest_notification_title = 'تم إصدار بطاقة الضمان الرقمية 🛡️',
            latest_notification_body = 'تم توثيق ضمان (' || v_service_title || ') حتى تاريخ ' || to_char(v_end_date, 'YYYY-MM-DD'),
            latest_notification_at = v_now,
            updated_at = v_now
        WHERE id = v_cust.id
        RETURNING * INTO v_cust;
    END IF;

    IF v_staff_id_str IS NOT NULL AND v_staff_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_staff_uuid FROM public.store_staff WHERE id = v_staff_id_str::uuid LIMIT 1;
    END IF;

    LOOP
        v_code := 'WRN-' || UPPER(SUBSTRING(replace(gen_random_uuid()::text, '-', ''), 1, 6));
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.customer_warranties WHERE warranty_code = v_code);
    END LOOP;

    INSERT INTO public.customer_warranties (
        store_id, tenant_id, customer_id, customer_phone, customer_name, warranty_code,
        service_title, item_label, item_details, invoice_number, duration_months,
        start_date, end_date, maintenance_interval_months, next_maintenance_date,
        terms_text, status, issued_by_staff_id, issued_by_name, created_at, updated_at
    ) VALUES (
        p_store_id, v_store.tenant_id, v_cust.id, v_cust.phone, v_cust_name, v_code,
        v_service_title, v_item_label, v_item_details, v_invoice_number, v_duration_months,
        v_start_date, v_end_date, v_maint_interval, v_next_maint,
        v_terms, 'ACTIVE', v_staff_uuid, COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'إدارة المتجر'), v_now, v_now
    )
    RETURNING * INTO v_row;

    RETURN jsonb_build_object('success', true, 'warranty', to_jsonb(v_row));
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_store_warranties_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text,
    p_search text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_access BOOLEAN := FALSE;
    v_q TEXT := NULLIF(BTRIM(COALESCE(p_search, '')), '');
    v_rows JSONB := '[]'::jsonb;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN v_effective_token := NULL; END;
    END IF;

    IF public.is_super_admin() OR auth.role() = 'service_role' OR public.is_store_admin(p_store_id) OR public.has_store_access(p_store_id) THEN
        v_has_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
        SELECT s.store_id INTO v_staff_store_id FROM public.staff_sessions s WHERE s.token_hash = v_token_hash AND s.store_id = p_store_id LIMIT 1;
        IF v_staff_store_id = p_store_id THEN
            v_has_access := TRUE;
            UPDATE public.staff_sessions SET expires_at = v_now + interval '30 days' WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_access THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_STAFF', 'message', 'غير مصرح بعرض سجل الضمانات');
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT id, store_id, customer_id, customer_phone, customer_name, warranty_code,
               service_title, item_label, item_details, invoice_number, duration_months,
               start_date, end_date, maintenance_interval_months, next_maintenance_date,
               maintenance_logs, terms_text,
               CASE WHEN status = 'ACTIVE' AND end_date < CURRENT_DATE THEN 'EXPIRED' ELSE status END AS status,
               issued_by_name, created_at
        FROM public.customer_warranties
        WHERE store_id = p_store_id
          AND (
              v_q IS NULL
              OR customer_phone ILIKE '%' || v_q || '%'
              OR COALESCE(customer_name, '') ILIKE '%' || v_q || '%'
              OR warranty_code ILIKE '%' || v_q || '%'
              OR service_title ILIKE '%' || v_q || '%'
              OR COALESCE(item_details, '') ILIKE '%' || v_q || '%'
              OR COALESCE(invoice_number, '') ILIKE '%' || v_q || '%'
          )
        ORDER BY created_at DESC
        LIMIT 150
    ) t;

    RETURN jsonb_build_object('success', true, 'warranties', v_rows);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_customer_warranties_public(
    p_store_id uuid,
    p_phone text DEFAULT NULL::text,
    p_warranty_code text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_code TEXT := UPPER(NULLIF(BTRIM(COALESCE(p_warranty_code, '')), ''));
    v_clean_phone TEXT := translate(BTRIM(COALESCE(p_phone, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone TEXT;
    v_rows JSONB := '[]'::jsonb;
BEGIN
    PERFORM public.assert_platform_active();

    v_norm_phone := regexp_replace(v_clean_phone, '[^0-9]', '', 'g');

    IF v_clean_code IS NULL AND length(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object('success', false, 'error', 'MISSING_CRITERIA', 'message', 'يرجى تحديد رقم الجوال أو رمز الضمان');
    END IF;

    SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT id, store_id, customer_id, customer_phone, customer_name, warranty_code,
               service_title, item_label, item_details, invoice_number, duration_months,
               start_date, end_date, maintenance_interval_months, next_maintenance_date,
               maintenance_logs, terms_text,
               CASE WHEN status = 'ACTIVE' AND end_date < CURRENT_DATE THEN 'EXPIRED' ELSE status END AS status,
               issued_by_name, created_at
        FROM public.customer_warranties
        WHERE store_id = p_store_id
          AND (
              (v_clean_code IS NOT NULL AND UPPER(warranty_code) = v_clean_code)
              OR (v_clean_code IS NULL AND length(v_norm_phone) >= 8 AND RIGHT(regexp_replace(customer_phone, '[^0-9]', '', 'g'), 9) = RIGHT(v_norm_phone, 9))
          )
        ORDER BY created_at DESC
        LIMIT 30
    ) t;

    RETURN jsonb_build_object('success', true, 'warranties', v_rows);
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_warranty_maintenance_secure(
    p_warranty_id uuid,
    p_notes text,
    p_staff_token text DEFAULT NULL::text,
    p_staff_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_row public.customer_warranties%ROWTYPE;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_access BOOLEAN := FALSE;
    v_next_maint DATE;
    v_entry JSONB;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_row FROM public.customer_warranties WHERE id = p_warranty_id FOR UPDATE;
    IF v_row.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'WARRANTY_NOT_FOUND', 'message', 'بطاقة الضمان غير موجودة');
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN v_effective_token := NULL; END;
    END IF;

    IF public.is_super_admin() OR auth.role() = 'service_role' OR public.is_store_admin(v_row.store_id) OR public.has_store_access(v_row.store_id) THEN
        v_has_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
        SELECT s.store_id INTO v_staff_store_id FROM public.staff_sessions s WHERE s.token_hash = v_token_hash AND s.store_id = v_row.store_id LIMIT 1;
        IF v_staff_store_id = v_row.store_id THEN
            v_has_access := TRUE;
            UPDATE public.staff_sessions SET expires_at = v_now + interval '30 days' WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_access THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_STAFF', 'message', 'غير مصرح بتوثيق صيانة الضمان');
    END IF;

    v_entry := jsonb_build_object(
        'date', to_char(CURRENT_DATE, 'YYYY-MM-DD'),
        'notes', COALESCE(NULLIF(BTRIM(p_notes), ''), 'فحص وصيانة دورية للضمان'),
        'staff_name', COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'فني المتجر')
    );

    v_next_maint := CASE
        WHEN COALESCE(v_row.maintenance_interval_months, 0) > 0
            THEN (CURRENT_DATE + make_interval(months => v_row.maintenance_interval_months))::date
        ELSE v_row.next_maintenance_date
    END;

    UPDATE public.customer_warranties
    SET maintenance_logs = COALESCE(maintenance_logs, '[]'::jsonb) || jsonb_build_array(v_entry),
        next_maintenance_date = v_next_maint,
        updated_at = v_now
    WHERE id = v_row.id
    RETURNING * INTO v_row;

    IF v_row.customer_id IS NOT NULL THEN
        UPDATE public.store_customers
        SET latest_notification_title = 'تم توثيق صيانة الضمان ✓',
            latest_notification_body = 'تم تسجيل الصيانة الدورية لضمان (' || v_row.service_title || ') بنجاح.',
            latest_notification_at = v_now,
            updated_at = v_now
        WHERE id = v_row.customer_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'warranty', to_jsonb(v_row));
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_warranty_secure(
    p_warranty_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_row public.customer_warranties%ROWTYPE;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    PERFORM public.assert_platform_active();

    SELECT * INTO v_row FROM public.customer_warranties WHERE id = p_warranty_id FOR UPDATE;
    IF v_row.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'WARRANTY_NOT_FOUND', 'message', 'بطاقة الضمان غير موجودة');
    END IF;

    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
        EXCEPTION WHEN OTHERS THEN v_effective_token := NULL; END;
    END IF;

    IF public.is_super_admin() OR auth.role() = 'service_role' OR public.is_store_admin(v_row.store_id) OR public.has_valid_staff_access(v_row.store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    ELSIF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
        SELECT s.store_id INTO v_staff_store_id FROM public.staff_sessions s WHERE s.token_hash = v_token_hash AND s.store_id = v_row.store_id AND s.role IN ('admin', 'owner', 'manager') LIMIT 1;
        IF v_staff_store_id = v_row.store_id THEN
            v_has_admin_access := TRUE;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED_ADMIN', 'message', 'غير مصرح: إلغاء الضمان متاح لمدير المتجر فقط');
    END IF;

    UPDATE public.customer_warranties
    SET status = 'VOIDED',
        updated_at = v_now
    WHERE id = v_row.id
    RETURNING * INTO v_row;

    RETURN jsonb_build_object('success', true, 'warranty', to_jsonb(v_row));
END;
$function$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_warranties;
EXCEPTION
    WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_referrals;
EXCEPTION
    WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

GRANT EXECUTE ON FUNCTION public.get_or_create_customer_referral_profile(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_customer_referral_public(uuid, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_referrals_secure(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.issue_customer_warranty_secure(uuid, jsonb, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_store_warranties_secure(uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_customer_warranties_public(uuid, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_warranty_maintenance_secure(uuid, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.void_warranty_secure(uuid, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

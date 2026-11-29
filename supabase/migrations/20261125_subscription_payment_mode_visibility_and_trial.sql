-- ==============================================================================
-- 20261125_subscription_payment_mode_visibility_and_trial.sql
-- 1. Tenant-scoped subscription payment mode ('online' vs 'whatsapp_transfer'),
--    visibility flags (show_plans_on_landing, show_plans_in_store_admin),
--    and configurable default trial days (0..30, default 7)
-- 2. Flexible manual trial period (0..30 days, default 7) + partner attribution
--    in create_store_concierge_onboarding
-- 3. Partner-aware super_admin_manual_activate_subscription with strict auth
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Tenant-scoped Payment Gateway & Subscription Visibility RPCs
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_platform_payment_gateway_config();
DROP FUNCTION IF EXISTS public.get_platform_payment_gateway_config(TEXT);
DROP FUNCTION IF EXISTS public.update_platform_payment_gateway_config(JSONB);
DROP FUNCTION IF EXISTS public.update_platform_payment_gateway_config(JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.get_platform_payment_gateway_config(p_host TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_host TEXT;
    v_tenant RECORD;
    v_tenant_id TEXT := 'radar';
    v_tenant_name TEXT := 'رادار';
    v_tenant_whatsapp TEXT := '966500000000';
    v_val JSONB;
    v_is_admin BOOLEAN := false;
    v_mode TEXT;
    v_trial_days INTEGER;
    v_bank_details JSONB;
BEGIN
    v_is_admin := (
        public.is_super_admin()
        OR COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'tenant_admin'
        OR auth.role() = 'service_role'
        OR current_user = 'postgres'
    );

    -- Resolve tenant from p_host (domain, slug, or id)
    IF p_host IS NOT NULL AND TRIM(p_host) <> '' THEN
        v_clean_host := LOWER(TRIM(p_host));
        v_clean_host := REGEXP_REPLACE(v_clean_host, '^https?://', '');
        IF v_clean_host LIKE '%:%' THEN
            v_clean_host := SPLIT_PART(v_clean_host, ':', 1);
        END IF;
        v_clean_host := REGEXP_REPLACE(v_clean_host, '^www\.', '');

        IF v_clean_host <> '' AND v_clean_host <> 'localhost' AND v_clean_host <> '127.0.0.1' THEN
            SELECT * INTO v_tenant
            FROM public.tenants
            WHERE status = 'active'
              AND (
                  REGEXP_REPLACE(LOWER(COALESCE(custom_domain, '')), '^www\.', '') = v_clean_host
                  OR LOWER(slug) = v_clean_host
                  OR LOWER(id) = v_clean_host
              )
            LIMIT 1;

            IF v_tenant.id IS NULL THEN
                SELECT * INTO v_tenant
                FROM public.tenants
                WHERE status = 'active'
                  AND (
                      v_clean_host LIKE '%' || LOWER(slug) || '%'
                      OR v_clean_host LIKE '%' || LOWER(id) || '%'
                  )
                LIMIT 1;
            END IF;
        END IF;
    END IF;

    IF v_tenant.id IS NULL THEN
        SELECT * INTO v_tenant FROM public.tenants WHERE id = 'radar' LIMIT 1;
    END IF;

    IF v_tenant.id IS NOT NULL THEN
        v_tenant_id := v_tenant.id;
        v_tenant_name := COALESCE(NULLIF(TRIM(v_tenant.name), ''), v_tenant.id);
        v_tenant_whatsapp := COALESCE(NULLIF(TRIM(v_tenant.support_whatsapp), ''), '966500000000');
    END IF;

    SELECT value INTO v_val
    FROM public.platform_system_config
    WHERE key = 'platform_payment_gateway:' || v_tenant_id
    LIMIT 1;

    IF v_val IS NULL AND v_tenant_id = 'radar' THEN
        SELECT value INTO v_val
        FROM public.platform_system_config
        WHERE key = 'platform_payment_gateway'
        LIMIT 1;
    END IF;

    v_val := COALESCE(v_val, '{}'::jsonb);

    v_mode := LOWER(TRIM(COALESCE(v_val->>'subscription_payment_mode', 'online')));
    IF v_mode NOT IN ('online', 'whatsapp_transfer') THEN
        v_mode := 'online';
    END IF;

    v_trial_days := COALESCE((v_val->>'default_trial_days')::integer, 7);
    v_trial_days := LEAST(30, GREATEST(0, v_trial_days));

    v_bank_details := COALESCE(
        v_val->'bank_details',
        jsonb_build_object(
            'bank_name', 'مصرف الراجحي',
            'account_name', v_tenant_name,
            'iban', ''
        )
    );

    RETURN jsonb_build_object(
        'tenant_id', v_tenant_id,
        'enabled', COALESCE((v_val->>'enabled')::boolean, true),
        'provider', COALESCE(NULLIF(TRIM(v_val->>'provider'), ''), 'sandbox'),
        'mode', COALESCE(NULLIF(TRIM(v_val->>'mode'), ''), 'sandbox'),
        'public_key', COALESCE(v_val->>'public_key', ''),
        'secret_key', CASE WHEN v_is_admin THEN COALESCE(v_val->>'secret_key', '') ELSE '' END,
        'allow_cash', COALESCE((v_val->>'allow_cash')::boolean, true),
        'allow_bank_transfer', COALESCE((v_val->>'allow_bank_transfer')::boolean, true),
        'bank_details', v_bank_details,
        'subscription_payment_mode', v_mode,
        'subscription_whatsapp', COALESCE(NULLIF(TRIM(v_val->>'subscription_whatsapp'), ''), v_tenant_whatsapp),
        'show_plans_on_landing', COALESCE((v_val->>'show_plans_on_landing')::boolean, true),
        'show_plans_in_store_admin', COALESCE((v_val->>'show_plans_in_store_admin')::boolean, true),
        'default_trial_days', v_trial_days,
        'updated_at', COALESCE(v_val->>'updated_at', now()::text)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_platform_payment_gateway_config(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_platform_payment_gateway_config(
    p_config JSONB,
    p_tenant_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_super BOOLEAN;
    v_role TEXT;
    v_tenant_id TEXT;
    v_mode TEXT;
    v_trial_days INTEGER;
    v_clean_config JSONB;
    v_tenant_name TEXT := 'رادار';
BEGIN
    v_is_super := public.is_super_admin();
    v_role := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');

    IF NOT (v_is_super OR v_role = 'tenant_admin' OR auth.role() = 'service_role' OR current_user = 'postgres') THEN
        RAISE EXCEPTION 'Unauthorized: صلاحية تعديل إعدادات الدفع والاشتراكات محصورة بمالك المنصة أو مدير الوكالة';
    END IF;

    IF v_role = 'tenant_admin' AND NOT v_is_super THEN
        v_tenant_id := LOWER(NULLIF(TRIM(auth.jwt() -> 'app_metadata' ->> 'tenant_id'), ''));
    ELSE
        v_tenant_id := LOWER(COALESCE(NULLIF(TRIM(p_tenant_id), ''), public.current_tenant_id(), 'radar'));
    END IF;

    IF v_tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = v_tenant_id) THEN
        RAISE EXCEPTION 'الوكيل غير موجود: %', COALESCE(v_tenant_id, 'NULL');
    END IF;

    SELECT COALESCE(NULLIF(TRIM(name), ''), id) INTO v_tenant_name
    FROM public.tenants WHERE id = v_tenant_id LIMIT 1;

    v_mode := LOWER(TRIM(COALESCE(p_config->>'subscription_payment_mode', 'online')));
    IF v_mode NOT IN ('online', 'whatsapp_transfer') THEN
        RAISE EXCEPTION 'طريقة دفع الاشتراكات غير صالحة (المسموح: online أو whatsapp_transfer)';
    END IF;

    v_trial_days := COALESCE((p_config->>'default_trial_days')::integer, 7);
    IF v_trial_days < 0 OR v_trial_days > 30 THEN
        RAISE EXCEPTION 'المدة المجانية الافتراضية يجب أن تكون بين 0 و 30 يوماً';
    END IF;

    v_clean_config := COALESCE(p_config, '{}'::jsonb) || jsonb_build_object(
        'tenant_id', v_tenant_id,
        'subscription_payment_mode', v_mode,
        'show_plans_on_landing', COALESCE((p_config->>'show_plans_on_landing')::boolean, true),
        'show_plans_in_store_admin', COALESCE((p_config->>'show_plans_in_store_admin')::boolean, true),
        'default_trial_days', v_trial_days,
        'updated_at', now()
    );

    INSERT INTO public.platform_system_config (key, platform_status, value, updated_at)
    VALUES ('platform_payment_gateway:' || v_tenant_id, 'active', v_clean_config, now())
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, updated_at = now();

    -- Keep legacy key synced for radar backward compatibility
    IF v_tenant_id = 'radar' THEN
        INSERT INTO public.platform_system_config (key, platform_status, value, updated_at)
        VALUES ('platform_payment_gateway', 'active', v_clean_config, now())
        ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value, updated_at = now();
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_id', v_tenant_id,
        'config', v_clean_config,
        'message', 'تم حفظ إعدادات بوابات الدفع وظهور الباقات لـ ' || v_tenant_name || ' بنجاح'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.update_platform_payment_gateway_config(JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_platform_payment_gateway_config(JSONB, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2️⃣ Update Default Trial Period on New Stores & Plans (14 -> 7 days, new rows only)
-- ------------------------------------------------------------------------------
ALTER TABLE public.stores ALTER COLUMN trial_end_date SET DEFAULT (now() + interval '7 days');
ALTER TABLE public.billing_plans ALTER COLUMN trial_days SET DEFAULT 7;

-- Update update_billing_plan_atomic default for p_trial_days to 7 (preserving all args)
CREATE OR REPLACE FUNCTION public.update_billing_plan_atomic(
    p_plan_id text,
    p_name text,
    p_description text DEFAULT NULL::text,
    p_amount numeric DEFAULT NULL::numeric,
    p_monthly_amount numeric DEFAULT NULL::numeric,
    p_yearly_amount numeric DEFAULT NULL::numeric,
    p_extra_branch_price numeric DEFAULT NULL::numeric,
    p_extra_branch_yearly_price numeric DEFAULT NULL::numeric,
    p_tier_level integer DEFAULT NULL::integer,
    p_badge_text text DEFAULT NULL::text,
    p_cumulative_note text DEFAULT NULL::text,
    p_trial_days integer DEFAULT 7,
    p_features jsonb DEFAULT '[]'::jsonb,
    p_features_list jsonb DEFAULT '[]'::jsonb,
    p_duration_months integer DEFAULT 1,
    p_active boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_plan record;
    v_clean_months integer;
    v_interval text;
    v_is_uuid boolean;
    v_m_amount numeric;
    v_y_amount numeric;
    v_feats jsonb;
BEGIN
    IF NOT (public.is_super_admin() OR auth.role() = 'service_role' OR current_user = 'postgres') THEN
        RAISE EXCEPTION 'Unauthorized: Only platform Super Admin can modify billing plans';
    END IF;

    v_m_amount := COALESCE(p_monthly_amount, p_amount);
    v_y_amount := COALESCE(p_yearly_amount, CASE WHEN v_m_amount IS NOT NULL THEN v_m_amount * 10 ELSE NULL END);
    v_clean_months := GREATEST(1, COALESCE(p_duration_months, 1));
    v_interval := CASE WHEN v_clean_months = 12 THEN 'YEARLY' ELSE 'MONTHLY' END;
    v_is_uuid := p_plan_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    IF p_features_list IS NOT NULL AND jsonb_typeof(p_features_list) = 'array' AND jsonb_array_length(p_features_list) > 0 THEN
        v_feats := p_features_list;
    ELSIF p_features IS NOT NULL AND jsonb_typeof(p_features) = 'array' AND jsonb_array_length(p_features) > 0 THEN
        v_feats := p_features;
    ELSE
        v_feats := NULL;
    END IF;

    IF v_is_uuid THEN
        UPDATE public.billing_plans
        SET
            name = COALESCE(NULLIF(TRIM(p_name), ''), name),
            description = COALESCE(p_description, description),
            amount = COALESCE(v_m_amount, amount),
            monthly_amount = COALESCE(v_m_amount, monthly_amount),
            yearly_amount = COALESCE(v_y_amount, yearly_amount),
            extra_branch_price = COALESCE(p_extra_branch_price, extra_branch_price),
            extra_branch_yearly_price = COALESCE(p_extra_branch_yearly_price, extra_branch_yearly_price),
            tier_level = COALESCE(p_tier_level, tier_level),
            badge_text = p_badge_text,
            cumulative_note = p_cumulative_note,
            billing_interval = v_interval,
            trial_days = COALESCE(p_trial_days, trial_days),
            active = COALESCE(p_active, active),
            features_list = COALESCE(v_feats, features_list),
            metadata = jsonb_set(
                jsonb_set(COALESCE(metadata, '{}'::jsonb), '{duration_months}', to_jsonb(v_clean_months)),
                '{features}',
                COALESCE(v_feats, metadata->'features', '[]'::jsonb)
            ),
            updated_at = NOW()
        WHERE id = p_plan_id::uuid
        RETURNING * INTO v_plan;
    ELSE
        UPDATE public.billing_plans
        SET
            name = COALESCE(NULLIF(TRIM(p_name), ''), name),
            description = COALESCE(p_description, description),
            amount = COALESCE(v_m_amount, amount),
            monthly_amount = COALESCE(v_m_amount, monthly_amount),
            yearly_amount = COALESCE(v_y_amount, yearly_amount),
            extra_branch_price = COALESCE(p_extra_branch_price, extra_branch_price),
            extra_branch_yearly_price = COALESCE(p_extra_branch_yearly_price, extra_branch_yearly_price),
            tier_level = COALESCE(p_tier_level, tier_level),
            badge_text = p_badge_text,
            cumulative_note = p_cumulative_note,
            billing_interval = v_interval,
            trial_days = COALESCE(p_trial_days, trial_days),
            active = COALESCE(p_active, active),
            features_list = COALESCE(v_feats, features_list),
            metadata = jsonb_set(
                jsonb_set(COALESCE(metadata, '{}'::jsonb), '{duration_months}', to_jsonb(v_clean_months)),
                '{features}',
                COALESCE(v_feats, metadata->'features', '[]'::jsonb)
            ),
            updated_at = NOW()
        WHERE code = p_plan_id
        RETURNING * INTO v_plan;
    END IF;

    IF v_plan.id IS NULL THEN
        RAISE EXCEPTION 'Billing plan not found with ID/code: %', p_plan_id;
    END IF;

    RETURN to_jsonb(v_plan);
END;
$$;

-- ------------------------------------------------------------------------------
-- 3️⃣ Flexible Manual Trial (0..30 days, default 7) + Partner Linking on Store Founding
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_store_concierge_onboarding(
    text, text, text, text, text, numeric, text, text, text, text, text
);

CREATE OR REPLACE FUNCTION public.create_store_concierge_onboarding(
    p_name text,
    p_slug text,
    p_logo_url text DEFAULT NULL::text,
    p_primary_color text DEFAULT '#0F172A'::text,
    p_secondary_color text DEFAULT '#F59E0B'::text,
    p_points_per_riyal numeric DEFAULT 1.0,
    p_manager_name text DEFAULT 'المدير العام'::text,
    p_manager_contact text DEFAULT '0500000000'::text,
    p_manager_pin text DEFAULT '9999'::text,
    p_tenant_id text DEFAULT NULL::text,
    p_custom_domain text DEFAULT NULL::text,
    p_trial_days integer DEFAULT 7,
    p_partner_id uuid DEFAULT NULL::uuid,
    p_referral_code text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_tenant_id text;
    v_clean_slug text;
    v_store RECORD;
    v_staff RECORD;
    v_points numeric;
    v_trial_days integer;
    v_now timestamptz := now();
    v_trial_end timestamptz;
    v_sub_active boolean;
    v_lifecycle text;
    v_partner_id uuid := NULL;
    v_referral_code text := NULL;
    v_partner RECORD;
BEGIN
    -- 1. Validate Tenant
    IF (auth.jwt() -> 'app_metadata' ->> 'role') = 'tenant_admin' THEN
        v_tenant_id := COALESCE(
            NULLIF(TRIM(auth.jwt() -> 'app_metadata' ->> 'tenant_id'), ''),
            NULLIF(TRIM(auth.jwt() -> 'user_metadata' ->> 'tenant_id'), ''),
            'radar'
        );
    ELSE
        IF p_tenant_id IS NOT NULL AND TRIM(p_tenant_id) <> '' THEN
            SELECT id INTO v_tenant_id FROM public.tenants WHERE id = TRIM(p_tenant_id) AND status = 'active';
        END IF;

        IF v_tenant_id IS NULL THEN
            v_tenant_id := public.current_tenant_id();
        END IF;

        IF v_tenant_id IS NULL OR TRIM(v_tenant_id) = '' THEN
            v_tenant_id := 'radar';
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = v_tenant_id) THEN
        v_tenant_id := 'radar';
    END IF;

    v_points := COALESCE(p_points_per_riyal, 1.0);
    IF v_points < 1 THEN
        RAISE EXCEPTION 'معامل النقاط يجب أن يكون 1 أو أكثر (القيمة المدخلة: %)', v_points;
    END IF;

    v_trial_days := COALESCE(p_trial_days, 7);
    IF v_trial_days < 0 OR v_trial_days > 30 THEN
        RAISE EXCEPTION 'مدة التجربة المجانية يجب أن تكون بين 0 و 30 يوماً (القيمة المدخلة: %)', v_trial_days;
    END IF;

    IF v_trial_days = 0 THEN
        v_trial_end := v_now;
        v_sub_active := false;
        v_lifecycle := 'بانتظار التفعيل';
    ELSE
        v_trial_end := v_now + make_interval(days => v_trial_days);
        v_sub_active := true;
        v_lifecycle := 'تم التأسيس';
    END IF;

    -- Resolve optional Partner / Marketer attribution
    IF p_partner_id IS NOT NULL THEN
        SELECT id, referral_code, slug INTO v_partner
        FROM public.partner_accounts
        WHERE id = p_partner_id
        LIMIT 1;
        IF FOUND THEN
            v_partner_id := v_partner.id;
            v_referral_code := COALESCE(NULLIF(TRIM(p_referral_code), ''), v_partner.referral_code, v_partner.slug);
        END IF;
    ELSIF p_referral_code IS NOT NULL AND TRIM(p_referral_code) <> '' THEN
        SELECT id, referral_code, slug INTO v_partner
        FROM public.partner_accounts
        WHERE (LOWER(COALESCE(referral_code, '')) = LOWER(TRIM(p_referral_code))
           OR LOWER(COALESCE(slug, '')) = LOWER(TRIM(p_referral_code)))
        ORDER BY (CASE WHEN tenant_id = v_tenant_id THEN 0 ELSE 1 END), created_at DESC
        LIMIT 1;
        IF FOUND THEN
            v_partner_id := v_partner.id;
            v_referral_code := COALESCE(v_partner.referral_code, TRIM(p_referral_code));
        ELSE
            v_referral_code := TRIM(p_referral_code);
        END IF;
    END IF;

    v_clean_slug := LOWER(TRIM(p_slug));

    -- 2. Insert into stores WITH STRICT TRIAL & OPTIONAL PARTNER DEFAULTS
    INSERT INTO public.stores (
        tenant_id,
        name,
        slug,
        custom_domain,
        logo_url,
        primary_color,
        secondary_color,
        points_per_riyal,
        manager_name,
        manager_contact,
        partner_id,
        referral_code,
        subscription_active,
        status,
        subscription_status,
        setup_fee_paid,
        subscription_plan,
        subscription_plan_id,
        plan_code,
        renewal_amount,
        trial_start_date,
        trial_end_date,
        subscription_end_date,
        lifecycle_stage,
        is_active
    )
    VALUES (
        v_tenant_id,
        p_name,
        v_clean_slug,
        p_custom_domain,
        p_logo_url,
        COALESCE(p_primary_color, '#0F172A'),
        COALESCE(p_secondary_color, '#F59E0B'),
        v_points,
        p_manager_name,
        p_manager_contact,
        v_partner_id,
        v_referral_code,
        v_sub_active,
        'trial',
        'trial',
        false,
        'trial',
        NULL,
        NULL,
        0.00,
        v_now,
        v_trial_end,
        v_trial_end,
        v_lifecycle,
        true
    )
    ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        tenant_id = v_tenant_id,
        custom_domain = COALESCE(EXCLUDED.custom_domain, stores.custom_domain),
        logo_url = COALESCE(EXCLUDED.logo_url, stores.logo_url),
        manager_name = EXCLUDED.manager_name,
        manager_contact = EXCLUDED.manager_contact,
        partner_id = COALESCE(EXCLUDED.partner_id, stores.partner_id),
        referral_code = COALESCE(EXCLUDED.referral_code, stores.referral_code),
        primary_color = EXCLUDED.primary_color,
        secondary_color = EXCLUDED.secondary_color,
        points_per_riyal = EXCLUDED.points_per_riyal,
        updated_at = now()
    RETURNING * INTO v_store;

    -- 3. Insert Store Staff
    INSERT INTO public.store_staff (
        tenant_id,
        store_id,
        name,
        phone,
        role,
        pin_code,
        is_active,
        can_manual_input_phone
    )
    VALUES (
        v_tenant_id,
        v_store.id,
        COALESCE(p_manager_name, 'المدير العام'),
        COALESCE(p_manager_contact, '0500000000'),
        'admin',
        COALESCE(p_manager_pin, '9999'),
        true,
        true
    )
    RETURNING * INTO v_staff;

    -- 4. Insert Store Wallets
    INSERT INTO public.store_wallets (
        tenant_id,
        store_id,
        sms_quota,
        wa_quota,
        cashier_limit
    )
    VALUES (
        v_tenant_id,
        v_store.id,
        500,
        200,
        2
    )
    ON CONFLICT (store_id) DO UPDATE SET
        tenant_id = v_tenant_id;

    -- 5. Insert Default Tiers
    INSERT INTO public.tiers (
        tenant_id,
        store_id,
        tier_name,
        required_xp,
        badge_color
    )
    VALUES
        (v_tenant_id, v_store.id, 'ضيف (Guest)', 0, '#94A3B8'),
        (v_tenant_id, v_store.id, 'Insider مميز', 150, '#3B82F6'),
        (v_tenant_id, v_store.id, 'VIP Gold', 500, '#F59E0B'),
        (v_tenant_id, v_store.id, 'Black Elite 👑', 1200, '#10B981')
    ON CONFLICT (store_id, tier_name) DO NOTHING;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_id', v_tenant_id,
        'trial_days', v_trial_days,
        'store', row_to_json(v_store),
        'manager', row_to_json(v_staff),
        'portal_url', '/?store=' || v_store.slug
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_store_concierge_onboarding(
    text, text, text, text, text, numeric, text, text, text, text, text, integer, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_store_concierge_onboarding(
    text, text, text, text, text, numeric, text, text, text, text, text, integer, uuid, text
) TO authenticated, service_role;

-- Update check_store_trial_eligibility default from 14 to tenant config / 7 days
CREATE OR REPLACE FUNCTION public.check_store_trial_eligibility(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_store RECORD;
    v_has_previous_trial BOOLEAN;
    v_cfg JSONB;
    v_default_days INTEGER := 7;
BEGIN
    SELECT id, tenant_id INTO v_store FROM public.stores WHERE id = p_store_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('eligible', false, 'code', 'STORE_NOT_FOUND', 'error', 'المتجر غير موجود');
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.merchant_subscriptions
        WHERE store_id = p_store_id AND (trial_started_at IS NOT NULL OR status = 'TRIALING')
    ) INTO v_has_previous_trial;

    IF v_has_previous_trial THEN
        RETURN jsonb_build_object(
            'eligible', false,
            'code', 'TRIAL_ALREADY_CONSUMED',
            'error', 'لقد تم استهلاك الفترة التجريبية لهذا المتجر مسبقاً'
        );
    END IF;

    SELECT value INTO v_cfg
    FROM public.platform_system_config
    WHERE key = 'platform_payment_gateway:' || COALESCE(v_store.tenant_id, 'radar')
    LIMIT 1;

    IF v_cfg IS NOT NULL AND (v_cfg->>'default_trial_days') IS NOT NULL THEN
        v_default_days := LEAST(30, GREATEST(0, (v_cfg->>'default_trial_days')::integer));
    END IF;

    IF v_default_days = 0 THEN
        RETURN jsonb_build_object(
            'eligible', false,
            'trial_days', 0,
            'code', 'NO_DEFAULT_TRIAL',
            'error', 'التفعيل المجاني التلقائي معطل حالياً — يرجى اختيار باقة للاشتراك'
        );
    END IF;

    RETURN jsonb_build_object(
        'eligible', true,
        'trial_days', v_default_days,
        'message', 'المتجر مؤهل لبدء التجربة المجانية لمدة ' || v_default_days || ' أيام'
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4️⃣ Partner-aware Manual Subscription Activation (Cash / Bank Transfer)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.super_admin_manual_activate_subscription(UUID, INTEGER, NUMERIC, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.super_admin_manual_activate_subscription(UUID, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.super_admin_manual_activate_subscription(
    p_store_id UUID,
    p_duration_months INTEGER DEFAULT 1,
    p_amount NUMERIC DEFAULT 0,
    p_payment_method TEXT DEFAULT 'cash',
    p_plan_id TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_partner_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_super BOOLEAN;
    v_role TEXT;
    v_store RECORD;
    v_partner RECORD;
    v_clean_method TEXT := lower(trim(COALESCE(p_payment_method, 'cash')));
    v_gw_payment_id TEXT;
    v_months INTEGER := GREATEST(1, COALESCE(p_duration_months, 1));
    v_invoice_type TEXT;
    v_res JSONB;
BEGIN
    v_is_super := public.is_super_admin();
    v_role := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');

    IF NOT (v_is_super OR v_role = 'tenant_admin' OR auth.role() = 'service_role' OR current_user = 'postgres') THEN
        RAISE EXCEPTION 'Unauthorized: صلاحية التفعيل اليدوي محصورة بمالك المنصة أو مدير الوكالة';
    END IF;

    SELECT id, setup_fee_paid, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'المتجر غير موجود');
    END IF;

    -- Link Partner / Marketer BEFORE running process_store_payment_atomic so commission is attributed atomically
    IF p_partner_id IS NOT NULL THEN
        SELECT id, referral_code, slug INTO v_partner
        FROM public.partner_accounts
        WHERE id = p_partner_id
        LIMIT 1;

        IF FOUND THEN
            UPDATE public.stores
            SET
                partner_id = v_partner.id,
                referral_code = COALESCE(NULLIF(TRIM(referral_code), ''), v_partner.referral_code, v_partner.slug),
                updated_at = now()
            WHERE id = p_store_id;
        END IF;
    END IF;

    IF v_clean_method NOT IN ('cash', 'bank_transfer', 'cheque', 'other') THEN
        v_clean_method := 'cash';
    END IF;

    v_gw_payment_id := 'manual_' || v_clean_method || '_' || floor(extract(epoch from now()))::text;
    v_invoice_type := CASE WHEN COALESCE(v_store.setup_fee_paid, false) = false THEN 'setup' ELSE 'renewal' END;

    v_res := public.process_store_payment_atomic(
        p_store_id => p_store_id,
        p_invoice_type => v_invoice_type,
        p_amount => COALESCE(p_amount, 0),
        p_payment_method => v_clean_method,
        p_gateway => 'manual',
        p_gateway_payment_id => v_gw_payment_id,
        p_plan_id => p_plan_id,
        p_plan_code => NULL,
        p_plan_name => NULL,
        p_duration_months => v_months,
        p_vat_rate => 0.00,
        p_gateway_fee => 0.00
    );

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.super_admin_manual_activate_subscription(UUID, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_manual_activate_subscription(UUID, INTEGER, NUMERIC, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

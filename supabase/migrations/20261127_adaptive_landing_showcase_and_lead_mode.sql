-- ==============================================================================
-- 20261127_adaptive_landing_showcase_and_lead_mode.sql
-- Adaptive Landing Page & Phased Agency Showcase:
--   1. merchant_leads.requested_mode ('loyalty' | 'pos' | 'full')
--   2. get_platform_payment_gateway_config: returns sovereign tenant ceiling +
--      agency landing_showcase_mode + effective_landing_mode + teaser toggle
--   3. update_platform_payment_gateway_config: validates & clamps showcase mode
--      against sovereign ceiling (with hardened session_user check)
--   4. submit_merchant_lead_rpc: records requested_mode clamped to ceiling
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Track which mode/phase the merchant registered under
-- ------------------------------------------------------------------------------
ALTER TABLE public.merchant_leads
    ADD COLUMN IF NOT EXISTS requested_mode TEXT DEFAULT 'full';

-- ------------------------------------------------------------------------------
-- 2️⃣ Update get_platform_payment_gateway_config (preserve exact signature)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_platform_payment_gateway_config(p_host text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_host TEXT;
    v_tenant RECORD;
    v_tenant_id TEXT := 'radar';
    v_tenant_name TEXT := 'رادار';
    v_tenant_whatsapp TEXT := '966500000000';
    v_operating_mode TEXT := 'full';
    v_allowed_modules JSONB;
    v_can_loyalty BOOLEAN := true;
    v_can_pos BOOLEAN := true;
    v_val JSONB;
    v_is_admin BOOLEAN := false;
    v_mode TEXT;
    v_trial_days INTEGER;
    v_bank_details JSONB;
    v_showcase_mode TEXT := 'auto';
    v_effective_landing_mode TEXT := 'full';
    v_show_teaser BOOLEAN := false;
BEGIN
    v_is_admin := (
        public.is_super_admin()
        OR COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'tenant_admin'
        OR auth.role() = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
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
        v_operating_mode := COALESCE(NULLIF(LOWER(TRIM(v_tenant.operating_mode)), ''), 'full');
        v_allowed_modules := public.resolve_tenant_allowed_modules(v_operating_mode, v_tenant.allowed_modules);
    ELSE
        v_allowed_modules := public.resolve_tenant_allowed_modules('full', NULL);
    END IF;

    v_can_loyalty := COALESCE((v_allowed_modules->>'loyalty')::boolean, true);
    v_can_pos := COALESCE((v_allowed_modules->>'pos')::boolean, true);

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

    v_showcase_mode := LOWER(TRIM(COALESCE(v_val->>'landing_showcase_mode', 'auto')));
    IF v_showcase_mode NOT IN ('auto', 'loyalty', 'pos', 'full') THEN
        v_showcase_mode := 'auto';
    END IF;

    -- Sovereign ceiling strictly caps what the agency can advertise on its landing page
    IF NOT v_can_pos OR v_operating_mode = 'loyalty_only' THEN
        v_effective_landing_mode := 'loyalty';
        v_showcase_mode := 'loyalty';
        v_show_teaser := false;
    ELSIF NOT v_can_loyalty OR v_operating_mode = 'pos_only' THEN
        v_effective_landing_mode := 'pos';
        v_showcase_mode := 'pos';
        v_show_teaser := false;
    ELSE
        IF v_showcase_mode IN ('loyalty', 'pos', 'full') THEN
            v_effective_landing_mode := v_showcase_mode;
        ELSE
            v_effective_landing_mode := 'full';
        END IF;
        v_show_teaser := CASE
            WHEN v_effective_landing_mode <> 'full' THEN COALESCE((v_val->>'show_upcoming_phase_teaser')::boolean, false)
            ELSE false
        END;
    END IF;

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
        'landing_showcase_mode', v_showcase_mode,
        'effective_landing_mode', v_effective_landing_mode,
        'show_upcoming_phase_teaser', v_show_teaser,
        'tenant_operating_mode', v_operating_mode,
        'tenant_allowed_modules', v_allowed_modules,
        'updated_at', COALESCE(v_val->>'updated_at', now()::text)
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_platform_payment_gateway_config(text) TO PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3️⃣ Update update_platform_payment_gateway_config (hardened session_user check)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_platform_payment_gateway_config(p_config jsonb, p_tenant_id text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_is_super BOOLEAN;
    v_role TEXT;
    v_tenant_id TEXT;
    v_tenant_rec RECORD;
    v_allowed_modules JSONB;
    v_can_loyalty BOOLEAN := true;
    v_can_pos BOOLEAN := true;
    v_mode TEXT;
    v_trial_days INTEGER;
    v_showcase_mode TEXT;
    v_effective_landing_mode TEXT;
    v_show_teaser BOOLEAN;
    v_clean_config JSONB;
    v_tenant_name TEXT := 'رادار';
BEGIN
    v_is_super := public.is_super_admin();
    v_role := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');

    IF NOT (
        v_is_super
        OR v_role = 'tenant_admin'
        OR auth.role() = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
    ) THEN
        RAISE EXCEPTION 'Unauthorized: صلاحية تعديل إعدادات الدفع والاشتراكات محصورة بمالك المنصة أو مدير الوكالة';
    END IF;

    IF v_role = 'tenant_admin' AND NOT v_is_super THEN
        v_tenant_id := LOWER(NULLIF(TRIM(auth.jwt() -> 'app_metadata' ->> 'tenant_id'), ''));
    ELSE
        v_tenant_id := LOWER(COALESCE(NULLIF(TRIM(p_tenant_id), ''), public.current_tenant_id(), 'radar'));
    END IF;

    SELECT * INTO v_tenant_rec
    FROM public.tenants
    WHERE id = v_tenant_id
    LIMIT 1;

    IF v_tenant_rec.id IS NULL THEN
        RAISE EXCEPTION 'الوكيل غير موجود: %', COALESCE(v_tenant_id, 'NULL');
    END IF;

    v_tenant_name := COALESCE(NULLIF(TRIM(v_tenant_rec.name), ''), v_tenant_id);
    v_allowed_modules := public.resolve_tenant_allowed_modules(
        COALESCE(v_tenant_rec.operating_mode, 'full'),
        v_tenant_rec.allowed_modules
    );
    v_can_loyalty := COALESCE((v_allowed_modules->>'loyalty')::boolean, true);
    v_can_pos := COALESCE((v_allowed_modules->>'pos')::boolean, true);

    v_mode := LOWER(TRIM(COALESCE(p_config->>'subscription_payment_mode', 'online')));
    IF v_mode NOT IN ('online', 'whatsapp_transfer') THEN
        RAISE EXCEPTION 'طريقة دفع الاشتراكات غير صالحة (المسموح: online أو whatsapp_transfer)';
    END IF;

    v_trial_days := COALESCE((p_config->>'default_trial_days')::integer, 7);
    IF v_trial_days < 0 OR v_trial_days > 30 THEN
        RAISE EXCEPTION 'المدة المجانية الافتراضية يجب أن تكون بين 0 و 30 يوماً';
    END IF;

    v_showcase_mode := LOWER(TRIM(COALESCE(p_config->>'landing_showcase_mode', 'auto')));
    IF v_showcase_mode NOT IN ('auto', 'loyalty', 'pos', 'full') THEN
        v_showcase_mode := 'auto';
    END IF;

    IF NOT v_can_pos OR COALESCE(v_tenant_rec.operating_mode, 'full') = 'loyalty_only' THEN
        v_showcase_mode := 'loyalty';
        v_effective_landing_mode := 'loyalty';
        v_show_teaser := false;
    ELSIF NOT v_can_loyalty OR COALESCE(v_tenant_rec.operating_mode, 'full') = 'pos_only' THEN
        v_showcase_mode := 'pos';
        v_effective_landing_mode := 'pos';
        v_show_teaser := false;
    ELSE
        v_effective_landing_mode := CASE
            WHEN v_showcase_mode IN ('loyalty', 'pos', 'full') THEN v_showcase_mode
            ELSE 'full'
        END;
        v_show_teaser := CASE
            WHEN v_effective_landing_mode <> 'full' THEN COALESCE((p_config->>'show_upcoming_phase_teaser')::boolean, false)
            ELSE false
        END;
    END IF;

    v_clean_config := COALESCE(p_config, '{}'::jsonb) || jsonb_build_object(
        'tenant_id', v_tenant_id,
        'subscription_payment_mode', v_mode,
        'show_plans_on_landing', COALESCE((p_config->>'show_plans_on_landing')::boolean, true),
        'show_plans_in_store_admin', COALESCE((p_config->>'show_plans_in_store_admin')::boolean, true),
        'default_trial_days', v_trial_days,
        'landing_showcase_mode', v_showcase_mode,
        'effective_landing_mode', v_effective_landing_mode,
        'show_upcoming_phase_teaser', v_show_teaser,
        'tenant_operating_mode', COALESCE(v_tenant_rec.operating_mode, 'full'),
        'tenant_allowed_modules', v_allowed_modules,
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
        'message', 'تم حفظ إعدادات المنصة وصفحة الهبوط لـ ' || v_tenant_name || ' بنجاح'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_platform_payment_gateway_config(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_platform_payment_gateway_config(jsonb, text) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4️⃣ Update submit_merchant_lead_rpc to record requested_mode safely
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_merchant_lead_rpc(p_payload jsonb, p_host text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_host TEXT;
    v_tenant_id TEXT;
    v_tenant_rec RECORD;
    v_allowed_modules JSONB;
    v_payload_tenant TEXT;
    v_ref_code TEXT;
    v_norm_phone TEXT;
    v_raw_requested_mode TEXT;
    v_requested_mode TEXT := 'full';
    v_existing_store RECORD;
    v_existing_lead RECORD;
    v_lead_id UUID;
BEGIN
    IF p_payload IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', 'Payload is required');
    END IF;

    v_ref_code := UPPER(TRIM(COALESCE(p_payload->>'referral_code', p_payload->>'referred_by_code', '')));

    IF v_ref_code <> '' THEN
        SELECT tenant_id INTO v_tenant_id FROM public.partner_accounts WHERE UPPER(referral_code) = v_ref_code LIMIT 1;
        IF v_tenant_id IS NULL THEN
            SELECT tenant_id INTO v_tenant_id FROM public.affiliates WHERE UPPER(referral_code) = v_ref_code LIMIT 1;
        END IF;
    END IF;

    IF v_tenant_id IS NULL AND p_host IS NOT NULL AND TRIM(p_host) <> '' THEN
        v_clean_host := LOWER(TRIM(p_host));
        v_clean_host := REGEXP_REPLACE(v_clean_host, '^https?://', '');
        v_clean_host := SPLIT_PART(v_clean_host, ':', 1);
        v_clean_host := REGEXP_REPLACE(v_clean_host, '^www\.', '');

        SELECT id INTO v_tenant_id FROM public.tenants
        WHERE LOWER(custom_domain) = v_clean_host
           OR LOWER(REGEXP_REPLACE(REGEXP_REPLACE(custom_domain, '^https?://', ''), '^www\.', '')) = v_clean_host
           OR LOWER(slug) = v_clean_host
        LIMIT 1;
    END IF;

    IF v_tenant_id IS NULL THEN
        v_payload_tenant := LOWER(NULLIF(TRIM(COALESCE(p_payload->>'tenant_id', '')), ''));
        IF v_payload_tenant IS NOT NULL THEN
            SELECT id INTO v_tenant_id FROM public.tenants WHERE id = v_payload_tenant AND status = 'active' LIMIT 1;
        END IF;
    END IF;

    v_tenant_id := COALESCE(v_tenant_id, 'radar');

    SELECT id, operating_mode, allowed_modules INTO v_tenant_rec
    FROM public.tenants
    WHERE id = v_tenant_id
    LIMIT 1;

    v_allowed_modules := public.resolve_tenant_allowed_modules(
        COALESCE(v_tenant_rec.operating_mode, 'full'),
        v_tenant_rec.allowed_modules
    );

    v_raw_requested_mode := LOWER(TRIM(COALESCE(p_payload->>'requested_mode', 'full')));
    IF v_raw_requested_mode NOT IN ('loyalty', 'pos', 'full') THEN
        v_raw_requested_mode := 'full';
    END IF;

    IF COALESCE((v_allowed_modules->>'pos')::boolean, true) = false OR COALESCE(v_tenant_rec.operating_mode, 'full') = 'loyalty_only' THEN
        v_requested_mode := 'loyalty';
    ELSIF COALESCE((v_allowed_modules->>'loyalty')::boolean, true) = false OR COALESCE(v_tenant_rec.operating_mode, 'full') = 'pos_only' THEN
        v_requested_mode := 'pos';
    ELSE
        v_requested_mode := v_raw_requested_mode;
    END IF;

    v_norm_phone := public.normalize_phone(COALESCE(p_payload->>'phone', ''));
    IF v_norm_phone IS NULL OR v_norm_phone = '' OR LENGTH(v_norm_phone) < 8 THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_PHONE',
            'error', 'رقم الجوال غير صالح، يرجى إدخال رقم صحيح'
        );
    END IF;

    -- Tenant-scoped duplicate store check
    SELECT id, name INTO v_existing_store
    FROM public.stores
    WHERE tenant_id = v_tenant_id
      AND public.normalize_phone(manager_contact) = v_norm_phone
    LIMIT 1;

    IF v_existing_store.id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'STORE_ALREADY_EXISTS',
            'error', 'هذا الرقم مسجل بالفعل لمتجر نشط لدى هذه الوكالة (' || v_existing_store.name || ')'
        );
    END IF;

    -- Tenant-scoped active lead check
    SELECT id, status INTO v_existing_lead
    FROM public.merchant_leads
    WHERE tenant_id = v_tenant_id
      AND normalized_phone = v_norm_phone
      AND status NOT IN ('REJECTED', 'CANCELLED')
    LIMIT 1;

    IF v_existing_lead.id IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ACTIVE_LEAD_EXISTS',
            'error', 'يوجد طلب انضمام نشط قيد المعالجة بالفعل لهذا الرقم لدى هذه الوكالة'
        );
    END IF;

    INSERT INTO public.merchant_leads (
        id, store_name, manager_name, phone, normalized_phone, business_type, city,
        status, referral_code, converted_store_id, tenant_id, requested_mode, created_at, updated_at
    ) VALUES (
        gen_random_uuid(),
        COALESCE(p_payload->>'store_name', p_payload->>'merchant_name', 'متجر جديد'),
        COALESCE(p_payload->>'manager_name', 'المدير'),
        COALESCE(p_payload->>'phone', ''),
        v_norm_phone,
        COALESCE(p_payload->>'business_type', 'retail'),
        COALESCE(p_payload->>'city', ''),
        'NEW',
        NULLIF(v_ref_code, ''),
        NULLIF(COALESCE(p_payload->>'converted_store_id', p_payload->>'store_id'), '')::uuid,
        v_tenant_id,
        v_requested_mode,
        now(),
        now()
    )
    RETURNING id INTO v_lead_id;

    RETURN jsonb_build_object(
        'success', true,
        'lead_id', v_lead_id,
        'tenant_id', v_tenant_id,
        'requested_mode', v_requested_mode,
        'message', 'Lead submitted successfully'
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.submit_merchant_lead_rpc(jsonb, text) TO PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

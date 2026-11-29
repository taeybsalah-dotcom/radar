-- ==============================================================================
-- 20261127_tenant_scoped_phone_uniqueness_and_store_codes.sql
-- 1. Tenant-aware store_code prefix helper & fn_assign_store_code trigger
--    (e.g. radar -> RD-XXXX, sadeem -> SD-XXXX, future tenants -> distinct prefix)
-- 2. Indexed per-tenant manager_contact phone uniqueness (trigger + RPC)
--    - Blocks duplicate normalized phone within the SAME tenant_id
--    - Allows same phone under a DIFFERENT tenant_id (gets its own store_code)
-- 3. Tenant-scoped lead deduplication in submit_merchant_lead_rpc & submit_merchant_lead_internal
-- 4. Include store_code in master_get_tenant_stores output
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Tenant-Aware Store Code Prefix & Trigger
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.derive_tenant_store_prefix(p_tenant_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_clean TEXT;
    v_alpha TEXT;
    v_prefix TEXT;
BEGIN
    v_clean := LOWER(TRIM(COALESCE(p_tenant_id, 'radar')));

    IF v_clean = 'radar' THEN
        RETURN 'RD';
    ELSIF v_clean = 'sadeem' THEN
        RETURN 'SD';
    END IF;

    v_alpha := UPPER(REGEXP_REPLACE(v_clean, '[^a-z]', '', 'g'));
    IF LENGTH(v_alpha) >= 2 THEN
        v_prefix := SUBSTRING(v_alpha FROM 1 FOR 2);
        IF v_prefix IN ('RD', 'SD') AND LENGTH(v_alpha) >= 3 THEN
            v_prefix := SUBSTRING(v_alpha FROM 1 FOR 3);
        END IF;
        RETURN v_prefix;
    END IF;

    RETURN 'ST';
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_assign_store_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
    IF NEW.store_code IS NULL OR TRIM(NEW.store_code) = '' THEN
        NEW.store_code := public.derive_tenant_store_prefix(NEW.tenant_id) || '-' || nextval('public.store_code_seq')::text;
    END IF;
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2️⃣ Indexed Per-Tenant Phone Uniqueness on public.stores
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_stores_tenant_norm_phone
ON public.stores (tenant_id, public.normalize_phone(manager_contact));

CREATE OR REPLACE FUNCTION public.fn_enforce_store_phone_unique_per_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_norm_phone TEXT;
    v_conflict RECORD;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.manager_contact IS NOT DISTINCT FROM OLD.manager_contact
       AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id THEN
        RETURN NEW;
    END IF;

    v_norm_phone := public.normalize_phone(NEW.manager_contact);
    IF v_norm_phone IS NULL OR v_norm_phone = '' OR LENGTH(v_norm_phone) < 8 OR v_norm_phone = '500000000' THEN
        RAISE EXCEPTION 'INVALID_STORE_PHONE: يرجى إدخال رقم جوال صحيح لمدير المتجر'
            USING ERRCODE = '22023';
    END IF;

    SELECT id, name, slug, store_code INTO v_conflict
    FROM public.stores
    WHERE tenant_id = NEW.tenant_id
      AND id IS DISTINCT FROM NEW.id
      AND public.normalize_phone(manager_contact) = v_norm_phone
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'DUPLICATE_STORE_PHONE: رقم الجوال مسجل بالفعل لدى هذا الوكيل باسم متجر «%» (%). لا يمكن تسجيل متجرين بنفس الرقم تحت نفس الوكيل، ويُسمح به فقط عند التسجيل لدى وكيل آخر بمعرف مستقل.',
            v_conflict.name,
            COALESCE(v_conflict.store_code, v_conflict.slug)
            USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_store_phone_unique_per_tenant ON public.stores;
CREATE TRIGGER trg_enforce_store_phone_unique_per_tenant
BEFORE INSERT OR UPDATE OF manager_contact, tenant_id ON public.stores
FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_store_phone_unique_per_tenant();

-- ------------------------------------------------------------------------------
-- 3️⃣ Update create_store_concierge_onboarding (preserving exact 14-arg signature)
-- ------------------------------------------------------------------------------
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
    v_norm_phone text;
    v_conflict RECORD;
    v_existing_slug_store RECORD;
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

    v_clean_slug := LOWER(TRIM(p_slug));

    -- Validate manager phone & per-tenant uniqueness
    v_norm_phone := public.normalize_phone(p_manager_contact);
    IF v_norm_phone IS NULL OR v_norm_phone = '' OR LENGTH(v_norm_phone) < 8 OR v_norm_phone = '500000000' THEN
        RAISE EXCEPTION 'INVALID_STORE_PHONE: يرجى إدخال رقم جوال صحيح لمدير المتجر'
            USING ERRCODE = '22023';
    END IF;

    SELECT id, tenant_id INTO v_existing_slug_store
    FROM public.stores
    WHERE slug = v_clean_slug
      AND tenant_id <> v_tenant_id
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'SLUG_TAKEN: الرابط المخصص مستخدم بالفعل، يرجى اختيار رابط آخر'
            USING ERRCODE = '23505';
    END IF;

    SELECT id, name, slug, store_code INTO v_conflict
    FROM public.stores
    WHERE tenant_id = v_tenant_id
      AND slug <> v_clean_slug
      AND public.normalize_phone(manager_contact) = v_norm_phone
    LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'DUPLICATE_STORE_PHONE: رقم الجوال مسجل بالفعل لدى هذا الوكيل باسم متجر «%» (%). لا يمكن تسجيل متجرين بنفس الرقم تحت نفس الوكيل، ويُسمح به فقط عند التسجيل لدى وكيل آخر بمعرف مستقل.',
            v_conflict.name,
            COALESCE(v_conflict.store_code, v_conflict.slug)
            USING ERRCODE = '23505';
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
        TRIM(p_manager_contact),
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

-- ------------------------------------------------------------------------------
-- 4️⃣ Tenant-Scoped Merchant Lead Deduplication (submit_merchant_lead_rpc)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_merchant_lead_rpc(
    p_payload JSONB,
    p_host TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_host TEXT;
    v_tenant_id TEXT;
    v_payload_tenant TEXT;
    v_ref_code TEXT;
    v_norm_phone TEXT;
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
        status, referral_code, converted_store_id, tenant_id, created_at, updated_at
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
        now(),
        now()
    )
    RETURNING id INTO v_lead_id;

    RETURN jsonb_build_object(
        'success', true,
        'lead_id', v_lead_id,
        'tenant_id', v_tenant_id,
        'message', 'Lead submitted successfully'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_merchant_lead_rpc(JSONB, TEXT) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5️⃣ Tenant-Scoped Merchant Lead Deduplication (submit_merchant_lead_internal)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_merchant_lead_internal(
    p_store_name text,
    p_manager_name text,
    p_phone text,
    p_city text DEFAULT NULL::text,
    p_business_type text DEFAULT NULL::text,
    p_affiliate_id uuid DEFAULT NULL::uuid,
    p_referral_code text DEFAULT NULL::text,
    p_first_touch_at timestamp with time zone DEFAULT NULL::timestamp with time zone,
    p_client_ip text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_norm_phone TEXT;
    v_clean_code TEXT;
    v_tenant_id TEXT;
    v_lead_id UUID;

    v_affiliate RECORD;
    v_existing_store RECORD;
    v_existing_staff RECORD;
    v_existing_lead RECORD;

    v_ip_allowed BOOLEAN;
    v_phone_allowed BOOLEAN;

    v_touch_time TIMESTAMPTZ;
    v_expires_time TIMESTAMPTZ;

    v_source TEXT := 'DIRECT';
    v_validated_affiliate_id UUID := NULL;
    v_validated_code TEXT := NULL;
BEGIN
    IF coalesce(trim(p_store_name), '') = '' THEN
        RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', 'اسم المتجر مطلوب');
    END IF;
    IF coalesce(trim(p_manager_name), '') = '' THEN
        RETURN jsonb_build_object('success', false, 'code', 'VALIDATION_ERROR', 'error', 'اسم صاحب المتجر مطلوب');
    END IF;

    v_norm_phone := public.normalize_saudi_phone(p_phone);
    IF v_norm_phone IS NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_PHONE', 'error', 'رقم الجوال غير صالح');
    END IF;

    IF coalesce(trim(p_client_ip), '') = '' THEN
        RETURN jsonb_build_object('success', false, 'code', 'TRUSTED_IP_REQUIRED', 'error', 'مصدر الطلب غير موثق');
    END IF;

    -- Resolve tenant from affiliate/referral code or current_tenant_id()
    IF coalesce(trim(p_referral_code), '') <> '' THEN
        v_clean_code := upper(trim(p_referral_code));
        SELECT tenant_id INTO v_tenant_id FROM public.partner_accounts WHERE upper(referral_code) = v_clean_code LIMIT 1;
        IF v_tenant_id IS NULL THEN
            SELECT tenant_id INTO v_tenant_id FROM public.affiliates WHERE upper(referral_code) = v_clean_code LIMIT 1;
        END IF;
    END IF;
    v_tenant_id := COALESCE(NULLIF(TRIM(v_tenant_id), ''), NULLIF(TRIM(public.current_tenant_id()), ''), 'radar');

    v_ip_allowed := public.check_and_record_rate_limit('lead_ip:' || trim(p_client_ip), 3, 3600);
    IF NOT v_ip_allowed THEN
        RETURN jsonb_build_object('success', false, 'code', 'RATE_LIMITED_IP', 'error', 'تم تجاوز الحد المسموح من الطلبات، يرجى المحاولة لاحقاً');
    END IF;

    v_phone_allowed := public.check_and_record_rate_limit('lead_phone:' || v_tenant_id || ':' || v_norm_phone, 2, 86400);
    IF NOT v_phone_allowed THEN
        RETURN jsonb_build_object('success', false, 'code', 'RATE_LIMITED_PHONE', 'error', 'تم استقبال طلب لهذا الرقم مؤخراً');
    END IF;

    -- Tenant-scoped existing store check
    SELECT id, name INTO v_existing_store
    FROM public.stores
    WHERE tenant_id = v_tenant_id
      AND public.normalize_saudi_phone(manager_contact) = v_norm_phone
    LIMIT 1;

    IF v_existing_store.id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'STORE_ALREADY_EXISTS', 'error', 'هذا الرقم مسجل بالفعل لمتجر نشط لدى هذه الوكالة (' || v_existing_store.name || ')');
    END IF;

    -- Tenant-scoped existing active staff check
    SELECT id, name INTO v_existing_staff
    FROM public.store_staff
    WHERE tenant_id = v_tenant_id
      AND public.normalize_saudi_phone(phone) = v_norm_phone
      AND is_active = true
    LIMIT 1;

    IF v_existing_staff.id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'STAFF_ALREADY_EXISTS', 'error', 'هذا الرقم مسجل بالفعل كمدير أو موظف متجر لدى هذه الوكالة');
    END IF;

    -- Tenant-scoped existing active lead check
    SELECT id, status INTO v_existing_lead
    FROM public.merchant_leads
    WHERE tenant_id = v_tenant_id
      AND normalized_phone = v_norm_phone
      AND status NOT IN ('REJECTED', 'CANCELLED')
    LIMIT 1;

    IF v_existing_lead.id IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'code', 'ACTIVE_LEAD_EXISTS', 'error', 'يوجد طلب انضمام نشط لهذا الرقم بالفعل لدى هذه الوكالة');
    END IF;

    IF p_affiliate_id IS NOT NULL AND coalesce(trim(p_referral_code), '') <> '' THEN
        v_clean_code := upper(trim(p_referral_code));
        SELECT id, referral_code, status INTO v_affiliate
        FROM public.affiliates
        WHERE id = p_affiliate_id
          AND referral_code = v_clean_code
          AND status = 'ACTIVE'
        LIMIT 1;
        IF v_affiliate.id IS NOT NULL THEN
            v_source := 'REFERRAL';
            v_validated_affiliate_id := v_affiliate.id;
            v_validated_code := v_affiliate.referral_code;
        END IF;
    END IF;

    IF v_source = 'REFERRAL' THEN
        v_touch_time := coalesce(p_first_touch_at, clock_timestamp());
        IF v_touch_time < clock_timestamp() - interval '30 days'
        OR v_touch_time > clock_timestamp() + interval '1 minute' THEN
            RETURN jsonb_build_object('success', false, 'code', 'INVALID_ATTRIBUTION_TIME', 'error', 'بيانات الإحالة منتهية أو غير صالحة');
        END IF;
        v_expires_time := v_touch_time + interval '30 days';
    ELSE
        v_touch_time := NULL;
        v_expires_time := NULL;
    END IF;

    INSERT INTO public.merchant_leads (
        tenant_id,
        store_name,
        manager_name,
        phone,
        normalized_phone,
        city,
        business_type,
        attribution_source,
        affiliate_id,
        referral_code,
        status
    )
    VALUES (
        v_tenant_id,
        trim(p_store_name),
        trim(p_manager_name),
        trim(p_phone),
        v_norm_phone,
        NULLIF(trim(p_city), ''),
        NULLIF(trim(p_business_type), ''),
        v_source,
        v_validated_affiliate_id,
        v_validated_code,
        'NEW'
    )
    RETURNING id INTO v_lead_id;

    IF v_source = 'REFERRAL' THEN
        INSERT INTO public.referrals (
            affiliate_id, lead_id, referral_code, first_touch_at, attribution_expires_at, status
        )
        VALUES (
            v_validated_affiliate_id, v_lead_id, v_validated_code, v_touch_time, v_expires_time, 'ATTRIBUTED'
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'lead_id', v_lead_id,
        'tenant_id', v_tenant_id,
        'attribution_source', v_source
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_merchant_lead_internal(
    text, text, text, text, text, uuid, text, timestamp with time zone, text
) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6️⃣ Include store_code in master_get_tenant_stores
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.master_get_tenant_stores(
    p_master_token text,
    p_tenant_id text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_is_auth BOOLEAN := FALSE;
    v_result JSONB;
BEGIN
    IF public.is_valid_master_token(p_master_token)
       OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
       OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
        v_is_auth := TRUE;
    END IF;

    IF NOT v_is_auth THEN
        RAISE EXCEPTION 'Access Denied: Invalid Sovereign Token (401 Unauthorized)';
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', s.id,
            'name', s.name,
            'slug', s.slug,
            'store_code', s.store_code,
            'logo_url', COALESCE(s.logo_url, s.fulfillment_settings->>'logo_url'),
            'status', COALESCE(s.status, 'active'),
            'subscription_status', COALESCE(s.subscription_status, 'trial'),
            'subscription_plan', COALESCE(s.subscription_plan, 'trial'),
            'manager_name', s.manager_name,
            'manager_contact', s.manager_contact,
            'custom_domain', s.custom_domain,
            'tenant_id', s.tenant_id,
            'fulfillment_settings', COALESCE(s.fulfillment_settings, '{}'::jsonb),
            'created_at', s.created_at,
            'updated_at', s.updated_at
        ) ORDER BY s.created_at DESC
    ) INTO v_result
    FROM public.stores s
    WHERE (p_tenant_id IS NULL OR s.tenant_id = p_tenant_id);

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;

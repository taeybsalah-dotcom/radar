-- ==============================================================================
-- 🏛️ AL-ATHAR CORE (منصة الأثر السحابية) - SOVEREIGN AGENT OPERATING MODELS & STORE CONTROL
-- Migration: 20261120_sovereign_agent_operating_models.sql
-- Purpose:
--   1. Add operating_mode ('full', 'loyalty_only', 'pos_only', 'custom') and allowed_modules (JSONB) to public.tenants
--   2. Protect operating_mode & allowed_modules in protect_tenant_critical_fields trigger
--   3. Helper function resolve_tenant_allowed_modules for deterministic module ceiling resolution
--   4. Update master_get_tenants, master_create_tenant, master_update_tenant, get_active_tenant_by_domain, verify_super_admin_session
--   5. Enforce tenant module ceiling inside update_store_fulfillment_settings
--   6. Add master_get_tenant_stores & master_update_store_control for direct store governance from Master Control
-- ==============================================================================

-- 1️⃣ إضافة أعمدة موديل التشغيل والوحدات المسموحة لجدول الوكلاء (public.tenants)
ALTER TABLE public.tenants
ADD COLUMN IF NOT EXISTS operating_mode TEXT NOT NULL DEFAULT 'full'
CHECK (operating_mode IN ('full', 'loyalty_only', 'pos_only', 'custom'));

ALTER TABLE public.tenants
ADD COLUMN IF NOT EXISTS allowed_modules JSONB NOT NULL DEFAULT jsonb_build_object(
    'loyalty', true,
    'pos', true,
    'orders', true,
    'bookings', true,
    'kds', true,
    'drivers', true,
    'inventory', true
);

-- 2️⃣ دالة قياسية لحساب مصفوفة الأنظمة المسموحة للوكيل بناءً على موديل التشغيل
CREATE OR REPLACE FUNCTION public.resolve_tenant_allowed_modules(
    p_operating_mode TEXT,
    p_allowed_modules JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_mode TEXT := COALESCE(NULLIF(TRIM(p_operating_mode), ''), 'full');
    v_raw JSONB := COALESCE(p_allowed_modules, '{}'::jsonb);
BEGIN
    IF v_mode = 'loyalty_only' THEN
        RETURN jsonb_build_object(
            'loyalty', true,
            'pos', false,
            'orders', false,
            'bookings', false,
            'kds', false,
            'drivers', false,
            'inventory', false
        );
    ELSIF v_mode = 'pos_only' THEN
        RETURN jsonb_build_object(
            'loyalty', false,
            'pos', true,
            'orders', true,
            'bookings', true,
            'kds', true,
            'drivers', true,
            'inventory', true
        );
    ELSIF v_mode = 'custom' THEN
        RETURN jsonb_build_object(
            'loyalty', COALESCE((v_raw->>'loyalty')::boolean, true),
            'pos', COALESCE((v_raw->>'pos')::boolean, true),
            'orders', COALESCE((v_raw->>'orders')::boolean, true),
            'bookings', COALESCE((v_raw->>'bookings')::boolean, true),
            'kds', COALESCE((v_raw->>'kds')::boolean, true),
            'drivers', COALESCE((v_raw->>'drivers')::boolean, true),
            'inventory', COALESCE((v_raw->>'inventory')::boolean, true)
        );
    ELSE
        -- 'full' (الوضع الشامل الافتراضي)
        RETURN jsonb_build_object(
            'loyalty', true,
            'pos', true,
            'orders', true,
            'bookings', true,
            'kds', true,
            'drivers', true,
            'inventory', true
        );
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_tenant_allowed_modules(TEXT, JSONB) TO anon, authenticated, service_role;

-- 3️⃣ تحديث حارس الحقول السيادية في جدول الوكلاء لمنع الوكيل من تغيير رخصته أو فتح أنظمة لنفسه
CREATE OR REPLACE FUNCTION public.protect_tenant_critical_fields()
RETURNS TRIGGER AS $$
DECLARE
    v_claims JSONB;
    v_is_super BOOLEAN;
BEGIN
    v_claims := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;

    v_is_super := (
        (
            COALESCE((v_claims -> 'app_metadata' ->> 'is_super_admin')::boolean, false) IS TRUE
            AND COALESCE(v_claims -> 'app_metadata' ->> 'role', '') <> 'tenant_admin'
        )
        OR (v_claims -> 'app_metadata' ->> 'role') = 'super_admin'
        OR current_user IN ('postgres', 'service_role', 'supabase_admin')
    );

    IF NOT v_is_super THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.slug IS DISTINCT FROM OLD.slug
           OR NEW.custom_domain IS DISTINCT FROM OLD.custom_domain
           OR NEW.status IS DISTINCT FROM OLD.status
           OR NEW.operating_mode IS DISTINCT FROM OLD.operating_mode
           OR NEW.allowed_modules IS DISTINCT FROM OLD.allowed_modules THEN
            RAISE EXCEPTION 'Unauthorized: Only Mother Platform (Al-Athar Core) can modify tenant license, domain, status, or operating modules.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 4️⃣ تحديث دالة جلب كافة الوكلاء للوحة القيادة (master_get_tenants)
CREATE OR REPLACE FUNCTION public.master_get_tenants(p_master_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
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
            'id', t.id,
            'name', t.name,
            'name_en', t.name_en,
            'tagline', t.tagline,
            'slug', t.slug,
            'custom_domain', t.custom_domain,
            'logo_url', t.logo_url,
            'favicon_url', t.favicon_url,
            'support_phone', t.support_phone,
            'support_whatsapp', t.support_whatsapp,
            'support_email', t.support_email,
            'primary_color_hex', t.primary_color_hex,
            'accent_color_hex', t.accent_color_hex,
            'pwa_name', t.pwa_name,
            'copyright_holder', t.copyright_holder,
            'status', t.status,
            'operating_mode', COALESCE(t.operating_mode, 'full'),
            'allowed_modules', public.resolve_tenant_allowed_modules(t.operating_mode, t.allowed_modules),
            'admin_name', t.admin_name,
            'admin_phone', t.admin_phone,
            'admin_email', t.admin_email,
            'admin_user_id', t.admin_user_id,
            'created_at', t.created_at,
            'updated_at', t.updated_at,
            'stores_count', COALESCE((SELECT COUNT(*) FROM public.stores s WHERE s.tenant_id = t.id), 0)
        ) ORDER BY t.created_at ASC
    ) INTO v_result
    FROM public.tenants t;

    RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.master_get_tenants(TEXT) TO anon, authenticated, service_role;

-- 5️⃣ تحديث دالة تدشين وكيل استراتيجي جديد (master_create_tenant) لدعم موديل التشغيل
CREATE OR REPLACE FUNCTION public.master_create_tenant(
    p_master_token TEXT,
    p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_auth BOOLEAN := FALSE;
    v_id TEXT;
    v_slug TEXT;
    v_domain TEXT;
    v_logo TEXT;
    v_favicon TEXT;
    v_admin_name TEXT;
    v_admin_phone TEXT;
    v_admin_email TEXT;
    v_admin_password TEXT;
    v_support_phone TEXT;
    v_support_whatsapp TEXT;
    v_support_email TEXT;
    v_operating_mode TEXT;
    v_allowed_modules JSONB;
    v_default_tagline TEXT;
    v_prov_res JSONB;
BEGIN
    IF public.is_valid_master_token(p_master_token)
       OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
       OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
        v_is_auth := TRUE;
    END IF;

    IF NOT v_is_auth THEN
        RAISE EXCEPTION 'Access Denied: Invalid Sovereign Token (401 Unauthorized)';
    END IF;

    v_slug := LOWER(TRIM(COALESCE(p_data->>'slug', '')));
    v_id := COALESCE(NULLIF(LOWER(TRIM(p_data->>'id')), ''), v_slug);

    IF v_id IS NULL OR v_id = '' THEN
        RAISE EXCEPTION 'الرمز الفريد للوكيل (slug / id) مطلوب';
    END IF;

    IF EXISTS (SELECT 1 FROM public.tenants WHERE id = v_id OR slug = v_slug) THEN
        RAISE EXCEPTION 'الرمز الفريد (%) مستخدم مسبقاً لوكيل آخر', v_slug;
    END IF;

    IF p_data ? 'custom_domain' THEN
        v_domain := NULLIF(TRIM(p_data->>'custom_domain'), '');
        IF v_domain IS NOT NULL THEN
            v_domain := regexp_replace(v_domain, '^https?://', '', 'i');
            v_domain := regexp_replace(v_domain, '/.*$', '', 'i');
            v_domain := regexp_replace(v_domain, '^www\.', '', 'i');
        END IF;
    END IF;

    v_operating_mode := COALESCE(NULLIF(TRIM(p_data->>'operating_mode'), ''), 'full');
    IF v_operating_mode NOT IN ('full', 'loyalty_only', 'pos_only', 'custom') THEN
        v_operating_mode := 'full';
    END IF;

    v_allowed_modules := public.resolve_tenant_allowed_modules(
        v_operating_mode,
        CASE WHEN jsonb_typeof(p_data->'allowed_modules') = 'object' THEN p_data->'allowed_modules' ELSE NULL END
    );

    v_default_tagline := CASE
        WHEN v_operating_mode = 'loyalty_only' THEN 'منظومة الولاء والبطاقات الرقمية الذكية'
        WHEN v_operating_mode = 'pos_only' THEN 'منظومة نقاط البيع والكاشير السحابية الذكية'
        ELSE 'منظومة الولاء ونقاط البيع السحابية الذكية'
    END;

    v_admin_name := NULLIF(TRIM(COALESCE(p_data->>'admin_name', '')), '');
    v_admin_phone := NULLIF(TRIM(COALESCE(p_data->>'admin_phone', '')), '');
    v_admin_email := LOWER(NULLIF(TRIM(COALESCE(p_data->>'admin_email', '')), ''));
    v_admin_password := NULLIF(TRIM(COALESCE(p_data->>'admin_password', '')), '');

    v_support_whatsapp := COALESCE(NULLIF(TRIM(p_data->>'support_whatsapp'), ''), v_admin_phone, '966500000000');
    v_support_phone := COALESCE(NULLIF(TRIM(p_data->>'support_phone'), ''), v_admin_phone, v_support_whatsapp, '+966500000000');
    v_support_email := COALESCE(NULLIF(TRIM(p_data->>'support_email'), ''), v_admin_email, 'support@' || COALESCE(v_domain, v_slug || '.sa'));

    v_logo := NULLIF(TRIM(COALESCE(p_data->>'logo_url', '')), '');
    IF v_logo = '/favicon.png' OR v_logo = '/favicon.ico' THEN
        v_logo := NULL;
    END IF;
    v_favicon := COALESCE(NULLIF(TRIM(COALESCE(p_data->>'favicon_url', '')), ''), v_logo);

    -- أ) إدراج الوكيل في جدول الوكلاء المركزي (public.tenants)
    INSERT INTO public.tenants (
        id, name, name_en, tagline, slug, custom_domain,
        logo_url, favicon_url, support_phone, support_whatsapp,
        support_email, primary_color_hex, accent_color_hex,
        pwa_name, copyright_holder, status,
        operating_mode, allowed_modules,
        admin_name, admin_phone, admin_email
    ) VALUES (
        v_id,
        COALESCE(NULLIF(TRIM(p_data->>'name'), ''), 'وكيل جديد'),
        NULLIF(TRIM(p_data->>'name_en'), ''),
        COALESCE(NULLIF(TRIM(p_data->>'tagline'), ''), v_default_tagline),
        v_slug,
        v_domain,
        v_logo,
        v_favicon,
        v_support_phone,
        v_support_whatsapp,
        v_support_email,
        COALESCE(NULLIF(TRIM(p_data->>'primary_color_hex'), ''), '#10B981'),
        COALESCE(NULLIF(TRIM(p_data->>'accent_color_hex'), ''), '#F59E0B'),
        COALESCE(NULLIF(TRIM(p_data->>'pwa_name'), ''), COALESCE(NULLIF(TRIM(p_data->>'name'), ''), 'وكيل جديد')),
        COALESCE(NULLIF(TRIM(p_data->>'copyright_holder'), ''), COALESCE(NULLIF(TRIM(p_data->>'name'), ''), 'جميع الحقوق محفوظة')),
        'active',
        v_operating_mode,
        v_allowed_modules,
        COALESCE(v_admin_name, 'مدير وكالة ' || COALESCE(NULLIF(TRIM(p_data->>'name'), ''), v_id)),
        COALESCE(v_admin_phone, v_support_whatsapp),
        v_admin_email
    );

    -- ب) تهيئة سجل التكاملات المستقلة للوكيل
    INSERT INTO public.tenant_integrations (tenant_id, telegram_enabled, gemini_enabled, whatsapp_enabled)
    VALUES (v_id, false, false, false)
    ON CONFLICT (tenant_id) DO NOTHING;

    -- ج) نسخ باقات الاشتراك القياسية للوكيل الجديد
    INSERT INTO public.billing_plans (
        id, code, name, description, amount, monthly_amount, yearly_amount,
        extra_branch_price, extra_branch_yearly_price, tier_level, badge_text,
        cumulative_note, billing_interval, trial_days, active, features_list,
        metadata, tenant_id, created_at, updated_at
    )
    SELECT
        gen_random_uuid(), bp.code, bp.name, bp.description, bp.amount,
        bp.monthly_amount, bp.yearly_amount, bp.extra_branch_price,
        bp.extra_branch_yearly_price, bp.tier_level, bp.badge_text,
        bp.cumulative_note, bp.billing_interval, bp.trial_days, bp.active,
        bp.features_list, bp.metadata, v_id, now(), now()
    FROM public.billing_plans bp
    WHERE bp.tenant_id = 'radar' AND bp.active = true
      AND NOT EXISTS (
          SELECT 1 FROM public.billing_plans existing
          WHERE existing.tenant_id = v_id AND existing.code = bp.code
      );

    -- د) زراعة قواعد مكافآت المسوقين الافتراضية
    PERFORM public.seed_tenant_default_bonus_rules(v_id);

    -- هـ) تأسيس حساب الدخول الرسمي
    IF v_admin_email IS NOT NULL AND v_admin_password IS NOT NULL THEN
        v_prov_res := public.master_provision_tenant_admin(
            p_master_token,
            v_id,
            v_admin_email,
            v_admin_password,
            v_admin_name,
            v_admin_phone
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_id', v_id,
        'slug', v_slug,
        'operating_mode', v_operating_mode,
        'allowed_modules', v_allowed_modules,
        'admin_email', v_admin_email,
        'admin_name', v_admin_name,
        'admin_phone', v_admin_phone,
        'provisioned_auth', (v_prov_res IS NOT NULL)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.master_create_tenant(TEXT, JSONB) TO anon, authenticated, service_role;

-- 6️⃣ تحديث دالة تعديل بيانات وهوية وموديل تشغيل الوكيل (master_update_tenant)
CREATE OR REPLACE FUNCTION public.master_update_tenant(
    p_master_token TEXT,
    p_tenant_id TEXT,
    p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_auth BOOLEAN := FALSE;
    v_domain TEXT;
    v_old_mode TEXT;
    v_old_modules JSONB;
    v_new_mode TEXT;
    v_new_modules JSONB;
    v_sync_stores BOOLEAN := FALSE;
BEGIN
    IF public.is_valid_master_token(p_master_token)
       OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
       OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
        v_is_auth := TRUE;
    END IF;

    IF NOT v_is_auth THEN
        RAISE EXCEPTION 'Access Denied: Invalid Sovereign Token (401 Unauthorized)';
    END IF;

    SELECT operating_mode, allowed_modules
    INTO v_old_mode, v_old_modules
    FROM public.tenants
    WHERE id = p_tenant_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'TENANT_NOT_FOUND';
    END IF;

    IF p_data ? 'custom_domain' THEN
        v_domain := NULLIF(TRIM(p_data->>'custom_domain'), '');
        IF v_domain IS NOT NULL THEN
            v_domain := regexp_replace(v_domain, '^https?://', '', 'i');
            v_domain := regexp_replace(v_domain, '/.*$', '', 'i');
            v_domain := regexp_replace(v_domain, '^www\.', '', 'i');
        END IF;
    END IF;

    v_new_mode := CASE
        WHEN p_data ? 'operating_mode' AND (p_data->>'operating_mode') IN ('full', 'loyalty_only', 'pos_only', 'custom')
        THEN p_data->>'operating_mode'
        ELSE COALESCE(v_old_mode, 'full')
    END;

    v_new_modules := public.resolve_tenant_allowed_modules(
        v_new_mode,
        CASE
            WHEN p_data ? 'allowed_modules' AND jsonb_typeof(p_data->'allowed_modules') = 'object'
            THEN p_data->'allowed_modules'
            ELSE v_old_modules
        END
    );

    UPDATE public.tenants
    SET
        name = COALESCE(NULLIF(TRIM(p_data->>'name'), ''), name),
        name_en = CASE WHEN p_data ? 'name_en' THEN NULLIF(TRIM(p_data->>'name_en'), '') ELSE name_en END,
        tagline = CASE WHEN p_data ? 'tagline' THEN p_data->>'tagline' ELSE tagline END,
        custom_domain = CASE WHEN p_data ? 'custom_domain' THEN v_domain ELSE custom_domain END,
        logo_url = CASE WHEN p_data ? 'logo_url' THEN NULLIF(TRIM(p_data->>'logo_url'), '') ELSE logo_url END,
        favicon_url = CASE WHEN p_data ? 'favicon_url' THEN NULLIF(TRIM(p_data->>'favicon_url'), '') ELSE favicon_url END,
        support_phone = CASE WHEN p_data ? 'support_phone' THEN p_data->>'support_phone' ELSE support_phone END,
        support_whatsapp = CASE WHEN p_data ? 'support_whatsapp' THEN p_data->>'support_whatsapp' ELSE support_whatsapp END,
        support_email = CASE WHEN p_data ? 'support_email' THEN p_data->>'support_email' ELSE support_email END,
        primary_color_hex = CASE WHEN p_data ? 'primary_color_hex' THEN p_data->>'primary_color_hex' ELSE primary_color_hex END,
        accent_color_hex = CASE WHEN p_data ? 'accent_color_hex' THEN p_data->>'accent_color_hex' ELSE accent_color_hex END,
        pwa_name = CASE WHEN p_data ? 'pwa_name' THEN p_data->>'pwa_name' ELSE pwa_name END,
        copyright_holder = CASE WHEN p_data ? 'copyright_holder' THEN p_data->>'copyright_holder' ELSE copyright_holder END,
        admin_name = CASE WHEN p_data ? 'admin_name' THEN NULLIF(TRIM(p_data->>'admin_name'), '') ELSE admin_name END,
        admin_phone = CASE WHEN p_data ? 'admin_phone' THEN NULLIF(TRIM(p_data->>'admin_phone'), '') ELSE admin_phone END,
        admin_email = CASE WHEN p_data ? 'admin_email' THEN LOWER(NULLIF(TRIM(p_data->>'admin_email'), '')) ELSE admin_email END,
        status = COALESCE(p_data->>'status', status),
        operating_mode = v_new_mode,
        allowed_modules = v_new_modules,
        updated_at = now()
    WHERE id = p_tenant_id;

    -- إذا طلب المدير مزامنة كافة متاجر الوكيل مع الموديل الجديد أو تم تغيير موديل التشغيل
    v_sync_stores := COALESCE((p_data->>'sync_stores')::boolean, (p_data ? 'operating_mode' OR p_data ? 'allowed_modules'));
    IF v_sync_stores THEN
        UPDATE public.stores
        SET
            fulfillment_settings = COALESCE(fulfillment_settings, '{}'::jsonb) || jsonb_build_object(
                'business_type', CASE
                    WHEN v_new_mode = 'loyalty_only' THEN 'retail_loyalty'
                    ELSE CASE
                        WHEN COALESCE(fulfillment_settings->>'business_type', '') = 'retail_loyalty' THEN 'custom'
                        ELSE COALESCE(fulfillment_settings->>'business_type', 'custom')
                    END
                END,
                'owner_enable_loyalty', CASE
                    WHEN COALESCE((v_new_modules->>'loyalty')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('loyalty_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_loyalty')::boolean, true)
                END,
                'enable_loyalty', CASE
                    WHEN COALESCE((v_new_modules->>'loyalty')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('loyalty_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_loyalty')::boolean, true)
                END,
                'owner_enable_pos', CASE
                    WHEN COALESCE((v_new_modules->>'pos')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_pos')::boolean, true)
                END,
                'enable_pos', CASE
                    WHEN COALESCE((v_new_modules->>'pos')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_pos')::boolean, true)
                END,
                'owner_enable_orders', CASE
                    WHEN COALESCE((v_new_modules->>'orders')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_orders')::boolean, true)
                END,
                'enable_orders', CASE
                    WHEN COALESCE((v_new_modules->>'orders')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_orders')::boolean, true)
                END,
                'owner_enable_bookings', CASE
                    WHEN COALESCE((v_new_modules->>'bookings')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_bookings')::boolean, true)
                END,
                'enable_bookings', CASE
                    WHEN COALESCE((v_new_modules->>'bookings')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_bookings')::boolean, true)
                END,
                'owner_enable_kds', CASE
                    WHEN COALESCE((v_new_modules->>'kds')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_kds')::boolean, true)
                END,
                'enable_kds', CASE
                    WHEN COALESCE((v_new_modules->>'kds')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_kds')::boolean, true)
                END,
                'owner_enable_drivers', CASE
                    WHEN COALESCE((v_new_modules->>'drivers')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_drivers')::boolean, true)
                END,
                'enable_drivers', CASE
                    WHEN COALESCE((v_new_modules->>'drivers')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_drivers')::boolean, true)
                END,
                'owner_enable_inventory', CASE
                    WHEN COALESCE((v_new_modules->>'inventory')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'owner_enable_inventory')::boolean, true)
                END,
                'enable_inventory', CASE
                    WHEN COALESCE((v_new_modules->>'inventory')::boolean, true) = false THEN false
                    WHEN v_new_mode IN ('pos_only', 'full') THEN true
                    ELSE COALESCE((fulfillment_settings->>'enable_inventory')::boolean, true)
                END
            ),
            updated_at = now()
        WHERE tenant_id = p_tenant_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'tenant_id', p_tenant_id,
        'operating_mode', v_new_mode,
        'allowed_modules', v_new_modules
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.master_update_tenant(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;

-- 7️⃣ تحديث دالة جلب هوية الوكيل حسب الدومين أو الـ Slug (get_active_tenant_by_domain) لتشمل موديل التشغيل
CREATE OR REPLACE FUNCTION public.get_active_tenant_by_domain(p_host TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_host TEXT;
    v_rec RECORD;
BEGIN
    v_clean_host := LOWER(TRIM(COALESCE(p_host, '')));
    v_clean_host := REGEXP_REPLACE(v_clean_host, '^https?://', '');
    IF v_clean_host LIKE '%:%' THEN
        v_clean_host := SPLIT_PART(v_clean_host, ':', 1);
    END IF;
    v_clean_host := REGEXP_REPLACE(v_clean_host, '^www\.', '');

    -- 1. مطابقة مباشرة بالدومين المخصص أو الـ slug أو الـ id
    IF v_clean_host <> '' AND v_clean_host <> 'localhost' AND v_clean_host <> '127.0.0.1' THEN
        SELECT * INTO v_rec
        FROM public.tenants
        WHERE status = 'active'
          AND (
              REGEXP_REPLACE(LOWER(COALESCE(custom_domain, '')), '^www\.', '') = v_clean_host
              OR LOWER(slug) = v_clean_host
              OR LOWER(id) = v_clean_host
          )
        LIMIT 1;

        -- 2. مطابقة جزئية للدومينات الفرعية
        IF v_rec IS NULL THEN
            SELECT * INTO v_rec
            FROM public.tenants
            WHERE status = 'active'
              AND (
                  v_clean_host LIKE '%' || LOWER(slug) || '%'
                  OR v_clean_host LIKE '%' || LOWER(id) || '%'
              )
            LIMIT 1;
        END IF;
    END IF;

    -- 3. الافتراضي: رادار
    IF v_rec IS NULL THEN
        SELECT * INTO v_rec
        FROM public.tenants
        WHERE id = 'radar'
        LIMIT 1;
    END IF;

    IF v_rec IS NULL THEN
        RETURN jsonb_build_object(
            'id', 'radar',
            'name', 'رادار',
            'brand_name', 'رادار',
            'brand_english_name', 'Radar',
            'domain', 'myradar.sarl',
            'operating_mode', 'full',
            'allowed_modules', public.resolve_tenant_allowed_modules('full', NULL)
        );
    END IF;

    RETURN jsonb_build_object(
        'id', v_rec.id,
        'name', v_rec.name,
        'brand_name', v_rec.name,
        'name_en', v_rec.name_en,
        'brand_english_name', v_rec.name_en,
        'tagline', v_rec.tagline,
        'slug', v_rec.slug,
        'logo_url', v_rec.logo_url,
        'favicon_url', COALESCE(v_rec.favicon_url, v_rec.logo_url),
        'domain', v_rec.custom_domain,
        'custom_domain', v_rec.custom_domain,
        'support_phone', v_rec.support_phone,
        'support_whatsapp', v_rec.support_whatsapp,
        'support_email', v_rec.support_email,
        'primary_color_hex', v_rec.primary_color_hex,
        'accent_color_hex', v_rec.accent_color_hex,
        'pwa_name', v_rec.pwa_name,
        'copyright_holder', v_rec.copyright_holder,
        'admin_name', v_rec.admin_name,
        'admin_phone', v_rec.admin_phone,
        'admin_email', v_rec.admin_email,
        'status', v_rec.status,
        'operating_mode', COALESCE(v_rec.operating_mode, 'full'),
        'allowed_modules', public.resolve_tenant_allowed_modules(v_rec.operating_mode, v_rec.allowed_modules),
        'is_white_label', (v_rec.id <> 'radar')
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_tenant_by_domain(TEXT) TO anon, authenticated, service_role;

-- 8️⃣ تحديث دالة حفظ إعدادات وموديولات المتجر (update_store_fulfillment_settings) لفرض سقف رخصة الوكيل ودعم UUID أو Slug
DROP FUNCTION IF EXISTS public.update_store_fulfillment_settings(UUID, JSONB);
DROP FUNCTION IF EXISTS public.update_store_fulfillment_settings(UUID, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.update_store_fulfillment_settings(TEXT, JSONB);
DROP FUNCTION IF EXISTS public.update_store_fulfillment_settings(TEXT, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.update_store_fulfillment_settings(
    p_store_id TEXT,
    p_fulfillment_settings JSONB,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_clean_key TEXT;
    v_target_id UUID;
    v_existing_settings JSONB;
    v_store_tenant TEXT;
    v_tenant_mode TEXT;
    v_tenant_allowed JSONB;
    v_sanitized JSONB;
    v_merged JSONB;
    v_updated JSONB;
BEGIN
    v_clean_key := TRIM(COALESCE(p_store_id, ''));
    IF v_clean_key = '' OR p_fulfillment_settings IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: store_id and fulfillment_settings are required';
    END IF;

    SELECT
        s.id,
        COALESCE(s.fulfillment_settings, '{}'::jsonb),
        s.tenant_id,
        COALESCE(t.operating_mode, 'full'),
        public.resolve_tenant_allowed_modules(t.operating_mode, t.allowed_modules)
    INTO
        v_target_id,
        v_existing_settings,
        v_store_tenant,
        v_tenant_mode,
        v_tenant_allowed
    FROM public.stores s
    LEFT JOIN public.tenants t ON t.id = s.tenant_id
    WHERE s.id::text = v_clean_key OR LOWER(s.slug) = LOWER(v_clean_key)
    LIMIT 1;

    IF v_target_id IS NULL THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND';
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
    IF v_sanitized ? 'wallet_pass_config' THEN
        v_merged := v_existing_settings || v_sanitized;
        v_merged := jsonb_set(
            v_merged,
            '{wallet_pass_config}',
            COALESCE(v_existing_settings->'wallet_pass_config', '{}'::jsonb) || (v_sanitized->'wallet_pass_config')
        );
    ELSE
        v_merged := v_existing_settings || v_sanitized;
    END IF;

    UPDATE public.stores
    SET
        fulfillment_settings = v_merged,
        updated_at = now()
    WHERE id = v_target_id
    RETURNING fulfillment_settings INTO v_updated;

    RETURN jsonb_build_object(
        'success', true,
        'store_id', v_target_id,
        'fulfillment_settings', v_updated
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_store_fulfillment_settings(TEXT, JSONB, TEXT) TO anon, authenticated, service_role;

-- 9️⃣ دوال تحكم المنصة الأم المباشر بمتاجر أي وكيل (Master Control Store Governance)
CREATE OR REPLACE FUNCTION public.master_get_tenant_stores(
    p_master_token TEXT,
    p_tenant_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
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

GRANT EXECUTE ON FUNCTION public.master_get_tenant_stores(TEXT, TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.master_update_store_control(
    p_master_token TEXT,
    p_store_id UUID,
    p_data JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_auth BOOLEAN := FALSE;
    v_mode TEXT;
    v_fs_patch JSONB := '{}'::jsonb;
    v_new_status TEXT;
BEGIN
    IF public.is_valid_master_token(p_master_token)
       OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
       OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
        v_is_auth := TRUE;
    END IF;

    IF NOT v_is_auth THEN
        RAISE EXCEPTION 'Access Denied: Invalid Sovereign Token (401 Unauthorized)';
    END IF;

    IF p_store_id IS NULL THEN
        RAISE EXCEPTION 'store_id is required';
    END IF;

    v_new_status := NULLIF(TRIM(COALESCE(p_data->>'status', '')), '');

    IF p_data ? 'operating_mode' THEN
        v_mode := p_data->>'operating_mode';
        IF v_mode = 'loyalty_only' THEN
            v_fs_patch := v_fs_patch || jsonb_build_object(
                'business_type', 'retail_loyalty',
                'owner_enable_loyalty', true, 'enable_loyalty', true,
                'owner_enable_pos', false, 'enable_pos', false,
                'owner_enable_orders', false, 'enable_orders', false,
                'owner_enable_bookings', false, 'enable_bookings', false,
                'owner_enable_kds', false, 'enable_kds', false,
                'owner_enable_drivers', false, 'enable_drivers', false,
                'owner_enable_inventory', false, 'enable_inventory', false
            );
        ELSIF v_mode = 'pos_only' THEN
            v_fs_patch := v_fs_patch || jsonb_build_object(
                'business_type', 'custom',
                'owner_enable_loyalty', false, 'enable_loyalty', false,
                'owner_enable_pos', true, 'enable_pos', true,
                'owner_enable_orders', true, 'enable_orders', true,
                'owner_enable_bookings', true, 'enable_bookings', true,
                'owner_enable_kds', true, 'enable_kds', true,
                'owner_enable_drivers', true, 'enable_drivers', true,
                'owner_enable_inventory', true, 'enable_inventory', true
            );
        ELSIF v_mode = 'full' THEN
            v_fs_patch := v_fs_patch || jsonb_build_object(
                'business_type', 'custom',
                'owner_enable_loyalty', true, 'enable_loyalty', true,
                'owner_enable_pos', true, 'enable_pos', true,
                'owner_enable_orders', true, 'enable_orders', true,
                'owner_enable_bookings', true, 'enable_bookings', true,
                'owner_enable_kds', true, 'enable_kds', true,
                'owner_enable_drivers', true, 'enable_drivers', true,
                'owner_enable_inventory', true, 'enable_inventory', true
            );
        END IF;
    END IF;

    IF p_data ? 'fulfillment_patch' AND jsonb_typeof(p_data->'fulfillment_patch') = 'object' THEN
        v_fs_patch := v_fs_patch || (p_data->'fulfillment_patch');
    END IF;

    UPDATE public.stores
    SET
        status = COALESCE(v_new_status, status),
        fulfillment_settings = COALESCE(fulfillment_settings, '{}'::jsonb) || v_fs_patch,
        updated_at = now()
    WHERE id = p_store_id;

    RETURN jsonb_build_object(
        'success', true,
        'store_id', p_store_id
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.master_update_store_control(TEXT, UUID, JSONB) TO anon, authenticated, service_role;

-- 🔟 تحديث دالة التحقق من الجلسة (verify_super_admin_session) لإرجاع موديل التشغيل والأنظمة المرخصة للوكيل
CREATE OR REPLACE FUNCTION public.verify_super_admin_session()
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_is_super BOOLEAN;
    v_email TEXT;
    v_uid UUID;
    v_admin RECORD;
    v_tenant_rec RECORD;
    v_role TEXT;
    v_tenant_id TEXT;
BEGIN
    v_uid := auth.uid();
    v_email := LOWER(COALESCE(auth.jwt() ->> 'email', 'service_role'));
    v_role := auth.jwt() -> 'app_metadata' ->> 'role';
    v_tenant_id := auth.jwt() -> 'app_metadata' ->> 'tenant_id';

    -- أ) فحص مسؤول وكالة معتمد (tenant_admin)
    IF v_role = 'tenant_admin' THEN
        SELECT * INTO v_tenant_rec
        FROM public.tenants
        WHERE id = v_tenant_id
        LIMIT 1;

        IF v_tenant_rec.id IS NOT NULL AND v_tenant_rec.status <> 'active' THEN
            RETURN jsonb_build_object(
                'authenticated', false,
                'is_super_admin', false,
                'error', 'TENANT_SUSPENDED',
                'message', 'تم إيقاف حساب الوكالة إدارياً من المنصة الأم'
            );
        END IF;

        RETURN jsonb_build_object(
            'authenticated', true,
            'is_super_admin', true,
            'role', 'tenant_admin',
            'tenant_id', v_tenant_id,
            'operating_mode', COALESCE(v_tenant_rec.operating_mode, 'full'),
            'allowed_modules', public.resolve_tenant_allowed_modules(v_tenant_rec.operating_mode, v_tenant_rec.allowed_modules),
            'admin_id', v_uid,
            'email', v_email,
            'full_name', COALESCE(
                NULLIF(TRIM(v_tenant_rec.admin_name), ''),
                NULLIF(TRIM(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''),
                'مدير وكالة ' || COALESCE(v_tenant_rec.name, v_tenant_id)
            ),
            'phone', COALESCE(
                NULLIF(TRIM(v_tenant_rec.admin_phone), ''),
                NULLIF(TRIM(v_tenant_rec.support_whatsapp), ''),
                ''
            ),
            'permissions', jsonb_build_object(
                'can_manage_stores', true,
                'can_manage_billing', true,
                'can_view_financials', true,
                'can_manage_partners', true,
                'can_send_notifications', true
            )
        );
    END IF;

    -- ب) فحص مالك المنظومة الشامل (Super Admin)
    v_is_super := (
        (auth.jwt() -> 'app_metadata' ->> 'is_super_admin')::boolean IS TRUE
        OR v_role = 'super_admin'
        OR auth.role() = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
    );

    IF NOT v_is_super THEN
        SELECT * INTO v_admin
        FROM public.super_admin_users
        WHERE (user_id = v_uid OR LOWER(email) = v_email) AND is_active = true
        LIMIT 1;

        IF v_admin.user_id IS NOT NULL THEN
            v_is_super := TRUE;
        END IF;
    END IF;

    IF NOT v_is_super THEN
        RETURN jsonb_build_object(
            'authenticated', false,
            'is_super_admin', false,
            'error', 'UNAUTHORIZED',
            'message', 'الحساب الحالي غير مصرح له بإدارة المنصة'
        );
    END IF;

    RETURN jsonb_build_object(
        'authenticated', true,
        'is_super_admin', true,
        'role', 'super_admin',
        'tenant_id', COALESCE(v_tenant_id, 'radar'),
        'operating_mode', 'full',
        'allowed_modules', public.resolve_tenant_allowed_modules('full', NULL),
        'admin_id', v_uid,
        'email', v_email,
        'full_name', COALESCE(v_admin.full_name, 'صلاح الطيب (مالك المنظومة)'),
        'phone', COALESCE(v_admin.phone, ''),
        'permissions', jsonb_build_object(
            'can_manage_stores', true,
            'can_delete_stores', true,
            'can_manage_billing', true,
            'can_view_financials', true,
            'can_manage_partners', true,
            'can_send_notifications', true,
            'can_manage_admins', true,
            'can_reset_platform', true
        )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_super_admin_session() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

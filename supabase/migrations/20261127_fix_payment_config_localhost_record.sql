-- ==============================================================================
-- 20261127_fix_payment_config_localhost_record.sql
-- Fix PostgreSQL 55000 ("record v_tenant is not assigned yet") when
-- get_platform_payment_gateway_config is called with 'localhost', '127.0.0.1',
-- empty string, or NULL in an Incognito browser.
-- Using `v_tenant public.tenants%ROWTYPE` initializes v_tenant.id safely as NULL.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_platform_payment_gateway_config(p_host text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_host TEXT;
    v_tenant public.tenants%ROWTYPE;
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

NOTIFY pgrst, 'reload schema';

COMMIT;

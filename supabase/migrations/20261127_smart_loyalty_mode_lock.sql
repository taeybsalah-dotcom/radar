-- ==============================================================================
-- 20261127_smart_loyalty_mode_lock.sql
-- Smart Loyalty Mode Lock (القفل الذكي لنظام الولاء):
--   1. get_store_loyalty_lock_status(p_store_id): fast indexed check whether
--      a store already has active loyalty balances or points/stamps audit logs.
--   2. Guard inside update_store_fulfillment_settings: blocks changing
--      wallet_pass_config.loyalty_mode once loyalty activity exists.
--   3. admin_switch_store_loyalty_mode_secure: agency/super-admin-only RPC to
--      switch loyalty_mode safely with optional customer wallet_balance reset
--      and full audit logging.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Fast Indexed Lock-Status RPC: get_store_loyalty_lock_status
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_store_loyalty_lock_status(p_store_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_store RECORD;
    v_active_balance_customers INTEGER := 0;
    v_has_loyalty_audit BOOLEAN := FALSE;
    v_is_locked BOOLEAN := FALSE;
    v_saved_mode TEXT;
BEGIN
    IF p_store_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: store_id is required';
    END IF;

    SELECT id, name, fulfillment_settings INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND: المتجر غير موجود';
    END IF;

    SELECT COUNT(*)::integer INTO v_active_balance_customers
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (COALESCE(wallet_balance, 0) > 0 OR COALESCE(lifetime_xp, 0) > 0);

    SELECT EXISTS (
        SELECT 1
        FROM public.audit_logs
        WHERE store_id = p_store_id
          AND COALESCE(points_changed, 0) <> 0
    ) INTO v_has_loyalty_audit;

    v_is_locked := (v_active_balance_customers > 0 OR v_has_loyalty_audit);
    v_saved_mode := NULLIF(LOWER(TRIM(COALESCE(v_store.fulfillment_settings->'wallet_pass_config'->>'loyalty_mode', ''))), '');

    RETURN jsonb_build_object(
        'success', true,
        'store_id', p_store_id,
        'is_locked', v_is_locked,
        'active_mode', v_saved_mode,
        'active_balance_customers', v_active_balance_customers,
        'has_loyalty_events', v_has_loyalty_audit
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_store_loyalty_lock_status(UUID) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2️⃣ Guard inside update_store_fulfillment_settings (preserve signature & ceiling)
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
    v_sanitized JSONB;
    v_merged JSONB;
    v_updated JSONB;
    v_existing_mode TEXT;
    v_requested_mode TEXT;
    v_has_activity BOOLEAN := FALSE;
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
$function$;

GRANT EXECUTE ON FUNCTION public.update_store_fulfillment_settings(text, jsonb, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3️⃣ Agency/SuperAdmin Sovereign Override RPC: admin_switch_store_loyalty_mode_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_switch_store_loyalty_mode_secure(
    p_store_id UUID,
    p_new_mode TEXT,
    p_reset_balances BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_store RECORD;
    v_curr_tenant TEXT;
    v_authorized BOOLEAN := FALSE;
    v_clean_mode TEXT;
    v_old_mode TEXT;
    v_existing_fs JSONB;
    v_existing_wpc JSONB;
    v_new_wpc JSONB;
    v_new_lockscreen TEXT;
    v_new_welcome_type TEXT;
    v_reset_count INTEGER := 0;
    v_updated_store RECORD;
BEGIN
    IF p_store_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PARAMETERS: معرف المتجر مطلوب';
    END IF;

    v_clean_mode := LOWER(TRIM(COALESCE(p_new_mode, '')));
    IF v_clean_mode NOT IN ('stamps', 'points') THEN
        RAISE EXCEPTION 'INVALID_LOYALTY_MODE: النمط المسموح فقط stamps أو points';
    END IF;

    SELECT * INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'STORE_NOT_FOUND: المتجر غير موجود';
    END IF;

    IF auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
        v_authorized := TRUE;
    END IF;

    IF NOT v_authorized AND auth.uid() IS NOT NULL THEN
        BEGIN
            IF public.is_super_admin() THEN
                v_authorized := TRUE;
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;

        IF NOT v_authorized THEN
            BEGIN
                v_curr_tenant := public.current_tenant_id();
                IF v_curr_tenant IS NOT NULL AND v_curr_tenant = v_store.tenant_id THEN
                    v_authorized := TRUE;
                END IF;
            EXCEPTION WHEN OTHERS THEN NULL;
            END;
        END IF;
    END IF;

    IF NOT v_authorized THEN
        RAISE EXCEPTION 'UNAUTHORIZED: صلاحية تغيير نمط الولاء بعد التشغيل محصورة بالوكيل أو مالك المنصة فقط';
    END IF;

    v_existing_fs := COALESCE(v_store.fulfillment_settings, '{}'::jsonb);
    v_existing_wpc := COALESCE(v_existing_fs->'wallet_pass_config', '{}'::jsonb);
    v_old_mode := COALESCE(NULLIF(LOWER(TRIM(v_existing_wpc->>'loyalty_mode')), ''), 'points');

    IF p_reset_balances IS TRUE THEN
        UPDATE public.store_customers
        SET
            wallet_balance = 0,
            updated_at = now()
        WHERE store_id = p_store_id
          AND COALESCE(wallet_balance, 0) <> 0;
        GET DIAGNOSTICS v_reset_count = ROW_COUNT;
    END IF;

    v_new_lockscreen := CASE
        WHEN v_clean_mode = 'stamps'
            THEN 'أهلاً بك بالقرب من {store}! تفضل بزيارتنا ولديك {stamps} أختام ومكافأة بانتظارك ☕🎁'
        ELSE 'أهلاً بك بالقرب من {store}! لديك {points} نقطة ومكافآت بانتظارك 🎁'
    END;

    v_new_wpc := v_existing_wpc || jsonb_build_object(
        'loyalty_mode', v_clean_mode,
        'lockscreen_message_template', v_new_lockscreen,
        'updated_at', now()
    );

    v_new_welcome_type := CASE
        WHEN v_clean_mode = 'stamps' AND UPPER(COALESCE(v_store.welcome_gift_type, 'POINTS')) = 'POINTS' THEN 'STAMPS'
        WHEN v_clean_mode = 'points' AND UPPER(COALESCE(v_store.welcome_gift_type, 'STAMPS')) = 'STAMPS' THEN 'POINTS'
        ELSE v_store.welcome_gift_type
    END;

    UPDATE public.stores
    SET
        fulfillment_settings = jsonb_set(
            jsonb_set(v_existing_fs, '{wallet_pass_config}', v_new_wpc),
            '{loyalty_mode_switch_history}',
            COALESCE(v_existing_fs->'loyalty_mode_switch_history', '[]'::jsonb) || jsonb_build_array(
                jsonb_build_object(
                    'old_mode', v_old_mode,
                    'new_mode', v_clean_mode,
                    'reset_balances', p_reset_balances,
                    'reset_customers_count', v_reset_count,
                    'actor_uid', auth.uid(),
                    'switched_at', now()
                )
            )
        ),
        welcome_gift_type = v_new_welcome_type,
        updated_at = now()
    WHERE id = p_store_id
    RETURNING * INTO v_updated_store;

    RETURN jsonb_build_object(
        'success', true,
        'store', row_to_json(v_updated_store),
        'old_mode', v_old_mode,
        'new_mode', v_clean_mode,
        'reset_balances', p_reset_balances,
        'reset_customers_count', v_reset_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_switch_store_loyalty_mode_secure(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_switch_store_loyalty_mode_secure(UUID, TEXT, BOOLEAN) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

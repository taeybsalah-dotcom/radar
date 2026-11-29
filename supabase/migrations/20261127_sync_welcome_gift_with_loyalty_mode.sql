-- ==============================================================================
-- 20261127_sync_welcome_gift_with_loyalty_mode.sql
-- Keep welcome_gift_type & welcome_points strictly synchronized with
-- fulfillment_settings->wallet_pass_config->>loyalty_mode across:
--   1. Existing rows in public.stores
--   2. update_store_fulfillment_settings (and persist merchant loyalty/welcome edits)
--   3. admin_switch_store_loyalty_mode_secure
--   4. register_or_get_customer_wallet (strict safety cap in stamps mode)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Repair existing live stores rows whose welcome_gift mismatches loyalty_mode
-- ------------------------------------------------------------------------------
UPDATE public.stores
SET
    welcome_gift_type = 'STAMPS',
    welcome_points = CASE
        WHEN COALESCE(welcome_points, 1) BETWEEN 1 AND 3 THEN welcome_points
        ELSE 1
    END,
    updated_at = now()
WHERE LOWER(COALESCE(fulfillment_settings->'wallet_pass_config'->>'loyalty_mode', 'points')) = 'stamps'
  AND (
      UPPER(COALESCE(welcome_gift_type, 'POINTS')) = 'POINTS'
      OR (
          UPPER(COALESCE(welcome_gift_type, 'POINTS')) = 'STAMPS'
          AND (welcome_points IS NULL OR welcome_points < 1 OR welcome_points > 3)
      )
  );

UPDATE public.stores
SET
    welcome_gift_type = 'POINTS',
    welcome_points = CASE
        WHEN COALESCE(welcome_points, 0) BETWEEN 1 AND 3 THEN 50
        ELSE GREATEST(0, COALESCE(welcome_points, 50))
    END,
    updated_at = now()
WHERE LOWER(COALESCE(fulfillment_settings->'wallet_pass_config'->>'loyalty_mode', 'points')) <> 'stamps'
  AND UPPER(COALESCE(welcome_gift_type, 'POINTS')) = 'STAMPS';

-- ------------------------------------------------------------------------------
-- 2️⃣ Update update_store_fulfillment_settings to persist & normalize welcome fields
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
    v_curr_ppr NUMERIC;
    v_curr_gift_type TEXT;
    v_curr_welcome_pts INTEGER;
    v_curr_offer_title TEXT;
    v_sanitized JSONB;
    v_merged JSONB;
    v_updated JSONB;
    v_existing_mode TEXT;
    v_requested_mode TEXT;
    v_final_mode TEXT;
    v_has_activity BOOLEAN := FALSE;
    v_next_ppr NUMERIC;
    v_raw_gift_type TEXT;
    v_next_gift_type TEXT;
    v_raw_welcome_pts_text TEXT;
    v_raw_welcome_pts INTEGER;
    v_next_welcome_pts INTEGER;
    v_next_offer_title TEXT;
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
        public.resolve_tenant_allowed_modules(t.operating_mode, t.allowed_modules),
        COALESCE(s.points_per_riyal, 1.0),
        s.welcome_gift_type,
        s.welcome_points,
        s.welcome_offer_title
    INTO
        v_target_id,
        v_existing_settings,
        v_store_tenant,
        v_tenant_mode,
        v_tenant_allowed,
        v_curr_ppr,
        v_curr_gift_type,
        v_curr_welcome_pts,
        v_curr_offer_title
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

    v_final_mode := LOWER(TRIM(COALESCE(v_merged->'wallet_pass_config'->>'loyalty_mode', 'points')));

    -- Normalize points_per_riyal (>= 1)
    IF (v_sanitized ? 'points_per_riyal')
       AND NULLIF(TRIM(COALESCE(v_sanitized->>'points_per_riyal', '')), '') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_next_ppr := GREATEST(1::numeric, (TRIM(v_sanitized->>'points_per_riyal'))::numeric);
    ELSE
        v_next_ppr := GREATEST(1::numeric, COALESCE(v_curr_ppr, 1.0));
    END IF;

    -- Normalize welcome_gift_type strictly against final loyalty_mode
    v_raw_gift_type := UPPER(TRIM(COALESCE(
        NULLIF(v_sanitized->>'welcome_gift_type', ''),
        NULLIF(v_curr_gift_type, ''),
        CASE WHEN v_final_mode = 'stamps' THEN 'STAMPS' ELSE 'POINTS' END
    )));
    IF v_raw_gift_type NOT IN ('POINTS', 'STAMPS', 'OFFER', 'NONE') THEN
        v_raw_gift_type := CASE WHEN v_final_mode = 'stamps' THEN 'STAMPS' ELSE 'POINTS' END;
    END IF;

    v_next_gift_type := CASE
        WHEN v_final_mode = 'stamps' AND v_raw_gift_type = 'POINTS' THEN 'STAMPS'
        WHEN v_final_mode <> 'stamps' AND v_raw_gift_type = 'STAMPS' THEN 'POINTS'
        ELSE v_raw_gift_type
    END;

    -- Normalize welcome_points strictly against final gift type
    v_raw_welcome_pts_text := NULLIF(TRIM(COALESCE(v_sanitized->>'welcome_points', '')), '');
    IF v_raw_welcome_pts_text ~ '^-?[0-9]+$' THEN
        v_raw_welcome_pts := v_raw_welcome_pts_text::integer;
    ELSE
        v_raw_welcome_pts := v_curr_welcome_pts;
    END IF;

    IF v_next_gift_type = 'STAMPS' THEN
        IF v_raw_welcome_pts IS NULL OR v_raw_welcome_pts < 1 OR v_raw_welcome_pts > 3 THEN
            v_next_welcome_pts := 1;
        ELSE
            v_next_welcome_pts := v_raw_welcome_pts;
        END IF;
    ELSIF v_next_gift_type = 'POINTS' THEN
        IF UPPER(COALESCE(v_curr_gift_type, '')) = 'STAMPS'
           AND (v_raw_welcome_pts_text IS NULL OR COALESCE(v_raw_welcome_pts, 0) < 10) THEN
            v_next_welcome_pts := 50;
        ELSE
            v_next_welcome_pts := GREATEST(0, COALESCE(v_raw_welcome_pts, 50));
        END IF;
    ELSE
        v_next_welcome_pts := 0;
    END IF;

    IF v_sanitized ? 'welcome_offer_title' THEN
        v_next_offer_title := TRIM(COALESCE(v_sanitized->>'welcome_offer_title', ''));
    ELSE
        v_next_offer_title := v_curr_offer_title;
    END IF;

    -- Keep mirrored keys inside fulfillment_settings consistent as well
    v_merged := v_merged || jsonb_build_object(
        'points_per_riyal', v_next_ppr,
        'welcome_gift_type', v_next_gift_type,
        'welcome_points', v_next_welcome_pts,
        'welcome_offer_title', COALESCE(v_next_offer_title, '')
    );

    UPDATE public.stores
    SET
        fulfillment_settings = v_merged,
        points_per_riyal = v_next_ppr,
        welcome_gift_type = v_next_gift_type,
        welcome_points = v_next_welcome_pts,
        welcome_offer_title = v_next_offer_title,
        updated_at = now()
    WHERE id = v_target_id
    RETURNING fulfillment_settings INTO v_updated;

    RETURN jsonb_build_object(
        'success', true,
        'store_id', v_target_id,
        'fulfillment_settings', v_updated,
        'points_per_riyal', v_next_ppr,
        'welcome_gift_type', v_next_gift_type,
        'welcome_points', v_next_welcome_pts,
        'welcome_offer_title', v_next_offer_title
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.update_store_fulfillment_settings(text, jsonb, text) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3️⃣ Update admin_switch_store_loyalty_mode_secure to sync welcome_points too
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
    v_new_welcome_points INTEGER;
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

    IF v_clean_mode = 'stamps' AND UPPER(COALESCE(v_new_welcome_type, 'STAMPS')) = 'STAMPS' THEN
        v_new_welcome_points := CASE
            WHEN COALESCE(v_store.welcome_points, 1) BETWEEN 1 AND 3 THEN v_store.welcome_points
            ELSE 1
        END;
    ELSIF v_clean_mode = 'points' AND UPPER(COALESCE(v_new_welcome_type, 'POINTS')) = 'POINTS' THEN
        v_new_welcome_points := CASE
            WHEN COALESCE(v_store.welcome_points, 0) BETWEEN 1 AND 3 THEN 50
            ELSE GREATEST(0, COALESCE(v_store.welcome_points, 50))
        END;
    ELSE
        v_new_welcome_points := COALESCE(v_store.welcome_points, 0);
    END IF;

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
        welcome_points = v_new_welcome_points,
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

-- ------------------------------------------------------------------------------
-- 4️⃣ Harden register_or_get_customer_wallet welcome stamps cap
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.register_or_get_customer_wallet(
    p_store_id uuid,
    p_phone text,
    p_name text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_cust public.store_customers%ROWTYPE;
    v_store RECORD;
    v_welcome_points INT := 0;
    v_welcome_stamps INT := 0;
    v_gift_type TEXT := 'POINTS';
    v_offer_title TEXT;
    v_welcome_code TEXT;
    v_tier RECORD;
    v_coupons JSONB := '[]'::jsonb;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_wallet_cfg JSONB;
    v_loyalty_mode TEXT := 'points';
    v_stamps_target INT := 6;
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL OR TRIM(COALESCE(p_phone, '')) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT');
    END IF;

    v_clean_phone := TRIM(p_phone);
    v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
    v_norm_phone := RIGHT(REGEXP_REPLACE(v_clean_phone, '[^0-9]', '', 'g'), 9);

    IF length(v_norm_phone) < 9 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PHONE', 'message', 'رقم الجوال غير صحيح');
    END IF;

    SELECT id, name, welcome_gift_type, welcome_points, welcome_offer_title, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    v_wallet_cfg := COALESCE(v_store.fulfillment_settings->'wallet_pass_config', '{}'::jsonb);
    v_loyalty_mode := LOWER(COALESCE(v_wallet_cfg->>'loyalty_mode', 'points'));
    v_stamps_target := GREATEST(2, COALESCE((v_wallet_cfg->>'stamps_target')::int, 6));

    v_gift_type := COALESCE(UPPER(BTRIM(v_store.welcome_gift_type)), 'POINTS');

    -- فحص وجود العميل
    SELECT * INTO v_cust
    FROM public.store_customers
    WHERE store_id = p_store_id
      AND (
          phone = v_clean_phone
          OR RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 9) = v_norm_phone
      )
    FOR UPDATE
    LIMIT 1;

    -- إذا كان مسجلاً مسبقاً، حدّث الاسم إن وجد
    IF v_cust.id IS NOT NULL THEN
        IF p_name IS NOT NULL AND TRIM(p_name) <> '' AND (v_cust.name IS NULL OR v_cust.name IN ('عميل', 'عميل مميز')) THEN
            UPDATE public.store_customers
            SET name = TRIM(p_name), updated_at = v_now
            WHERE id = v_cust.id;
            v_cust.name := TRIM(p_name);
        END IF;
    ELSE
        -- عميل جديد: احتساب الهدية الترحيبية بحسب النمط المعتمد للمتجر مع سقف حماية صارم للأختام
        IF v_loyalty_mode = 'stamps' THEN
            IF v_gift_type IN ('STAMPS', 'POINTS') THEN
                v_welcome_stamps := LEAST(
                    GREATEST(1, v_stamps_target - 1),
                    3,
                    CASE
                        WHEN COALESCE(v_store.welcome_points, 1) BETWEEN 1 AND 3
                            THEN v_store.welcome_points
                        ELSE 1
                    END
                );
                v_welcome_points := v_welcome_stamps;
            ELSE
                v_welcome_points := 0;
            END IF;
        ELSIF v_gift_type IN ('POINTS', 'STAMPS') THEN
            v_welcome_points := GREATEST(0, COALESCE(v_store.welcome_points, 50));
        ELSE
            v_welcome_points := 0;
        END IF;

        INSERT INTO public.store_customers (
            store_id, phone, name, wallet_balance, lifetime_xp, visits_count, last_visit_date, created_at, updated_at
        ) VALUES (
            p_store_id, '0' || v_norm_phone, COALESCE(NULLIF(TRIM(p_name), ''), 'عميل مميز'),
            v_welcome_points, v_welcome_points, 1, v_now, v_now, v_now
        )
        RETURNING * INTO v_cust;

        IF v_welcome_points > 0 THEN
            INSERT INTO public.audit_logs (
                store_id, customer_id, customer_phone, customer_name, points_changed, purchase_amount,
                action, event_type, entry_method, metadata, created_at
            ) VALUES (
                p_store_id, v_cust.id, v_cust.phone, v_cust.name, v_welcome_points, 0,
                'ADJUSTMENT',
                CASE WHEN v_loyalty_mode = 'stamps' OR v_gift_type = 'STAMPS' THEN 'WELCOME_STAMPS' ELSE 'WELCOME_BONUS' END,
                'AUTO_SYSTEM',
                jsonb_build_object(
                    'source', 'AUTO_REGISTRATION',
                    'loyalty_mode', v_loyalty_mode,
                    'note', CASE WHEN v_loyalty_mode = 'stamps' OR v_gift_type = 'STAMPS'
                                 THEN 'ختم ترحيبي مجاني مضاف للبطاقة 💮'
                                 ELSE 'نقاط تسجيل وترحيب بالعميل ⭐' END
                ),
                v_now
            );
        END IF;

        -- إذا كانت هدية الترحيب كوبون عرض (OFFER)، نصدر الكوبون رسمياً في جدول customer_coupons لمرة واحدة
        IF v_gift_type = 'OFFER' THEN
            v_offer_title := COALESCE(NULLIF(BTRIM(v_store.welcome_offer_title), ''), 'هدية ترحيبية مجانية 🎁');
            v_welcome_code := 'WELCOME-' || UPPER(SUBSTR(MD5(v_cust.id::text || v_now::text || random()::text), 1, 6));

            INSERT INTO public.customer_coupons (
                store_id, customer_id, customer_phone, customer_name,
                privilege_id, privilege_title, coupon_code, cost_points,
                status, valid_start_time, valid_end_time, purchased_at
            ) VALUES (
                p_store_id, v_cust.id, v_cust.phone, COALESCE(v_cust.name, 'عميل مميز'),
                NULL, v_offer_title, v_welcome_code, 0,
                'ACTIVE', '00:00', '23:59', v_now
            );
        END IF;
    END IF;

    -- جلب الرتبة
    SELECT id, tier_name, required_xp, badge_color INTO v_tier
    FROM public.tiers
    WHERE store_id = p_store_id AND required_xp <= v_cust.lifetime_xp
    ORDER BY required_xp DESC LIMIT 1;

    -- جلب الكوبونات النشطة
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', c.id, 'coupon_code', c.coupon_code, 'privilege_id', c.privilege_id,
        'privilege_title', c.privilege_title, 'privilege_image_url', c.privilege_image_url,
        'cost_points', c.cost_points, 'status', c.status,
        'valid_start_time', c.valid_start_time, 'valid_end_time', c.valid_end_time,
        'purchased_at', c.purchased_at
    )), '[]'::jsonb)
    INTO v_coupons
    FROM public.customer_coupons c
    WHERE c.store_id = p_store_id
      AND c.customer_id = v_cust.id
      AND c.status = 'ACTIVE';

    RETURN jsonb_build_object(
        'success', true,
        'customer', jsonb_build_object(
            'id', v_cust.id,
            'store_id', v_cust.store_id,
            'phone', v_cust.phone,
            'name', v_cust.name,
            'wallet_balance', v_cust.wallet_balance,
            'lifetime_xp', v_cust.lifetime_xp,
            'visits_count', COALESCE(v_cust.visits_count, 1),
            'last_visit_date', v_cust.last_visit_date,
            'active_game_invites', COALESCE(v_cust.active_game_invites, '[]'::jsonb),
            'tier_name', COALESCE(v_tier.tier_name, 'ضيف'),
            'badge_color', COALESCE(v_tier.badge_color, '#64748B'),
            'created_at', v_cust.created_at
        ),
        'coupons', v_coupons
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.register_or_get_customer_wallet(uuid, text, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

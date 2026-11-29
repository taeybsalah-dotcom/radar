-- ==============================================================================
-- 20261128_unified_portal_notifications_and_wallet_messages.sql
-- Unified Cloud Notification Engine & Wallet Lock-Screen Message Support:
--   1. Add latest_notification_title, latest_notification_body, latest_notification_at
--      to public.store_customers
--   2. Update fn_touch_apple_pass_updated_at & trg_touch_apple_pass_updated_at
--      to also fire when latest_notification_at changes
--   3. Update passkit_get_push_targets to support store-wide p_broadcast = TRUE
--   4. Create public.portal_notifications (strictly RLS-locked)
--   5. Create SECURITY DEFINER RPCs:
--      - send_portal_notification_secure
--      - get_portal_notifications_secure
--      - mark_portal_notifications_read_secure
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Add custom lock-screen notification columns to store_customers
-- ------------------------------------------------------------------------------
ALTER TABLE public.store_customers
    ADD COLUMN IF NOT EXISTS latest_notification_title TEXT,
    ADD COLUMN IF NOT EXISTS latest_notification_body TEXT,
    ADD COLUMN IF NOT EXISTS latest_notification_at TIMESTAMPTZ;

-- ------------------------------------------------------------------------------
-- 2️⃣ Update trigger on store_customers to touch Apple Wallet pass_updated_at
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_touch_apple_pass_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
    IF NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance
       OR NEW.lifetime_xp IS DISTINCT FROM OLD.lifetime_xp
       OR NEW.latest_notification_at IS DISTINCT FROM OLD.latest_notification_at THEN
        UPDATE public.apple_pass_registrations
        SET pass_updated_at = now(),
            updated_at = now()
        WHERE store_id = NEW.store_id
          AND customer_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_apple_pass_updated_at ON public.store_customers;
CREATE TRIGGER trg_touch_apple_pass_updated_at
    AFTER UPDATE OF wallet_balance, lifetime_xp, latest_notification_at ON public.store_customers
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_touch_apple_pass_updated_at();

-- ------------------------------------------------------------------------------
-- 3️⃣ Update passkit_get_push_targets to support p_broadcast = TRUE
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.passkit_get_push_targets(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.passkit_get_push_targets(
    p_store_id UUID,
    p_customer_id UUID DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_broadcast BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_target_customer_id UUID := p_customer_id;
    v_norm_phone TEXT;
    v_targets JSONB := '[]'::jsonb;
BEGIN
    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'STORE_ID_REQUIRED', 'targets', '[]'::jsonb);
    END IF;

    -- Store-wide Apple Wallet broadcast mode
    IF COALESCE(p_broadcast, FALSE) = TRUE AND v_target_customer_id IS NULL AND NULLIF(TRIM(COALESCE(p_phone, '')), '') IS NULL THEN
        UPDATE public.apple_pass_registrations
        SET pass_updated_at = now(),
            updated_at = now()
        WHERE store_id = p_store_id;

        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'push_token', r.push_token,
            'pass_type_id', r.pass_type_id,
            'serial_number', r.serial_number,
            'device_library_id', r.device_library_id,
            'customer_id', r.customer_id
        )), '[]'::jsonb)
        INTO v_targets
        FROM public.apple_pass_registrations r
        WHERE r.store_id = p_store_id
          AND COALESCE(TRIM(r.push_token), '') <> '';

        RETURN jsonb_build_object(
            'success', true,
            'broadcast', true,
            'targets', v_targets
        );
    END IF;

    IF v_target_customer_id IS NULL AND NULLIF(TRIM(COALESCE(p_phone, '')), '') IS NOT NULL THEN
        v_norm_phone := RIGHT(
            REGEXP_REPLACE(
                translate(TRIM(p_phone), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                '[^0-9]', '', 'g'
            ),
            9
        );
        IF LENGTH(v_norm_phone) >= 8 THEN
            SELECT id INTO v_target_customer_id
            FROM public.store_customers
            WHERE store_id = p_store_id
              AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 9) = v_norm_phone
            LIMIT 1;
        END IF;
    END IF;

    IF v_target_customer_id IS NULL THEN
        RETURN jsonb_build_object('success', true, 'targets', '[]'::jsonb);
    END IF;

    UPDATE public.apple_pass_registrations
    SET pass_updated_at = now(),
        updated_at = now()
    WHERE store_id = p_store_id
      AND customer_id = v_target_customer_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'push_token', r.push_token,
        'pass_type_id', r.pass_type_id,
        'serial_number', r.serial_number,
        'device_library_id', r.device_library_id
    )), '[]'::jsonb)
    INTO v_targets
    FROM public.apple_pass_registrations r
    WHERE r.store_id = p_store_id
      AND r.customer_id = v_target_customer_id
      AND COALESCE(TRIM(r.push_token), '') <> '';

    RETURN jsonb_build_object(
        'success', true,
        'customer_id', v_target_customer_id,
        'targets', v_targets
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.passkit_get_push_targets(UUID, UUID, TEXT, BOOLEAN) TO anon, authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4️⃣ Unified Cross-Portal Notifications Table (Strictly Locked Down)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NULL,
    store_id UUID NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    sender_portal TEXT NOT NULL DEFAULT 'system',
    sender_name TEXT NULL,
    target_portal TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NULL,
    target_phone TEXT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    sound_type TEXT NOT NULL DEFAULT 'notification',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portal_notif_portal_store_created
    ON public.portal_notifications (target_portal, store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_notif_portal_phone_created
    ON public.portal_notifications (target_portal, target_phone, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_notif_portal_target_created
    ON public.portal_notifications (target_portal, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_portal_notif_tenant_created
    ON public.portal_notifications (tenant_id, created_at DESC);

ALTER TABLE public.portal_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.portal_notifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.portal_notifications TO service_role;

-- ------------------------------------------------------------------------------
-- 5️⃣ SECURITY DEFINER RPC: send_portal_notification_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_portal_notification_secure(
    p_target_type TEXT,
    p_title TEXT,
    p_body TEXT,
    p_store_id UUID DEFAULT NULL,
    p_target_id TEXT DEFAULT NULL,
    p_target_phone TEXT DEFAULT NULL,
    p_sender_portal TEXT DEFAULT 'store',
    p_sender_name TEXT DEFAULT NULL,
    p_sound_type TEXT DEFAULT 'notification',
    p_tenant_id TEXT DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::jsonb,
    p_staff_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_target_type TEXT := LOWER(TRIM(COALESCE(p_target_type, '')));
    v_title TEXT := NULLIF(TRIM(COALESCE(p_title, '')), '');
    v_body TEXT := NULLIF(TRIM(COALESCE(p_body, '')), '');
    v_target_portal TEXT;
    v_store_id UUID := p_store_id;
    v_tenant_id TEXT := NULLIF(TRIM(COALESCE(p_tenant_id, '')), '');
    v_jwt_role TEXT := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');
    v_jwt_tenant TEXT := NULLIF(TRIM(COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')), '');
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID;
    v_staff_id_str TEXT;
    v_has_auth BOOLEAN := FALSE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_clean_phone TEXT;
    v_norm_phone TEXT;
    v_phone_last9 TEXT;
    v_store_tenant TEXT;
    v_inserted public.portal_notifications%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_active();

    IF v_title IS NULL OR v_body IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_CONTENT', 'message', 'عنوان الإشعار ونص الرسالة مطلوبان');
    END IF;

    -- Map target_type -> canonical target_portal
    v_target_portal := CASE v_target_type
        WHEN 'customer' THEN 'customer'
        WHEN 'all_customers' THEN 'customer'
        WHEN 'store' THEN 'store'
        WHEN 'all_stores' THEN 'store'
        WHEN 'cashier' THEN 'cashier'
        WHEN 'partner' THEN 'partner'
        WHEN 'all_partners' THEN 'partner'
        WHEN 'super_admin' THEN 'super_admin'
        WHEN 'broadcast' THEN 'all'
        ELSE NULL
    END;

    IF v_target_portal IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_TARGET_TYPE', 'message', 'نوع الجهة المستهدفة غير صالح');
    END IF;

    -- Resolve store_id when targetType='store' and only targetId was provided as UUID
    IF v_store_id IS NULL AND v_target_type = 'store' AND COALESCE(p_target_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_store_id := p_target_id::uuid;
    END IF;

    -- Resolve tenant_id from store if store_id present
    IF v_store_id IS NOT NULL THEN
        SELECT tenant_id INTO v_store_tenant
        FROM public.stores
        WHERE id = v_store_id;
        IF v_store_tenant IS NOT NULL THEN
            v_tenant_id := v_store_tenant;
        END IF;
    END IF;

    IF v_tenant_id IS NULL AND v_jwt_tenant IS NOT NULL THEN
        v_tenant_id := v_jwt_tenant;
    END IF;

    -- Authorization checks
    IF auth.role() = 'service_role' OR public.is_super_admin() THEN
        v_has_auth := TRUE;
    ELSIF v_jwt_role = 'tenant_admin' AND v_jwt_tenant IS NOT NULL THEN
        -- Tenant Reseller Admin can notify stores, partners, or customers belonging to their tenant
        IF v_tenant_id IS NULL OR v_tenant_id = v_jwt_tenant THEN
            v_has_auth := TRUE;
        END IF;
    ELSIF v_store_id IS NOT NULL AND v_target_type IN ('customer', 'all_customers', 'cashier', 'store') THEN
        IF public.has_store_access(v_store_id) THEN
            v_has_auth := TRUE;
        ELSE
            v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
            IF v_effective_token IS NULL THEN
                BEGIN
                    v_effective_token := NULLIF(BTRIM(COALESCE(nullif(current_setting('request.headers', true), '')::json->>'x-staff-token', '')), '');
                EXCEPTION WHEN OTHERS THEN
                    v_effective_token := NULL;
                END;
            END IF;

            IF v_effective_token IS NOT NULL THEN
                v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');
                SELECT s.store_id, s.staff_id
                INTO v_staff_store_id, v_staff_id_str
                FROM public.staff_sessions s
                WHERE s.token_hash = v_token_hash
                  AND s.store_id = v_store_id
                  AND (s.expires_at IS NULL OR s.expires_at > v_now - interval '30 days')
                LIMIT 1;

                IF v_staff_store_id IS NOT NULL THEN
                    v_has_auth := TRUE;
                    UPDATE public.staff_sessions
                    SET expires_at = v_now + interval '30 days'
                    WHERE token_hash = v_token_hash;
                ELSIF v_effective_token ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                    SELECT id::text INTO v_staff_id_str
                    FROM public.store_staff
                    WHERE id = v_effective_token::uuid
                      AND store_id = v_store_id
                      AND is_active = true
                    LIMIT 1;
                    IF v_staff_id_str IS NOT NULL THEN
                        v_has_auth := TRUE;
                    END IF;
                END IF;
            END IF;
        END IF;
    END IF;

    IF NOT v_has_auth THEN
        RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'message', 'غير مصرح بإرسال هذا الإشعار');
    END IF;

    -- Normalize phone if supplied
    v_clean_phone := NULLIF(BTRIM(COALESCE(p_target_phone, '')), '');
    IF v_clean_phone IS NOT NULL THEN
        v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_norm_phone := COALESCE(
            public.normalize_saudi_phone(v_clean_phone),
            NULLIF(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), '')
        );
        v_phone_last9 := RIGHT(regexp_replace(COALESCE(v_norm_phone, v_clean_phone), '[^0-9]', '', 'g'), 9);
    END IF;

    INSERT INTO public.portal_notifications (
        tenant_id,
        store_id,
        sender_portal,
        sender_name,
        target_portal,
        target_type,
        target_id,
        target_phone,
        title,
        body,
        sound_type,
        metadata
    ) VALUES (
        v_tenant_id,
        v_store_id,
        COALESCE(NULLIF(LOWER(TRIM(p_sender_portal)), ''), 'store'),
        NULLIF(TRIM(COALESCE(p_sender_name, '')), ''),
        v_target_portal,
        v_target_type,
        NULLIF(TRIM(COALESCE(p_target_id, '')), ''),
        COALESCE(v_norm_phone, v_clean_phone),
        v_title,
        v_body,
        COALESCE(NULLIF(LOWER(TRIM(p_sound_type)), ''), 'notification'),
        COALESCE(p_metadata, '{}'::jsonb)
    )
    RETURNING * INTO v_inserted;

    -- Update customer's latest_notification_* for Apple Wallet pass backField + automatic PassKit touch trigger
    IF v_store_id IS NOT NULL THEN
        IF v_target_type = 'customer' THEN
            UPDATE public.store_customers
            SET latest_notification_title = v_title,
                latest_notification_body = v_body,
                latest_notification_at = v_now
            WHERE store_id = v_store_id
              AND (
                  (COALESCE(p_target_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND id = p_target_id::uuid)
                  OR (
                      LENGTH(COALESCE(v_phone_last9, '')) >= 8
                      AND RIGHT(regexp_replace(translate(COALESCE(phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), 9) = v_phone_last9
                  )
              );
        ELSIF v_target_type = 'all_customers' THEN
            UPDATE public.store_customers
            SET latest_notification_title = v_title,
                latest_notification_body = v_body,
                latest_notification_at = v_now
            WHERE store_id = v_store_id;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'notification', row_to_json(v_inserted)
    );
END;
$$;

-- ------------------------------------------------------------------------------
-- 6️⃣ SECURITY DEFINER RPC: get_portal_notifications_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_portal_notifications_secure(
    p_portal TEXT,
    p_store_id UUID DEFAULT NULL,
    p_target_id TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_tenant_id TEXT DEFAULT NULL,
    p_limit INT DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_portal TEXT := LOWER(TRIM(COALESCE(p_portal, '')));
    v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
    v_clean_phone TEXT := NULLIF(BTRIM(COALESCE(p_phone, '')), '');
    v_phone_last9 TEXT := NULL;
    v_clean_target_id TEXT := NULLIF(BTRIM(COALESCE(p_target_id, '')), '');
    v_tenant_id TEXT := NULLIF(BTRIM(COALESCE(p_tenant_id, '')), '');
    v_jwt_role TEXT := COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '');
    v_jwt_tenant TEXT := NULLIF(BTRIM(COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')), '');
    v_rows JSONB := '[]'::jsonb;
BEGIN
    IF v_clean_phone IS NOT NULL THEN
        v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_phone_last9 := RIGHT(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), 9);
    END IF;

    IF v_portal = 'customer' THEN
        IF p_store_id IS NULL OR (v_clean_target_id IS NULL AND LENGTH(COALESCE(v_phone_last9, '')) < 8) THEN
            RETURN jsonb_build_object('success', true, 'notifications', '[]'::jsonb);
        END IF;

        SELECT COALESCE(jsonb_agg(row_to_json(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT n.*
            FROM public.portal_notifications n
            WHERE n.store_id = p_store_id
              AND n.target_portal = 'customer'
              AND (
                  n.target_type = 'all_customers'
                  OR (
                      n.target_type = 'customer'
                      AND (
                          (v_clean_target_id IS NOT NULL AND n.target_id = v_clean_target_id)
                          OR (
                              LENGTH(COALESCE(v_phone_last9, '')) >= 8
                              AND LENGTH(regexp_replace(COALESCE(n.target_phone, ''), '[^0-9]', '', 'g')) >= 8
                              AND RIGHT(regexp_replace(COALESCE(n.target_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_last9
                          )
                      )
                  )
              )
            ORDER BY n.created_at DESC
            LIMIT v_limit
        ) sub;

    ELSIF v_portal IN ('store', 'cashier') THEN
        IF p_store_id IS NULL THEN
            RETURN jsonb_build_object('success', true, 'notifications', '[]'::jsonb);
        END IF;

        IF v_tenant_id IS NULL THEN
            SELECT tenant_id INTO v_tenant_id
            FROM public.stores
            WHERE id = p_store_id;
        END IF;

        SELECT COALESCE(jsonb_agg(row_to_json(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT n.*
            FROM public.portal_notifications n
            WHERE (
                (n.target_type = 'store' AND (n.store_id = p_store_id OR n.target_id = p_store_id::text))
                OR (v_portal = 'cashier' AND n.target_type = 'cashier' AND n.store_id = p_store_id)
                OR (n.target_type IN ('all_stores', 'broadcast') AND (n.tenant_id IS NULL OR n.tenant_id = v_tenant_id))
            )
            ORDER BY n.created_at DESC
            LIMIT v_limit
        ) sub;

    ELSIF v_portal = 'partner' THEN
        IF v_clean_target_id IS NULL THEN
            RETURN jsonb_build_object('success', true, 'notifications', '[]'::jsonb);
        END IF;

        IF v_tenant_id IS NULL THEN
            SELECT pa.tenant_id INTO v_tenant_id
            FROM public.partner_accounts pa
            WHERE pa.id::text = v_clean_target_id
               OR pa.slug = v_clean_target_id
            LIMIT 1;
        END IF;

        SELECT COALESCE(jsonb_agg(row_to_json(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT n.*
            FROM public.portal_notifications n
            WHERE (
                (n.target_type = 'partner' AND n.target_id = v_clean_target_id)
                OR (n.target_type IN ('all_partners', 'broadcast') AND (n.tenant_id IS NULL OR n.tenant_id = v_tenant_id))
            )
            ORDER BY n.created_at DESC
            LIMIT v_limit
        ) sub;

    ELSIF v_portal = 'super_admin' THEN
        IF NOT (auth.role() = 'service_role' OR public.is_super_admin() OR v_jwt_role = 'tenant_admin') THEN
            RETURN jsonb_build_object('success', false, 'error', 'UNAUTHORIZED', 'notifications', '[]'::jsonb);
        END IF;

        SELECT COALESCE(jsonb_agg(row_to_json(sub) ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_rows
        FROM (
            SELECT n.*
            FROM public.portal_notifications n
            WHERE n.target_portal IN ('super_admin', 'all')
              AND (
                  public.is_super_admin()
                  OR auth.role() = 'service_role'
                  OR n.tenant_id IS NULL
                  OR n.tenant_id = v_jwt_tenant
              )
            ORDER BY n.created_at DESC
            LIMIT v_limit
        ) sub;
    END IF;

    RETURN jsonb_build_object('success', true, 'notifications', COALESCE(v_rows, '[]'::jsonb));
END;
$$;

-- ------------------------------------------------------------------------------
-- 7️⃣ SECURITY DEFINER RPC: mark_portal_notifications_read_secure
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_portal_notifications_read_secure(
    p_ids UUID[] DEFAULT NULL,
    p_portal TEXT DEFAULT NULL,
    p_store_id UUID DEFAULT NULL,
    p_target_id TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_delete BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_portal TEXT := LOWER(TRIM(COALESCE(p_portal, '')));
    v_clean_phone TEXT := NULLIF(BTRIM(COALESCE(p_phone, '')), '');
    v_phone_last9 TEXT := NULL;
    v_clean_target_id TEXT := NULLIF(BTRIM(COALESCE(p_target_id, '')), '');
    v_now TIMESTAMPTZ := clock_timestamp();
    v_count INT := 0;
BEGIN
    IF v_clean_phone IS NOT NULL THEN
        v_clean_phone := translate(v_clean_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
        v_phone_last9 := RIGHT(regexp_replace(v_clean_phone, '[^0-9]', '', 'g'), 9);
    END IF;

    IF p_ids IS NOT NULL AND array_length(p_ids, 1) > 0 THEN
        IF COALESCE(p_delete, FALSE) = TRUE THEN
            -- Hard-delete only direct 1:1 notifications; mark shared broadcasts as read instead so other recipients aren't wiped
            DELETE FROM public.portal_notifications
            WHERE id = ANY(p_ids)
              AND target_type IN ('customer', 'store', 'cashier', 'partner', 'super_admin')
              AND (
                  target_type <> 'customer'
                  OR (
                      (p_store_id IS NULL OR store_id = p_store_id)
                      AND (
                          (v_clean_target_id IS NOT NULL AND target_id = v_clean_target_id)
                          OR (
                              LENGTH(COALESCE(v_phone_last9, '')) >= 8
                              AND RIGHT(regexp_replace(COALESCE(target_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_last9
                          )
                          OR public.is_super_admin()
                          OR auth.role() = 'service_role'
                      )
                  )
              );
            GET DIAGNOSTICS v_count = ROW_COUNT;

            UPDATE public.portal_notifications
            SET is_read = TRUE,
                read_at = COALESCE(read_at, v_now)
            WHERE id = ANY(p_ids)
              AND target_type IN ('all_customers', 'all_stores', 'all_partners', 'broadcast');
        ELSE
            UPDATE public.portal_notifications
            SET is_read = TRUE,
                read_at = COALESCE(read_at, v_now)
            WHERE id = ANY(p_ids);
            GET DIAGNOSTICS v_count = ROW_COUNT;
        END IF;

        RETURN jsonb_build_object('success', true, 'affected', v_count);
    END IF;

    -- Bulk scope update (mark all read / clear all for a recipient)
    IF COALESCE(p_delete, FALSE) = TRUE THEN
        IF v_portal = 'customer' AND p_store_id IS NOT NULL THEN
            DELETE FROM public.portal_notifications
            WHERE store_id = p_store_id
              AND target_type = 'customer'
              AND (
                  (v_clean_target_id IS NOT NULL AND target_id = v_clean_target_id)
                  OR (
                      LENGTH(COALESCE(v_phone_last9, '')) >= 8
                      AND RIGHT(regexp_replace(COALESCE(target_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_last9
                  )
              );
            GET DIAGNOSTICS v_count = ROW_COUNT;
        ELSIF v_portal IN ('store', 'cashier') AND p_store_id IS NOT NULL THEN
            DELETE FROM public.portal_notifications
            WHERE target_type IN ('store', 'cashier')
              AND (store_id = p_store_id OR target_id = p_store_id::text);
            GET DIAGNOSTICS v_count = ROW_COUNT;
        ELSIF v_portal = 'partner' AND v_clean_target_id IS NOT NULL THEN
            DELETE FROM public.portal_notifications
            WHERE target_type = 'partner'
              AND target_id = v_clean_target_id;
            GET DIAGNOSTICS v_count = ROW_COUNT;
        END IF;
    ELSE
        IF v_portal = 'customer' AND p_store_id IS NOT NULL THEN
            UPDATE public.portal_notifications
            SET is_read = TRUE,
                read_at = COALESCE(read_at, v_now)
            WHERE store_id = p_store_id
              AND target_portal = 'customer'
              AND is_read = FALSE
              AND (
                  target_type = 'all_customers'
                  OR (v_clean_target_id IS NOT NULL AND target_id = v_clean_target_id)
                  OR (
                      LENGTH(COALESCE(v_phone_last9, '')) >= 8
                      AND RIGHT(regexp_replace(COALESCE(target_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_last9
                  )
              );
            GET DIAGNOSTICS v_count = ROW_COUNT;
        ELSIF v_portal IN ('store', 'cashier') AND p_store_id IS NOT NULL THEN
            UPDATE public.portal_notifications
            SET is_read = TRUE,
                read_at = COALESCE(read_at, v_now)
            WHERE is_read = FALSE
              AND (
                  (target_type IN ('store', 'cashier') AND (store_id = p_store_id OR target_id = p_store_id::text))
                  OR target_type IN ('all_stores', 'broadcast')
              );
            GET DIAGNOSTICS v_count = ROW_COUNT;
        ELSIF v_portal = 'partner' AND v_clean_target_id IS NOT NULL THEN
            UPDATE public.portal_notifications
            SET is_read = TRUE,
                read_at = COALESCE(read_at, v_now)
            WHERE is_read = FALSE
              AND (
                  (target_type = 'partner' AND target_id = v_clean_target_id)
                  OR target_type IN ('all_partners', 'broadcast')
              );
            GET DIAGNOSTICS v_count = ROW_COUNT;
        END IF;
    END IF;

    RETURN jsonb_build_object('success', true, 'affected', v_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.send_portal_notification_secure(TEXT, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_portal_notifications_secure(TEXT, UUID, TEXT, TEXT, TEXT, INT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_portal_notifications_read_secure(UUID[], TEXT, UUID, TEXT, TEXT, BOOLEAN) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

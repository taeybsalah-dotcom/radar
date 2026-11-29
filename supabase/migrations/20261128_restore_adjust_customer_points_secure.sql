-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: RESTORE ADJUST CUSTOMER POINTS / STAMPS SECURE RPC
-- Migration: 20261128_restore_adjust_customer_points_secure.sql
-- Purpose:
--   1. Restore public.adjust_customer_points_secure after legacy overloads were
--      dropped in 20261117_fix_scanner_points_and_loyalty_rpcs.sql.
--   2. Enforce admin-only authorization (admin/owner/manager/super_admin/
--      service_role/master_token) with self-healing session TTL on valid
--      staff_sessions rows.
--   3. Adapt audit_logs event_type and error copy to the store's actual
--      loyalty_mode (stamps / cashback / points / tiers) and enforce explicit
--      tenant_id isolation.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.adjust_customer_points_secure(uuid, uuid, integer, text, text, text);
DROP FUNCTION IF EXISTS public.adjust_customer_points_secure(uuid, uuid, integer, text, text, text, text);

CREATE OR REPLACE FUNCTION public.adjust_customer_points_secure(
    p_store_id uuid,
    p_customer_id uuid,
    p_points_delta integer,
    p_reason text,
    p_staff_token text DEFAULT NULL::text,
    p_staff_name text DEFAULT NULL::text,
    p_master_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_cust RECORD;
    v_effective_token TEXT;
    v_token_hash TEXT;
    v_staff_store_id UUID := NULL;
    v_staff_id_str TEXT := NULL;
    v_has_admin_access BOOLEAN := FALSE;
    v_staff_uuid UUID := NULL;
    v_loyalty_mode TEXT := 'points';
    v_unit_label TEXT := 'النقاط';
    v_event_type TEXT := 'MANUAL_POINTS_ADJUSTMENT';
    v_new_balance INT;
    v_new_lifetime INT;
    v_actual_delta INT;
    v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
    -- 1. Platform Kill-Switch Check
    PERFORM public.assert_platform_active();

    -- 2. Resolve Store & Loyalty Mode
    SELECT id, name, tenant_id, fulfillment_settings
    INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STORE_NOT_FOUND',
            'message', 'المتجر غير موجود'
        );
    END IF;

    v_loyalty_mode := LOWER(TRIM(COALESCE(
        v_store.fulfillment_settings->'wallet_pass_config'->>'loyalty_mode',
        'points'
    )));

    v_unit_label := CASE
        WHEN v_loyalty_mode = 'stamps' THEN 'الأختام'
        WHEN v_loyalty_mode = 'cashback' THEN 'الرصيد'
        ELSE 'النقاط'
    END;

    v_event_type := CASE
        WHEN v_loyalty_mode = 'stamps' THEN 'MANUAL_STAMPS_ADJUSTMENT'
        WHEN v_loyalty_mode = 'cashback' THEN 'MANUAL_CASHBACK_ADJUSTMENT'
        ELSE 'MANUAL_POINTS_ADJUSTMENT'
    END;

    -- 3. Resolve Effective Staff Token (Param or x-staff-token Header)
    v_effective_token := NULLIF(BTRIM(COALESCE(p_staff_token, '')), '');
    IF v_effective_token IS NULL THEN
        BEGIN
            v_effective_token := NULLIF(BTRIM(COALESCE(
                nullif(current_setting('request.headers', true), '')::json->>'x-staff-token',
                ''
            )), '');
        EXCEPTION WHEN OTHERS THEN
            v_effective_token := NULL;
        END;
    END IF;

    -- 4. Require Store Admin / Manager / Owner / Super Admin / Master Token
    IF public.is_super_admin()
       OR auth.role() = 'service_role'
       OR (p_master_token IS NOT NULL AND public.is_valid_master_token(p_master_token))
       OR public.is_store_admin(p_store_id)
       OR public.has_valid_staff_access(p_store_id, TRUE) THEN
        v_has_admin_access := TRUE;
    END IF;

    IF v_effective_token IS NOT NULL THEN
        v_token_hash := encode(sha256(convert_to(v_effective_token, 'UTF8')), 'hex');

        SELECT s.store_id, s.staff_id
        INTO v_staff_store_id, v_staff_id_str
        FROM public.staff_sessions s
        WHERE s.token_hash = v_token_hash
          AND s.store_id = p_store_id
          AND s.role IN ('admin', 'owner', 'manager')
        LIMIT 1;

        IF v_staff_store_id = p_store_id THEN
            v_has_admin_access := TRUE;
            UPDATE public.staff_sessions
            SET expires_at = v_now + interval '30 days'
            WHERE token_hash = v_token_hash;
        END IF;
    END IF;

    IF NOT v_has_admin_access THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح: تعديل رصيد ' || v_unit_label || ' اليدوي متاح لمدير المتجر فقط'
        );
    END IF;

    -- 5. Validate Delta and Reason
    IF COALESCE(p_points_delta, 0) = 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'ZERO_DELTA',
            'message', 'قيمة التعديل يجب ألا تكون صفراً'
        );
    END IF;

    IF p_reason IS NULL OR BTRIM(p_reason) = '' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'REASON_REQUIRED',
            'message', 'سبب تعديل ' || v_unit_label || ' إلزامي للتوثيق في سجل الرقابة'
        );
    END IF;

    -- 6. Atomic Row Lock on Customer
    SELECT * INTO v_cust
    FROM public.store_customers
    WHERE id = p_customer_id
      AND store_id = p_store_id
    FOR UPDATE
    LIMIT 1;

    IF v_cust.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'CUSTOMER_NOT_FOUND',
            'message', 'العميل غير موجود في هذا المتجر'
        );
    END IF;

    v_new_balance := GREATEST(0, COALESCE(v_cust.wallet_balance, 0) + p_points_delta);
    v_actual_delta := v_new_balance - COALESCE(v_cust.wallet_balance, 0);
    v_new_lifetime := CASE
        WHEN v_actual_delta > 0 THEN COALESCE(v_cust.lifetime_xp, 0) + v_actual_delta
        ELSE COALESCE(v_cust.lifetime_xp, 0)
    END;

    -- 7. Update Customer Balance Atomically
    UPDATE public.store_customers
    SET wallet_balance = v_new_balance,
        lifetime_xp = v_new_lifetime,
        last_visit_date = v_now,
        updated_at = v_now
    WHERE id = v_cust.id
    RETURNING * INTO v_cust;

    -- 8. Resolve Staff FK Safely
    IF v_staff_id_str IS NOT NULL AND v_staff_id_str ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_staff_uuid
        FROM public.store_staff
        WHERE id = v_staff_id_str::uuid
        LIMIT 1;
    END IF;

    -- 9. Insert Mandatory Audit Log Entry with Tenant Isolation
    INSERT INTO public.audit_logs (
        store_id,
        tenant_id,
        customer_id,
        customer_phone,
        customer_name,
        points_changed,
        purchase_amount,
        staff_id,
        action,
        event_type,
        entry_method,
        metadata,
        created_at
    ) VALUES (
        p_store_id,
        v_store.tenant_id,
        v_cust.id,
        v_cust.phone,
        v_cust.name,
        v_actual_delta,
        0,
        v_staff_uuid,
        'ADJUSTMENT',
        v_event_type,
        'manual',
        jsonb_build_object(
            'reason', BTRIM(p_reason),
            'requested_delta', p_points_delta,
            'applied_delta', v_actual_delta,
            'loyalty_mode', v_loyalty_mode,
            'cashier_name', COALESCE(NULLIF(BTRIM(p_staff_name), ''), 'مدير المتجر'),
            'customer_name', v_cust.name
        ),
        v_now
    );

    RETURN jsonb_build_object(
        'success', true,
        'customer_id', v_cust.id,
        'phone', v_cust.phone,
        'name', v_cust.name,
        'new_balance', v_cust.wallet_balance,
        'lifetime_xp', v_cust.lifetime_xp,
        'applied_delta', v_actual_delta,
        'loyalty_mode', v_loyalty_mode,
        'customer', jsonb_build_object(
            'id', v_cust.id,
            'store_id', v_cust.store_id,
            'phone', v_cust.phone,
            'name', v_cust.name,
            'wallet_balance', v_cust.wallet_balance,
            'lifetime_xp', v_cust.lifetime_xp,
            'visits_count', COALESCE(v_cust.visits_count, 0),
            'is_active', COALESCE(v_cust.is_active, true),
            'last_visit_date', v_cust.last_visit_date,
            'created_at', v_cust.created_at
        )
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.adjust_customer_points_secure(uuid, uuid, integer, text, text, text, text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

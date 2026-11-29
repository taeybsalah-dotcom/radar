-- ==============================================================================
-- 🛡️ AL-ATHAR CORE: SECURE STORE WALLET RPCs (ELIMINATE ANON 401 ON store_wallets)
-- Migration: 20261129_secure_store_wallet_rpcs.sql
-- Purpose:
--   Replace direct client REST queries against public.store_wallets (which
--   return HTTP 401 Unauthorized under anon privilege lockdown) with
--   admin-authenticated SECURITY DEFINER RPCs.
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.get_store_wallet_secure(uuid, text);
CREATE OR REPLACE FUNCTION public.get_store_wallet_secure(
    p_store_id uuid,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_row public.store_wallets%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STORE_ID_REQUIRED',
            'message', 'معرف المتجر مطلوب'
        );
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح'
        );
    END IF;

    SELECT * INTO v_row
    FROM public.store_wallets
    WHERE store_id = p_store_id
    LIMIT 1;

    RETURN jsonb_build_object(
        'success', true,
        'wallet', CASE WHEN v_row.id IS NOT NULL THEN to_jsonb(v_row) ELSE NULL END
    );
END;
$function$;

DROP FUNCTION IF EXISTS public.update_store_wallet_secure(uuid, jsonb, text);
CREATE OR REPLACE FUNCTION public.update_store_wallet_secure(
    p_store_id uuid,
    p_updates jsonb,
    p_staff_token text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
    v_store RECORD;
    v_existing public.store_wallets%ROWTYPE;
    v_row public.store_wallets%ROWTYPE;
    v_now TIMESTAMPTZ := clock_timestamp();
    v_sms_quota INT := 0;
    v_sms_used INT := 0;
    v_wa_quota INT := 100;
    v_wa_used INT := 0;
    v_cashier_limit INT := 2;
    v_extra_cashiers INT := 0;
    v_whatsapp_provider TEXT := 'direct';
    v_meta_phone_id TEXT := NULL;
    v_meta_waba_id TEXT := NULL;
    v_meta_access_token TEXT := NULL;
BEGIN
    PERFORM public.assert_platform_active();

    IF p_store_id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STORE_ID_REQUIRED',
            'message', 'معرف المتجر مطلوب'
        );
    END IF;

    SELECT id, tenant_id INTO v_store
    FROM public.stores
    WHERE id = p_store_id;

    IF v_store.id IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'STORE_NOT_FOUND',
            'message', 'المتجر غير موجود'
        );
    END IF;

    IF NOT public._verify_store_admin_access(p_store_id, p_staff_token) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'UNAUTHORIZED_ADMIN',
            'message', 'غير مصرح'
        );
    END IF;

    SELECT * INTO v_existing
    FROM public.store_wallets
    WHERE store_id = p_store_id
    LIMIT 1;

    IF v_existing.id IS NOT NULL THEN
        v_sms_quota := COALESCE((p_updates->>'sms_quota')::int, v_existing.sms_quota, 0);
        v_sms_used := COALESCE((p_updates->>'sms_used')::int, v_existing.sms_used, 0);
        v_wa_quota := COALESCE((p_updates->>'wa_quota')::int, v_existing.wa_quota, 100);
        v_wa_used := COALESCE((p_updates->>'wa_used')::int, v_existing.wa_used, 0);
        v_cashier_limit := COALESCE((p_updates->>'cashier_limit')::int, v_existing.cashier_limit, 2);
        v_extra_cashiers := COALESCE((p_updates->>'extra_cashiers_purchased')::int, v_existing.extra_cashiers_purchased, 0);
        v_whatsapp_provider := CASE WHEN p_updates ? 'whatsapp_provider'
            THEN COALESCE(NULLIF(BTRIM(p_updates->>'whatsapp_provider'), ''), 'direct')
            ELSE COALESCE(v_existing.whatsapp_provider, 'direct') END;
        v_meta_phone_id := CASE WHEN p_updates ? 'meta_phone_number_id'
            THEN NULLIF(BTRIM(p_updates->>'meta_phone_number_id'), '')
            ELSE v_existing.meta_phone_number_id END;
        v_meta_waba_id := CASE WHEN p_updates ? 'meta_waba_id'
            THEN NULLIF(BTRIM(p_updates->>'meta_waba_id'), '')
            ELSE v_existing.meta_waba_id END;
        v_meta_access_token := CASE WHEN p_updates ? 'meta_access_token'
            THEN NULLIF(BTRIM(p_updates->>'meta_access_token'), '')
            ELSE v_existing.meta_access_token END;

        UPDATE public.store_wallets
        SET sms_quota = v_sms_quota,
            sms_used = v_sms_used,
            wa_quota = v_wa_quota,
            wa_used = v_wa_used,
            cashier_limit = v_cashier_limit,
            extra_cashiers_purchased = v_extra_cashiers,
            whatsapp_provider = v_whatsapp_provider,
            meta_phone_number_id = v_meta_phone_id,
            meta_waba_id = v_meta_waba_id,
            meta_access_token = v_meta_access_token,
            updated_at = v_now
        WHERE store_id = p_store_id
        RETURNING * INTO v_row;
    ELSE
        v_sms_quota := COALESCE((p_updates->>'sms_quota')::int, 0);
        v_sms_used := COALESCE((p_updates->>'sms_used')::int, 0);
        v_wa_quota := COALESCE((p_updates->>'wa_quota')::int, 100);
        v_wa_used := COALESCE((p_updates->>'wa_used')::int, 0);
        v_cashier_limit := COALESCE((p_updates->>'cashier_limit')::int, 2);
        v_extra_cashiers := COALESCE((p_updates->>'extra_cashiers_purchased')::int, 0);
        v_whatsapp_provider := COALESCE(NULLIF(BTRIM(p_updates->>'whatsapp_provider'), ''), 'direct');
        v_meta_phone_id := NULLIF(BTRIM(COALESCE(p_updates->>'meta_phone_number_id', '')), '');
        v_meta_waba_id := NULLIF(BTRIM(COALESCE(p_updates->>'meta_waba_id', '')), '');
        v_meta_access_token := NULLIF(BTRIM(COALESCE(p_updates->>'meta_access_token', '')), '');

        INSERT INTO public.store_wallets (
            store_id,
            tenant_id,
            sms_quota,
            sms_used,
            wa_quota,
            wa_used,
            cashier_limit,
            extra_cashiers_purchased,
            whatsapp_provider,
            meta_phone_number_id,
            meta_waba_id,
            meta_access_token,
            created_at,
            updated_at
        ) VALUES (
            p_store_id,
            v_store.tenant_id,
            v_sms_quota,
            v_sms_used,
            v_wa_quota,
            v_wa_used,
            v_cashier_limit,
            v_extra_cashiers,
            v_whatsapp_provider,
            v_meta_phone_id,
            v_meta_waba_id,
            v_meta_access_token,
            v_now,
            v_now
        )
        RETURNING * INTO v_row;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'wallet', to_jsonb(v_row)
    );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_store_wallet_secure(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_store_wallet_secure(uuid, jsonb, text) TO anon, authenticated, service_role;

COMMIT;

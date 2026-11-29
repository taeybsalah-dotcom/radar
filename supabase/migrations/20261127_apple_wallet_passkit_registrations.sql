-- ==============================================================================
-- 20261127_apple_wallet_passkit_registrations.sql
-- Apple PassKit Web Service Storage & Triggering:
--   1. public.apple_pass_registrations (locked down; RPC-only access)
--   2. Trigger on store_customers (wallet_balance, lifetime_xp) -> updates pass_updated_at
--   3. 5 SECURITY DEFINER RPCs:
--      - passkit_register_device
--      - passkit_unregister_device
--      - passkit_list_updated_passes
--      - passkit_get_push_targets
--      - passkit_remove_dead_push_token
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Apple Wallet Device Registration Table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.apple_pass_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_library_id TEXT NOT NULL,
    push_token TEXT NOT NULL,
    pass_type_id TEXT NOT NULL,
    serial_number TEXT NOT NULL,
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES public.store_customers(id) ON DELETE CASCADE,
    auth_token_hash TEXT NOT NULL,
    pass_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_apple_pass_reg_device_type_serial UNIQUE (device_library_id, pass_type_id, serial_number)
);

CREATE INDEX IF NOT EXISTS idx_apple_pass_reg_store_customer
    ON public.apple_pass_registrations (store_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_apple_pass_reg_device_type
    ON public.apple_pass_registrations (device_library_id, pass_type_id, pass_updated_at DESC);

ALTER TABLE public.apple_pass_registrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.apple_pass_registrations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.apple_pass_registrations TO service_role;

-- ------------------------------------------------------------------------------
-- 2️⃣ Trigger: automatically bump pass_updated_at whenever customer balance/XP changes
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_touch_apple_pass_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
    IF NEW.wallet_balance IS DISTINCT FROM OLD.wallet_balance
       OR NEW.lifetime_xp IS DISTINCT FROM OLD.lifetime_xp THEN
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
    AFTER UPDATE OF wallet_balance, lifetime_xp ON public.store_customers
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_touch_apple_pass_updated_at();

-- ------------------------------------------------------------------------------
-- 3️⃣ PassKit RPCs (called by Cloudflare Worker / Edge PassKit Service)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.passkit_register_device(
    p_device_id TEXT,
    p_push_token TEXT,
    p_pass_type_id TEXT,
    p_serial_number TEXT,
    p_store_id UUID,
    p_customer_id UUID,
    p_auth_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_exists BOOLEAN := FALSE;
    v_was_present BOOLEAN := FALSE;
BEGIN
    IF COALESCE(TRIM(p_device_id), '') = ''
       OR COALESCE(TRIM(p_push_token), '') = ''
       OR COALESCE(TRIM(p_pass_type_id), '') = ''
       OR COALESCE(TRIM(p_serial_number), '') = ''
       OR p_store_id IS NULL
       OR p_customer_id IS NULL
       OR COALESCE(TRIM(p_auth_token_hash), '') = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PARAMETERS');
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.store_customers
        WHERE id = p_customer_id
          AND store_id = p_store_id
    ) INTO v_exists;

    IF NOT v_exists THEN
        RETURN jsonb_build_object('success', false, 'error', 'CUSTOMER_NOT_FOUND');
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.apple_pass_registrations
        WHERE device_library_id = TRIM(p_device_id)
          AND pass_type_id = TRIM(p_pass_type_id)
          AND serial_number = TRIM(p_serial_number)
    ) INTO v_was_present;

    INSERT INTO public.apple_pass_registrations (
        device_library_id,
        push_token,
        pass_type_id,
        serial_number,
        store_id,
        customer_id,
        auth_token_hash,
        pass_updated_at,
        created_at,
        updated_at
    ) VALUES (
        TRIM(p_device_id),
        TRIM(p_push_token),
        TRIM(p_pass_type_id),
        TRIM(p_serial_number),
        p_store_id,
        p_customer_id,
        LOWER(TRIM(p_auth_token_hash)),
        now(),
        now(),
        now()
    )
    ON CONFLICT (device_library_id, pass_type_id, serial_number) DO UPDATE
    SET push_token = EXCLUDED.push_token,
        auth_token_hash = EXCLUDED.auth_token_hash,
        updated_at = now();

    RETURN jsonb_build_object(
        'success', true,
        'created', (NOT v_was_present)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.passkit_unregister_device(
    p_device_id TEXT,
    p_pass_type_id TEXT,
    p_serial_number TEXT,
    p_auth_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_deleted INTEGER := 0;
BEGIN
    DELETE FROM public.apple_pass_registrations
    WHERE device_library_id = TRIM(COALESCE(p_device_id, ''))
      AND pass_type_id = TRIM(COALESCE(p_pass_type_id, ''))
      AND serial_number = TRIM(COALESCE(p_serial_number, ''))
      AND LOWER(auth_token_hash) = LOWER(TRIM(COALESCE(p_auth_token_hash, '')));

    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    RETURN jsonb_build_object(
        'success', true,
        'deleted', v_deleted
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.passkit_list_updated_passes(
    p_device_id TEXT,
    p_pass_type_id TEXT,
    p_updated_since TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_since_ts TIMESTAMPTZ := NULL;
    v_clean_since TEXT;
    v_serials TEXT[] := ARRAY[]::TEXT[];
    v_last_updated TEXT;
BEGIN
    v_clean_since := NULLIF(TRIM(COALESCE(p_updated_since, '')), '');
    IF v_clean_since IS NOT NULL THEN
        IF v_clean_since ~ '^[0-9]+(\.[0-9]+)?$' THEN
            v_since_ts := to_timestamp(v_clean_since::double precision);
        ELSE
            BEGIN
                v_since_ts := v_clean_since::timestamptz;
            EXCEPTION WHEN OTHERS THEN
                v_since_ts := NULL;
            END;
        END IF;
    END IF;

    SELECT COALESCE(ARRAY_AGG(r.serial_number ORDER BY r.pass_updated_at DESC), ARRAY[]::TEXT[])
    INTO v_serials
    FROM public.apple_pass_registrations r
    WHERE r.device_library_id = TRIM(COALESCE(p_device_id, ''))
      AND r.pass_type_id = TRIM(COALESCE(p_pass_type_id, ''))
      AND (v_since_ts IS NULL OR r.pass_updated_at > v_since_ts);

    v_last_updated := FLOOR(EXTRACT(EPOCH FROM clock_timestamp()))::bigint::text;

    RETURN jsonb_build_object(
        'serial_numbers', to_jsonb(COALESCE(v_serials, ARRAY[]::TEXT[])),
        'last_updated', v_last_updated
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.passkit_get_push_targets(
    p_store_id UUID,
    p_customer_id UUID DEFAULT NULL,
    p_phone TEXT DEFAULT NULL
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

CREATE OR REPLACE FUNCTION public.passkit_remove_dead_push_token(p_push_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
BEGIN
    IF NULLIF(TRIM(COALESCE(p_push_token, '')), '') IS NOT NULL THEN
        DELETE FROM public.apple_pass_registrations
        WHERE push_token = TRIM(p_push_token);
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.passkit_register_device(TEXT, TEXT, TEXT, TEXT, UUID, UUID, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.passkit_unregister_device(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.passkit_list_updated_passes(TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.passkit_get_push_targets(UUID, UUID, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.passkit_remove_dead_push_token(TEXT) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

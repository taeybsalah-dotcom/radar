-- ==============================================================================
-- 20261127_unique_branch_codes_and_loyalty_only_branches.sql
-- 1. Update handle_new_store_main_branch() so main branch gets <store_code>-B01
-- 2. Add BEFORE INSERT trigger fn_assign_unique_branch_code() on store_branches
-- 3. Backfill existing generic BR-XX codes to <store_code>-BXX
-- 4. Enforce global uniqueness on store_branches.branch_code
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1️⃣ Main Branch Auto-Creation Trigger Function (<store_code>-B01)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_store_main_branch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_store_code TEXT;
BEGIN
    v_store_code := COALESCE(
        NULLIF(TRIM(NEW.store_code), ''),
        public.derive_tenant_store_prefix(NEW.tenant_id) || '-' || UPPER(SUBSTRING(REPLACE(NEW.id::text, '-', '') FROM 1 FOR 4))
    );

    INSERT INTO public.store_branches (
        id,
        store_id,
        branch_code,
        name,
        is_main,
        status,
        created_at,
        updated_at,
        is_open,
        manual_override,
        working_hours,
        busy_mode,
        pickup_available,
        delivery_available,
        dine_in_available,
        tenant_id
    )
    VALUES (
        NEW.id,
        NEW.id,
        v_store_code || '-B01',
        'الفرع الرئيسي',
        true,
        'active',
        NOW(),
        NOW(),
        true,
        'auto',
        '{}'::jsonb,
        false,
        true,
        true,
        true,
        COALESCE(NEW.tenant_id, 'radar')
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2️⃣ Unique Branch Code Generator Trigger on public.store_branches
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_assign_unique_branch_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
    v_store RECORD;
    v_store_code TEXT;
    v_seq INTEGER;
    v_candidate TEXT;
BEGIN
    SELECT id, store_code, tenant_id INTO v_store
    FROM public.stores
    WHERE id = NEW.store_id
    LIMIT 1;

    v_store_code := COALESCE(
        NULLIF(TRIM(v_store.store_code), ''),
        public.derive_tenant_store_prefix(COALESCE(v_store.tenant_id, NEW.tenant_id, 'radar'))
            || '-' || UPPER(SUBSTRING(REPLACE(NEW.store_id::text, '-', '') FROM 1 FOR 4))
    );

    IF NEW.branch_code IS NULL OR TRIM(NEW.branch_code) = '' OR TRIM(NEW.branch_code) ~* '^BR-[0-9]+$' THEN
        IF TRIM(COALESCE(NEW.branch_code, '')) ~* '^BR-([0-9]+)$' THEN
            v_seq := GREATEST(1, SUBSTRING(TRIM(NEW.branch_code) FROM '([0-9]+)$')::integer);
        ELSE
            SELECT COUNT(*) + 1 INTO v_seq
            FROM public.store_branches
            WHERE store_id = NEW.store_id;
        END IF;

        LOOP
            v_candidate := v_store_code || '-B' || LPAD(v_seq::text, 2, '0');
            EXIT WHEN NOT EXISTS (
                SELECT 1 FROM public.store_branches WHERE branch_code = v_candidate
            );
            v_seq := v_seq + 1;
        END LOOP;

        NEW.branch_code := v_candidate;
    ELSE
        NEW.branch_code := UPPER(TRIM(NEW.branch_code));
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_unique_branch_code ON public.store_branches;
CREATE TRIGGER trg_assign_unique_branch_code
BEFORE INSERT ON public.store_branches
FOR EACH ROW EXECUTE FUNCTION public.fn_assign_unique_branch_code();

-- ------------------------------------------------------------------------------
-- 3️⃣ Backfill existing generic BR-XX branch codes to <store_code>-BXX
-- ------------------------------------------------------------------------------
UPDATE public.store_branches b
SET
    branch_code = COALESCE(
        NULLIF(TRIM(s.store_code), ''),
        public.derive_tenant_store_prefix(s.tenant_id) || '-' || UPPER(SUBSTRING(REPLACE(s.id::text, '-', '') FROM 1 FOR 4))
    ) || '-B' || LPAD(SUBSTRING(TRIM(b.branch_code) FROM '([0-9]+)$'), 2, '0'),
    updated_at = NOW()
FROM public.stores s
WHERE s.id = b.store_id
  AND TRIM(COALESCE(b.branch_code, '')) ~* '^BR-[0-9]+$';

-- ------------------------------------------------------------------------------
-- 4️⃣ Global Uniqueness Index on branch_code
-- ------------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_store_branches_branch_code_global
ON public.store_branches (branch_code);

NOTIFY pgrst, 'reload schema';

COMMIT;

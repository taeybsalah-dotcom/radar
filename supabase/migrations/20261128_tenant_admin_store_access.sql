-- ==============================================================================
-- 20261128_tenant_admin_store_access.sql
-- Allow active tenant resellers (tenant_admin) to manage & access their own
-- tenant stores directly without per-store staff PIN barriers, while maintaining
-- strict tenant isolation.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.has_store_access(target_store_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.store_staff s
    JOIN public.stores st ON st.id = s.store_id
    WHERE s.user_id = auth.uid()
      AND s.store_id = target_store_id
      AND s.is_active = true
      AND st.subscription_active = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.stores st
    JOIN public.tenants t ON t.id = st.tenant_id
    WHERE st.id = target_store_id
      AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'tenant_admin'
      AND st.tenant_id = (auth.jwt() -> 'app_metadata' ->> 'tenant_id')
      AND t.status = 'active'
  );
$function$;

COMMIT;

-- ==============================================================================
-- 🚀 SUPABASE FREE-TIER DATABASE & REALTIME PERFORMANCE OPTIMIZATION
-- Authoritative Migration: 20261204_free_tier_performance_and_indexes.sql
-- 1. Adds missing composite indexes on hot multi-tenant paths to eliminate
--    hundreds of thousands of sequential table scans.
-- 2. Removes static/rarely-changed tables from supabase_realtime publication
--    to stop unnecessary realtime.list_changes WAL polling pressure.
-- 3. Runs ANALYZE on core operational tables.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1️⃣ Composite Indexes on Hot Store Queries
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_catalog_items_store_created
  ON public.catalog_items (store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_catalog_items_store_sort
  ON public.catalog_items (store_id, sort_order ASC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_bookings_store_created
  ON public.service_bookings (store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_bookings_store_phone
  ON public.service_bookings (store_id, customer_phone);

CREATE INDEX IF NOT EXISTS idx_customer_coupons_store_purchased
  ON public.customer_coupons (store_id, purchased_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_coupons_store_customer
  ON public.customer_coupons (store_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_customer_coupons_store_phone
  ON public.customer_coupons (store_id, customer_phone);

CREATE INDEX IF NOT EXISTS idx_store_orders_store_created
  ON public.store_orders (store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_orders_store_phone
  ON public.store_orders (store_id, customer_phone);

CREATE INDEX IF NOT EXISTS idx_stores_tenant_created
  ON public.stores (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stores_created_at
  ON public.stores (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_staff_store_created
  ON public.store_staff (store_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_store_drivers_store_created
  ON public.store_drivers (store_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_driver_settlements_lookup
  ON public.driver_settlements (store_id, driver_id, date);

CREATE INDEX IF NOT EXISTS idx_tiers_store_xp
  ON public.tiers (store_id, required_xp ASC);

CREATE INDEX IF NOT EXISTS idx_privileges_store_created
  ON public.privileges (store_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 2️⃣ Trim Static / Non-Operational Tables from supabase_realtime Publication
--    Keep only high-urgency live tables:
--      store_orders, service_bookings, customer_coupons, store_customers,
--      store_drivers, stores, driver_settlements
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table TEXT;
  v_drop_tables TEXT[] := ARRAY[
    'platform_system_config',
    'tiers',
    'store_specialists',
    'customer_referrals',
    'customer_warranties',
    'privileges',
    'catalog_items',
    'store_staff',
    'store_branches'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_drop_tables LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', v_table);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 3️⃣ Refresh Planner Statistics (ANALYZE)
-- ------------------------------------------------------------------------------
ANALYZE public.stores;
ANALYZE public.catalog_items;
ANALYZE public.service_bookings;
ANALYZE public.customer_coupons;
ANALYZE public.store_orders;
ANALYZE public.store_customers;
ANALYZE public.store_staff;
ANALYZE public.store_drivers;

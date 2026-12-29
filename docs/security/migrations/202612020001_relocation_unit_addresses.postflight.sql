-- LIVIO RESIDENCES
-- UNIT ADDRESSES AND MOVING REQUESTS: POSTFLIGHT
-- Read-only verification after applying the migration.

SELECT COUNT(*) AS total_units,
       COUNT(*) FILTER (WHERE NULLIF(btrim(unit_address), '') IS NULL) AS units_without_address
FROM public.property_units;

SELECT property_id, lower(btrim(unit_address)) AS normalized_unit_address, COUNT(*) AS duplicate_count
FROM public.property_units
GROUP BY property_id, lower(btrim(unit_address))
HAVING COUNT(*) > 1;

SELECT to_regclass('public.relocation_requests') AS relocation_requests_table,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.relocation_requests'::regclass) AS row_level_security_enabled;

SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'relocation_requests'
ORDER BY policyname;

SELECT proname, prosecdef, proconfig
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname = 'current_user_has_active_tenancy';

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
      'property_units_property_unit_number_unique',
      'properties_canonical_address_unique',
      'property_units_canonical_address_unique'
  )
ORDER BY indexname;

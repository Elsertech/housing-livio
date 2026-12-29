-- LIVIO RESIDENCES
-- UNIT ADDRESSES AND MOVING REQUESTS: PREFLIGHT
-- Read-only. Review duplicate unit identifiers before applying the migration.

SELECT property_id, lower(btrim(unit_number)) AS normalized_unit_number, COUNT(*) AS duplicate_count
FROM public.property_units
WHERE NULLIF(btrim(unit_number), '') IS NOT NULL
GROUP BY property_id, lower(btrim(unit_number))
HAVING COUNT(*) > 1
ORDER BY property_id, normalized_unit_number;

SELECT COUNT(*) AS existing_units,
       COUNT(*) FILTER (WHERE NULLIF(btrim(unit_number), '') IS NULL) AS units_missing_identifier,
       COUNT(*) FILTER (WHERE NULLIF(btrim(p.address), '') IS NULL AND NULLIF(btrim(p.location_details), '') IS NULL) AS properties_missing_address
FROM public.property_units u
JOIN public.properties p ON p.id = u.property_id;

SELECT to_regclass('public.relocation_requests') AS existing_relocation_requests_table;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'tenancies'
  AND column_name IN ('tenant_id', 'tenancy_status')
ORDER BY column_name;

SELECT role, COUNT(*) AS profile_count
FROM public.profiles
GROUP BY role
ORDER BY role;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.profiles'::regclass
  AND contype = 'c'
ORDER BY conname;

SELECT t.tgname AS trigger_name,
       p.proname AS function_name,
       pg_get_triggerdef(t.oid) AS trigger_definition,
       pg_get_functiondef(p.oid) AS function_definition
FROM pg_trigger t
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'public.profiles'::regclass
  AND NOT t.tgisinternal
ORDER BY t.tgname;

SELECT c.relrowsecurity AS row_level_security_enabled,
       c.relforcerowsecurity AS row_level_security_forced
FROM pg_class c
WHERE c.oid = 'public.tenancies'::regclass;

SELECT policyname, permissive, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'tenancies'
ORDER BY policyname;

SELECT lower(regexp_replace(btrim(address), '\s+', ' ', 'g')) AS normalized_address,
       COALESCE(lower(btrim(town)), '') AS normalized_town,
       COALESCE(lower(btrim(county)), '') AS normalized_county,
       COUNT(*) AS duplicate_count
FROM public.properties
WHERE NULLIF(btrim(address), '') IS NOT NULL
GROUP BY 1, 2, 3
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC;

WITH candidate_unit_addresses AS (
    SELECT concat_ws(
        ', ',
        'Unit ' || COALESCE(NULLIF(btrim(u.unit_number), ''), 'Ref-' || right(u.id::text, 8)),
        COALESCE(NULLIF(btrim(p.address), ''), NULLIF(btrim(p.location_details), '')),
        NULLIF(btrim(p.town), ''),
        NULLIF(btrim(p.county), ''),
        'Kenya'
    ) AS unit_address
    FROM public.property_units u
    JOIN public.properties p ON p.id = u.property_id
)
SELECT lower(regexp_replace(btrim(unit_address), '\s+', ' ', 'g')) AS normalized_unit_address,
       COUNT(*) AS duplicate_count
FROM candidate_unit_addresses
GROUP BY 1
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC;

SELECT p.id AS property_id,
       lower(regexp_replace(btrim(p.address), '\s+', ' ', 'g')) AS normalized_address,
       lower(btrim(p.town)) AS normalized_town,
       lower(btrim(p.county)) AS normalized_county,
       lower(btrim(u.unit_number)) AS normalized_unit_number,
       COUNT(*) AS duplicate_count
FROM public.property_units u
JOIN public.properties p ON p.id = u.property_id
GROUP BY p.id, 2, 3, 4, 5
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC;

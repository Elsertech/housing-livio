-- Single-row preflight summary for the relocation and unique-address migration.
-- Any duplicate count above zero must be resolved before applying the migration.
WITH property_address_groups AS (
    SELECT lower(regexp_replace(btrim(address), '\s+', ' ', 'g')) AS address,
           COALESCE(lower(btrim(town)), '') AS town,
           COALESCE(lower(btrim(county)), '') AS county
    FROM public.properties
    WHERE NULLIF(btrim(address), '') IS NOT NULL
    GROUP BY 1, 2, 3 HAVING COUNT(*) > 1
), unit_number_groups AS (
    SELECT property_id, lower(btrim(unit_number)) AS unit_number
    FROM public.property_units
    WHERE NULLIF(btrim(unit_number), '') IS NOT NULL
    GROUP BY property_id, lower(btrim(unit_number)) HAVING COUNT(*) > 1
), candidate_units AS (
    SELECT concat_ws(', ',
        'Unit ' || COALESCE(NULLIF(btrim(u.unit_number), ''), 'Ref-' || right(u.id::text, 8)),
        COALESCE(NULLIF(btrim(p.address), ''), NULLIF(btrim(p.location_details), '')),
        NULLIF(btrim(p.town), ''), NULLIF(btrim(p.county), ''), 'Kenya') AS address
    FROM public.property_units u JOIN public.properties p ON p.id = u.property_id
), candidate_address_groups AS (
    SELECT lower(regexp_replace(btrim(address), '\s+', ' ', 'g')) AS address
    FROM candidate_units GROUP BY 1 HAVING COUNT(*) > 1
), tenancy_columns AS (
    SELECT COUNT(*) FILTER (WHERE column_name IN ('tenant_id', 'tenancy_status', 'property_id', 'unit_id')) AS present_count
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenancies'
), property_columns AS (
    SELECT COUNT(*) FILTER (WHERE column_name IN ('address', 'town', 'county', 'location_details')) AS present_count
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'properties'
)
SELECT
    (SELECT COUNT(*) FROM property_address_groups) AS duplicate_property_address_groups,
    (SELECT COUNT(*) FROM unit_number_groups) AS duplicate_unit_number_groups,
    (SELECT COUNT(*) FROM candidate_address_groups) AS duplicate_generated_unit_address_groups,
    (SELECT COUNT(*) FROM public.properties WHERE NULLIF(btrim(address), '') IS NULL AND NULLIF(btrim(location_details), '') IS NULL) AS properties_missing_address_and_location,
    (SELECT present_count FROM tenancy_columns) AS required_tenancy_columns_present_out_of_4,
    (SELECT present_count FROM property_columns) AS required_property_address_columns_present_out_of_4,
    (SELECT COALESCE(jsonb_object_agg(role, profile_count), '{}'::jsonb)
     FROM (SELECT role, COUNT(*) AS profile_count FROM public.profiles GROUP BY role) profile_counts) AS profiles_by_role;

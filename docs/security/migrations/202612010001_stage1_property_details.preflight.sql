-- LIVIO RESIDENCES
-- STAGE 1 PROPERTY DETAILS: PREFLIGHT
-- Read-only inspection. Run before applying the migration.

SELECT COUNT(*) AS existing_property_count
FROM public.properties;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'properties'
  AND column_name IN (
      'property_category',
      'total_floors',
      'total_units',
      'map_link',
      'nearby_facilities'
  )
ORDER BY column_name;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.properties'::regclass
  AND conname IN (
      'properties_total_floors_nonnegative',
      'properties_total_units_positive'
  );

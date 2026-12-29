-- LIVIO RESIDENCES
-- STAGE 1 PROPERTY DETAILS: ROLLBACK
--
-- WARNING:
-- This removes the five Stage 1 columns and their data.
-- Only run after explicit authorization and after confirming
-- that no required information is stored in these columns.

BEGIN;

ALTER TABLE public.properties
    DROP CONSTRAINT IF EXISTS properties_total_floors_nonnegative,
    DROP CONSTRAINT IF EXISTS properties_total_units_positive;

ALTER TABLE public.properties
    DROP COLUMN IF EXISTS property_category,
    DROP COLUMN IF EXISTS total_floors,
    DROP COLUMN IF EXISTS total_units,
    DROP COLUMN IF EXISTS map_link,
    DROP COLUMN IF EXISTS nearby_facilities;

COMMIT;

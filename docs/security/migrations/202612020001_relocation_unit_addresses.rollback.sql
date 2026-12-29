-- LIVIO RESIDENCES
-- UNIT ADDRESSES AND MOVING REQUESTS: ROLLBACK
-- WARNING: this deletes relocation requests and unit address values.

BEGIN;

DROP TABLE IF EXISTS public.relocation_requests;
DROP FUNCTION IF EXISTS public.current_user_has_active_tenancy();
DROP INDEX IF EXISTS public.property_units_canonical_address_unique;
DROP INDEX IF EXISTS public.properties_canonical_address_unique;
DROP INDEX IF EXISTS public.property_units_property_unit_number_unique;

ALTER TABLE public.property_units
    DROP COLUMN IF EXISTS unit_address;

COMMIT;

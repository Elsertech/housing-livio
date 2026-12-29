BEGIN;

-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION 001: STAGE 1 PROPERTY DETAILS
-- ============================================================

ALTER TABLE public.properties
    ADD COLUMN IF NOT EXISTS property_category text,
    ADD COLUMN IF NOT EXISTS total_floors integer,
    ADD COLUMN IF NOT EXISTS total_units integer,
    ADD COLUMN IF NOT EXISTS map_link text,
    ADD COLUMN IF NOT EXISTS nearby_facilities text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.properties'::regclass
          AND conname = 'properties_total_floors_nonnegative'
    ) THEN
        ALTER TABLE public.properties
            ADD CONSTRAINT properties_total_floors_nonnegative
            CHECK (total_floors IS NULL OR total_floors >= 0);
    END IF;
END
$$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.properties'::regclass
          AND conname = 'properties_total_units_positive'
    ) THEN
        ALTER TABLE public.properties
            ADD CONSTRAINT properties_total_units_positive
            CHECK (total_units IS NULL OR total_units >= 1);
    END IF;
END
$$;

COMMENT ON COLUMN public.properties.total_floors IS
    'Number of floors above ground floor. Zero means ground floor only.';

COMMENT ON COLUMN public.properties.total_units IS
    'Declared total number of rental units in the property.';

COMMIT;

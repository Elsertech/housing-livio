-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: PUBLIC RENT PAYMENT ACCOUNT PER PROPERTY
-- ============================================================

BEGIN;

ALTER TABLE public.properties
    ADD COLUMN IF NOT EXISTS rent_payment_channel text,
    ADD COLUMN IF NOT EXISTS rent_payment_account_name text,
    ADD COLUMN IF NOT EXISTS rent_payment_account_number text,
    ADD COLUMN IF NOT EXISTS rent_payment_instructions text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.properties'::regclass
          AND conname = 'properties_public_rent_account_complete_check'
    ) THEN
        ALTER TABLE public.properties
            ADD CONSTRAINT properties_public_rent_account_complete_check
            CHECK (
                rent_payment_channel IS NULL
                OR (
                    rent_payment_channel IN ('mpesa_paybill', 'mpesa_till', 'bank_transfer')
                    AND NULLIF(btrim(rent_payment_account_name), '') IS NOT NULL
                    AND NULLIF(btrim(rent_payment_account_number), '') IS NOT NULL
                )
            );
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.require_public_rent_account_for_property()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF TG_OP = 'INSERT'
       OR (TG_OP = 'UPDATE' AND NEW.status = 'published' AND OLD.status IS DISTINCT FROM NEW.status) THEN
        IF NEW.rent_payment_channel IS NULL
           OR NULLIF(btrim(NEW.rent_payment_account_name), '') IS NULL
           OR NULLIF(btrim(NEW.rent_payment_account_number), '') IS NULL THEN
            RAISE EXCEPTION 'Add a public rent payment account before registering or publishing this property.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.require_public_rent_account_for_property() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS properties_require_public_rent_account ON public.properties;
CREATE TRIGGER properties_require_public_rent_account
BEFORE INSERT OR UPDATE OF status ON public.properties
FOR EACH ROW EXECUTE FUNCTION public.require_public_rent_account_for_property();

COMMENT ON COLUMN public.properties.rent_payment_account_number IS
    'Public recipient identifier shown to tenants only on verified property pages. Never store a PIN, password, or secret here.';

COMMIT;

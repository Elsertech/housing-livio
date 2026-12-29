-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: SAFE LANDLORD PAYMENT ACCOUNT UPDATES
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.update_own_property_public_rent_account(
    p_property_id uuid,
    p_channel text,
    p_account_name text,
    p_account_number text,
    p_instructions text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_uid uuid := (SELECT auth.uid());
    v_updated boolean;
BEGIN
    IF v_uid IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = v_uid AND p.role = 'landlord' AND p.account_status = 'active'
    ) THEN
        RAISE EXCEPTION 'An active landlord account is required.' USING ERRCODE = '42501';
    END IF;

    IF p_channel IS NULL
       OR p_channel NOT IN ('mpesa_paybill', 'mpesa_till', 'bank_transfer')
       OR NULLIF(btrim(p_account_name), '') IS NULL
       OR NULLIF(btrim(p_account_number), '') IS NULL
       OR length(btrim(p_account_name)) > 120
       OR length(btrim(p_account_number)) > 80
       OR length(COALESCE(p_instructions, '')) > 600 THEN
        RAISE EXCEPTION 'Enter a valid public rent payment account.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.properties
    SET rent_payment_channel = p_channel,
        rent_payment_account_name = btrim(p_account_name),
        rent_payment_account_number = btrim(p_account_number),
        rent_payment_instructions = NULLIF(btrim(p_instructions), '')
    WHERE id = p_property_id AND landlord_id = v_uid;

    v_updated := FOUND;
    IF NOT v_updated THEN
        RAISE EXCEPTION 'Property not found or not owned by this landlord.' USING ERRCODE = '42501';
    END IF;
    RETURN true;
END;
$function$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.update_own_property_public_rent_account(uuid, text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE
ON FUNCTION public.update_own_property_public_rent_account(uuid, text, text, text, text)
TO authenticated;

COMMIT;

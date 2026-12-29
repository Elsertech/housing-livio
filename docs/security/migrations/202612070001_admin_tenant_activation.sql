-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: APPROVED APPLICATION TO ACTIVE TENANCY
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_activate_approved_tenancy(
    p_applicant_id uuid,
    p_property_id uuid,
    p_unit_id uuid,
    p_start_date date,
    p_security_deposit numeric DEFAULT 0,
    p_rent_due_day integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_uid uuid := (SELECT auth.uid());
    v_landlord_id uuid;
    v_rent numeric;
    v_tenancy_id uuid;
    v_payment_reference text;
    v_unit_status text;
BEGIN
    IF v_uid IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.admin_users a
        WHERE a.user_id = v_uid AND a.status = 'active'
    ) THEN
        RAISE EXCEPTION 'An active administrator account is required.' USING ERRCODE = '42501';
    END IF;

    IF p_start_date IS NULL OR p_rent_due_day NOT BETWEEN 1 AND 28
       OR COALESCE(p_security_deposit, 0) < 0 THEN
        RAISE EXCEPTION 'Enter a valid tenancy start date, deposit, and rent due day.' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.profiles profile
        WHERE profile.id = p_applicant_id
          AND profile.account_status = 'active'
          AND profile.role IN ('user', 'tenant')
    ) THEN
        RAISE EXCEPTION 'The applicant must have an active LIVIO user account.' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.rental_applications application
        WHERE application.applicant_id = p_applicant_id
          AND application.property_id = p_property_id
          AND application.unit_id = p_unit_id
          AND application.application_status = 'approved'
    ) THEN
        RAISE EXCEPTION 'An approved application for this exact unit is required.' USING ERRCODE = '23514';
    END IF;

    SELECT property.landlord_id, unit.rent_amount, unit.availability_status
      INTO v_landlord_id, v_rent, v_unit_status
    FROM public.properties property
    JOIN public.property_units unit ON unit.property_id = property.id
    WHERE property.id = p_property_id
      AND unit.id = p_unit_id
      AND property.status = 'published'
      AND property.verification_status = 'verified'
      AND NULLIF(btrim(property.rent_payment_account_number), '') IS NOT NULL
    FOR UPDATE OF unit;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'The verified property, unit, or public payment account is unavailable.' USING ERRCODE = '23514';
    END IF;
    IF v_unit_status <> 'available' OR v_rent IS NULL OR v_rent <= 0 THEN
        RAISE EXCEPTION 'The selected unit is not available for tenancy.' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.tenancies (
        tenant_id, landlord_id, property_id, unit_id, monthly_rent,
        security_deposit, start_date, rent_due_day, tenancy_status, updated_at
    ) VALUES (
        p_applicant_id, v_landlord_id, p_property_id, p_unit_id, v_rent,
        COALESCE(p_security_deposit, 0), p_start_date, p_rent_due_day, 'active', pg_catalog.now()
    )
    RETURNING id, payment_reference INTO v_tenancy_id, v_payment_reference;

    UPDATE public.property_units
    SET availability_status = 'occupied'
    WHERE id = p_unit_id AND property_id = p_property_id;

    UPDATE public.profiles
    SET role = 'tenant'
    WHERE id = p_applicant_id AND role = 'user';

    RETURN jsonb_build_object(
        'tenancy_id', v_tenancy_id,
        'tenant_id', p_applicant_id,
        'property_id', p_property_id,
        'unit_id', p_unit_id,
        'monthly_rent', v_rent,
        'payment_reference', v_payment_reference
    );
END;
$function$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.admin_activate_approved_tenancy(uuid, uuid, uuid, date, numeric, integer)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE
ON FUNCTION public.admin_activate_approved_tenancy(uuid, uuid, uuid, date, numeric, integer)
TO authenticated;

COMMIT;

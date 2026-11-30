
BEGIN;

-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION 002: OWNERSHIP REVIEW SECURITY ENFORCEMENT
--
-- Protects:
-- 1. Property verification against unverified ownership.
-- 2. Property publication against unverified ownership.
-- 3. Ownership review against administrator self-review.
--
-- Preserves existing RPC signatures, return types, role checks,
-- status transitions, audit logging and execution grants.
--
-- No existing records are deleted or modified by this migration.
-- ============================================================


-- ============================================================
-- 1. PROPERTY VERIFICATION
-- Require verified ownership before approving verification.
-- ============================================================

CREATE OR REPLACE FUNCTION public.review_property_verification(
    p_property_id uuid,
    p_decision text,
    p_reason text DEFAULT NULL::text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_previous text;
    v_property_status text;
    v_ownership_status text;
BEGIN
    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT a.role
    INTO v_role
    FROM public.admin_users a
    WHERE a.user_id = v_actor
      AND a.status = 'active';

    IF v_role IS NULL
       OR v_role NOT IN ('super_admin', 'verification_officer') THEN
        RAISE EXCEPTION 'You are not authorized to verify properties.';
    END IF;

    IF p_decision IS NULL
       OR p_decision NOT IN ('verified', 'rejected') THEN
        RAISE EXCEPTION 'Invalid verification decision.';
    END IF;

    IF p_decision = 'rejected'
       AND NULLIF(btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION 'A reason is required when rejecting a property.';
    END IF;

    SELECT p.verification_status, p.status
    INTO v_previous, v_property_status
    FROM public.properties p
    WHERE p.id = p_property_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Property not found.';
    END IF;

    IF v_property_status NOT IN ('submitted', 'under_review') THEN
        RAISE EXCEPTION
            'This property must be submitted or under review before verification.';
    END IF;

    IF v_previous NOT IN ('pending', 'under_review') THEN
        RAISE EXCEPTION 'This property is not awaiting verification review.';
    END IF;

    -- Ownership must be verified before property verification approval.
    -- Lock the ownership record to prevent concurrent status changes.

    IF p_decision = 'verified' THEN

        SELECT r.verification_status
        INTO v_ownership_status
        FROM public.property_ownership_records r
        WHERE r.property_id = p_property_id
        FOR UPDATE;

        IF NOT FOUND OR v_ownership_status <> 'verified' THEN
            RAISE EXCEPTION
                'Ownership must be verified before property verification approval.';
        END IF;

    END IF;

    UPDATE public.properties
    SET verification_status = p_decision,
        updated_at = now()
    WHERE id = p_property_id;

    INSERT INTO public.property_review_audit (
        property_id,
        actor_user_id,
        review_type,
        decision,
        previous_value,
        new_value,
        reason
    )
    VALUES (
        p_property_id,
        v_actor,
        'verification',
        p_decision,
        v_previous,
        p_decision,
        NULLIF(btrim(p_reason), '')
    );

    RETURN 'Property verification decision recorded successfully.';
END;
$function$;


-- ============================================================
-- 2. PROPERTY PUBLICATION
-- Require verified ownership before approval or publication.
-- ============================================================

CREATE OR REPLACE FUNCTION public.review_property_publication(
    p_property_id uuid,
    p_decision text,
    p_reason text DEFAULT NULL::text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_previous text;
    v_verification text;
    v_ownership_status text;
BEGIN
    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT a.role
    INTO v_role
    FROM public.admin_users a
    WHERE a.user_id = v_actor
      AND a.status = 'active';

    IF v_role IS NULL
       OR v_role NOT IN ('super_admin', 'property_admin') THEN
        RAISE EXCEPTION
            'You are not authorized to review property publication.';
    END IF;

    IF p_decision IS NULL
       OR p_decision NOT IN (
           'approved',
           'rejected',
           'published',
           'suspended'
       ) THEN
        RAISE EXCEPTION 'Invalid publication decision.';
    END IF;

    IF p_decision IN ('published', 'suspended')
       AND v_role <> 'super_admin' THEN
        RAISE EXCEPTION
            'Only a Super Admin can publish or suspend properties.';
    END IF;

    IF p_decision IN ('rejected', 'suspended')
       AND NULLIF(btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION
            'A reason is required for this decision.';
    END IF;

    SELECT p.status, p.verification_status
    INTO v_previous, v_verification
    FROM public.properties p
    WHERE p.id = p_property_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Property not found.';
    END IF;

    IF v_verification <> 'verified' THEN
        RAISE EXCEPTION
            'Property must be verified before publication review.';
    END IF;

    -- Ownership must remain verified before approval or publication.
    -- Lock the ownership record to prevent concurrent status changes.

    IF p_decision IN ('approved', 'published') THEN

        SELECT r.verification_status
        INTO v_ownership_status
        FROM public.property_ownership_records r
        WHERE r.property_id = p_property_id
        FOR UPDATE;

        IF NOT FOUND OR v_ownership_status <> 'verified' THEN
            RAISE EXCEPTION
                'Ownership must be verified before property approval or publication.';
        END IF;

    END IF;

    -- Approval: a property awaiting publication review.
    IF p_decision = 'approved'
       AND v_previous NOT IN (
           'draft',
           'submitted',
           'under_review',
           'more_information_required'
       ) THEN
        RAISE EXCEPTION
            'This property cannot be approved from its current status.';
    END IF;

    -- Rejection: a property awaiting review or approval.
    IF p_decision = 'rejected'
       AND v_previous NOT IN (
           'draft',
           'submitted',
           'under_review',
           'more_information_required',
           'approved'
       ) THEN
        RAISE EXCEPTION
            'This property cannot be rejected from its current status.';
    END IF;

    -- Publication requires prior approval.
    IF p_decision = 'published'
       AND v_previous <> 'approved' THEN
        RAISE EXCEPTION
            'Only an approved property can be published.';
    END IF;

    -- Suspension requires an already published property.
    IF p_decision = 'suspended'
       AND v_previous <> 'published' THEN
        RAISE EXCEPTION
            'Only a published property can be suspended.';
    END IF;

    UPDATE public.properties
    SET status = p_decision,
        updated_at = now()
    WHERE id = p_property_id;

    INSERT INTO public.property_review_audit (
        property_id,
        actor_user_id,
        review_type,
        decision,
        previous_value,
        new_value,
        reason
    )
    VALUES (
        p_property_id,
        v_actor,
        'publication',
        p_decision,
        v_previous,
        p_decision,
        NULLIF(btrim(p_reason), '')
    );

    RETURN 'Property publication decision recorded successfully.';
END;
$function$;


-- ============================================================
-- 3. OWNERSHIP REVIEW
-- Prevent administrators from reviewing their own submissions.
-- ============================================================

CREATE OR REPLACE FUNCTION public.review_property_ownership(
    p_ownership_record_id uuid,
    p_decision text,
    p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_record public.property_ownership_records%ROWTYPE;
    v_previous_status text;
    v_reviewed_by uuid;
BEGIN
    v_actor := auth.uid();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT au.role
    INTO v_role
    FROM public.admin_users au
    WHERE au.user_id = v_actor
      AND au.status = 'active'
      AND au.role IN ('super_admin', 'verification_officer');

    IF v_role IS NULL THEN
        RAISE EXCEPTION
            'Not authorised to review ownership records';
    END IF;

    IF p_decision IS NULL OR p_decision NOT IN (
        'under_review',
        'verified',
        'rejected',
        'more_information_required'
    ) THEN
        RAISE EXCEPTION
            'Invalid ownership verification decision';
    END IF;

    IF p_decision IN ('rejected', 'more_information_required')
       AND NULLIF(TRIM(p_reason), '') IS NULL THEN
        RAISE EXCEPTION
            'A reason is required for this decision';
    END IF;

    SELECT r.*
    INTO v_record
    FROM public.property_ownership_records r
    WHERE r.id = p_ownership_record_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ownership record not found';
    END IF;

    -- A submitter cannot review their own ownership submission.
    IF v_record.submitted_by = v_actor THEN
        RAISE EXCEPTION
            'Administrators cannot review their own ownership submissions';
    END IF;

    v_previous_status := v_record.verification_status;

    IF v_previous_status NOT IN (
        'pending',
        'under_review',
        'more_information_required'
    ) THEN
        RAISE EXCEPTION
            'This ownership record cannot be reviewed in its current state';
    END IF;

    -- Keep the actual reviewer value consistent in the database
    -- and the returned JSON response.

    v_reviewed_by := CASE
        WHEN p_decision = 'more_information_required'
        THEN NULL
        ELSE v_actor
    END;

    UPDATE public.property_ownership_records
    SET
        verification_status = p_decision,
        reviewed_by = v_reviewed_by,
        reviewed_at = CASE
            WHEN p_decision = 'more_information_required'
            THEN NULL
            ELSE now()
        END,
        review_reason = NULLIF(TRIM(p_reason), ''),
        updated_at = now()
    WHERE id = p_ownership_record_id;

    INSERT INTO public.ownership_verification_audit (
        ownership_record_id,
        property_id,
        actor_user_id,
        previous_status,
        new_status,
        reason
    )
    VALUES (
        v_record.id,
        v_record.property_id,
        v_actor,
        v_previous_status,
        p_decision,
        NULLIF(TRIM(p_reason), '')
    );

    RETURN jsonb_build_object(
        'success', true,
        'ownership_record_id', v_record.id,
        'property_id', v_record.property_id,
        'previous_status', v_previous_status,
        'new_status', p_decision,
        'reviewed_by', v_reviewed_by
    );
END;
$function$;


-- ============================================================
-- 4. PRESERVE EXISTING EXECUTION PERMISSIONS
-- CREATE OR REPLACE preserves existing function ACLs.
-- These grants explicitly retain the existing application access.
-- ============================================================

GRANT EXECUTE ON FUNCTION
    public.review_property_verification(uuid, text, text)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.review_property_publication(uuid, text, text)
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.review_property_ownership(uuid, text, text)
TO authenticated, service_role;


COMMIT;

-- ============================================================
-- END OF MIGRATION 002
-- ============================================================

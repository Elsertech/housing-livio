-- ============================================================
-- LIVIO RESIDENCES
-- Migration: Secure property submission workflow
-- Date: 30 November 2026
--
-- Purpose:
-- 1. Create a dedicated property submission audit table.
-- 2. Create a secure landlord submission RPC.
-- 3. Preserve ownership verification decisions.
-- 4. Permit active administrators to read submission history.
--
-- No existing property or ownership records are modified.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. CREATE PROPERTY SUBMISSION AUDIT TABLE
-- ------------------------------------------------------------

CREATE TABLE public.property_submission_audit (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),

    property_id uuid NOT NULL
        REFERENCES public.properties(id)
        ON DELETE RESTRICT,

    actor_user_id uuid NOT NULL
        REFERENCES auth.users(id)
        ON DELETE RESTRICT,

    previous_status text NOT NULL,
    new_status text NOT NULL,

    previous_verification_status text NOT NULL,
    new_verification_status text NOT NULL,

    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

    CONSTRAINT property_submission_audit_previous_status_check
        CHECK (
            previous_status IN (
                'draft',
                'more_information_required'
            )
        ),

    CONSTRAINT property_submission_audit_new_status_check
        CHECK (new_status = 'submitted'),

    CONSTRAINT property_submission_audit_previous_verification_check
        CHECK (
            previous_verification_status IN (
                'pending',
                'under_review'
            )
        ),

    CONSTRAINT property_submission_audit_new_verification_check
        CHECK (new_verification_status = 'pending')
);

-- Enable row-level security.
ALTER TABLE public.property_submission_audit
    ENABLE ROW LEVEL SECURITY;

-- Remove all existing application privileges.
REVOKE ALL PRIVILEGES
ON TABLE public.property_submission_audit
FROM PUBLIC, anon, authenticated;

-- Allow authenticated users to issue SELECT queries.
-- RLS below restricts actual visibility to active administrators.
GRANT SELECT
ON TABLE public.property_submission_audit
TO authenticated;

CREATE POLICY "Active administrators can view property submission history"
ON public.property_submission_audit
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.admin_users AS a
        WHERE a.user_id = (SELECT auth.uid())
          AND a.status = 'active'
    )
);


-- ------------------------------------------------------------
-- 2. CREATE SECURE PROPERTY SUBMISSION FUNCTION
-- ------------------------------------------------------------

CREATE FUNCTION public.submit_property_for_review(
    p_property_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_user_id uuid;

    v_landlord_id uuid;
    v_property_status text;
    v_property_verification_status text;

    v_ownership_submitted_by uuid;
    v_ownership_status text;

BEGIN

    -- Authenticate the caller.
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication is required.'
            USING ERRCODE = '28000';
    END IF;


    -- Require an active landlord profile.
    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = v_user_id
          AND profile.role = 'landlord'
          AND profile.account_status = 'active'
    ) THEN
        RAISE EXCEPTION
            'An active landlord account is required to submit a property.'
            USING ERRCODE = '42501';
    END IF;


    -- Lock the property during submission.
    SELECT
        p.landlord_id,
        p.status,
        p.verification_status
    INTO
        v_landlord_id,
        v_property_status,
        v_property_verification_status
    FROM public.properties AS p
    WHERE p.id = p_property_id
    FOR UPDATE;


    IF NOT FOUND THEN
        RAISE EXCEPTION 'Property not found.'
            USING ERRCODE = 'P0002';
    END IF;


    -- Only the registered landlord can submit.
    IF v_landlord_id IS DISTINCT FROM v_user_id THEN
        RAISE EXCEPTION
            'You are not authorised to submit this property.'
            USING ERRCODE = '42501';
    END IF;


    -- Only drafts and correction-returned properties can be submitted.
    IF v_property_status NOT IN (
        'draft',
        'more_information_required'
    ) THEN
        RAISE EXCEPTION
            'This property is not in an eligible submission state.'
            USING ERRCODE = '23514';
    END IF;


    -- Preserve the existing verification workflow.
    IF v_property_verification_status NOT IN (
        'pending',
        'under_review'
    ) THEN
        RAISE EXCEPTION
            'This property cannot currently be submitted for verification.'
            USING ERRCODE = '23514';
    END IF;


    -- Locate and lock the ownership record.
    SELECT
        o.submitted_by,
        o.verification_status
    INTO
        v_ownership_submitted_by,
        v_ownership_status
    FROM public.property_ownership_records AS o
    WHERE o.property_id = p_property_id
    FOR SHARE;


    IF NOT FOUND THEN
        RAISE EXCEPTION
            'An ownership record is required before property submission.'
            USING ERRCODE = '23514';
    END IF;


    -- Ensure ownership information belongs to this landlord.
    IF v_ownership_submitted_by IS DISTINCT FROM v_user_id THEN
        RAISE EXCEPTION
            'The ownership record does not belong to this landlord.'
            USING ERRCODE = '42501';
    END IF;


    -- Permit initial submissions, correction resubmissions,
    -- and unchanged records that have already been verified.
    IF v_ownership_status NOT IN (
        'pending',
        'more_information_required',
        'verified'
    ) THEN
        RAISE EXCEPTION
            'The ownership record is not eligible for submission. Current status: %',
            v_ownership_status
            USING ERRCODE = '23514';
    END IF;


    -- Update the property submission state.
    UPDATE public.properties AS p
    SET
        status = 'submitted',
        verification_status = 'pending',
        updated_at = pg_catalog.now()
    WHERE p.id = p_property_id;


    -- Record the property status transition.
    INSERT INTO public.property_submission_audit (
        property_id,
        actor_user_id,
        previous_status,
        new_status,
        previous_verification_status,
        new_verification_status
    )
    VALUES (
        p_property_id,
        v_user_id,
        v_property_status,
        'submitted',
        v_property_verification_status,
        'pending'
    );


    -- Return the state expected by the frontend.
    RETURN pg_catalog.jsonb_build_object(
        'id', p_property_id,
        'status', 'submitted',
        'verification_status', 'pending'
    );

END;

$function$;


-- ------------------------------------------------------------
-- 3. SET FUNCTION OWNER AND EXECUTION PERMISSIONS
-- ------------------------------------------------------------

ALTER FUNCTION public.submit_property_for_review(uuid)
    OWNER TO postgres;

REVOKE ALL
ON FUNCTION public.submit_property_for_review(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.submit_property_for_review(uuid)
TO authenticated;


COMMIT;

-- ============================================================
-- END OF MIGRATION
-- ============================================================

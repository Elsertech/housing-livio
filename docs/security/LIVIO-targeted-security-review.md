# LIVIO targeted Supabase security review

**Review date:** 2026-11-27  
**Scope:** Read-only inspection of the connected Supabase project's Storage SELECT policies, public RLS policies, role constraint, and relevant function definitions. No database changes or user records were read. No application code or Git branch was changed.

## Confirmed findings

### 1. Storage SELECT policies

Both `property-covers` and `property-unit-photos` are paths inside the private `storage.objects` bucket `property-unit-photos`. These SELECT policies match those paths:

| Policy | Applies to | Current read condition | Effect |
| --- | --- | --- | --- |
| `Active administrators can view property cover files` | authenticated | Bucket and `property-covers` prefix plus any active `admin_users` row | Any active administrator can read covers, regardless of property verification. It does not check that the path refers to a property. |
| `Landlords can view own property cover files` | authenticated | Bucket/prefix plus matching property landlord | A landlord can preview their own cover regardless of publication/verification. |
| `Public can view published property cover files` | anon, authenticated | Matching property with `status = 'published'` | **Does not require `verification_status = 'verified'`.** |
| `Active administrators can view all unit photo files` | authenticated | Valid owner/property/unit path plus any active admin | Active administrators can read unit photos regardless of publication/verification. |
| `Landlords can view own unit photos` | authenticated | Matching owner/property/unit path | A landlord can view their own unit photos regardless of publication/verification. |
| `View permitted unit photos` | anon, authenticated | Matching path and either the owner branch or `p.status = 'published'` | **The public branch does not require `verification_status = 'verified'`.** |

All are permissive. PostgreSQL ORs applicable permissive policies, so tightening the two public clauses restricts public/unrelated authenticated reads, while a matching landlord or administrator policy still grants that principal access. This preserves owner previews and administrator review. It does not make unverified files public to anonymous users after the correction.

### 2. Administrator permissions

The existing `admin_users_role_check` allows exactly these roles: `super_admin`, `property_admin`, `verification_officer`, `finance_admin`, `support_admin`. This list came from a schema constraint; no administrator assignments were read.

The following policies require only `status = 'active'`; they do not constrain `role`, so all five active roles receive the same policy permission:

| Table | Operation | Policy permission for any active role |
| --- | --- | --- |
| `profiles` | SELECT, UPDATE | Read all profiles; update any profile. A trigger checks changes to `role` and `account_status`, but other profile fields remain in scope. |
| `properties` | SELECT, UPDATE | Read all properties; directly update any property and any column, including `status` and `verification_status`. |
| `property_units` | SELECT, INSERT, UPDATE, DELETE | Read and directly manage any property's units. |
| `property_images` | SELECT, INSERT, UPDATE, DELETE | Read and directly manage all property images. |
| `property_unit_images` | SELECT, INSERT, UPDATE, DELETE | Read and directly manage all unit images. |
| `property_review_audit` | SELECT | Read all property review audit entries. |
| `storage.objects` | SELECT | Read unit photos at valid property paths and any file under the property-covers prefix. |

Authenticated has table-level write privileges on `properties`, `property_units`, `property_images`, `property_unit_images`, and `profiles`; the RLS policies therefore make the listed writes effective. Other policies separately restrict ownership records and ownership audit reads to active `super_admin` or `verification_officer` roles.

The functions apply narrower role checks than the direct table policies: verification is for `super_admin`/`verification_officer`; publication review is for `super_admin`/`property_admin`, with only `super_admin` permitted to publish/suspend. Direct updates bypass those function checks. In particular, `finance_admin` and `support_admin` still get the broad direct property and media write policies despite lacking the corresponding review function permissions.

The profile-wide permissions can expose and alter profile fields beyond the role/status fields protected by the trigger. A narrower profile role/field matrix needs product confirmation; this report does not propose changing profile policies because support and finance responsibilities are not defined by the database schema.

### 3. Verification, publication, and appointment functions

All three functions are `SECURITY DEFINER`, have an empty fixed `search_path`, are executable by `authenticated`, and are not executable by `anon`.

- `review_property_verification`: requires an active `super_admin` or `verification_officer`; accepts `verified` or `rejected`; requires a reason for rejection; locks a property in `submitted`/`under_review` with verification state `pending`/`under_review`; updates `verification_status` and writes a review audit entry. It does not compare the actor to `properties.landlord_id`, does not require a verified ownership record, and does not inspect unit-level verification. **An administrator who owns the property can verify it.**
- `review_property_publication`: requires an active `super_admin` or `property_admin`; allows `approved`, `rejected`, `published`, `suspended`, requires a reason for rejection/suspension, and locks the property. It requires property `verification_status = 'verified'`; approval is allowed from draft/submitted/under-review/more-information-required; publication requires prior `approved`; only a super admin can publish/suspend. It does not compare the actor to the landlord, require a verified ownership record, or check units. **A property admin who owns a property can approve it; a super admin who owns it can approve and publish it.**
- `appoint_super_admin`: requires an authenticated active `super_admin`; confirms the target auth account exists; upserts that target as active `super_admin`; records the appointment in `admin_appointment_audit`. This preserves appointment governance and needs no change for the findings in this review.

`property_units` has no verification-status column, and the reviewed functions contain no unit-level verification logic. Therefore unit-level verification is not currently a prerequisite for publication and cannot be enforced by a policy-only migration. If unit-level review is a business requirement, it needs a separately designed schema and workflow.

### 4. Direct table bypass

`Active administrators can review properties` is an UPDATE policy whose USING and WITH CHECK predicates test only that the actor has an active `admin_users` row. It permits direct edits to all property fields, including `status` and `verification_status`, without calling either review function or writing the review audit row. This is a confirmed bypass for every active admin role.

`Landlords can update their submissions` also has a WITH CHECK predicate that constrains landlord, property status, but not `verification_status`. A landlord updating a draft or more-information-required property can set that column directly. This is a separate confirmed verification bypass.

## Potential risks and unverified exposure

- The policies are confirmed to allow an anonymous read when a matching property is `published` even if its verification status is not `verified`. Whether any such property/file currently exists was not checked; no property or storage rows were read. The policy behavior is sufficient to establish the exposure path.
- Broad active-admin SELECT access to all profiles, property records, image rows, review audit entries, and several storage paths is confirmed. Whether every current admin role needs that information is a product/governance question; the schema does not define the intended support or finance access matrix.
- Active administrators can read unverified photos and covers through separate admin policies. That may be necessary for review, but those rules grant the same file visibility to `finance_admin` and `support_admin` as to property and verification staff.
- Unit-level verification is absent in the schema and review functions. The absence is confirmed; whether unit-level verification is a required product rule remains unverified.

## Proposed implementation order

1. Apply the Storage SELECT corrections below. This closes the anonymous published-but-unverified file exposure while retaining owner/admin review access.
2. Apply the property state guard and role-scoped property/media policies below. This keeps landlord draft submission, allows property administrators and super admins to edit property content, and forces state changes through the checked/audited RPCs. Verification requires at least one verified ownership record. The RPCs reject self-review.
3. Decide whether unit-level verification is required before publication and design its data/workflow separately. Do not represent it as enforced by the current schema.
4. Agree a least-privilege profile and audit-read matrix before changing those policies. The current schema does not define what support/finance staff need to see or edit.

The script below is a proposal only. It has **not** been executed.

## Proposed SQL migration

```sql
BEGIN;

-- 1. Public file reads must match the public property visibility rule.
DROP POLICY IF EXISTS "Public can view published property cover files" ON storage.objects;
CREATE POLICY "Public can view published property cover files"
ON storage.objects
AS PERMISSIVE FOR SELECT TO anon, authenticated
USING (
    bucket_id = 'property-unit-photos'
    AND (storage.foldername(name))[1] = 'property-covers'
    AND EXISTS (
        SELECT 1
        FROM public.properties p
        WHERE p.id::text = (storage.foldername(objects.name))[2]
          AND p.status = 'published'
          AND p.verification_status = 'verified'
    )
);

DROP POLICY IF EXISTS "View permitted unit photos" ON storage.objects;
CREATE POLICY "View permitted unit photos"
ON storage.objects
AS PERMISSIVE FOR SELECT TO anon, authenticated
USING (
    bucket_id = 'property-unit-photos'
    AND array_length(storage.foldername(name), 1) = 3
    AND EXISTS (
        SELECT 1
        FROM public.properties p
        JOIN public.property_units u ON u.property_id = p.id
        WHERE p.id::text = (storage.foldername(objects.name))[2]
          AND u.id::text = (storage.foldername(objects.name))[3]
          AND (
              (p.landlord_id = auth.uid()
               AND p.landlord_id::text = (storage.foldername(objects.name))[1])
              OR (p.status = 'published' AND p.verification_status = 'verified')
          )
    )
);

-- 2. Restrict property state changes to the checked RPCs. Landlords may still
--    submit/edit draft and correction-requested records under their existing RLS policy.
CREATE OR REPLACE FUNCTION public.guard_property_review_state()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.landlord_id IS DISTINCT FROM OLD.landlord_id THEN
        RAISE EXCEPTION 'Property identity and landlord cannot be changed directly.';
    END IF;

    IF current_setting('livio.allow_property_review_state_change', true) = 'on' THEN
        RETURN NEW;
    END IF;

    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        RAISE EXCEPTION 'Property verification must use the review workflow.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status
       AND NOT (
           auth.uid() = OLD.landlord_id
           AND OLD.status IN ('draft', 'more_information_required')
           AND NEW.status IN ('draft', 'submitted', 'more_information_required')
       ) THEN
        RAISE EXCEPTION 'Property publication state must use the review workflow.';
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_property_review_state ON public.properties;
CREATE TRIGGER guard_property_review_state
BEFORE UPDATE ON public.properties
FOR EACH ROW EXECUTE FUNCTION public.guard_property_review_state();

-- Remove the all-active-admin state-changing policy. Keep admin content edits
-- for the roles used by the property-management workflow.
DROP POLICY IF EXISTS "Active administrators can review properties" ON public.properties;
CREATE POLICY "Property administrators can update property details"
ON public.properties
AS PERMISSIVE FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.admin_users a
        WHERE a.user_id = auth.uid()
          AND a.status = 'active'
          AND a.role IN ('super_admin', 'property_admin')
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.admin_users a
        WHERE a.user_id = auth.uid()
          AND a.status = 'active'
          AND a.role IN ('super_admin', 'property_admin')
    )
);

-- Scope direct unit and image writes to the property-management roles.
DROP POLICY IF EXISTS "Active administrators can add property units" ON public.property_units;
DROP POLICY IF EXISTS "Active administrators can update property units" ON public.property_units;
DROP POLICY IF EXISTS "Active administrators can delete property units" ON public.property_units;
CREATE POLICY "Property administrators can add property units"
ON public.property_units FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can update property units"
ON public.property_units FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can delete property units"
ON public.property_units FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));

DROP POLICY IF EXISTS "Active administrators can add property images" ON public.property_images;
DROP POLICY IF EXISTS "Active administrators can update property images" ON public.property_images;
DROP POLICY IF EXISTS "Active administrators can delete property images" ON public.property_images;
CREATE POLICY "Property administrators can add property images"
ON public.property_images FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can update property images"
ON public.property_images FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can delete property images"
ON public.property_images FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));

DROP POLICY IF EXISTS "Active administrators can add unit images" ON public.property_unit_images;
DROP POLICY IF EXISTS "Active administrators can update unit images" ON public.property_unit_images;
DROP POLICY IF EXISTS "Active administrators can delete unit images" ON public.property_unit_images;
CREATE POLICY "Property administrators can add unit images"
ON public.property_unit_images FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can update unit images"
ON public.property_unit_images FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));
CREATE POLICY "Property administrators can delete unit images"
ON public.property_unit_images FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id=auth.uid() AND a.status='active' AND a.role IN ('super_admin','property_admin')));

-- The changed workflow RPCs set this transaction-local flag only around the
-- authorized state update. The trigger still rejects direct API state changes.
CREATE OR REPLACE FUNCTION public.review_property_verification(
    p_property_id uuid, p_decision text, p_reason text DEFAULT NULL::text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_previous text;
    v_property_status text;
    v_landlord_id uuid;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;

    SELECT a.role INTO v_role FROM public.admin_users a
    WHERE a.user_id = v_actor AND a.status = 'active';
    IF v_role IS NULL OR v_role NOT IN ('super_admin', 'verification_officer') THEN
        RAISE EXCEPTION 'You are not authorized to verify properties.';
    END IF;
    IF p_decision IS NULL OR p_decision NOT IN ('verified', 'rejected') THEN
        RAISE EXCEPTION 'Invalid verification decision.';
    END IF;
    IF p_decision = 'rejected' AND NULLIF(btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION 'A reason is required when rejecting a property.';
    END IF;

    SELECT p.verification_status, p.status, p.landlord_id
    INTO v_previous, v_property_status, v_landlord_id
    FROM public.properties p WHERE p.id = p_property_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Property not found.'; END IF;
    IF v_landlord_id = v_actor THEN
        RAISE EXCEPTION 'Administrators cannot verify their own property.';
    END IF;
    IF v_property_status NOT IN ('submitted', 'under_review') THEN
        RAISE EXCEPTION 'This property must be submitted or under review before verification.';
    END IF;
    IF v_previous NOT IN ('pending', 'under_review') THEN
        RAISE EXCEPTION 'This property is not awaiting verification review.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.property_ownership_records r
        WHERE r.property_id = p_property_id AND r.verification_status = 'verified'
    ) THEN
        RAISE EXCEPTION 'A verified ownership record is required before property verification.';
    END IF;

    PERFORM pg_catalog.set_config('livio.allow_property_review_state_change', 'on', true);
    UPDATE public.properties SET verification_status = p_decision, updated_at = now()
    WHERE id = p_property_id;
    INSERT INTO public.property_review_audit
        (property_id, actor_user_id, review_type, decision, previous_value, new_value, reason)
    VALUES (p_property_id, v_actor, 'verification', p_decision, v_previous, p_decision, NULLIF(btrim(p_reason), ''));
    RETURN 'Property verification decision recorded successfully.';
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_property_publication(
    p_property_id uuid, p_decision text, p_reason text DEFAULT NULL::text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_role text;
    v_previous text;
    v_verification text;
    v_landlord_id uuid;
BEGIN
    v_actor := auth.uid();
    IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
    SELECT a.role INTO v_role FROM public.admin_users a
    WHERE a.user_id = v_actor AND a.status = 'active';
    IF v_role IS NULL OR v_role NOT IN ('super_admin', 'property_admin') THEN
        RAISE EXCEPTION 'You are not authorized to review property publication.';
    END IF;
    IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected', 'published', 'suspended') THEN
        RAISE EXCEPTION 'Invalid publication decision.';
    END IF;
    IF p_decision IN ('published', 'suspended') AND v_role <> 'super_admin' THEN
        RAISE EXCEPTION 'Only a Super Admin can publish or suspend properties.';
    END IF;
    IF p_decision IN ('rejected', 'suspended') AND NULLIF(btrim(p_reason), '') IS NULL THEN
        RAISE EXCEPTION 'A reason is required for this decision.';
    END IF;

    SELECT p.status, p.verification_status, p.landlord_id
    INTO v_previous, v_verification, v_landlord_id
    FROM public.properties p WHERE p.id = p_property_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Property not found.'; END IF;
    IF v_landlord_id = v_actor THEN
        RAISE EXCEPTION 'Administrators cannot review or publish their own property.';
    END IF;
    IF v_verification <> 'verified' THEN
        RAISE EXCEPTION 'Property must be verified before publication review.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.property_ownership_records r
        WHERE r.property_id = p_property_id AND r.verification_status = 'verified'
    ) THEN
        RAISE EXCEPTION 'A verified ownership record is required before publication.';
    END IF;
    IF p_decision = 'approved' AND v_previous NOT IN ('draft','submitted','under_review','more_information_required') THEN
        RAISE EXCEPTION 'This property cannot be approved from its current status.';
    END IF;
    IF p_decision = 'rejected' AND v_previous NOT IN ('draft','submitted','under_review','more_information_required','approved') THEN
        RAISE EXCEPTION 'This property cannot be rejected from its current status.';
    END IF;
    IF p_decision = 'published' AND v_previous <> 'approved' THEN
        RAISE EXCEPTION 'Only an approved property can be published.';
    END IF;
    IF p_decision = 'suspended' AND v_previous <> 'published' THEN
        RAISE EXCEPTION 'Only a published property can be suspended.';
    END IF;

    PERFORM pg_catalog.set_config('livio.allow_property_review_state_change', 'on', true);
    UPDATE public.properties SET status = p_decision, updated_at = now() WHERE id = p_property_id;
    INSERT INTO public.property_review_audit
        (property_id, actor_user_id, review_type, decision, previous_value, new_value, reason)
    VALUES (p_property_id, v_actor, 'publication', p_decision, v_previous, p_decision, NULLIF(btrim(p_reason), ''));
    RETURN 'Property publication decision recorded successfully.';
END;
$function$;

COMMIT;
```

## Rollback and rollout considerations

- Keep this as a reviewed migration and run it in a transaction after a preflight. If any statement fails before commit, roll back the transaction.
- Before deployment, snapshot the current definitions of the two review functions and the exact old policies. A post-commit rollback should restore those function definitions and recreate the dropped policies exactly; do not roll back user or administrator rows.
- The proposed policy matrix assumes `super_admin` and `property_admin` manage property content and units, while `verification_officer` verifies and reviews ownership. It uses existing roles only. Confirm this matrix before applying it.
- The proposed ownership gate requires at least one ownership record in `verified` state. Check the count of properties that currently lack one before rollout using aggregate-only metadata queries; otherwise already reviewed properties may no longer pass publication.
- Direct edits to property `status`/`verification_status` will fail outside the two review RPCs, including any service-role workflow that updates those fields directly. Route such work through the RPCs or plan an explicitly trusted server-side workflow.
- Unit-level verification remains unimplemented because `property_units` has no verification field or review function. Add it only after defining required states, reviewer roles, audit behavior, and existing-row treatment.
- No user/profile/authentication/appointment rows are changed by this proposal.

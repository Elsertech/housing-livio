-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: VIEWING, RENTAL APPLICATION, MAINTENANCE REQUESTS
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.current_user_can_request_housing()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.account_status = 'active'
          AND p.role IN ('user', 'tenant')
    );
$function$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.current_user_can_request_housing()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.current_user_can_request_housing()
TO authenticated;

CREATE OR REPLACE FUNCTION public.current_user_has_active_unit_tenancy(p_property_id uuid, p_unit_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT EXISTS (
        SELECT 1 FROM public.tenancies t
        WHERE t.tenant_id = (SELECT auth.uid())
          AND t.tenancy_status = 'active'
          AND t.property_id = p_property_id
          AND t.unit_id = p_unit_id
    );
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.current_user_has_active_unit_tenancy(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_has_active_unit_tenancy(uuid, uuid) TO authenticated;

CREATE TABLE public.tenant_viewing_requests (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
    unit_id uuid NOT NULL REFERENCES public.property_units(id) ON DELETE RESTRICT,
    preferred_date date NOT NULL,
    note text,
    request_status text NOT NULL DEFAULT 'requested'
        CHECK (request_status IN ('requested', 'confirmed', 'declined', 'cancelled', 'completed')),
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE public.rental_applications (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    applicant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
    unit_id uuid NOT NULL REFERENCES public.property_units(id) ON DELETE RESTRICT,
    applicant_message text,
    application_status text NOT NULL DEFAULT 'pending'
        CHECK (application_status IN ('pending', 'under_review', 'approved', 'rejected', 'withdrawn')),
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    reviewed_at timestamptz,
    reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    review_notes text
);

CREATE TABLE public.tenant_maintenance_requests (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
    unit_id uuid NOT NULL REFERENCES public.property_units(id) ON DELETE RESTRICT,
    title text NOT NULL CHECK (length(btrim(title)) >= 3),
    description text NOT NULL CHECK (length(btrim(description)) >= 10),
    urgency text NOT NULL DEFAULT 'normal'
        CHECK (urgency IN ('low', 'normal', 'urgent')),
    request_status text NOT NULL DEFAULT 'pending'
        CHECK (request_status IN ('pending', 'assigned', 'in_progress', 'resolved', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

ALTER TABLE public.tenant_viewing_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_maintenance_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.tenant_viewing_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.rental_applications FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.tenant_maintenance_requests FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.tenant_viewing_requests TO authenticated;
GRANT INSERT (requester_id, property_id, unit_id, preferred_date, note)
ON TABLE public.tenant_viewing_requests TO authenticated;
GRANT UPDATE (request_status)
ON TABLE public.tenant_viewing_requests TO authenticated;

GRANT SELECT ON TABLE public.rental_applications TO authenticated;
GRANT INSERT (applicant_id, property_id, unit_id, applicant_message, application_status)
ON TABLE public.rental_applications TO authenticated;
GRANT UPDATE (application_status, reviewed_at, reviewed_by, review_notes)
ON TABLE public.rental_applications TO authenticated;

GRANT SELECT ON TABLE public.tenant_maintenance_requests TO authenticated;
GRANT INSERT (tenant_id, property_id, unit_id, title, description, urgency)
ON TABLE public.tenant_maintenance_requests TO authenticated;
GRANT UPDATE (request_status, updated_at)
ON TABLE public.tenant_maintenance_requests TO authenticated;

-- A signed-in user may request a viewing only for a currently public home.
CREATE POLICY "Users can view own viewing requests"
ON public.tenant_viewing_requests FOR SELECT TO authenticated
USING (requester_id = (SELECT auth.uid()));

CREATE POLICY "Active users can request viewings"
ON public.tenant_viewing_requests FOR INSERT TO authenticated
WITH CHECK (
    requester_id = (SELECT auth.uid())
    AND request_status = 'requested'
    AND public.current_user_can_request_housing()
    AND EXISTS (
        SELECT 1 FROM public.properties p
        JOIN public.property_units u ON u.property_id = p.id
        WHERE p.id = tenant_viewing_requests.property_id
          AND u.id = tenant_viewing_requests.unit_id
          AND p.status = 'published' AND p.verification_status = 'verified'
          AND u.availability_status = 'available'
    )
);

CREATE POLICY "Landlords can view own property viewings"
ON public.tenant_viewing_requests FOR SELECT TO authenticated
USING (
    EXISTS (SELECT 1 FROM public.properties p
            WHERE p.id = tenant_viewing_requests.property_id
              AND p.landlord_id = (SELECT auth.uid()))
);

CREATE POLICY "Landlords can update own property viewings"
ON public.tenant_viewing_requests FOR UPDATE TO authenticated
USING (
    EXISTS (SELECT 1 FROM public.properties p
            WHERE p.id = tenant_viewing_requests.property_id
              AND p.landlord_id = (SELECT auth.uid()))
)
WITH CHECK (
    EXISTS (SELECT 1 FROM public.properties p
            WHERE p.id = tenant_viewing_requests.property_id
              AND p.landlord_id = (SELECT auth.uid()))
);

CREATE POLICY "Active administrators can manage viewing requests"
ON public.tenant_viewing_requests FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'));

CREATE POLICY "Users can view own rental applications"
ON public.rental_applications FOR SELECT TO authenticated
USING (applicant_id = (SELECT auth.uid()));

CREATE POLICY "Active users can apply for public units"
ON public.rental_applications FOR INSERT TO authenticated
WITH CHECK (
    applicant_id = (SELECT auth.uid())
    AND application_status = 'pending'
    AND public.current_user_can_request_housing()
    AND EXISTS (
        SELECT 1 FROM public.properties p
        JOIN public.property_units u ON u.property_id = p.id
        WHERE p.id = rental_applications.property_id
          AND u.id = rental_applications.unit_id
          AND p.status = 'published' AND p.verification_status = 'verified'
          AND u.availability_status = 'available'
    )
);

CREATE POLICY "Applicants can withdraw own pending applications"
ON public.rental_applications FOR UPDATE TO authenticated
USING (applicant_id = (SELECT auth.uid()) AND application_status IN ('pending', 'under_review'))
WITH CHECK (applicant_id = (SELECT auth.uid()) AND application_status = 'withdrawn');

CREATE POLICY "Landlords can view applications for own properties"
ON public.rental_applications FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.properties p
               WHERE p.id = rental_applications.property_id
                 AND p.landlord_id = (SELECT auth.uid())));

CREATE POLICY "Landlords can review applications for own properties"
ON public.rental_applications FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.properties p
               WHERE p.id = rental_applications.property_id
                 AND p.landlord_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.properties p
                    WHERE p.id = rental_applications.property_id
                      AND p.landlord_id = (SELECT auth.uid())));

CREATE POLICY "Active administrators can manage rental applications"
ON public.rental_applications FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'));

CREATE POLICY "Active tenants can view own maintenance requests"
ON public.tenant_maintenance_requests FOR SELECT TO authenticated
USING (tenant_id = (SELECT auth.uid()) AND public.current_user_has_active_tenancy());

CREATE POLICY "Active tenants can submit maintenance requests"
ON public.tenant_maintenance_requests FOR INSERT TO authenticated
WITH CHECK (
    tenant_id = (SELECT auth.uid())
    AND public.current_user_has_active_tenancy()
    AND public.current_user_has_active_unit_tenancy(property_id, unit_id)
);

CREATE POLICY "Landlords can view own maintenance requests"
ON public.tenant_maintenance_requests FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.properties p
               WHERE p.id = tenant_maintenance_requests.property_id
                 AND p.landlord_id = (SELECT auth.uid())));

CREATE POLICY "Landlords can update own maintenance requests"
ON public.tenant_maintenance_requests FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.properties p
               WHERE p.id = tenant_maintenance_requests.property_id
                 AND p.landlord_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.properties p
                    WHERE p.id = tenant_maintenance_requests.property_id
                      AND p.landlord_id = (SELECT auth.uid())));

CREATE POLICY "Active administrators can manage maintenance requests"
ON public.tenant_maintenance_requests FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'))
WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'));

CREATE INDEX tenant_viewing_requests_requester_date_idx
    ON public.tenant_viewing_requests (requester_id, preferred_date DESC);
CREATE INDEX tenant_viewing_requests_property_status_idx
    ON public.tenant_viewing_requests (property_id, request_status);
CREATE INDEX rental_applications_applicant_created_idx
    ON public.rental_applications (applicant_id, created_at DESC);
CREATE INDEX rental_applications_property_status_idx
    ON public.rental_applications (property_id, application_status);
CREATE UNIQUE INDEX rental_applications_one_open_per_unit_idx
    ON public.rental_applications (applicant_id, unit_id)
    WHERE application_status IN ('pending', 'under_review', 'approved');
CREATE INDEX tenant_maintenance_requests_tenant_created_idx
    ON public.tenant_maintenance_requests (tenant_id, created_at DESC);
CREATE INDEX tenant_maintenance_requests_property_status_idx
    ON public.tenant_maintenance_requests (property_id, request_status);

COMMIT;

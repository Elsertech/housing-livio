-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: PROPERTY AND UNIT ADDRESSES + TENANT MOVING REQUESTS
-- ============================================================

BEGIN;

ALTER TABLE public.property_units
    ADD COLUMN IF NOT EXISTS unit_address text;

UPDATE public.property_units AS u
SET unit_address = concat_ws(
    ', ',
    'Unit ' || COALESCE(NULLIF(btrim(u.unit_number), ''), 'Ref-' || right(u.id::text, 8)),
    COALESCE(NULLIF(btrim(p.address), ''), NULLIF(btrim(p.location_details), '')),
    NULLIF(btrim(p.town), ''),
    NULLIF(btrim(p.county), ''),
    'Kenya'
)
FROM public.properties AS p
WHERE p.id = u.property_id
  AND NULLIF(btrim(u.unit_address), '') IS NULL;

ALTER TABLE public.property_units
    ALTER COLUMN unit_address SET NOT NULL;

-- Bind tenancies to a specific unit. Existing active tenancy count was zero
-- during preflight, so no tenant-unit assignment is inferred or fabricated.
ALTER TABLE public.tenancies
    ADD COLUMN IF NOT EXISTS unit_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS property_units_id_property_unique
    ON public.property_units (id, property_id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.tenancies'::regclass
          AND conname = 'tenancies_unit_property_fkey'
    ) THEN
        ALTER TABLE public.tenancies
            ADD CONSTRAINT tenancies_unit_property_fkey
            FOREIGN KEY (unit_id, property_id)
            REFERENCES public.property_units (id, property_id)
            ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.tenancies'::regclass
          AND conname = 'tenancies_active_requires_unit_check'
    ) THEN
        ALTER TABLE public.tenancies
            ADD CONSTRAINT tenancies_active_requires_unit_check
            CHECK (tenancy_status <> 'active' OR (property_id IS NOT NULL AND unit_id IS NOT NULL));
    END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS tenancies_one_active_per_unit_idx
    ON public.tenancies (unit_id)
    WHERE tenancy_status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS property_units_property_unit_number_unique
    ON public.property_units (property_id, lower(btrim(unit_number)))
    WHERE NULLIF(btrim(unit_number), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS properties_canonical_address_unique
    ON public.properties (
        lower(regexp_replace(btrim(address), '\s+', ' ', 'g')),
        COALESCE(lower(btrim(town)), ''),
        COALESCE(lower(btrim(county)), '')
    )
    WHERE NULLIF(btrim(address), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS property_units_canonical_address_unique
    ON public.property_units (lower(regexp_replace(btrim(unit_address), '\s+', ' ', 'g')));

CREATE TABLE IF NOT EXISTS public.relocation_requests (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    service_type text NOT NULL
        CHECK (service_type IN ('small_move', 'home_move', 'packing_and_move')),
    from_address text NOT NULL CHECK (length(btrim(from_address)) >= 8),
    destination_property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
    destination_unit_id uuid REFERENCES public.property_units(id) ON DELETE SET NULL,
    destination_address text NOT NULL CHECK (length(btrim(destination_address)) >= 8),
    preferred_move_date date NOT NULL,
    contact_phone text NOT NULL CHECK (length(btrim(contact_phone)) >= 7),
    item_summary text,
    request_status text NOT NULL DEFAULT 'requested'
        CHECK (request_status IN ('requested', 'quoted', 'confirmed', 'in_progress', 'completed', 'cancelled')),
    admin_notes text,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    CHECK (destination_unit_id IS NULL OR destination_property_id IS NOT NULL)
);

-- Tenant access is derived from an active tenancy record, not from a role
-- selected during public registration. The function exposes only the caller's
-- own boolean eligibility result.
CREATE OR REPLACE FUNCTION public.current_user_has_active_tenancy()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.tenancies t
        JOIN public.profiles p ON p.id = t.tenant_id
        WHERE t.tenant_id = (SELECT auth.uid())
          AND t.tenancy_status = 'active'
          AND p.account_status = 'active'
    );
$function$;

REVOKE ALL PRIVILEGES
ON FUNCTION public.current_user_has_active_tenancy()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.current_user_has_active_tenancy()
TO authenticated;

ALTER TABLE public.relocation_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES
ON TABLE public.relocation_requests
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE public.relocation_requests
TO authenticated;

GRANT INSERT (
    tenant_id,
    service_type,
    from_address,
    destination_property_id,
    destination_unit_id,
    destination_address,
    preferred_move_date,
    contact_phone,
    item_summary
)
ON TABLE public.relocation_requests
TO authenticated;

GRANT UPDATE (request_status, admin_notes)
ON TABLE public.relocation_requests
TO authenticated;

CREATE POLICY "Tenants can view own relocation requests"
ON public.relocation_requests
FOR SELECT TO authenticated
USING (
    tenant_id = (SELECT auth.uid())
    AND public.current_user_has_active_tenancy()
);

CREATE POLICY "Active tenants can request moving services"
ON public.relocation_requests
FOR INSERT TO authenticated
WITH CHECK (
    tenant_id = (SELECT auth.uid())
    AND request_status = 'requested'
    AND public.current_user_has_active_tenancy()
);

CREATE POLICY "Active administrators can manage relocation requests"
ON public.relocation_requests
FOR ALL TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.admin_users a
        WHERE a.user_id = (SELECT auth.uid())
          AND a.status = 'active'
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.admin_users a
        WHERE a.user_id = (SELECT auth.uid())
          AND a.status = 'active'
    )
);

CREATE INDEX IF NOT EXISTS relocation_requests_tenant_created_idx
    ON public.relocation_requests (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS relocation_requests_status_created_idx
    ON public.relocation_requests (request_status, created_at DESC);

COMMIT;

-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: PROPERTY MANAGER PORTFOLIO ASSIGNMENTS
-- ============================================================

BEGIN;

CREATE TABLE public.property_manager_assignments (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    manager_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    assigned_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    UNIQUE (property_id, manager_id)
);

ALTER TABLE public.property_manager_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.property_manager_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.property_manager_assignments TO authenticated;

CREATE POLICY "Managers can read their assignments"
ON public.property_manager_assignments FOR SELECT TO authenticated
USING (manager_id = (SELECT auth.uid()));

CREATE POLICY "Active administrators manage manager assignments"
ON public.property_manager_assignments FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'))
WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active')
    AND assigned_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = manager_id AND p.role = 'property_manager' AND p.account_status = 'active')
);

CREATE POLICY "Assigned property managers can read properties"
ON public.properties FOR SELECT TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.property_manager_assignments a
    WHERE a.property_id = properties.id AND a.manager_id = (SELECT auth.uid())
));

CREATE POLICY "Assigned property managers can read units"
ON public.property_units FOR SELECT TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.property_manager_assignments a
    WHERE a.property_id = property_units.property_id AND a.manager_id = (SELECT auth.uid())
));

CREATE INDEX property_manager_assignments_manager_idx
    ON public.property_manager_assignments (manager_id, created_at DESC);

COMMIT;

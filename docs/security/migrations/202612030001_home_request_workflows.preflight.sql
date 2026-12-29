-- LIVIO RESIDENCES
-- HOME REQUEST WORKFLOWS: PREFLIGHT (read-only)

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('tenant_viewing_requests', 'rental_applications', 'tenant_maintenance_requests')
ORDER BY table_name;

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('properties', 'property_units', 'tenancies', 'profiles')
ORDER BY c.relname;

SELECT role, COUNT(*) AS account_count
FROM public.profiles
GROUP BY role
ORDER BY role;

SELECT COUNT(*) AS active_tenancies
FROM public.tenancies
WHERE tenancy_status = 'active';

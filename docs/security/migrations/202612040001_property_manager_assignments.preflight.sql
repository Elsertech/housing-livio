-- LIVIO RESIDENCES
-- PROPERTY MANAGER ASSIGNMENTS: PREFLIGHT (read-only)

SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('properties', 'property_units', 'profiles', 'admin_users')
ORDER BY c.relname;

SELECT role, account_status, COUNT(*) AS account_count
FROM public.profiles
WHERE role IN ('property_manager', 'admin', 'super_admin')
GROUP BY role, account_status
ORDER BY role, account_status;

SELECT COUNT(*) AS existing_assignment_table
FROM information_schema.tables
WHERE table_schema = 'public' AND table_name = 'property_manager_assignments';

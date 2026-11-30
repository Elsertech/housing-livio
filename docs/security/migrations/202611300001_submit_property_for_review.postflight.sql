-- ============================================================
-- LIVIO RESIDENCES
-- POSTFLIGHT: Secure property submission workflow
-- Run only after the migration has been deployed.
-- Read-only verification.
-- ============================================================

-- 1. Verify audit table and RLS.
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'property_submission_audit';

-- 2. Verify audit table policies.
SELECT
    policyname,
    permissive,
    cmd,
    roles,
    qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'property_submission_audit';

-- 3. Verify audit table privileges.
SELECT
    grantee,
    privilege_type,
    is_grantable
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = 'property_submission_audit'
ORDER BY grantee, privilege_type;

-- 4. Verify function owner and security configuration.
SELECT
    p.proname AS function_name,
    pg_get_userbyid(p.proowner) AS function_owner,
    p.prosecdef AS security_definer,
    p.proconfig AS function_settings,
    pg_get_function_result(p.oid) AS return_type,
    pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'submit_property_for_review';

-- 5. Verify execution permissions.
SELECT
    has_function_privilege(
        'authenticated',
        'public.submit_property_for_review(uuid)',
        'EXECUTE'
    ) AS authenticated_can_execute,
    has_function_privilege(
        'anon',
        'public.submit_property_for_review(uuid)',
        'EXECUTE'
    ) AS anon_can_execute;

-- 6. Verify the audit table contains no unexpected records
-- immediately after deployment.
SELECT COUNT(*) AS submission_audit_rows
FROM public.property_submission_audit;

-- ============================================================
-- END POSTFLIGHT
-- ============================================================

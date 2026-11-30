
-- ============================================================
-- LIVIO MIGRATION 002: PREFLIGHT
-- READ ONLY. DOES NOT MODIFY DATABASE DATA OR FUNCTIONS.
-- ============================================================

-- 1. Confirm the three existing RPC signatures and return types.

SELECT
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS arguments,
    pg_get_function_result(p.oid) AS return_type,
    p.prosecdef AS security_definer,
    p.proconfig AS function_settings
FROM pg_proc p
JOIN pg_namespace n
    ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
      'review_property_verification',
      'review_property_publication',
      'review_property_ownership'
  )
ORDER BY p.proname;


-- 2. Confirm current function execution permissions.

SELECT
    p.proname AS function_name,
    r.rolname AS granted_role,
    x.privilege_type,
    x.is_grantable
FROM pg_proc p
JOIN pg_namespace n
    ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(
    COALESCE(p.proacl, acldefault('f', p.proowner))
) x
JOIN pg_roles r
    ON r.oid = x.grantee
WHERE n.nspname = 'public'
  AND p.proname IN (
      'review_property_verification',
      'review_property_publication',
      'review_property_ownership'
  )
ORDER BY p.proname, r.rolname;


-- 3. Confirm ELSER TOWERS remains in its expected state.

SELECT
    p.id AS property_id,
    p.property_name,
    p.status AS property_status,
    p.verification_status AS property_verification_status,
    r.id AS ownership_record_id,
    r.verification_status AS ownership_verification_status,
    r.submitted_by,
    r.reviewed_by
FROM public.properties p
LEFT JOIN public.property_ownership_records r
    ON r.property_id = p.id
WHERE p.id = 'b91b2cac-1ca9-4336-a824-cc39841d08df';


-- 4. Confirm existing audit history counts.

SELECT
    'property_review_audit' AS audit_table,
    COUNT(*) AS existing_records
FROM public.property_review_audit

UNION ALL

SELECT
    'ownership_verification_audit',
    COUNT(*)
FROM public.ownership_verification_audit;

-- ============================================================
-- LIVIO RESIDENCES
-- PREFLIGHT: Secure property submission workflow
-- Read-only checks. Run before migration deployment.
-- ============================================================

-- 1. Confirm the proposed audit table does not already exist.
SELECT
    to_regclass('public.property_submission_audit')
        AS existing_audit_table;

-- 2. Confirm the proposed submission function does not exist.
SELECT
    to_regprocedure(
        'public.submit_property_for_review(uuid)'
    ) AS existing_submission_function;

-- 3. Confirm the properties table exists.
SELECT
    to_regclass('public.properties')
        AS properties_table;

-- 4. Confirm the ownership records table exists.
SELECT
    to_regclass('public.property_ownership_records')
        AS ownership_table;

-- 5. Confirm the required profile columns exist.
SELECT
    column_name,
    data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'profiles'
  AND column_name IN (
      'id',
      'role',
      'account_status'
  )
ORDER BY column_name;

-- 6. Confirm the required ownership columns exist.
SELECT
    column_name,
    data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'property_ownership_records'
  AND column_name IN (
      'property_id',
      'submitted_by',
      'verification_status'
  )
ORDER BY column_name;

-- ============================================================
-- END PREFLIGHT
-- ============================================================

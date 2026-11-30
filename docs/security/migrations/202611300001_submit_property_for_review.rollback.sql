-- ============================================================
-- LIVIO RESIDENCES
-- ROLLBACK: Secure property submission workflow
--
-- IMPORTANT:
-- Removes the submission RPC.
-- Retains property_submission_audit and all audit history.
-- Does not modify properties, ownership records, users,
-- authentication, or existing review functions.
--
-- Execute only with explicit rollback approval.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS
    public.submit_property_for_review(uuid);

COMMIT;

-- ============================================================
-- END ROLLBACK
-- ============================================================

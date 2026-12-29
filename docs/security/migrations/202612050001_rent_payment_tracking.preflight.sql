-- LIVIO RESIDENCES
-- RENT PAYMENT TRACKING: PREFLIGHT (read-only)

SELECT
    (SELECT COUNT(*) FROM public.tenancies WHERE tenancy_status = 'active') AS active_tenancies,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenancies' AND column_name = 'unit_id') AS unit_link_column_present,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenancies' AND column_name = 'payment_reference') AS payment_reference_already_present,
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'rent_payment_records') AS payment_table_already_present,
    (SELECT COUNT(*) FROM public.admin_users WHERE status = 'active') AS active_admins;

SELECT tenancy_status, COUNT(*) AS tenancy_count,
       COUNT(*) FILTER (WHERE unit_id IS NULL) AS missing_unit_count
FROM public.tenancies
GROUP BY tenancy_status
ORDER BY tenancy_status;

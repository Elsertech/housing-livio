-- LIVIO RESIDENCES
-- APPROVED APPLICATION TO ACTIVE TENANCY: PREFLIGHT (read-only)

SELECT
    (SELECT COUNT(*) FROM public.admin_users WHERE status = 'active') AS active_admins,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tenancies' AND column_name IN ('tenant_id','landlord_id','property_id','unit_id','monthly_rent','security_deposit','start_date','rent_due_day','tenancy_status','payment_reference')) AS tenancy_columns_present_out_of_10,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'property_units' AND column_name IN ('id','property_id','rent_amount','availability_status')) AS unit_columns_present_out_of_4,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name IN ('id','role','account_status')) AS profile_columns_present_out_of_3,
    to_regprocedure('public.current_user_has_active_tenancy()') IS NOT NULL AS tenant_access_helper_exists,
    to_regprocedure('public.assign_tenancy_payment_reference()') IS NOT NULL AS payment_reference_trigger_function_exists;

SELECT application_status, COUNT(*) AS application_count
FROM public.rental_applications
GROUP BY application_status
ORDER BY application_status;

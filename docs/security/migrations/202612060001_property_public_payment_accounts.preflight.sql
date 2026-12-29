-- LIVIO RESIDENCES
-- PROPERTY PUBLIC PAYMENT ACCOUNTS: PREFLIGHT (read-only)

SELECT
    (SELECT COUNT(*) FROM public.properties) AS registered_properties,
    (SELECT COUNT(*) FROM public.properties WHERE status = 'published' AND verification_status = 'verified') AS verified_public_properties,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'properties' AND column_name IN ('rent_payment_channel','rent_payment_account_name','rent_payment_account_number','rent_payment_instructions')) AS payment_columns_already_present;

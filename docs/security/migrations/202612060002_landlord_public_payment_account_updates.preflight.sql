-- LIVIO RESIDENCES
-- LANDLORD PUBLIC PAYMENT ACCOUNT UPDATES: PREFLIGHT (read-only)

SELECT
    to_regprocedure('public.update_own_property_public_rent_account(uuid,text,text,text,text)') IS NOT NULL AS account_update_rpc_already_exists,
    (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'properties' AND column_name IN ('rent_payment_channel','rent_payment_account_name','rent_payment_account_number','rent_payment_instructions')) AS account_columns_present,
    (SELECT COUNT(*) FROM public.profiles WHERE role = 'landlord' AND account_status = 'active') AS active_landlords;

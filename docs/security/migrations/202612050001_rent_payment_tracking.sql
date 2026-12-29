-- ============================================================
-- LIVIO RESIDENCES
-- MIGRATION: CENTRAL RENT PAYMENT REFERENCES AND LEDGER
-- ============================================================

BEGIN;

ALTER TABLE public.tenancies
    ADD COLUMN IF NOT EXISTS payment_reference text;

CREATE OR REPLACE FUNCTION public.assign_tenancy_payment_reference()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    NEW.payment_reference := 'LIV-' || upper(substr(replace(NEW.id::text, '-', ''), 1, 12));
    RETURN NEW;
END;
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.assign_tenancy_payment_reference() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tenancies_set_payment_reference ON public.tenancies;
CREATE TRIGGER tenancies_set_payment_reference
BEFORE INSERT OR UPDATE OF id, payment_reference ON public.tenancies
FOR EACH ROW EXECUTE FUNCTION public.assign_tenancy_payment_reference();

UPDATE public.tenancies
SET payment_reference = 'LIV-' || upper(substr(replace(id::text, '-', ''), 1, 12))
WHERE payment_reference IS DISTINCT FROM 'LIV-' || upper(substr(replace(id::text, '-', ''), 1, 12));

CREATE UNIQUE INDEX IF NOT EXISTS tenancies_payment_reference_unique
    ON public.tenancies (payment_reference);

CREATE TABLE public.rent_payment_records (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    tenancy_id uuid NOT NULL REFERENCES public.tenancies(id) ON DELETE RESTRICT,
    billing_period date NOT NULL CHECK (EXTRACT(DAY FROM billing_period) = 1),
    amount numeric(12, 2) NOT NULL CHECK (amount > 0),
    payment_channel text NOT NULL CHECK (payment_channel IN ('mpesa', 'bank_transfer', 'cash', 'other')),
    transaction_reference text,
    tenant_note text,
    payment_status text NOT NULL DEFAULT 'submitted'
        CHECK (payment_status IN ('submitted', 'verified', 'rejected', 'refunded')),
    verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at timestamptz,
    review_note text,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    CHECK (transaction_reference IS NULL OR length(btrim(transaction_reference)) BETWEEN 3 AND 120)
);

CREATE UNIQUE INDEX rent_payment_records_transaction_reference_unique
    ON public.rent_payment_records (lower(btrim(transaction_reference)))
    WHERE NULLIF(btrim(transaction_reference), '') IS NOT NULL;
CREATE INDEX rent_payment_records_tenancy_period_idx
    ON public.rent_payment_records (tenancy_id, billing_period DESC, created_at DESC);
CREATE INDEX rent_payment_records_status_created_idx
    ON public.rent_payment_records (payment_status, created_at DESC);

ALTER TABLE public.rent_payment_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.rent_payment_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_payment_records TO authenticated;
GRANT INSERT (tenancy_id, billing_period, amount, payment_channel, transaction_reference, tenant_note)
    ON TABLE public.rent_payment_records TO authenticated;
GRANT UPDATE (payment_status, verified_by, verified_at, review_note)
    ON TABLE public.rent_payment_records TO authenticated;

CREATE POLICY "Tenants can view their rent payment records"
ON public.rent_payment_records FOR SELECT TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.tenancies t
    WHERE t.id = rent_payment_records.tenancy_id
      AND t.tenant_id = (SELECT auth.uid())
));

CREATE POLICY "Landlords can view payments for their properties"
ON public.rent_payment_records FOR SELECT TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.tenancies t
    WHERE t.id = rent_payment_records.tenancy_id
      AND t.landlord_id = (SELECT auth.uid())
));

CREATE POLICY "Active tenants can report a rent payment"
ON public.rent_payment_records FOR INSERT TO authenticated
WITH CHECK (
    payment_status = 'submitted'
    AND verified_by IS NULL
    AND verified_at IS NULL
    AND EXISTS (
        SELECT 1 FROM public.tenancies t
        WHERE t.id = rent_payment_records.tenancy_id
          AND t.tenant_id = (SELECT auth.uid())
          AND t.tenancy_status = 'active'
    )
);

CREATE POLICY "Active administrators manage rent payment records"
ON public.rent_payment_records FOR ALL TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = (SELECT auth.uid()) AND a.status = 'active'
));

COMMIT;
